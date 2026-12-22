// An interrupted move: the account moved, the page was left before the close
// (web/src/resume.js and what the screens show). The move is a real one, as
// Horizon records it (fixtures/move-record.json, testnet, 2026-12-21).
// Offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Asset, Keypair, Networks, StrKey } from '@stellar/stellar-sdk';
import { moveFromRecord } from '../../scripts/lib/omnisafe.mjs';
import { blockedBy, initialState, next } from '../src/flow.js';
import { holdingsView, noContractBlockers } from '../src/holdings.js';
import { ResumeError, pastMove, safeAfterMove } from '../src/resume.js';
import { createContracts } from '../src/test-tokens.js';
import { verifyView } from '../src/verify.js';

const REC = JSON.parse(readFileSync(new URL('./fixtures/move-record.json', import.meta.url)));
const { mover: MOVER, safe: SAFE, owner: OWNER } = REC.at;
const ISSUER = 'GAWCTIXDVYFKJ5JC3QZ7TIJGDK47JN6YO3XZLN27WPCE3C6XXWTNHODQ';
const contractOf = (code) => new Asset(code, ISSUER).contractId(Networks.TESTNET);
const [TUSD, TEUR] = ['TUSD', 'TEUR'].map(contractOf);

test('what a past move was signed for is read back exactly from its own transaction', () => {
  const m = moveFromRecord(REC.transaction, REC.at);
  assert.equal(m.hash, '4a03b209b0e2cae0a30b2a99ec61b30e1930fe3185f39f927814272bd55653f5');
  assert.equal(m.xlmBefore, 99_999_999_600n);
  assert.equal(m.xlmAmount, 99_966_071_187n);
  assert.deepEqual([m.amounts.size, m.amounts.get(TUSD), m.amounts.get(TEUR)], [3, 2_500_000_000n, 900_000_000n]);
  assert.ok([...m.amounts.values()].includes(12_345_678_901n), 'the token no account listing shows');
  assert.deepEqual(m.problems, []);
});

test('a record that is not this account\'s completed move is refused, and one into another safe is reported', () => {
  const other = Keypair.random().publicKey();
  assert.throws(() => moveFromRecord({ ...REC.transaction, successful: false }, REC.at), /not a completed move/);
  assert.throws(() => moveFromRecord(REC.transaction, { ...REC.at, owner: other }), /not a completed move/);
  assert.throws(() => moveFromRecord(REC.transaction, { ...REC.at, mover: SAFE }), /not a completed move/);
  const elsewhere = moveFromRecord(REC.transaction, { ...REC.at, safe: MOVER });
  assert.ok(elsewhere.problems.length >= 4 && elsewhere.problems.every((p) => /not the safe/.test(p)));
});

const net = (over = {}) => ({
  mover: MOVER,
  operations: async () => [{ type: 'account_merge' }, REC.operation],
  transaction: async (hash) => { assert.equal(hash, REC.transaction.hash); return REC.transaction; },
  tokenInfo: async (c, holder) => { assert.equal(holder, SAFE, 'read against the safe: the old account may have dropped its trustline'); return { code: { [TUSD]: 'TUSD', [TEUR]: 'TEUR' }[c] ?? 'DSOR', decimals: 7 }; },
  wasmHashOf: async (c) => ([TUSD, TEUR].includes(c) ? '' : 'ab'.repeat(32)),
  ...over,
});

test('the past move gives the close and the check all they need, with nothing stored', async () => {
  const p = await pastMove(OWNER, SAFE, net());
  assert.equal(p.hash, REC.transaction.hash);
  assert.deepEqual(p.moved.before.tokens.map((t) => [t.code, t.kind, t.balance]).sort(), [
    ['DSOR', 'soroban', 12_345_678_901n], ['TEUR', 'classic', 900_000_000n], ['TUSD', 'classic', 2_500_000_000n],
  ]);
  assert.equal(p.sorobanTokens.length, 1);
  assert.deepEqual([p.moved.safe, p.moved.resumed, p.moved.problems], [SAFE, true, []]);
  await assert.rejects(pastMove(OWNER, SAFE, net({ operations: async () => [] })), (e) => e instanceof ResumeError && /still open the safe/.test(e.message));
  await assert.rejects(pastMove(OWNER, SAFE, net({ transaction: async () => ({ ...REC.transaction, successful: false }) })), ResumeError);
  await assert.rejects(pastMove(OWNER, SAFE, net({ transaction: async () => { throw new Error('offline'); } })), (e) => !(e instanceof ResumeError), 'no answer is not the same as no record');
});

test('a safe used since the move is not called short: the move\'s own amounts are shown, and the page says so', async () => {
  const { moved } = await pastMove(OWNER, SAFE, net());
  const now = { xlm: moved.xlmAmount, tokens: Object.fromEntries(moved.before.tokens.map((t) => [t.contract, t.balance])) };
  assert.deepEqual(safeAfterMove(moved, now), { same: true, inSafe: now, unsure: [] });
  const spent = safeAfterMove(moved, { ...now, xlm: now.xlm - 1n });
  assert.deepEqual(spent, { same: false, inSafe: now, unsure: [] });
  // A classic asset always arrives in full, so less of one can only have been spent.
  assert.deepEqual(safeAfterMove(moved, { ...now, tokens: { ...now.tokens, [TUSD]: 1n } }), { same: false, inSafe: now, unsure: [] });
});

