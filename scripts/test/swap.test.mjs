// Offline tests of a swap from a safe, against a fake RPC server (no network).
// The exchange's contract makes one transfer inside the swap, so the safe's one
// signature covers two calls. These check that it covers exactly those two.
// Run: npm test
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Account, Address, Contract, Keypair, SorobanDataBuilder, StrKey, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk';
import { TxError, callAsSafe, newKey, rpcServer, safeTransferOp, useRpcServer, xlmToken } from '../lib/omnisafe.mjs';
import { leastOut, swapFromSafe, swapOp } from '../lib/swap.mjs';

const real = rpcServer;
after(() => useRpcServer(real));

const contract = (n) => StrKey.encodeContract(new Uint8Array(32).fill(n));
const [safe, router, pool, usdc, other] = [9, 20, 21, 22, 23].map(contract);
const thief = Keypair.random().publicKey();
const feePayer = Keypair.random();
const key = newKey(new Uint8Array(32).fill(3));
const i128 = (n) => nativeToScVal(n, { type: 'i128' });
const addr = (a) => new Address(a).toScVal();

const call = (c, fn, args, subs = []) => new xdr.SorobanAuthorizedInvocation({
  function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({
    contractAddress: new Address(c).toScAddress(), functionName: fn, args,
  })),
  subInvocations: subs,
});
const transfer = (token, from, to, amount, subs) => call(token, 'transfer', [addr(from), addr(to), i128(amount)], subs);
const ask = (who, invocation) => new xdr.SorobanAuthorizationEntry({
  credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(new xdr.SorobanAddressCredentials({
    address: new Address(who).toScAddress(), nonce: xdr.Int64.fromString('7'), signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid(),
  })),
  rootInvocation: invocation,
});
const answer = (auth = [], retval = xdr.ScVal.scvVoid()) => ({
  _parsed: true, latestLedger: 1, events: [], cost: {}, minResourceFee: '10', transactionData: new SorobanDataBuilder(), result: { auth, retval },
});
/** A stand-in RPC server: `sims` are its answers in order. Sending is refused, so nothing can pass by accident. */
function fake(sims) {
  const seen = [];
  useRpcServer({
    getAccount: async (pk) => new Account(pk, '100'),
    simulateTransaction: async (t) => { seen.push(t); return sims.shift(); },
    getLatestLedger: async () => ({ sequence: 1000 }),
    sendTransaction: async () => { throw new Error('reached sending'); },
  });
  return seen;
}

const SELL = 100_000_000n; // 10 XLM
const LEAST = 36_000_000n;
const DEADLINE = 1_800_000_000n;
const swap = { router, sell: xlmToken(), buy: usdc, amount: SELL, least: LEAST, safe, deadline: DEADLINE };
const swapArgs = ({ amount = SELL, least = LEAST, path = [xlmToken(), usdc], to = safe, deadline = DEADLINE } = {}) => [
  i128(amount), i128(least), nativeToScVal(path.map((p) => new Address(p))), addr(to), nativeToScVal(deadline, { type: 'u64' })];
const swapCall = (args, subs) => call(router, 'swap_exact_tokens_for_tokens', swapArgs(args), subs);
const pay = (over = {}) => transfer(over.token ?? xlmToken(), over.from ?? safe, over.to ?? pool, over.amount ?? SELL, over.subs);
const go = () => swapFromSafe({ ...swap, pool, key, feePayer });

test('a swap is signed when the safe is asked for the swap and its one payment to the pool, and nothing else', async () => {
  const seen = fake([answer([ask(safe, swapCall({}, [pay()]))]), answer()]);
  await assert.rejects(go(), /reached sending/); // it got past the check and was signed; this fake server refuses to send
  assert.equal(seen.length, 2, 'simulated again with the safe\'s signature in place');
  const auth = seen[1].operations[0].auth;
  assert.equal(auth.length, 1);
  const sig = scValToNative(auth[0].credentials.addressV2.signature);
  assert.deepEqual(Uint8Array.from(sig.public_key), key.publicKey);
  assert.equal(sig.signature.length, 4627, 'an ML-DSA-87 signature');
});

