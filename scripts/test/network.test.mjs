// Offline tests of the client's network handling, against a fake RPC server
// (no network). Run: npm test
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Account, Address, Contract, Keypair, Networks, Operation, SorobanDataBuilder, StrKey, TransactionBuilder, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk';
import {
  NULL_ACCOUNT, TIME_LIMIT, TxError, codeKey, horizon, instanceKey, ledgersLeft, lookUpTransaction, memoRequired, newKey, prepareCall, prepareClassic, prepareSafeCall, read, rpcServer, safeTransferOp,
  sendAndWait, simulateReady, sourceAccount, tokenBalance, useClock, useRpcServer, walletSigner, xlmToken,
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

test('a read whose connection drops is asked again; an answer from the network is not', async () => {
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

/**
 * An authorization entry, as a simulation returns it, asking `who` to
 * approve a transfer: address credentials (V2 as Protocol 30 testnet gives
 * them, or the older kind), or the source account's.
 */
const authAsk = (who, { v2 = true } = {}) => new xdr.SorobanAuthorizationEntry({
  credentials: who === 'source'
    ? xdr.SorobanCredentials.sorobanCredentialsSourceAccount()
    : xdr.SorobanCredentials[v2 ? 'sorobanCredentialsAddressV2' : 'sorobanCredentialsAddress'](new xdr.SorobanAddressCredentials({
      address: new Address(who).toScAddress(), nonce: xdr.Int64.fromString('7'), signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid(),
    })),
  rootInvocation: new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({
      contractAddress: new Address(xlmToken()).toScAddress(), functionName: 'transfer', args: [],
    })),
    subInvocations: [],
  }),
});

test('preparing a safe call signs only the safe\'s approval with its ML-DSA-87 key, leaves the fee account to sign, and sends nothing', async () => {
  const safe = StrKey.encodeContract(new Uint8Array(32).fill(9));
  const pk = Keypair.random().publicKey();
  const key = newKey(new Uint8Array(32).fill(3));
  const fake = fakeServer({ sims: [
    { ...ok(), result: { auth: [authAsk(safe, { v2: false })], retval: xdr.ScVal.scvVoid() } }, ok(),
    { ...ok(), result: { auth: [authAsk(safe)], retval: xdr.ScVal.scvVoid() } }, { ...ok(), minResourceFee: '90000' },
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
  const withAuth = (...who) => ({ ...ok(), result: { auth: who.map(authAsk), retval: xdr.ScVal.scvVoid() } });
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

test('lifetime left: live entries count down, archived or missing ones are null', async () => {
  const keys = [codeKey('aa'.repeat(32)), codeKey('bb'.repeat(32)), instanceKey(xlmToken())];
  useRpcServer(fakeServer({
    latest: 1000,
    entries: [{ key: keys[0], liveUntilLedgerSeq: 1500 }, { key: keys[2], liveUntilLedgerSeq: 900 }],
  }));
  assert.deepEqual(await ledgersLeft(keys), [500, null, null]);
});
