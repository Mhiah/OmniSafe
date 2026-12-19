// Screen 6's numbers and address checks, and the close transaction itself.
// Offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Asset, Keypair, Operation, StrKey } from '@stellar/stellar-sdk';
import { closeOps } from '../../scripts/lib/omnisafe.mjs';
import { baseAccount, closeView, destinationCheck } from '../src/close.js';

const OLD = Keypair.random().publicKey();
const OTHER = Keypair.random().publicKey();
const issuer = Keypair.random().publicKey();
const usdc = { kind: 'classic', code: 'USDC', asset: new Asset('USDC', issuer), contract: StrKey.encodeContract(new Uint8Array(32).fill(1)), decimals: 7, balance: 0n };
const demo = { kind: 'soroban', code: 'DEMO', contract: StrKey.encodeContract(new Uint8Array(32).fill(2)), decimals: 7, balance: 0n };
const after = { exists: true, xlm: 10981141n, minBalance: 15000000n, tokens: [usdc, demo], blockers: [] };
const muxedOf = (g, id) => StrKey.encodeMed25519PublicKey(new Uint8Array([...StrKey.decodeEd25519PublicKey(g), 0, 0, 0, 0, 0, 0, 0, id]));

test('the close sends all the XLM less the fee, and removes each trustline', () => {
  const v = closeView(after);
  assert.equal(v.fee, 200n, 'one changeTrust and the merge, 100 stroops each');
  assert.equal(v.amount, 10981141n - 200n);
  assert.deepEqual(v.trustlines, ['USDC'], 'Soroban tokens have no trustline');
  assert.deepEqual(v.blockers, []);
  assert.equal(v.canClose, true);
  assert.equal(closeView({ ...after, tokens: [demo] }).fee, 100n, 'no trustlines: the merge alone');
});

test('anything that arrived since the move, or an account blocker, stops the close', () => {
  const v = closeView({ ...after, tokens: [{ ...usdc, balance: 5n }, { ...demo, balance: 10000000n }] });
  assert.equal(v.canClose, false);
  assert.equal(v.blockers.length, 2);
  assert.match(v.blockers[0], /^0\.0000005 USDC has arrived/);
  assert.match(v.blockers[1], /^1\.0000000 DEMO .*leave it behind/);
  const offers = closeView({ ...after, blockers: ['1 open trade offer(s): they lock funds, cancel them first'] });
  assert.equal(offers.canClose, false);
  assert.match(offers.blockers[0], /open trade offer/);
  assert.equal(closeView({ ...after, xlm: 200n }).canClose, false, 'nothing left to pay the fee');
});

test('an account that is gone can\'t be closed again', () => {
  const v = closeView({ exists: false, xlm: 0n, tokens: [], blockers: [] });
  assert.equal(v.canClose, false);
  assert.match(v.blockers[0], /already closed/);
});

test('the last XLM goes only to an account that exists, and never back to the old one', async () => {
  const asked = [];
  const exists = async (g) => { asked.push(g); return g === OTHER; };
  const noMemo = async () => false;
  assert.equal(await destinationCheck(OTHER, OLD, exists, noMemo), null);
  assert.equal(await destinationCheck(` ${OTHER} `, OLD, exists, noMemo), null, 'spaces around a pasted address are fine');
  assert.equal(await destinationCheck(muxedOf(OTHER, 9), OLD, exists), null);
  assert.equal(asked.at(-1), OTHER, 'an M address is checked by the account behind it');
  assert.match(await destinationCheck(Keypair.random().publicKey(), OLD, exists), /does not exist on testnet/);
  assert.match(await destinationCheck(OLD, OLD, exists), /old account itself/);
  assert.match(await destinationCheck(muxedOf(OLD, 3), OLD, exists), /old account itself/);
  assert.match(await destinationCheck(StrKey.encodeContract(new Uint8Array(32)), OLD, exists), /contract/);
  assert.match(await destinationCheck('', OLD, exists), /not a Stellar address/);
  const before = asked.length;
  await destinationCheck(OLD, OLD, exists);
  assert.equal(asked.length, before, 'a refused address is not looked up');
  assert.match(await destinationCheck(OTHER, OLD, async () => { throw new Error('offline'); }), /did not answer/);
  assert.equal(baseAccount(muxedOf(OTHER, 1)), OTHER);
});

test('an address that asks for a memo is refused, unless it is an M address, which needs none', async () => {
  const exists = async () => true;
  const asked = [];
  const needsMemo = async (g) => { asked.push(g); return g === OTHER; };
  assert.match(await destinationCheck(OTHER, OLD, exists, needsMemo), /asks for a memo.*could be lost/);
  assert.equal(await destinationCheck(Keypair.random().publicKey(), OLD, exists, needsMemo), null);
  const before = asked.length;
  assert.equal(await destinationCheck(muxedOf(OTHER, 9), OLD, exists, needsMemo), null);
  assert.equal(asked.length, before, 'an M address is not asked about');
  assert.match(await destinationCheck(OTHER, OLD, exists, async () => { throw new Error('offline'); }), /did not answer/, 'no answer is not a yes');
  assert.match(await destinationCheck(OTHER, OLD, async () => false, needsMemo), /does not exist on testnet/);
});

test('the close transaction: each trustline to zero, then the merge, to a G or M address', () => {
  for (const dest of [OTHER, muxedOf(OTHER, 42)]) {
    const ops = closeOps(after, dest).map((o) => Operation.fromXDRObject(o));
    assert.equal(ops.length, 2);
    assert.equal(ops[0].type, 'changeTrust');
    assert.equal(ops[0].line.code, 'USDC');
    assert.equal(ops[0].limit, '0.0000000');
    assert.equal(ops[1].type, 'accountMerge');
    assert.equal(ops[1].destination, dest, 'an exchange\'s M address is kept whole');
  }
});
