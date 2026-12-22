// Offline tests of the client's network handling, against a fake RPC server
// (no network). Run: npm test
import { test, after } from 'node:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Account, Address, Asset, Contract, Keypair, Networks, Operation, SorobanDataBuilder, StrKey, TransactionBuilder, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk';
import {
  FEE_NEED, MAX_PLAIN_FEE, NULL_ACCOUNT, TIME_LIMIT, TxError, callAsSafe, cancelRecoveryOp, codeKey, contractsMissing, friendbotAccounts, fund, fundEnough, horizon, instanceKey, invoke, mostItCosts, paysLargeFees, storagePrice, ledgersLeft, lookUpTransaction, memoRequired, migratedEvents, moveFromRecord, newKey, prepareCall, prepareClassic, prepareSafeCall, read, rpcServer, safeTransferOp,
  sendAndWait, simulateReady, sourceAccount, tokenBalance, useClock, useRpcServer, walletSigner, wasmHashOf, xlmToken,
} from '../lib/omnisafe.mjs';

const real = rpcServer;
const realClock = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
after(() => { useRpcServer(real); useClock(realClock); });

/** A stand-in for the RPC server that answers from scripts and records what was sent. */
function fakeServer({ sims = [], entries = [], latest = 1000, send = 'PENDING', poll = 'SUCCESS', lookups = [], ledgerTime } = {}) {
  // ledgerTime(): when testnet's latest ledger closed, in seconds (RPC gives it as a string).
  const times = () => (ledgerTime ? { latestLedgerCloseTime: String(Math.floor(ledgerTime())), oldestLedgerCloseTime: '1' } : {});
  const sent = [];
  const calls = { poll: 0, lookup: 0, account: 0 };
  const simulated = [];
  return {
    sent,
    calls,
    simulated,
    getAccount: async (pk) => { calls.account++; return new Account(pk, '100'); },
    simulateTransaction: async (t) => { simulated.push(t); return sims.shift(); },
    sendTransaction: async (tx) => { sent.push(tx); return { status: send, hash: tx.hash().toString('hex') }; },
    pollTransaction: async () => { calls.poll++; return { status: poll }; },
    getTransaction: async () => { calls.lookup++; return { status: lookups.shift() ?? 'NOT_FOUND', ...times() }; },
    getLatestLedger: async () => ({ sequence: latest, ...(ledgerTime ? { closeTime: String(Math.floor(ledgerTime())) } : {}) }),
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

// Two contracts' records exactly as testnet's RPC returned them on
// 2026-12-21: a safe made by the web app, and XLM's own token contract.
const SAFE_RECORD = 'AAAABgAAAAAAAAAB9oxXwOGHqfHS/+0ZMxDuzBT+GxZMs2hTSNG7/NIkMt8AAAAUAAAAAQAAABMAAAAAekIOsW63tY2TlQPBhyABPz059xrHegF7z7fxJis9oJUAAAABAAAABgAAABAAAAABAAAAAQAAAA8AAAAJQmFja3VwS2V5AAAAAAAADQAAACCCt9eijJBRPJoZeKeOqYcRG0M6TeNmmNrciIq8z9ZDvgAAABAAAAABAAAAAQAAAA8AAAANQmFja3VwUmVhZHlBdAAAAAAAAAUAAAAAAAAAAAAAABAAAAABAAAAAQAAAA8AAAAHTWFpbktleQAAAAANAAAAIK/5xKk4iUNCKEXYxfzgtAmQjafE5AOjE9bfxsLvOdjNAAAAEAAAAAEAAAABAAAADwAAAAVOb25jZQAAAAAAAAUAAAAAAAAAAAAAABAAAAABAAAAAQAAAA8AAAANUmVjb3ZlcnlEZWxheQAAAAAAAAUAAAAAAAk6gAAAABAAAAABAAAAAQAAAA8AAAAPUmVjb3ZlcnlSZWFkeUF0AAAAAAUAAAAAAAAAAA==';
const XLM_RECORD = 'AAAABgAAAAAAAAAB15KLcsJwPM/q9+uf9O9NUEpVqLl5/JtFDqLIQrTRzmEAAAAUAAAAAQAAABMAAAABAAAAAQAAAAIAAAAPAAAACE1FVEFEQVRBAAAAEQAAAAEAAAADAAAADwAAAAdkZWNpbWFsAAAAAAMAAAAHAAAADwAAAARuYW1lAAAADgAAAAZuYXRpdmUAAAAAAA8AAAAGc3ltYm9sAAAAAAAOAAAABm5hdGl2ZQAAAAAAEAAAAAEAAAABAAAADwAAAAlBc3NldEluZm8AAAAAAAAQAAAAAQAAAAEAAAAPAAAABk5hdGl2ZQAA';

test('a contract\'s code hash is read from its record; an asset\'s own contract has none, and an empty address is null', async () => {
  const entry = (b64) => [{ val: xdr.LedgerEntryData.fromXDR(b64, 'base64') }];
  useRpcServer(fakeServer({ entries: entry(SAFE_RECORD) }));
  assert.equal(await wasmHashOf(xlmToken()), '7a420eb16eb7b58d939503c18720013f3d39f71ac77a017bcfb7f1262b3da095', 'the released safe, deployments/testnet.json');
  useRpcServer(fakeServer({ entries: entry(XLM_RECORD) }));
  assert.equal(await wasmHashOf(xlmToken()), '');
  useRpcServer(fakeServer({ entries: [] }));
  assert.equal(await wasmHashOf(xlmToken()), null);
});

test('the search for a safe\'s move covers every ledger RPC keeps, newest first, and stops once found', async () => {
  const mover = StrKey.encodeContract(new Uint8Array(32).fill(1));
  const safe = StrKey.encodeContract(new Uint8Array(32).fill(2));
  const owner = Keypair.random().publicKey();
  const event = { ledger: 95_000, topic: [xdr.ScVal.scvSymbol('migrated'), new Address(owner).toScVal(), new Address(safe).toScVal()], value: nativeToScVal({ moved: [] }) };
  const server = (at) => {
    const starts = [];
    return { starts, getHealth: async () => ({ oldestLedger: 5, latestLedger: 121_000 }), getEvents: async ({ startLedger }) => { starts.push(startLedger); return { events: at !== null && at >= startLedger && at < startLedger + 10_000 ? [event] : [] }; } };
  };
  const all = server(null);
  useRpcServer(all);
  assert.deepEqual(await migratedEvents(mover, safe), []);
  assert.deepEqual([...all.starts].sort((a, b) => b - a), all.starts, 'newest first');
  all.starts.forEach((s, i) => assert.ok((i ? all.starts[i - 1] : 121_001) - s <= 10_000, 'no gap between parts'));
  assert.equal(all.starts.at(-1), 15, 'to the oldest ledger, less a small margin');
  const found = server(95_000);
  useRpcServer(found);
  assert.deepEqual(await migratedEvents(mover, safe), [{ topic: ['migrated', owner, safe], value: { moved: [] } }]);
  assert.equal(found.starts.length, 4, 'one batch was enough');
});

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
  const clock = fakeClock();
  const ledgerTime = () => clock.now() / 1000;
  // Not found at the first look past the limit, there at the second: it landed in the last ledger it could.
  const fake = fakeServer({ poll: 'NOT_FOUND', ledgerTime });
  const t = tx(Keypair.random());
  let past = 0;
  const look = fake.getTransaction;
  fake.getTransaction = async () => { const r = await look(); return ledgerTime() * 1000 > maxTimeMs(t) + 1000 && ++past > 1 ? { ...r, status: 'SUCCESS' } : r; };
  useRpcServer(fake); useClock(clock);
  const out = await sendAndWait(t);
  assert.equal(out.status, 'SUCCESS', 'a late confirmation is a success, not a failure');
  assert.equal(past, 2, 'looked up once more before calling it expired');
});