test('a swap that asks the safe for anything more, or anything else, is refused before any signing', async () => {
  const takeXlm = () => transfer(xlmToken(), safe, thief, 99_990_000_000n);
  const approve = () => call(xlmToken(), 'approve', [addr(safe), addr(thief), i128(1n), nativeToScVal(9, { type: 'u32' })]);
  const cases = [
    ['a larger payment', [swapCall({}, [pay({ amount: SELL + 1n })])], /more than you asked for: transfer on C/],
    ['a smaller payment', [swapCall({}, [pay({ amount: SELL - 1n })])], /more than you asked for: transfer on C/],
    ['a payment to someone else', [swapCall({}, [pay({ to: thief })])], /more than you asked for: transfer on C/],
    ['a payment in another token', [swapCall({}, [pay({ token: other })])], /more than you asked for: transfer on C/],
    ['the payment twice', [swapCall({}, [pay(), pay()])], /more than you asked for: transfer on C/],
    ['a second transfer', [swapCall({}, [pay(), takeXlm()])], /more than you asked for: transfer on C/],
    ['a second transfer hidden under the payment', [swapCall({}, [pay({ subs: [takeXlm()] })])], /more than you asked for: transfer on C.*, transfer on C/],
    ['a spender', [swapCall({}, [pay(), approve()])], /more than you asked for: approve on C/],
    ['a new main key', [swapCall({}, [pay(), call(safe, 'rotate', [])])], /more than you asked for: rotate on C/],
    ['the payment as a second approval', [swapCall(), pay()], /2 calls/],
    ['only the payment', [pay()], /not the call you asked for/],
    ['no payment at all', [swapCall()], /doesn't ask for the transfer on C.* it should/],
    ['a lower least amount', [swapCall({ least: 0n }, [pay()])], /not the call you asked for/],
    ['another token bought', [swapCall({ path: [xlmToken(), other] }, [pay()])], /not the call you asked for/],
    ['a longer route', [swapCall({ path: [xlmToken(), other, usdc] }, [pay()])], /not the call you asked for/],
    ['another receiver', [swapCall({ to: thief }, [pay()])], /not the call you asked for/],
    ['a later deadline', [swapCall({ deadline: DEADLINE + 1n }, [pay()])], /not the call you asked for/],
  ];
  for (const [what, calls, why] of cases) {
    const seen = fake([answer(calls.map((c) => ask(safe, c)))]);
    await assert.rejects(go(), (e) => e instanceof TxError && /^refused to sign/.test(e.message) && why.test(e.message), what);
    assert.equal(seen.length, 1, `${what}: never simulated with a signature`);
  }
  // Approval asked of anyone else, such as the fee account.
  fake([answer([ask(safe, swapCall({}, [pay()])), ask(feePayer.publicKey(), takeXlm())])]);
  await assert.rejects(go(), /asks for approval from G.*, not only the safe/);
});

test('without being told of the payment, the safe still refuses a swap, and a plain send may not carry one', async () => {
  fake([answer([ask(safe, swapCall({}, [pay()]))])]);
  await assert.rejects(callAsSafe({ safe, op: swapOp(swap), key, feePayer }), /more than you asked for: transfer on C/);
  fake([answer([ask(safe, transfer(usdc, safe, thief, 1n, [pay()]))])]);
  await assert.rejects(callAsSafe({ safe, op: safeTransferOp({ safe, token: usdc, to: thief, amount: 1n }), key, feePayer }), /more than you asked for: transfer on C/);
});

test('a swap that makes no sense is refused before testnet is asked anything', async () => {
  const seen = fake([]);
  for (const [bad, why] of [
    [{ amount: 0n }, /amount to swap/], [{ amount: -1n }, /amount to swap/], [{ least: 0n }, /least/], [{ buy: xlmToken() }, /itself/],
  ]) await assert.rejects(swapFromSafe({ ...swap, ...bad, pool, key, feePayer }), why);
  assert.equal(seen.length, 0);
});

test('the least accepted is the quote less the allowed slip, rounded up so it is never below it', () => {
  assert.equal(leastOut(10_000n, 100), 9_900n);
  assert.equal(leastOut(3_709_528n, 100), 3_672_433n); // 3,672,432.72
  assert.equal(leastOut(1n, 100), 1n);
  assert.equal(leastOut(500n, 0), 500n);
  for (const bad of [-1, 10_000, 1.5]) assert.throws(() => leastOut(500n, bad), /slip/);
  assert.throws(() => leastOut(0n, 100), /quote/);
});