test('after a reload, a Soroban token the safe holds less of is never called moved in full', async () => {
  const { moved } = await pastMove(OWNER, SAFE, net());
  const dsor = moved.before.tokens.find((t) => t.kind === 'soroban');
  const tokens = Object.fromEntries(moved.before.tokens.map((t) => [t.contract, t.balance]));
  const short = { ...tokens, [dsor.contract]: dsor.balance - 1n };
  assert.deepEqual(safeAfterMove(moved, { xlm: moved.xlmAmount, tokens: short }), { same: false, inSafe: { xlm: moved.xlmAmount, tokens: short }, unsure: [dsor.contract] });
  const more = { ...tokens, [dsor.contract]: dsor.balance + 1n };
  assert.deepEqual(safeAfterMove(moved, { xlm: moved.xlmAmount, tokens: more }).unsure, [], 'more than moved is a later deposit');
});

test('a resumed account goes straight to its close: no key, review or second signature on the way', () => {
  const connected = next(next(initialState(), { type: 'connected', address: OWNER }), { type: 'open', step: 'assets' });
  assert.throws(() => next(connected, { type: 'open', step: 'close' }));
  const s = next(connected, { type: 'resumed', hash: REC.transaction.hash });
  assert.deepEqual([s.step, s.address, s.move.status], ['close', OWNER, 'SUCCESS']);
  for (const step of ['connect', 'assets', 'keys', 'review', 'sign']) assert.match(blockedBy(s, step), /already moved/);
  assert.throws(() => next(s, { type: 'moveSent', hash: 'ab'.repeat(32) }), /never sign a second one/);
  assert.ok(blockedBy(s, 'verify'), 'the check waits for the close');
  const closed = next(s, { type: 'closeResult', destination: Keypair.random().publicKey(), hash: 'cd'.repeat(32), status: 'SUCCESS' });
  assert.equal(blockedBy(closed, 'verify'), null);
  assert.ok(blockedBy(closed, 'safe'));
  assert.throws(() => next(initialState(), { type: 'resumed', hash: REC.transaction.hash }), /connect the old account/);
  assert.throws(() => next(connected, { type: 'resumed', hash: 'nope' }), /hash/);
});

test('an account that already moved is shown as moved, open or closed, and can\'t start another move', () => {
  const inv = { exists: true, xlm: 10_981_141n, minBalance: 10_000_000n, tokens: [], blockers: ['1 extra signer'] };
  const open = holdingsView(inv, undefined, SAFE);
  assert.deepEqual([open.movedTo, open.closed, open.canContinue, open.blockers.length], [SAFE, undefined, false, 0]);
  assert.match(open.forFlow.blockers[0], /already moved/);
  const closed = holdingsView({ exists: false, tokens: [] }, undefined, SAFE);
  assert.deepEqual([closed.closed, closed.missing, closed.canContinue], [true, false, false]);
  assert.equal(holdingsView({ exists: false, tokens: [] }).missing, true, 'an account never moved is just not there yet');
});

test('a token with no contract is named, and its contract is made by a throwaway account, not the user\'s', async () => {
  const asset = new Asset('NEWT', ISSUER);
  const blockers = noContractBlockers([{ code: 'NEWT' }]);
  assert.match(blockers[0], /^NEWT has no contract on Soroban yet/);
  const v = holdingsView({ exists: true, xlm: 1n, minBalance: 0n, tokens: [], blockers: [] }, { blockers, warnings: [], noContract: [{ code: 'NEWT', asset }] });
  assert.deepEqual([v.noContract, v.canContinue], [['NEWT'], false]);
  const log = [];
  await createContracts([{ asset }], { fund: async (a) => log.push(a), invoke: async (k, op) => log.push(k.publicKey(), op.type ?? 'op') });
  assert.equal(log.length, 3);
  assert.ok(StrKey.isValidEd25519PublicKey(log[0]) && log[0] === log[1] && log[0] !== OWNER);
});

test('XLM that arrived after the move is said to be extra, not lost, and the record stays strict', () => {
  const input = (lastXlm) => ({
    network: 'testnet', startedAt: '2026-12-21T15:53:27.000Z', finishedAt: '2026-12-21T16:00:00.000Z', source: {}, deployment: { mover: MOVER },
    oldAccount: OWNER, safe: SAFE, before: { xlm: 1000n, tokens: [] }, inSafe: { xlm: 900n, tokens: {} }, leftInOld: { exists: false, tokens: {} },
    xlm: { moved: 900n, moveFee: 10n, lastXlm, closeFee: 5n, closedTo: ISSUER }, tx: { move: 'aa'.repeat(32), close: 'bb'.repeat(32) }, checks: [],
  });
  const more = verifyView(input(50_000_085n));
  assert.deepEqual([more.pass, more.onlyMore, more.problems.length], [false, true, 1]);
  assert.match(more.problems[0], /^5\.0000000 XLM reached the old account after the move/);
  const less = verifyView(input(84n));
  assert.deepEqual([less.pass, less.onlyMore], [false, false]);
  assert.match(less.problems[0], /doesn't add up/);
  assert.equal(verifyView(input(85n)).pass, true);
});