test('never included by its time limit: EXPIRED, which means safe to send again', async () => {
  const clock = fakeClock();
  const ledgerTime = () => clock.now() / 1000;
  const fake = fakeServer({ poll: 'NOT_FOUND', ledgerTime });
  useRpcServer(fake); useClock(clock);
  const t = tx(Keypair.random());
  const out = await sendAndWait(t);
  assert.equal(out.status, 'EXPIRED');
  assert.ok(ledgerTime() * 1000 > maxTimeMs(t), 'not called expired before testnet passed its time limit');
  assert.equal(fake.sent.length, 1, 'never resent on its own');
});

test('a device clock running fast never makes a live transaction look expired', async () => {
  const clock = fakeClock();
  const start = clock.now();
  const ledgerTime = () => (clock.now() - 600_000) / 1000; // this device is 10 minutes ahead of testnet
  const t = new TransactionBuilder(new Account(Keypair.random().publicKey(), '100'), { fee: '100', networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(xlmToken()).call('decimals')).setTimebounds(0, Math.floor(ledgerTime()) + 120).build();
  assert.ok(clock.now() > maxTimeMs(t), 'by this device the limit passed before it was even sent');
  useClock(clock);
  // It lands 60 seconds later, by testnet well within its limit.
  const fake = fakeServer({ poll: 'NOT_FOUND', ledgerTime });
  const look = fake.getTransaction;
  fake.getTransaction = async () => { const r = await look(); return clock.now() - start >= 60_000 ? { ...r, status: 'SUCCESS' } : r; };
  useRpcServer(fake);
  assert.equal(await lookUpTransaction('ab'.repeat(32), Number(t.timeBounds.maxTime)), 'NOT_FOUND', 'not "expired" while it can still land');
  assert.equal((await sendAndWait(t)).status, 'SUCCESS');
  assert.equal(fake.sent.length, 1);
});

test('testnet never past the time limit, or its history no longer reaching it: no verdict, never "expired"', async () => {
  const clock = fakeClock();
  const stuck = Math.floor(clock.now() / 1000) - 3600;
  useClock(clock);
  useRpcServer(fakeServer({ poll: 'NOT_FOUND', ledgerTime: () => stuck }));
  await assert.rejects(sendAndWait(tx(Keypair.random())), (e) => e instanceof TxError && e.detail.status === 'UNKNOWN' && !e.detail.notApplied);
  const fake = fakeServer();
  fake.getTransaction = async () => ({ status: 'NOT_FOUND', latestLedgerCloseTime: '9000', oldestLedgerCloseTime: '8000' });
  useRpcServer(fake);
  assert.equal(await lookUpTransaction('ab'.repeat(32), 5000), 'NOT_FOUND', 'too old to look up');
  assert.equal(await lookUpTransaction('ab'.repeat(32), 8500), 'EXPIRED');
  assert.equal(await lookUpTransaction('ab'.repeat(32)), 'NOT_FOUND', 'with no time limit it can always still land');
});

test('the time to sign is counted from testnet\'s latest ledger, whatever this device\'s clock says', async () => {
  const op = () => new Contract(xlmToken()).call('decimals');
  const pk = Keypair.random().publicKey();
  const testnet = 1_900_000_000;
  for (const off of [-64, 0, 600]) { // the clock in the real-wallet run was about a minute slow
    const clock = fakeClock();
    clock.t = (testnet + off) * 1000;
    useClock(clock);
    useRpcServer(fakeServer({ sims: [ok()], ledgerTime: () => testnet }));
    const { tx: call } = await prepareCall(pk, op());
    const { tx: plain } = await prepareClassic(pk, [Operation.bumpSequence({ bumpTo: '0' })]);
    for (const t of [call, plain]) assert.equal(Number(t.timeBounds.maxTime), testnet + TIME_LIMIT, `device off by ${off} s`);
  }
  // With no ledger time from testnet, this device's clock has to do.
  const clock = fakeClock();
  useClock(clock);
  useRpcServer(fakeServer());
  const { tx: t } = await prepareClassic(pk, [Operation.bumpSequence({ bumpTo: '0' })]);
  assert.equal(Number(t.timeBounds.maxTime), Math.floor(clock.now() / 1000) + TIME_LIMIT);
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

test('read-only checks fetch no account, so a momentary "Account not found" cannot break them', async () => {
  const answer = (v) => ({ ...ok(), result: { auth: [], retval: v } });
  const fake = fakeServer({ sims: [answer(xdr.ScVal.scvU32(7)), answer(nativeToScVal(250n, { type: 'i128' }))] });
  fake.getAccount = async () => { throw new Error('Account not found'); }; // what one RPC answer said
  useRpcServer(fake);
  const reader = Keypair.random().publicKey();
  assert.equal(await read(xlmToken(), 'decimals', [], reader), 7);
  assert.equal(await tokenBalance(xlmToken(), reader, undefined), 250n, 'works with no reader at all');
  assert.equal(fake.simulated[0].source, reader, 'the reader is shown as the source');
  assert.equal(fake.simulated[1].source, NULL_ACCOUNT, 'with no reader, the SDK\'s placeholder account');
  assert.equal(fake.sent.length, 0, 'nothing is sent');
});

test('an account asks for a memo only with SEP-29\'s data entry set to "1"', async (t) => {
  const pk = Keypair.random().publicKey();
  let data;
  t.mock.method(horizon, 'loadAccount', async () => ({ data_attr: data }));
  for (const [d, want] of [[{ 'config.memo_required': 'MQ==' }, true], [{ 'config.memo_required': 'MA==' }, false], [{ other: 'MQ==' }, false], [undefined, false]]) {
    data = d;
    assert.equal(await memoRequired(pk), want, JSON.stringify(d));
  }
  t.mock.method(horizon, 'loadAccount', async () => { throw new Error('offline'); });
  await assert.rejects(memoRequired(pk), /offline/, 'no answer is never taken as "no memo needed"');
});

test('an account RPC denies for a while, but Horizon has, is waited for, and the time to sign starts after the wait', async (t) => {
  const pk = Keypair.random().publicKey();
  const clock = fakeClock();
  useClock(clock);
  const fake = fakeServer();
  let asked = 0, horizonAsked = 0, deny = 9;
  const order = [];
  // What testnet RPC answered for 9 seconds and more for a funded account (2026-12-19).
  fake.getAccount = async (p) => { asked++; if (asked <= deny) throw new Error(`Account not found: ${p}`); order.push('account'); return new Account(p, '100'); };
  const latest = fake.getLatestLedger;
  fake.getLatestLedger = async (...a) => { order.push('limit'); return latest.apply(fake, a); };
  useRpcServer(fake);
  t.mock.method(horizon, 'loadAccount', async () => { horizonAsked++; return {}; });
  assert.equal((await sourceAccount(pk)).accountId(), pk);
  assert.deepEqual([asked, horizonAsked], [10, 1], 'RPC is asked until it answers, Horizon once');

  asked = 0; order.length = 0;
  await prepareClassic(pk, [Operation.bumpSequence({ bumpTo: '0' })]);
  assert.deepEqual(order, ['account', 'limit']);
  assert.equal(fake.sent.length, 0, 'nothing is signed or sent while asking');

  // It doesn't ask forever, and Horizon being down is not a "no".
  asked = 0; deny = Infinity;
  t.mock.method(horizon, 'loadAccount', async () => { throw new Error('fetch failed'); });
  await assert.rejects(sourceAccount(pk), /Account not found/);
  assert.equal(asked, 14);
});

test('building a transaction asks again after a momentary "Account not found", and nothing is sent meanwhile', async (t) => {
  const pk = Keypair.random().publicKey();
  const clock = fakeClock();
  useClock(clock);
  const fake = fakeServer();
  let asked = 0;
  // What testnet RPC answered once for a funded account (2026-12-17).
  fake.getAccount = async (p) => { asked++; if (asked < 3) throw new Error(`Account not found: ${p}`); return new Account(p, '100'); };
  useRpcServer(fake);
  const acct = await sourceAccount(pk);
  assert.equal(acct.accountId(), pk);
  assert.equal(asked, 3);
  assert.equal(fake.sent.length, 0, 'nothing is signed or sent while asking');

  // An account that Horizon doesn't have either still fails, after 4 tries.
  asked = 0;
  t.mock.method(horizon, 'loadAccount', async () => { throw Object.assign(new Error('Not Found'), { response: { status: 404 } }); });
  fake.getAccount = async (p) => { asked++; throw new Error(`Account not found: ${p}`); };
  await assert.rejects(sourceAccount(pk), /Account not found/);
  assert.equal(asked, 4);

  // Any other answer from the network is not retried.
  asked = 0;
  fake.getAccount = async () => { asked++; throw Object.assign(new Error('Request failed with status code 500'), { isAxiosError: true, response: { status: 500 } }); };
  await assert.rejects(sourceAccount(pk), /500/);
  assert.equal(asked, 1);
});

test('a read whose connection drops, or that the server was too busy to look at, is asked again; an answer from the network is not', async () => {
  const dropped = () => Object.assign(new Error('fetch failed'), { isAxiosError: true });
  const answered = () => Object.assign(new Error('Request failed with status code 500'), { isAxiosError: true, response: { status: 500 } });
  const clock = fakeClock();
  useClock(clock);
  let calls = 0;
  const fake = fakeServer();
  fake.simulateTransaction = async () => { calls++; if (calls < 3) throw dropped(); return { ...ok(), result: { auth: [], retval: xdr.ScVal.scvU32(7) } }; };
  useRpcServer(fake);
  assert.equal(await read(xlmToken(), 'decimals', []), 7);
  assert.equal(calls, 3, 'two dropped connections, then the answer');

  calls = 0;
  fake.simulateTransaction = async () => { calls++; throw answered(); };
  await assert.rejects(read(xlmToken(), 'decimals', []), /status code 500/);
  assert.equal(calls, 1, 'an answer, even an error, is never retried');

  calls = 0;
  fake.simulateTransaction = async () => { calls++; throw dropped(); };
  await assert.rejects(read(xlmToken(), 'decimals', []), /fetch failed/);
  assert.equal(calls, 4, 'gives up after 4 tries and says so');

  // What RPC said to one of the 25 benchmark runs, as the SDK throws it.
  const full = { code: -32603, message: 'preflight queue full; retry later' };
  calls = 0;
  fake.simulateTransaction = async () => { calls++; if (calls < 3) throw full; return { ...ok(), result: { auth: [], retval: xdr.ScVal.scvU32(7) } }; };
  assert.equal(await read(xlmToken(), 'decimals', []), 7);
  assert.equal(calls, 3, 'told twice that the queue was full, then the answer');
  calls = 0;
  fake.simulateTransaction = async () => { calls++; throw full; };
  await assert.rejects(read(xlmToken(), 'decimals', []), full);
  assert.equal(calls, 4);
  calls = 0;
  fake.simulateTransaction = async () => { calls++; throw { code: -32602, message: 'invalid parameters' }; };
  await assert.rejects(read(xlmToken(), 'decimals', []), { code: -32602 });
  assert.equal(calls, 1, 'any other refusal is an answer');
});

// A simulation whose resource fee is `stroops`.
const costs = (stroops) => ({ ...ok(), transactionData: new SorobanDataBuilder().setResourceFee(String(stroops)) });
const signedBy = (kp, t) => t.signatures.filter((s) => kp.verify(t.hash(), s.signature)).length;

test('a fee too large for a transaction goes in a fee bump that the same account signs and pays; one stroop less does not', async (t) => {
  const kp = Keypair.random();
  const op = () => new Contract(xlmToken()).call('decimals');
  t.mock.method(horizon, 'transactions', () => ({ transaction: () => ({ call: async () => ({ fee_charged: '7' }) }) }));
  const fits = MAX_PLAIN_FEE - 100n; // with the 100 stroops bid for a place in the ledger
  for (const [resource, wrapped] of [[fits, false], [fits + 1n, true], [5_000_000_000n, true]]) {
    const fake = fakeServer({ sims: [costs(resource)] });
    useRpcServer(fake);
    await invoke(kp, op());
    const [sent] = fake.sent;
    assert.equal(fake.sent.length, 1);
    assert.equal(sent.innerTransaction !== undefined, wrapped, `${resource}`);
    assert.equal(signedBy(kp, sent), 1);
    assert.equal(BigInt(sent.fee), wrapped ? resource + 200n : MAX_PLAIN_FEE);
    if (!wrapped) continue;
    const inner = sent.innerTransaction;
    assert.deepEqual([sent.feeSource, inner.source, signedBy(kp, inner), inner.operations[0].type], [kp.publicKey(), kp.publicKey(), 1, 'invokeHostFunction']);
    assert.equal(BigInt(inner.toEnvelope().value.tx.ext.value.resourceFee), resource, 'the whole fee is declared');
    // The next transaction from this account follows the wrapped one's number.
    assert.equal((await sourceAccount(kp.publicKey())).sequenceNumber(), inner.sequence);
  }
});

test('a wrapped transaction has the time limit of the one inside it, so it is never called expired too early', async () => {
  const kp = Keypair.random();
  const clock = fakeClock();
  useClock(clock);
  const start = clock.t / 1000;
  const fake = fakeServer({ sims: [costs(5_000_000_000n)], poll: 'NOT_FOUND', ledgerTime: () => clock.t / 1000 });
  useRpcServer(fake);
  await assert.rejects(invoke(kp, new Contract(xlmToken()).call('decimals')), (e) => e instanceof TxError && e.detail.status === 'EXPIRED' && e.detail.notApplied);
  assert.ok(clock.t / 1000 >= Math.floor(start) + TIME_LIMIT, 'not before testnet passed its limit');
});

test('what a large fee could reach is what is shown and checked, and only the test account\'s signer signs twice', async () => {
  const kp = Keypair.random();
  const op = () => new Contract(xlmToken()).call('decimals');
  const prepare = (maxFee) => { useRpcServer(fakeServer({ sims: [costs(5_000_000_000n)] })); return prepareCall(kp.publicKey(), op(), { maxFee }); };
  const { tx: unsigned } = await prepare(5_000_000_200n);
  assert.equal(mostItCosts(unsigned), 5_000_000_200n);
  await assert.rejects(prepare(5_000_000_199n), (e) => /could now reach 500.0000200 XLM/.test(e.detail.problems[0]));
  let asked = 0;
  const wallet = walletSigner(kp.publicKey(), async (x) => { asked++; const t = TransactionBuilder.fromXDR(x, Networks.TESTNET); t.sign(kp); return t.toXDR(); });
  assert.equal((await wallet.signTransaction(unsigned)).innerTransaction, undefined);
  assert.equal(asked, 1, 'a wallet is asked once');
  const both = await paysLargeFees(wallet).signTransaction(unsigned);
  assert.deepEqual([asked, BigInt(both.fee), signedBy(kp, both), signedBy(kp, both.innerTransaction)], [3, 5_000_000_200n, 1, 1]);
  const small = await paysLargeFees(wallet).signTransaction(tx(kp));
  assert.deepEqual([asked, small.innerTransaction], [4, undefined], 'an ordinary fee takes one signature');
});

test('a real wrapped move is read back for a reload, but not one that someone else paid for', () => {
  const root = new URL('../..', import.meta.url).pathname;
  const t = JSON.parse(readFileSync(`${root}crates/omnisafe-sdk/tests/fixtures/wrapped-move.json`, 'utf8'));
  const record = JSON.parse(readFileSync(`${root}docs/evidence/wrapped-move-2026-12-22.json`, 'utf8'));
  const who = { mover: record.deployment.mover, owner: record.oldAccount, safe: record.safe };
  const m = moveFromRecord(t, who);
  assert.deepEqual([m.problems, m.hash, String(m.xlmBefore), String(m.xlmAmount)], [[], record.transactions.move.hash, record.xlm.before, record.xlm.movedToSafe]);
  assert.deepEqual([...m.amounts].map(([c, n]) => [c, String(n)]).sort(), record.assets.map((a) => [a.contract, a.before]).sort());
  const wrapped = TransactionBuilder.fromXDR(t.envelope_xdr, Networks.TESTNET);
  const other = TransactionBuilder.buildFeeBumpTransaction(Keypair.random().publicKey(), '100', wrapped.innerTransaction, Networks.TESTNET);
  assert.throws(() => moveFromRecord({ ...t, envelope_xdr: other.toXDR() }, who), /is not a completed move/);
});

test('one Friendbot account is enough until storage costs about 20 times what it did on 2026-12-22, and never more than 10', () => {
  assert.deepEqual([10_000, 1_464_581, 30_000_000].map((p) => friendbotAccounts(FEE_NEED.move, p)), [1, 1, 1]);
  assert.deepEqual([33_000_000, 70_000_000, 10 ** 12].map((p) => friendbotAccounts(FEE_NEED.move, p)), [2, 3, 10]);
  assert.ok(friendbotAccounts(FEE_NEED.helper, 33_000_000) === 1 && friendbotAccounts(FEE_NEED.helper, 80_000_000) === 2);
});

/** testnet's two config settings, with the storage price that `stored` bytes give. */
const settings = (stored) => async (key) => ({ entries: [{ val: { toJSON: () => ({ config_setting: /ledger_?cost/i.test(JSON.stringify(key))
  ? { contract_ledger_cost_v0: { soroban_state_target_size_bytes: '7000000000', rent_fee1_kb_soroban_state_size_low: '-17000', rent_fee1_kb_soroban_state_size_high: '10000', soroban_state_rent_fee_growth_factor: 5000 } }
  : { live_soroban_state_size_window: [stored, stored] } }) } }] });

test('a test account gets more Friendbot accounts\' XLM only when storage costs that much, and is funded even if the price can\'t be read', async (t) => {
  t.mock.method(horizon, 'transactions', () => ({ transaction: () => ({ call: async () => ({ fee_charged: '100' }) }) }));
  useClock(fakeClock());
  const run = async (getLedgerEntries, change = {}) => {
    const fake = { ...fakeServer(), getLedgerEntries, funded: [], ...change };
    fake.fundAddress ??= async (a) => { fake.funded.push(a); };
    useRpcServer(fake);
    const to = Keypair.random().publicKey();
    await fundEnough(to);
    return { to, fake };
  };
  useRpcServer({ ...fakeServer(), getLedgerEntries: settings('7075400000') });
  assert.equal((await storagePrice()).stroopsPerKb, 1_465_000);
  for (const getLedgerEntries of [settings('6900000000'), settings('7075400000'), async () => { throw new Error('no answer'); }]) {
    const { to, fake } = await run(getLedgerEntries);
    assert.deepEqual([fake.funded, fake.sent.length], [[to], 0], 'Friendbot once, nothing sent');
  }
  const { to, fake } = await run(settings('10630000000')); // about 70 million stroops per KB
  assert.equal(new Set(fake.funded).size, 3);
  assert.deepEqual(fake.sent.map((s) => [s.operations.length, s.operations[0].type, s.operations[0].destination]), Array(2).fill([1, 'accountMerge', to]));
  assert.deepEqual(new Set(fake.sent.map((s) => s.source)), new Set(fake.funded.filter((a) => a !== to)), 'each extra account closes into it');
  // One of the extra accounts can't be made: the test account still works, with less.
  let first = null;
  const short = await run(settings('10630000000'), { getAccount: async (a) => { if (a !== first) throw new Error('no such account'); return new Account(a, '1'); }, fundAddress: async (a) => { first ??= a; if (a !== first) throw new Error('busy'); } });
  assert.equal(short.fake.sent.length, 0);
});

test('docs/BENCHMARKS.md shows exactly the table its evidence gives, failed runs included', () => {
  const root = new URL('../..', import.meta.url).pathname;
  const doc = readFileSync(`${root}docs/BENCHMARKS.md`, 'utf8');
  const file = doc.match(/docs\/evidence\/benchmark-[\dT-]+\.json/)[0];
  const table = execFileSync('node', [`${root}scripts/benchmark.mjs`, '--table', `${root}${file}`], { encoding: 'utf8' }).trim();
  assert.ok(table.split('\n').length > 4 && doc.includes(table), `the table in docs/BENCHMARKS.md should be:\n${table}`);
  const { runs } = JSON.parse(readFileSync(`${root}${file}`, 'utf8'));
  const failed = runs.filter((r) => !r.ok);
  assert.ok(doc.includes(`**${runs.length - failed.length} of ${runs.length} moves worked.**`));
  for (const r of failed) assert.ok(doc.includes(r.reason), `the page should give the reason: ${r.reason}`);
});

test('after a transaction lands, an answer from before it is never used: for a read, the next sequence number, or sending', async () => {
  const LANDED = 5_000_000_000; // past any other test's ledgers
  const clock = fakeClock();
  useClock(clock);
  const fake = fakeServer();
  const poll = fake.pollTransaction;
  fake.pollTransaction = async () => ({ ...await poll(), ledger: LANDED });
  let from = [];
  const asked = [];
  fake.simulateTransaction = async () => {
    const latestLedger = from.length > 1 ? from.shift() : from[0];
    asked.push(latestLedger);
    return { ...ok(), latestLedger, result: { auth: [], retval: xdr.ScVal.scvU32(latestLedger < LANDED ? 7 : 6) } };
  };
  useRpcServer(fake);
  from = [LANDED - 1];
  assert.equal(await read(xlmToken(), 'decimals', []), 7, 'before anything is sent, any ledger will do');

  assert.equal((await sendAndWait(tx(Keypair.random()))).status, 'SUCCESS');
  asked.length = 0;
  from = [LANDED - 1, LANDED - 1, LANDED];
  assert.equal(await read(xlmToken(), 'decimals', []), 6, 'the new value, not the old one');
  assert.equal(asked.length, 3);

  from = [LANDED - 1];
  await assert.rejects(read(xlmToken(), 'decimals', []), /before the last transaction/);

  // The next transaction. This RPC still gives the account as it was before
  // the first one landed, as mainnet's did (2026-12-21).
  const signer = Keypair.random();
  assert.equal((await sendAndWait(tx(signer))).status, 'SUCCESS'); // used sequence number 101
  assert.equal((await fake.getAccount(signer.publicKey())).sequenceNumber(), '100');
  const next = async () => (await prepareClassic(signer.publicKey(), [Operation.bumpSequence({ bumpTo: '0' })])).tx;
  assert.equal((await next()).sequence, '102', 'one past the last included, not RPC\'s old answer');
  asked.length = 0;
  from = [LANDED - 1, LANDED];
  await prepareCall(signer.publicKey(), new Contract(xlmToken()).call('decimals'));
  assert.equal(asked.length, 2, 'a transaction is not sized on an old simulation either');

  // A server that is behind calls the right number wrong: the same transaction is offered again.
  const badSeq = (latestLedger) => ({ status: 'ERROR', latestLedger, errorResult: { result: { type: 'txBadSeq' } } });
  const accept = fake.sendTransaction;
  let refusals = [badSeq(LANDED - 1), badSeq(LANDED - 1)];
  fake.sent.length = 0;
  fake.sendTransaction = async (t) => { const r = await accept(t); return refusals.length ? { ...r, ...refusals.shift() } : r; };
  const t = await next();
  assert.equal((await sendAndWait(t)).status, 'SUCCESS');
  assert.deepEqual(fake.sent.map((s) => s === t), [true, true, true], 'the very same signed transaction, never a second one');
  refusals = [badSeq(LANDED)];
  fake.sent.length = 0;
  await assert.rejects(sendAndWait(await next()), (e) => e.detail.notApplied === true);
  assert.equal(fake.sent.length, 1, 'refused by a server that is up to date: not offered again');
});

test('Friendbot is asked again when it does not answer, and never funds twice', async () => {
  const clock = fakeClock();
  useClock(clock);
  const fake = fakeServer();
  const pk = Keypair.random().publicKey();
  const dropped = () => Object.assign(new Error('fetch failed'), { isAxiosError: true });
  let asked = 0, funded = false;
  fake.getAccount = async (k) => { if (!funded) throw new Error('Account not found: ' + k); return new Account(k, '0'); };
  useRpcServer(fake);

  fake.fundAddress = async () => { asked++; if (asked < 3) throw dropped(); funded = true; };
  await fund(pk);
  assert.equal(asked, 3, 'two dropped answers, then funded');
  assert.deepEqual(clock.slept, [2_000, 4_000]);

  asked = 0; funded = false;
  fake.fundAddress = async () => { asked++; funded = true; throw dropped(); }; // funded, but the answer was lost
  await fund(pk);
  assert.equal(asked, 1, 'the account exists, so it is not funded again');

  asked = 0; funded = false;
  fake.fundAddress = async () => { asked++; throw dropped(); };
  await assert.rejects(fund(pk), /fetch failed/);
  assert.equal(asked, 3, 'gives up after 3 tries and says why');
});

test('preparing a call for a wallet assembles it unsigned and sends nothing', async () => {
  const fake = fakeServer({ sims: [{ ...ok(), minResourceFee: '5000' }] });
  useRpcServer(fake);
  const pk = Keypair.random().publicKey();
  const { tx: out } = await prepareCall(pk, new Contract(xlmToken()).call('decimals'));
  assert.equal(out.source, pk);
  assert.equal(out.signatures.length, 0, 'unsigned');
  assert.equal(out.operations[0].type, 'invokeHostFunction', 'the contract call, assembled');
  assert.equal(fake.sent.length, 0, 'nothing sent');
});

test('a call that could cost more than the user was shown is refused unsigned; the same or less is not', async () => {
  const pk = Keypair.random().publicKey();
  const op = () => new Contract(xlmToken()).call('decimals');
  const sim = () => ({ ...ok(), minResourceFee: '5000' });
  const fake = fakeServer({ sims: [sim(), sim(), sim()] });
  useRpcServer(fake);
  const fee = BigInt((await prepareCall(pk, op())).tx.fee);
  await prepareCall(pk, op(), { maxFee: fee });
  await assert.rejects(prepareCall(pk, op(), { maxFee: fee - 1n }), (e) => e instanceof TxError && /^the fee could now reach .* XLM, more than the .* XLM you were shown$/.test(e.detail.problems[0]));
  assert.equal(fake.sent.length, 0);
});

test('contracts nobody has created are told apart from those that exist, in one read', async () => {
  const gone = new Asset('NEWT', Keypair.random().publicKey()).contractId(Networks.TESTNET);
  let reads = 0;
  useRpcServer({ getLedgerEntries: async (...keys) => { reads++; return { entries: keys.slice(0, 1).map((k) => ({ val: { contractData: { contract: k.contractData.contract } } })) }; } });
  assert.deepEqual(await contractsMissing([xlmToken(), gone]), [gone]);
  assert.deepEqual(await contractsMissing([]), []);
  assert.equal(reads, 1);
});

test('preparing a call refuses a failed simulation, a needed restore and a failed check, and sends nothing', async () => {
  const pk = Keypair.random().publicKey();
  const op = () => new Contract(xlmToken()).call('decimals');
  const fake = fakeServer({ sims: [needsRestore(), { error: 'HostError: boom', events: [], _parsed: true, latestLedger: 1 }, ok(), ok()] });
  useRpcServer(fake);
  await assert.rejects(prepareCall(pk, op()), (e) => e instanceof TxError && e.detail.restoreNeeded === true);
  await assert.rejects(prepareCall(pk, op()), /simulation failed: HostError: boom/);
  await assert.rejects(prepareCall(pk, op(), { checkSimulation: () => ['unexpected authorization: approve on CABC'] }),
    (e) => e instanceof TxError && e.detail.problems[0].includes('approve'));
  const { tx: out } = await prepareCall(pk, op(), { checkSimulation: () => [] });
  assert.equal(out.signatures.length, 0);
  assert.equal(fake.sent.length, 0, 'no restore and no call was sent');
  fake.getTransaction = async () => ({ status: 'SUCCESS' });
  assert.equal(await lookUpTransaction('ab'.repeat(32)), 'SUCCESS');
});

/** One call inside an authorization, with anything approved along with it in `subs`. */
const authCall = (contract, fn, args, subs = []) => new xdr.SorobanAuthorizedInvocation({
  function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({
    contractAddress: new Address(contract).toScAddress(), functionName: fn, args,
  })),
  subInvocations: subs,
});
const authTransfer = (token, from, to, amount, subs) => authCall(token, 'transfer',
  [new Address(from).toScVal(), new Address(to).toScVal(), nativeToScVal(amount, { type: 'i128' })], subs);

/**
 * An authorization entry, as a simulation returns it, asking `who` to
 * approve `call`: address credentials (V2 as Protocol 30 testnet gives
 * them, or the older kind), or the source account's.
 */
const authAsk = (who, call, { v2 = true } = {}) => new xdr.SorobanAuthorizationEntry({
  credentials: who === 'source'
    ? xdr.SorobanCredentials.sorobanCredentialsSourceAccount()
    : xdr.SorobanCredentials[v2 ? 'sorobanCredentialsAddressV2' : 'sorobanCredentialsAddress'](new xdr.SorobanAddressCredentials({
      address: new Address(who).toScAddress(), nonce: xdr.Int64.fromString('7'), signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid(),
    })),
  rootInvocation: call,
});

test('preparing a safe call signs only the safe\'s approval with its ML-DSA-87 key, leaves the fee account to sign, and sends nothing', async () => {
  const safe = StrKey.encodeContract(new Uint8Array(32).fill(9));
  const pk = Keypair.random().publicKey();
  const key = newKey(new Uint8Array(32).fill(3));
  const send = () => authTransfer(xlmToken(), safe, pk, 10n);
  const fake = fakeServer({ sims: [
    { ...ok(), result: { auth: [authAsk(safe, send(), { v2: false })], retval: xdr.ScVal.scvVoid() } }, ok(),
    { ...ok(), result: { auth: [authAsk(safe, send())], retval: xdr.ScVal.scvVoid() } }, { ...ok(), minResourceFee: '90000' },
  ] });
  useRpcServer(fake);
  const op = safeTransferOp({ safe, token: xlmToken(), to: pk, amount: 10n });
  await prepareSafeCall(pk, safe, op, key); // the older kind of address credentials is accepted too
  fake.simulated.length = 0;
  const { tx: out } = await prepareSafeCall(pk, safe, op, key);
  assert.equal(out.source, pk);
  assert.equal(out.signatures.length, 0, 'the fee account has not signed');
  assert.equal(fake.sent.length, 0, 'nothing sent');
  assert.equal(fake.simulated.length, 2, 'simulated again with the safe\'s signature in place, for the fee');
  const auth = out.operations[0].auth;
  assert.equal(auth.length, 1);
  const get = (o, k) => (typeof o[k] === 'function' ? o[k]() : o[k]);
  const cred = get(get(auth[0], 'credentials'), 'addressV2');
  const sig = scValToNative(get(cred, 'signature'));
  assert.deepEqual(Uint8Array.from(sig.public_key), key.publicKey, 'signed with the key given');
  assert.equal(sig.signature.length, 4627, 'an ML-DSA-87 signature');
  assert.equal(Number(get(cred, 'signatureExpirationLedger')), 1100);
});

test('preparing a safe call refuses approval asked of anyone but the safe, and a needed restore, before any signing', async () => {
  const safe = StrKey.encodeContract(new Uint8Array(32).fill(9));
  const pk = Keypair.random().publicKey();
  const other = Keypair.random().publicKey();
  const key = newKey(new Uint8Array(32).fill(3));
  const withAuth = (...who) => ({ ...ok(), result: { auth: who.map((w) => authAsk(w, authTransfer(xlmToken(), safe, pk, 10n))), retval: xdr.ScVal.scvVoid() } });
  const fake = fakeServer({ sims: [withAuth(safe, other), withAuth(safe, 'source'), withAuth(), needsRestore()] });
  useRpcServer(fake);
  const op = () => safeTransferOp({ safe, token: xlmToken(), to: pk, amount: 10n });
  await assert.rejects(prepareSafeCall(pk, safe, op(), key), (e) => e instanceof TxError && e.message.includes(other));
  await assert.rejects(prepareSafeCall(pk, safe, op(), key), /approval from the fee account itself/);
  await assert.rejects(prepareSafeCall(pk, safe, op(), key), /asks nothing of the safe/);
  await assert.rejects(prepareSafeCall(pk, safe, op(), key), (e) => e.detail.restoreNeeded === true);
  assert.equal(fake.simulated.length, 4, 'never simulated with a signature');
  assert.equal(fake.sent.length, 0);
});

test('the safe signs exactly the call asked for: a token that wants anything more, or anything else, is refused before any signing', async () => {
  const safe = StrKey.encodeContract(new Uint8Array(32).fill(9));
  const token = StrKey.encodeContract(new Uint8Array(32).fill(66)); // a Soroban token, whose own code decides what it asks for
  const feePayer = Keypair.random();
  const pk = feePayer.publicKey();
  const to = Keypair.random().publicKey();
  const thief = Keypair.random().publicKey();
  const key = newKey(new Uint8Array(32).fill(3));
  const takeXlm = () => authTransfer(xlmToken(), safe, thief, 99_990_000_000n);
  const u32 = (n) => nativeToScVal(n, { type: 'u32' });

  const send = safeTransferOp({ safe, token, to, amount: 1n });
  const stop = cancelRecoveryOp({ safe });
  const cases = [
    ['the safe\'s XLM as well', send, [authTransfer(token, safe, to, 1n, [takeXlm()])], /more than you asked for: transfer on C/],
    ['a spender of its XLM', send, [authTransfer(token, safe, to, 1n, [authCall(xlmToken(), 'approve', [new Address(safe).toScVal(), new Address(thief).toScVal(), nativeToScVal(1n, { type: 'i128' }), u32(9)])])], /more than you asked for: approve on C/],
    ['a new main key', send, [authTransfer(token, safe, to, 1n, [authCall(safe, 'rotate', [])])], /more than you asked for: rotate on C/],
    ['its XLM, one level down', send, [authTransfer(token, safe, to, 1n, [authCall(token, 'transfer', [], [takeXlm()])])], /more than you asked for: transfer on C.*, transfer on C/],
    ['its XLM, as a second approval', send, [authTransfer(token, safe, to, 1n), takeXlm()], /2 calls/],
    ['its XLM instead', send, [takeXlm()], /not the call you asked for/],
    ['another amount', send, [authTransfer(token, safe, to, 2n)], /not the call you asked for/],
    ['another receiver', send, [authTransfer(token, safe, thief, 1n)], /not the call you asked for/],
    ['another key change', stop, [authCall(safe, 'rotate', [])], /not the call you asked for/],
    ['XLM with a key change', stop, [authCall(safe, 'cancel_recovery', [], [takeXlm()])], /more than you asked for: transfer on C/],
  ];
  for (const [what, op, calls, why] of cases) {
    const sim = () => ({ ...ok(), result: { auth: calls.map((c) => authAsk(safe, c)), retval: xdr.ScVal.scvVoid() } });
    // The web app's path (prepareSafeCall) and the scripts' path (callAsSafe) refuse alike.
    const fake = fakeServer({ sims: [sim(), sim()] });
    useRpcServer(fake);
    for (const go of [() => prepareSafeCall(pk, safe, op, key), () => callAsSafe({ safe, op, key, feePayer })]) {
      await assert.rejects(go(), (e) => e instanceof TxError && /^refused to sign/.test(e.message) && why.test(e.message) && e.detail.problems.length > 0, what);
    }
    assert.equal(fake.simulated.length, 2, `${what}: never simulated with a signature`);
    assert.equal(fake.sent.length, 0, `${what}: nothing sent`);
  }

  // The same calls with nothing added are signed: a send of that token, and a key change.
  for (const [op, call] of [[send, authTransfer(token, safe, to, 1n)], [stop, authCall(safe, 'cancel_recovery', [])]]) {
    const fake = fakeServer({ sims: [{ ...ok(), result: { auth: [authAsk(safe, call)], retval: xdr.ScVal.scvVoid() } }, ok()] });
    useRpcServer(fake);
    assert.equal((await prepareSafeCall(pk, safe, op, key)).tx.operations[0].auth.length, 1);
    assert.equal(fake.simulated.length, 2);
  }
});

test('lifetime left: live entries count down, archived or missing ones are null', async () => {
  const keys = [codeKey('aa'.repeat(32)), codeKey('bb'.repeat(32)), instanceKey(xlmToken())];
  useRpcServer(fakeServer({
    latest: 1000,
    entries: [{ key: keys[0], liveUntilLedgerSeq: 1500 }, { key: keys[2], liveUntilLedgerSeq: 900 }],
  }));
  assert.deepEqual(await ledgersLeft(keys), [500, null, null]);
});
