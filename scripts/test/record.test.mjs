// Offline tests for the migration record (scripts/lib/record.mjs). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { RECORD_SCHEMA, buildRecord, indexRow, recordPath } from '../lib/record.mjs';

const owner = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey();
const closedTo = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2)).publicKey();
const safe = StrKey.encodeContract(Buffer.alloc(32, 3));
const mover = StrKey.encodeContract(Buffer.alloc(32, 4));
const TUSD = StrKey.encodeContract(Buffer.alloc(32, 5));
const DSOR = StrKey.encodeContract(Buffer.alloc(32, 6));
const h = (n) => n.repeat(64);

// A complete move: 250 TUSD (classic), 1234.5678901 DSOR (Soroban only), XLM.
const run = (change = (m) => m) => change({
  network: 'testnet',
  startedAt: '2026-12-17T16:00:00.000Z',
  finishedAt: '2026-12-17T16:07:00.000Z',
  source: { tool: 'npm run demo', repo: 'github:Mhiah/OmniSafe', commit: 'abc1234', dirty: false },
  deployment: { mover, safeWasmHash: h('a'), moverWasmHash: h('b'), release: 'v0.1.0' },
  oldAccount: owner,
  safe,
  before: {
    xlm: 99_999_999_800n,
    tokens: [
      { code: 'TUSD', kind: 'classic', contract: TUSD, balance: 2_500_000_000n },
      { code: 'DSOR', kind: 'soroban', contract: DSOR, balance: 12_345_678_901n },
    ],
  },
  inSafe: { xlm: 99_971_204_438n, tokens: { [TUSD]: 2_500_000_000n, [DSOR]: 12_345_678_901n } },
  leftInOld: { exists: false, tokens: { [DSOR]: 0n } },
  xlm: { moved: 99_971_204_438n, moveFee: 7_563_251n, lastXlm: 21_231_811n, closeFee: 300n, closedTo },
  tx: { move: h('1'), close: h('2') },
  checks: [{ check: 'the main key can spend', pass: true, detail: '' }],
});

test('a complete move gives a record that says nothing was left behind', () => {
  const r = buildRecord(run());
  assert.equal(r.schema, RECORD_SCHEMA);
  assert.equal(r.nothingLeftBehind.pass, true);
  assert.equal(r.allChecksPassed, true);
  assert.deepEqual(r.assets.map((a) => [a.code, a.before, a.inSafe, a.leftInOldAccount, a.allMoved]), [
    ['TUSD', '2500000000', '2500000000', '0', true],
    ['DSOR', '12345678901', '12345678901', '0', true],
  ]);
  assert.equal(r.xlm.accountedFor, r.xlm.before);
  assert.equal(r.transactions.move.url, `https://stellar.expert/explorer/testnet/tx/${h('1')}`);
  // Amounts are exact integer strings, never floats.
  assert.equal(typeof r.xlm.before, 'string');
});

test('one unit of a Soroban token left at the old address fails the record', () => {
  const r = buildRecord(run((m) => ({ ...m, leftInOld: { exists: false, tokens: { [DSOR]: 1n } } })));
  assert.equal(r.nothingLeftBehind.pass, false);
  assert.equal(r.nothingLeftBehind.everyAssetMoved, false);
  assert.equal(r.assets.find((a) => a.code === 'DSOR').allMoved, false);
  assert.equal(r.allChecksPassed, false);
});

test('a token that did not fully reach the safe fails the record', () => {
  const r = buildRecord(run((m) => ({ ...m, inSafe: { ...m.inSafe, tokens: { ...m.inSafe.tokens, [TUSD]: 2_499_999_999n } } })));
  assert.equal(r.nothingLeftBehind.everyAssetMoved, false);
  assert.equal(r.nothingLeftBehind.pass, false);
});

test('an old account still open is not assumed empty', () => {
  const r = buildRecord(run((m) => ({ ...m, leftInOld: { exists: true, tokens: { [TUSD]: 5n, [DSOR]: 0n } } })));
  assert.equal(r.nothingLeftBehind.oldAccountClosed, false);
  assert.equal(r.assets.find((a) => a.code === 'TUSD').leftInOldAccount, '5');
  assert.equal(r.nothingLeftBehind.pass, false);
});

test('XLM that is not accounted for to the stroop fails the record', () => {
  const r = buildRecord(run((m) => ({ ...m, xlm: { ...m.xlm, lastXlm: m.xlm.lastXlm - 1n } })));
  assert.equal(r.nothingLeftBehind.everyXlmAccountedFor, false);
  assert.equal(r.nothingLeftBehind.pass, false);
});

test('a failed check elsewhere in the run is kept and marks the run', () => {
  const r = buildRecord(run((m) => ({ ...m, checks: [...m.checks, { check: 'a replaced main key is refused', pass: false, detail: 'accepted' }] })));
  assert.equal(r.nothingLeftBehind.pass, true);
  assert.equal(r.allChecksPassed, false);
});

test('only public addresses and hashes go in: a secret key or a bad hash is refused', () => {
  const secret = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9)).secret();
  assert.throws(() => buildRecord(run((m) => ({ ...m, oldAccount: secret }))), /oldAccount must be/);
  assert.throws(() => buildRecord(run((m) => ({ ...m, tx: { ...m.tx, move: 'not-a-hash' } }))), /tx.move/);
  assert.throws(() => buildRecord(run((m) => ({ ...m, before: { ...m.before, xlm: '1.5' } }))), /not an integer/);
  const json = JSON.stringify(buildRecord(run()));
  assert.doesNotMatch(json, /\bS[A-Z2-7]{55}\b/, 'no Stellar secret key in a record');
});

test('records are filed by month, start time and safe, and listed in the index', () => {
  const r = buildRecord(run());
  const p = recordPath(r);
  assert.equal(p, `records/2026-12/2026-12-17T16-00-00Z-${safe.slice(0, 8)}.json`);
  const row = indexRow(r, p);
  assert.match(row, /^\| 2026-12-17 16:00 \| /);
  assert.match(row, /TUSD, DSOR, XLM \| 9997\.1204438 \| yes \|/);
  assert.ok(row.endsWith(`| [record](${p}) |`));
});
