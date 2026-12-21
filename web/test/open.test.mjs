// Opening a safe made earlier (web/src/open.js), against a stand-in network.
// Offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Address, Keypair, StrKey, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { xlmToken } from '../../scripts/lib/omnisafe.mjs';
import { OpenError, findSafe, movedByOwner, movedIntoSafe, openTarget } from '../src/open.js';
import { blockedBy, initialState, next } from '../src/flow.js';

const contract = (n) => StrKey.encodeContract(new Uint8Array(32).fill(n));
const [SAFE, MOVER, USDC, DEMO, OTHER] = [4, 5, 6, 7, 8].map(contract);
const OWNER = Keypair.random().publicKey();
const HASH = 'ab'.repeat(32);

const b64 = (v) => ({ value: v.toXDR('base64') });
const addr = (a) => new Address(a).toScVal();
/** Horizon's record of a migrate call. */
const moveOp = ({ mover = MOVER, fn = 'migrate', owner = OWNER, tokens = [USDC, DEMO], ...over } = {}) => ({
  type: 'invoke_host_function', transaction_successful: true, source_account: owner,
  parameters: [addr(mover), xdr.ScVal.scvSymbol(fn), addr(owner), ...[1, 2, 3, 4].map((n) => nativeToScVal(new Uint8Array(4).fill(n))),
    nativeToScVal(604800n, { type: 'u64' }), xdr.ScVal.scvVec(tokens.map(addr)), nativeToScVal(5n, { type: 'i128' })].map(b64),
  ...over,
});

/** A testnet with one safe, made by OWNER; `calls` records what was read. */
function net(over = {}) {
  const calls = [];
  const log = (name, fn) => async (...a) => { calls.push(name); return fn(...a); };
  return {
    calls,
    mover: MOVER,
    safeWasmHash: HASH,
    safeAddressFor: log('safeAddressFor', (o) => (o === OWNER ? SAFE : OTHER)),
    wasmHashOf: log('wasmHashOf', (c) => ({ [SAFE]: HASH, [MOVER]: 'cd'.repeat(32), [xlmToken()]: '' }[c] ?? null)),
    operations: log('operations', () => [{ type: 'account_merge' }, moveOp()]),
    migratedEvents: log('migratedEvents', () => [{ topic: ['migrated', OWNER, SAFE], value: { moved: [{ token: USDC, amount: 1n }, { token: xlmToken(), amount: 9n }] } }]),
    accountExists: log('accountExists', () => false),
    ...over,
  };
}

test('an address is read as a safe or an old account; anything else is refused, a secret key with a warning', () => {
  assert.deepEqual(openTarget(`  ${SAFE} `), { kind: 'safe', address: SAFE });
  assert.deepEqual(openTarget(OWNER), { kind: 'account', address: OWNER });
  assert.match(openTarget(Keypair.random().secret()).problem, /secret key/);
  for (const bad of ['', null, 'hello', SAFE.slice(0, 55), `${OWNER.slice(0, 55)}A`.replace(/.A$/, '1A')]) assert.match(openTarget(bad).problem, /not a Stellar address/);
});

test('the old account\'s address finds its safe and every token the move named, Soroban-only ones included', async () => {
  assert.deepEqual(await findSafe(OWNER, net()), { safe: SAFE, owner: OWNER, tokens: [USDC, DEMO], oldOpen: false });
});

test('the safe\'s own address finds who made it and what moved in, without XLM twice', async () => {
  assert.deepEqual(await findSafe(SAFE, net()), { safe: SAFE, owner: OWNER, tokens: [USDC], oldOpen: false });
});

test('an old account that is still open is said to be', async () => {
  assert.equal((await findSafe(OWNER, net({ accountExists: async () => true }))).oldOpen, true);
});

test('only a contract running exactly the released safe code is opened, and nothing else is asked about it', async () => {
  const refuse = async (input, why) => {
    const n = net();
    await assert.rejects(findSafe(input, n), (e) => e instanceof OpenError && why.test(e.message));
    assert.ok(!n.calls.some((c) => ['operations', 'migratedEvents', 'accountExists'].includes(c)));
  };
  await refuse(MOVER, /not a safe made with this version/);
  await refuse(xlmToken(), /not a safe made with this version/);
  await refuse(OTHER, /no contract at that address/);
  await refuse(Keypair.random().publicKey(), /no safe was made from that account/);
});

test('when testnet no longer says what moved in, the safe still opens and says so', async () => {
  const down = async () => { throw new Error('gone'); };
  assert.deepEqual(await findSafe(SAFE, net({ migratedEvents: async () => [] })), { safe: SAFE, owner: null, tokens: null, oldOpen: null });
  assert.deepEqual(await findSafe(SAFE, net({ migratedEvents: down })), { safe: SAFE, owner: null, tokens: null, oldOpen: null });
  assert.deepEqual(await findSafe(OWNER, net({ operations: down, accountExists: down })), { safe: SAFE, owner: OWNER, tokens: null, oldOpen: null });
});

test('a network failure while checking the safe\'s code opens nothing', async () => {
  await assert.rejects(findSafe(SAFE, net({ wasmHashOf: async () => { throw new Error('offline'); } })), (e) => !(e instanceof OpenError));
});

test('only this account\'s own successful move through this mover counts', () => {
  const at = { mover: MOVER, owner: OWNER };
  assert.deepEqual(movedByOwner([moveOp({ tokens: [USDC, USDC, xlmToken()] })], at), [USDC]);
  assert.deepEqual(movedByOwner([moveOp({ tokens: [] })], at), [], 'a move of XLM alone is known, not unknown');
  for (const other of [
    moveOp({ mover: OTHER }), moveOp({ fn: 'something' }), moveOp({ transaction_successful: false }), moveOp({ source_account: Keypair.random().publicKey() }),
    moveOp({ owner: Keypair.random().publicKey(), source_account: OWNER }), moveOp({ parameters: [{ value: 'not xdr' }] }), moveOp({ parameters: undefined }),
  ]) assert.equal(movedByOwner([other], at), null);
  assert.equal(movedIntoSafe([{ topic: ['migrated', OWNER, OTHER], value: { moved: [] } }], SAFE), null);
});

test('an opened safe goes straight to its screen, and no step of a move can run beside it', () => {
  const s = next(initialState(), { type: 'opened', safe: SAFE });
  assert.equal(s.step, 'safe');
  assert.equal(blockedBy(s, 'safe'), null);
  for (const step of ['connect', 'assets', 'keys', 'review', 'sign', 'close', 'verify']) assert.match(blockedBy(s, step), /back to the start/);
  assert.throws(() => next(s, { type: 'connected', address: OWNER }), /back to the start/);
  assert.throws(() => next(s, { type: 'moveSent', hash: HASH }), /back to the start/);
  assert.throws(() => next(s, { type: 'opened', safe: SAFE }), /back to the start/);
  assert.throws(() => next(initialState(), { type: 'opened', safe: OWNER }), /not a C/);
  const connected = next(next(initialState(), { type: 'connected', address: OWNER }), { type: 'open', step: 'assets' });
  assert.throws(() => next(connected, { type: 'opened', safe: SAFE }), /back to the start/);
  assert.deepEqual(next(s, { type: 'reset' }), initialState());
});
