// Screen 2's view of an account: amounts, what stays for the close, and what
// blocks the move. Pure and offline: inventories are built by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Asset, Keypair, StrKey } from '@stellar/stellar-sdk';
import { TESTNET, xlmToken } from '../../scripts/lib/omnisafe.mjs';
import { amountText, contractIdProblem, holdingsView } from '../src/holdings.js';
import { blockedBy, initialState, next } from '../src/flow.js';

const issuer = Keypair.random().publicKey();
const usdc = new Asset('USDC', issuer);
const classic = { kind: 'classic', code: 'USDC', issuer, asset: usdc, contract: usdc.contractId(TESTNET.passphrase), decimals: 7, balance: 2_500_000_000n, authorized: true, clawback: false };
const sorobanId = StrKey.encodeContract(new Uint8Array(32).fill(9));
const soroban = { kind: 'soroban', code: 'DEMO', contract: sorobanId, decimals: 7, balance: 10_000_000_000n };
const inv = (over = {}) => ({ exists: true, xlm: 100_000_000_000n, subentries: 1, minBalance: 15_000_000n, tokens: [classic, soroban], blockers: [], ...over });
const noApprovals = { blockers: [], warnings: [] };

test('amounts are exact, grouped, and keep every decimal place', () => {
  assert.equal(amountText(100_000_000_000n, 7), '10,000.0000000');
  assert.equal(amountText(15_000_000n, 7), '1.5000000');
  assert.equal(amountText(0n, 7), '0.0000000');
  assert.equal(amountText(9_223_372_036_854_775_807n, 7), '922,337,203,685.4775807');
  assert.equal(amountText(1_234_567n, 0), '1,234,567');
  assert.equal(amountText(1_000n, 2), '10.00');
});

test('each holding is listed with what kind it is, XLM first', () => {
  const v = holdingsView(inv(), noApprovals);
  assert.deepEqual(v.rows.map((r) => [r.code, r.kind, r.amount]), [
    ['XLM', 'native', '10,000.0000000'],
    ['USDC', 'trustline', '250.0000000'],
    ['DEMO', 'Soroban token', '1,000.0000000'],
  ]);
  assert.equal(v.reserve, '1.5000000');
  assert.equal(v.canContinue, true);
});

test('blockers from the account and from issuers are both shown, and stop the move', () => {
  const v = holdingsView(inv({ blockers: ['1 open trade offer(s): they lock funds, cancel them first'] }), {
    blockers: ['USDC needs its issuer to approve your safe address'], warnings: ['USDC: its issuer can take it back (clawback)'],
  });
  assert.deepEqual(v.blockers, ['1 open trade offer(s): they lock funds, cancel them first', 'USDC needs its issuer to approve your safe address']);
  assert.deepEqual(v.warnings, ['USDC: its issuer can take it back (clawback)']);
  assert.equal(v.canContinue, false);
});

test('an account that is not on testnet yet says so and can\'t continue', () => {
  const v = holdingsView({ exists: false, xlm: 0n, tokens: [], blockers: [] }, noApprovals);
  assert.equal(v.missing, true);
  assert.equal(v.canContinue, false);
  assert.match(v.blockers[0], /not on testnet yet/);
});

test('only XLM is an empty state, not an error', () => {
  const v = holdingsView(inv({ tokens: [] }), noApprovals);
  assert.equal(v.rows.length, 1);
  assert.equal(v.onlyXlm, true);
  assert.equal(v.canContinue, true);
});

test('what goes to the step flow is plain data, and the flow opens the keys only without blockers', () => {
  const ok = holdingsView(inv(), noApprovals);
  const json = JSON.stringify(ok.forFlow);
  assert.ok(json, 'no BigInt or class instances, so it serializes');
  assert.deepEqual(JSON.parse(json), ok.forFlow);
  const connected = next(initialState(), { type: 'connected', address: Keypair.random().publicKey() });
  assert.equal(blockedBy(next(connected, { type: 'holdings', holdings: ok.forFlow }), 'keys'), null);
  const bad = holdingsView(inv({ blockers: ['1 extra signer(s): remove them before closing'] }), noApprovals);
  assert.match(blockedBy(next(connected, { type: 'holdings', holdings: bad.forFlow }), 'keys'), /extra signer/);
});

test('a token contract ID to add: a C address, not XLM, not one already listed', () => {
  assert.equal(contractIdProblem(` ${sorobanId} `, []), null);
  assert.match(contractIdProblem(sorobanId, [sorobanId]), /already listed/);
  assert.match(contractIdProblem(xlmToken(), []), /XLM is already counted/);
  assert.match(contractIdProblem(Keypair.random().publicKey(), []), /starts with C/);
  assert.match(contractIdProblem('hello', []), /starts with C/);
  assert.match(contractIdProblem('', []), /starts with C/);
});
