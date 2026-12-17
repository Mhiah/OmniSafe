// Screen 4's view of the move: what goes into the safe, the fee, what stays
// for the close, the recovery delay, and what still blocks signing. Pure and
// offline: inventories and plans are built by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Asset, Keypair, StrKey } from '@stellar/stellar-sdk';
import { TESTNET } from '../../scripts/lib/omnisafe.mjs';
import { DELAY_CHOICES, delayText, reviewView } from '../src/review.js';
import { DEFAULT_DELAY, DEMO_DELAY, initialState, next } from '../src/flow.js';

const issuer = Keypair.random().publicKey();
const usdc = new Asset('USDC', issuer);
const classic = { kind: 'classic', code: 'USDC', issuer, asset: usdc, contract: usdc.contractId(TESTNET.passphrase), decimals: 7, balance: 2_500_000_000n, authorized: true, clawback: false };
const soroban = { kind: 'soroban', code: 'DEMO', contract: StrKey.encodeContract(new Uint8Array(32).fill(9)), decimals: 7, balance: 10_000_000_000n };
const safe = StrKey.encodeContract(new Uint8Array(32).fill(4));
const inv = (over = {}) => ({ exists: true, xlm: 100_000_000_000n, subentries: 1, minBalance: 15_000_000n, tokens: [classic, soroban], blockers: [], ...over });
const plan = (over = {}) => ({ amount: 99_984_958_000n, declaredFee: 42_000n, closeBuffer: 100_000n, ...over });
const asRead = (i) => ({ xlm: String(i.xlm), tokens: i.tokens.map((t) => ({ kind: t.kind, code: t.code, contract: t.contract, decimals: t.decimals, balance: String(t.balance) })) });
const view = (over = {}) => reviewView({ inv: inv(), plan: plan(), safe, approvals: { blockers: [], warnings: [] }, seen: asRead(inv()), ...over });

test('every token moves in full, then the XLM above the reserve, the fee and the close', () => {
  const v = view();
  assert.equal(v.safe, safe);
  assert.deepEqual(v.rows.map((r) => [r.code, r.amount]), [
    ['XLM', '9,998.4958000'],
    ['USDC', '250.0000000'],
    ['DEMO', '1,000.0000000'],
  ]);
  assert.equal(v.feeMax, '0.0042000');
  assert.equal(v.staysForClose, '1.5100000'); // reserve 1.5 plus 0.01 for the close's own fee
  assert.equal(v.canSign, true);
  assert.deepEqual(v.blockers, []);
});

test('what the move must authorize is exactly the amounts shown', () => {
  const v = view();
  assert.deepEqual(v.move.tokens, [classic.contract, soroban.contract]);
  assert.deepEqual([...v.move.amounts], [[classic.contract, 2_500_000_000n], [soroban.contract, 10_000_000_000n]]);
  assert.equal(v.move.xlmAmount, 99_984_958_000n);
});

test('an account that changed since step 2 says so, and shows the amounts as they are now', () => {
  assert.equal(view().changed, false);
  const seen = asRead(inv({ xlm: 100_010_000_000n }));
  assert.equal(view({ seen }).changed, true);
  const fewer = asRead(inv({ tokens: [classic] }));
  assert.equal(view({ seen: fewer }).changed, true);
  const otherBalance = asRead(inv({ tokens: [classic, { ...soroban, balance: 1n }] }));
  assert.equal(view({ seen: otherBalance }).changed, true);
});

test('too little XLM to pay the fee and keep the reserve blocks signing, and says how much more', () => {
  const v = view({ inv: inv({ xlm: 15_100_000n }), plan: plan({ amount: 0n }) });
  assert.equal(v.canSign, false);
  assert.equal(v.blockers.length, 1);
  assert.match(v.blockers[0], /needs 0\.0042000 XLM more/);
  // exactly enough: no XLM moves, the tokens still do
  const exact = view({ inv: inv({ xlm: 15_142_000n }), plan: plan({ amount: 0n }) });
  assert.equal(exact.canSign, true);
  assert.equal(exact.rows[0].amount, '0.0000000');
  // exactly enough and no tokens with a balance: nothing to move
  const empty = view({ inv: inv({ xlm: 15_142_000n, tokens: [{ ...soroban, balance: 0n }] }), plan: plan({ amount: 0n }) });
  assert.equal(empty.canSign, false);
  assert.match(empty.blockers[0], /nothing to move/);
});

test('new blockers from the account or an issuer stop signing; clawback only warns', () => {
  const v = view({ inv: inv({ blockers: ['1 open trade offer(s): they lock funds, cancel them first'] }), approvals: { blockers: ['USDC: the issuer has not approved the safe'], warnings: ['USDC: its issuer can take it back (clawback)'] } });
  assert.equal(v.canSign, false);
  assert.equal(v.blockers.length, 2);
  assert.deepEqual(v.warnings, ['USDC: its issuer can take it back (clawback)']);
});

test('an account that is gone can\'t be signed for', () => {
  const v = view({ inv: { exists: false, xlm: 0n, tokens: [], blockers: [] } });
  assert.equal(v.canSign, false);
  assert.match(v.blockers[0], /no longer on testnet/);
});

test('the recovery delay reads plainly and the choices are the flow\'s', () => {
  assert.equal(delayText(DEFAULT_DELAY), '7 days');
  assert.equal(delayText(86_400), '1 day');
  assert.equal(delayText(3_600), '1 hour');
  assert.equal(delayText(DEMO_DELAY), '60 seconds');
  assert.equal(delayText(90_000), '1 day, 1 hour');
  assert.equal(delayText(30 * 86_400), '30 days');
  assert.ok(DELAY_CHOICES.some((c) => c.seconds === DEFAULT_DELAY && c.recommended));
  assert.ok(DELAY_CHOICES.some((c) => c.seconds === DEMO_DELAY && c.warning === 'demo'));
  assert.ok(DELAY_CHOICES.some((c) => c.warning === 'short' && c.seconds < 86_400 && c.seconds > DEMO_DELAY));
  // every choice is one the flow accepts
  let s = next(initialState(), { type: 'connected', address: Keypair.random().publicKey() });
  for (const c of DELAY_CHOICES) s = next(s, { type: 'delay', seconds: c.seconds });
  assert.equal(s.recoveryDelay, DELAY_CHOICES.at(-1).seconds);
});
