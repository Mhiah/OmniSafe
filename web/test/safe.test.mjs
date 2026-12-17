// Screen 8's checks: the fee account, a send from the safe, and which key
// typed words are. Offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { fingerprint, newKey, toHex, xlmToken } from '../../scripts/lib/omnisafe.mjs';
import { feeAccountProblem, rotateKeyProblem, safeView, spendCheck, spendKeyProblem, whichKey } from '../src/safe.js';

const SAFE = StrKey.encodeContract(new Uint8Array(32).fill(4));
const OLD = Keypair.random().publicKey();
const DEMO = StrKey.encodeContract(new Uint8Array(32).fill(2));
const balances = [
  { code: 'XLM', contract: xlmToken(), decimals: 7, balance: 99983131750n },
  { code: 'DEMO', contract: DEMO, decimals: 2, balance: 12345n },
];
const to = Keypair.random().publicKey();

test('the safe\'s balances are shown exactly, XLM first', () => {
  assert.deepEqual(safeView(balances).map((r) => `${r.code} ${r.text}`), ['XLM 9,998.3131750', 'DEMO 123.45']);
});

test('fees are paid by a G account other than the closed old account and the safe', () => {
  assert.equal(feeAccountProblem(to, { oldAccount: OLD, safe: SAFE }), null);
  assert.match(feeAccountProblem(OLD, { oldAccount: OLD, safe: SAFE }), /old account, which is closed/);
  assert.match(feeAccountProblem(SAFE, { oldAccount: OLD, safe: SAFE }), /G\.\.\. account/);
  assert.match(feeAccountProblem(null, { oldAccount: OLD, safe: SAFE }), /G\.\.\. account/);
});

test('a send is exact, at most what the safe holds, and goes to a G or C address other than the safe', () => {
  const check = (over) => spendCheck({ contract: xlmToken(), amountText: '10', to, safe: SAFE, balances, ...over });
  assert.deepEqual(check({}), { amount: 100000000n, problem: null });
  assert.equal(check({ amountText: '1,000.5' }).amount, 10005000000n, 'grouping commas are fine');
  assert.equal(check({ amountText: '9998.313175' }).problem, null, 'all of it');
  assert.match(check({ amountText: '9998.3131751' }).problem, /holds 9,998\.3131750 XLM/);
  assert.match(check({ amountText: '0' }).problem, /more than 0/);
  assert.match(check({ amountText: 'ten' }).problem, /type an amount/);
  assert.match(check({ amountText: '-1' }).problem, /type an amount/);
  assert.match(check({ contract: DEMO, amountText: '1.234' }).problem, /DEMO has at most 2 decimal places/);
  assert.equal(check({ contract: DEMO, amountText: '123.45' }).amount, 12345n);
  assert.match(check({ contract: 'CNONE' }).problem, /pick what to send/);
  assert.equal(check({ to: DEMO }).problem, null, 'a contract address can receive');
  assert.match(check({ to: SAFE }).problem, /the safe itself/);
  assert.match(check({ to: 'GABC' }).problem, /not a Stellar address/);
  const m = StrKey.encodeMed25519PublicKey(new Uint8Array([...StrKey.decodeEd25519PublicKey(to), 0, 0, 0, 0, 0, 0, 0, 1]));
  assert.match(check({ to: m }).problem, /M\.\.\. address/);
});

test('typed words are matched to the safe\'s keys by fingerprint, and only the main key spends', () => {
  const main = newKey(new Uint8Array(32).fill(1));
  const backup = newKey(new Uint8Array(32).fill(2));
  const other = newKey(new Uint8Array(32).fill(3));
  const state = { mainKey: fingerprint(main.publicKey), backupKey: fingerprint(backup.publicKey) };
  const fp = (k) => toHex(fingerprint(k.publicKey));
  assert.equal(whichKey(fp(main), state), 'main');
  assert.equal(whichKey(fp(backup), state), 'backup');
  assert.equal(whichKey(fp(other), state), null);
  assert.equal(spendKeyProblem('main'), null);
  assert.match(spendKeyProblem('backup'), /backup key's words\. Sending needs the main key\. Nothing was signed/);
  assert.match(spendKeyProblem(null), /not a key of this safe/);
});

test('only the current main key replaces itself, and the new key must be neither of the safe\'s keys', () => {
  assert.equal(rotateKeyProblem('main', null), null);
  assert.match(rotateKeyProblem('backup', null), /backup key's words\. Replacing the main key needs the current main key's words\. Nothing was signed/);
  assert.match(rotateKeyProblem(null, null), /not a key of this safe/);
  assert.match(rotateKeyProblem('main', 'main'), /already the main key/);
  assert.match(rotateKeyProblem('main', 'backup'), /new key is the backup key/);
});
