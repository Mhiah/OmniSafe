// Offline tests of the client's network handling, against a fake RPC server
// (no network). Run: npm test
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Account, Contract, Keypair, Networks, SorobanDataBuilder, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import {
  codeKey, instanceKey, ledgersLeft, rpcServer, sendAndWait, simulateReady, useClock, useRpcServer, walletSigner, xlmToken,
} from '../lib/omnisafe.mjs';

const real = rpcServer;
const realClock = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
after(() => { useRpcServer(real); useClock(realClock); });

/** A stand-in for the RPC server that answers from scripts and records what was sent. */
function fakeServer({ sims = [], entries = [], latest = 1000, send = 'PENDING', poll = 'SUCCESS', lookups = [] } = {}) {
  const sent = [];
  const calls = { poll: 0, lookup: 0 };
  return {
    sent,
    calls,
    getAccount: async (pk) => new Account(pk, '100'),
    simulateTransaction: async () => sims.shift(),
    sendTransaction: async (tx) => { sent.push(tx); return { status: send, hash: tx.hash().toString('hex') }; },
    pollTransaction: async () => { calls.poll++; return { status: poll }; },
    getTransaction: async () => { calls.lookup++; return { status: lookups.shift() ?? 'NOT_FOUND' }; },
    getLatestLedger: async () => ({ sequence: latest }),
    getLedgerEntries: async () => ({ entries }),
  };
}

/** A clock whose sleep returns at once and only moves time forward. */
function fakeClock() {
  const c = { t: Date.now(), slept: [] };
  c.now = () => c.t;
  c.sleep = async (ms) => { c.slept.push(ms); c.t += ms; };
  return c;
}

const ok = () => ({
  _parsed: true, latestLedger: 1, events: [], cost: {}, minResourceFee: '10',
  transactionData: new SorobanDataBuilder(), result: { auth: [], retval: xdr.ScVal.scvVoid() },
});
const needsRestore = () => ({ ...ok(), restorePreamble: { minResourceFee: '5000', transactionData: new SorobanDataBuilder() } });
const tx = (signer) => new TransactionBuilder(new Account(signer.publicKey(), '100'), { fee: '100', networkPassphrase: Networks.TESTNET })
  .addOperation(new Contract(xlmToken()).call('decimals')).setTimeout(60).build();

test('a simulation that needs a restore sends the restore first, then simulates again', async () => {
  const fake = fakeServer({ sims: [needsRestore(), ok()] });
  useRpcServer(fake);
  const signer = Keypair.random();
  let built = 0;
  const out = await simulateReady(signer, async () => {
    built++;
    return tx(signer);
  });
  assert.equal(fake.sent.length, 1, 'exactly one transaction sent: the restore');
  const restore = fake.sent[0];
  assert.equal(restore.operations[0].type, 'restoreFootprint');
  assert.equal(restore.source, signer.publicKey(), 'the signer pays for the restore');
  assert.equal(restore.fee, '5100', 'fee covers the restore the simulation asked for');
  assert.ok(out.restored?.hash, 'the restore hash is reported');
  assert.equal(built, 2, 'the call is built again after the restore');
  assert.equal(out.sim.restorePreamble, undefined, 'the second simulation is ready to send');
});

test('a wallet signer signs without handing over its key: the library sends what the wallet returned', async () => {
  const fake = fakeServer({ sims: [needsRestore(), ok()] });
  useRpcServer(fake);
  const keys = Keypair.random(); // stands in for the wallet's own key, which the library never sees
  const asked = [];
  const wallet = walletSigner(keys.publicKey(), async (xdrB64) => {
    asked.push(xdrB64);
    const t = TransactionBuilder.fromXDR(xdrB64, Networks.TESTNET);
    t.sign(keys);
    return t.toXDR();
  });
  assert.equal(Object.keys(wallet).sort().join(), 'publicKey,signTransaction', 'the signer exposes no secret');
  await simulateReady(wallet, async () => tx(wallet));
  assert.equal(asked.length, 1, 'the wallet was asked to sign once');
  const sent = fake.sent[0];
  assert.equal(sent.source, keys.publicKey());
  assert.equal(sent.signatures.length, 1);
  const s = sent.signatures[0];
  const sig = typeof s.signature === 'function' ? s.signature() : s.signature; // SDK 17 XDR fields may be properties
  assert.ok(keys.verify(sent.hash(), sig), 'the sent transaction carries the wallet\'s signature');
});

