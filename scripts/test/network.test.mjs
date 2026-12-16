// Offline tests of the client's network handling, against a fake RPC server
// (no network). Run: npm test
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Account, Contract, Keypair, Networks, SorobanDataBuilder, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { codeKey, instanceKey, ledgersLeft, rpcServer, simulateReady, useRpcServer, xlmToken } from '../lib/omnisafe.mjs';

const real = rpcServer;
after(() => useRpcServer(real));

/** A stand-in for the RPC server that answers from scripts and records what was sent. */
function fakeServer({ sims = [], entries = [], latest = 1000 } = {}) {
  const sent = [];
  return {
    sent,
    getAccount: async (pk) => new Account(pk, '100'),
    simulateTransaction: async () => sims.shift(),
    sendTransaction: async (tx) => { sent.push(tx); return { status: 'PENDING', hash: tx.hash().toString('hex') }; },
    pollTransaction: async () => ({ status: 'SUCCESS' }),
    getLatestLedger: async () => ({ sequence: latest }),
    getLedgerEntries: async () => ({ entries }),
  };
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

test('a simulation that needs no restore sends nothing', async () => {
  const fake = fakeServer({ sims: [ok()] });
  useRpcServer(fake);
  const signer = Keypair.random();
  const out = await simulateReady(signer, async () => tx(signer));
  assert.equal(fake.sent.length, 0);
  assert.equal(out.restored, undefined);
});

test('lifetime left: live entries count down, archived or missing ones are null', async () => {
  const keys = [codeKey('aa'.repeat(32)), codeKey('bb'.repeat(32)), instanceKey(xlmToken())];
  useRpcServer(fakeServer({
    latest: 1000,
    entries: [{ key: keys[0], liveUntilLedgerSeq: 1500 }, { key: keys[2], liveUntilLedgerSeq: 900 }],
  }));
  assert.deepEqual(await ledgersLeft(keys), [500, null, null]);
});