test('a simulation that needs no restore sends nothing', async () => {
  const fake = fakeServer({ sims: [ok()] });
  useRpcServer(fake);
  const signer = Keypair.random();
  const out = await simulateReady(signer, async () => tx(signer));
  assert.equal(fake.sent.length, 0);
  assert.equal(out.restored, undefined);
});

// --- M5: an unconfirmed transaction is never reported as failed or retried blindly.

const maxTimeMs = (t) => Number(t.timeBounds.maxTime) * 1000;

test('no answer within the poll, then found after its time limit: reported as it landed', async () => {
  const fake = fakeServer({ poll: 'NOT_FOUND', lookups: ['SUCCESS'] });
  const clock = fakeClock();
  useRpcServer(fake); useClock(clock);
  const t = tx(Keypair.random());
  const out = await sendAndWait(t);
  assert.equal(out.status, 'SUCCESS', 'a late confirmation is a success, not a failure');
  assert.ok(clock.now() > maxTimeMs(t), 'it waited until the time limit had passed before deciding');
});

test('never included by its time limit: EXPIRED, which means safe to send again', async () => {
  const fake = fakeServer({ poll: 'NOT_FOUND' });
  const clock = fakeClock();
  useRpcServer(fake); useClock(clock);
  const t = tx(Keypair.random());
  const out = await sendAndWait(t);
  assert.equal(out.status, 'EXPIRED');
  assert.ok(clock.now() > maxTimeMs(t), 'not called expired before its time limit');
  assert.equal(fake.calls.lookup, 3, 'looked it up again after the limit, more than once');
  assert.equal(fake.sent.length, 1, 'never resent on its own');
});

test('refused at sending: an error that says nothing happened, with no waiting', async () => {
  for (const status of ['TRY_AGAIN_LATER', 'ERROR']) {
    const fake = fakeServer({ send: status });
    const clock = fakeClock();
    useRpcServer(fake); useClock(clock);
    await assert.rejects(sendAndWait(tx(Keypair.random())), (e) => e.detail.notApplied === true && /nothing happened/.test(e.message));
    assert.equal(fake.calls.poll, 0);
    assert.equal(clock.slept.length, 0);
  }
});

test('already accepted (DUPLICATE) is waited for, and a failure on-chain is reported at once', async () => {
  useClock(fakeClock());
  useRpcServer(fakeServer({ send: 'DUPLICATE' }));
  assert.equal((await sendAndWait(tx(Keypair.random()))).status, 'SUCCESS');
  const clock = fakeClock();
  useClock(clock);
  useRpcServer(fakeServer({ poll: 'FAILED' }));
  assert.equal((await sendAndWait(tx(Keypair.random()))).status, 'FAILED');
  assert.equal(clock.slept.length, 0, 'a definite answer needs no waiting');
});

test('lifetime left: live entries count down, archived or missing ones are null', async () => {
  const keys = [codeKey('aa'.repeat(32)), codeKey('bb'.repeat(32)), instanceKey(xlmToken())];
  useRpcServer(fakeServer({
    latest: 1000,
    entries: [{ key: keys[0], liveUntilLedgerSeq: 1500 }, { key: keys[2], liveUntilLedgerSeq: 900 }],
  }));
  assert.deepEqual(await ledgersLeft(keys), [500, null, null]);
});
