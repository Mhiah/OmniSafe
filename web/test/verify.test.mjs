// Screen 7's result, from the same migration record `npm run demo` writes:
// a complete move passes, and each way something could be left behind says
// so plainly. Numbers from a real testnet run (2026-12-17). Offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { recordFileName, recordJson, verifyView } from '../src/verify.js';

const OLD = Keypair.random().publicKey();
const FRIENDBOT = 'GAIH3ULLFQ4DGSECF2AR555KZ4KNDGEKN4AFI4SU2M7B43MGK3QJZNSR';
const SAFE = StrKey.encodeContract(new Uint8Array(32).fill(4));
const MOVER = 'CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A';
const DEMO = StrKey.encodeContract(new Uint8Array(32).fill(2));
const USDC = StrKey.encodeContract(new Uint8Array(32).fill(1));

function input(over = {}) {
  return {
    network: 'testnet',
    startedAt: '2026-12-17T18:02:11.000Z',
    finishedAt: '2026-12-17T18:03:40.000Z',
    source: { tool: 'web app', repo: 'github:Mhiah/OmniSafe' },
    deployment: { mover: MOVER, safeWasmHash: '7a'.repeat(32), moverWasmHash: 'ee'.repeat(32), release: 'v0.1.0' },
    oldAccount: OLD,
    safe: SAFE,
    before: { xlm: 100000000000n, tokens: [
      { code: 'USDC', kind: 'classic', contract: USDC, balance: 2500000000n, decimals: 7 },
      { code: 'DEMO', kind: 'soroban', contract: DEMO, balance: 12345n, decimals: 2 },
    ] },
    inSafe: { xlm: 99983140888n, tokens: { [USDC]: 2500000000n, [DEMO]: 12345n } },
    leftInOld: { exists: false, tokens: { [DEMO]: 0n } },
    // 9,998.3140888 moved + 0.5877971 fee + 1.0981041 sent at close + 0.00001 close fee = 10,000
    xlm: { moved: 99983140888n, moveFee: 5877971n, lastXlm: 10981041n, closeFee: 100n, closedTo: FRIENDBOT },
    tx: { move: '13'.repeat(32), close: 'bb'.repeat(32) },
    checks: [{ check: 'the one signature authorized only the move', pass: true }],
    ...over,
  };
}

test('a complete move and close: nothing left behind, every XLM accounted for', () => {
  const v = verifyView(input());
  assert.equal(v.pass, true);
  assert.deepEqual(v.problems, []);
  assert.deepEqual(v.rows, [
    { code: 'XLM', before: '10,000', inSafe: '9,998.3140888', left: 'closed', ok: true },
    { code: 'USDC', before: '250', inSafe: '250', left: 'closed', ok: true },
    { code: 'DEMO', before: '123.45', inSafe: '123.45', left: '0', ok: true },
  ]);
  assert.equal(v.sum.accounted, '10,000.0000000');
  assert.equal(v.sum.sentAtClose, '1.0981041');
  assert.equal(v.sum.to, FRIENDBOT);
  assert.equal(v.record.allChecksPassed, true);
});

test('a Soroban token left at the old address fails, read from its contract', () => {
  const v = verifyView(input({ leftInOld: { exists: false, tokens: { [DEMO]: 1n } } }));
  assert.equal(v.pass, false);
  assert.deepEqual(v.problems, ['0.01 DEMO is still at the old address']);
  assert.equal(v.rows[2].ok, false);
});

test('a token that may have kept a cut is said to be unconfirmed: the record fails, and the page doesn\'t call it left behind', () => {
  const inSafe = { xlm: 99983140888n, tokens: { [USDC]: 2500000000n, [DEMO]: 12000n } };
  const v = verifyView(input({ inSafe }), { unsure: [DEMO] });
  assert.deepEqual([v.pass, v.record.nothingLeftBehind.pass, v.onlyUnsure, v.rows[2].ok], [false, false, true, false]);
  assert.match(v.problems[0], /^123\.45 DEMO moved and the safe holds 120\.00\. DEMO runs its own code/);
  assert.equal(verifyView(input({ inSafe })).onlyUnsure, false, 'in the same visit it is simply short');
  assert.equal(verifyView(input({ inSafe, leftInOld: { exists: true, tokens: { [USDC]: 0n, [DEMO]: 0n } } }), { unsure: [DEMO] }).onlyUnsure, false);
});

test('an old account still open fails, and its classic tokens are read, not assumed', () => {
  const v = verifyView(input({ leftInOld: { exists: true, tokens: { [USDC]: 0n, [DEMO]: 0n } } }));
  assert.equal(v.pass, false);
  assert.equal(v.problems[0], 'the old account is still open on testnet');
  assert.equal(v.rows[0].left, 'still open');
  assert.equal(v.rows[1].left, '0');
});

test('a safe short of a token, or XLM off by one stroop, fails', () => {
  const short = verifyView(input({ inSafe: { xlm: 99983140888n, tokens: { [USDC]: 2499999999n, [DEMO]: 12345n } } }));
  assert.equal(short.pass, false);
  assert.match(short.problems[0], /^the safe holds 249\.9999999 USDC, not the 250\.0000000/);
  const off = verifyView(input({ xlm: { moved: 99983140888n, moveFee: 5877971n, lastXlm: 10981040n, closeFee: 100n, closedTo: FRIENDBOT } }));
  assert.equal(off.pass, false);
  assert.deepEqual(off.problems, ['the XLM doesn\'t add up: 9,999.9999999 of 10,000.0000000 accounted for']);
  assert.equal(off.rows[0].ok, false);
});

test('the downloaded record holds public data only, and refuses a secret key', () => {
  const v = verifyView(input());
  const json = recordJson(v.record);
  assert.doesNotMatch(json, /\bS[A-Z2-7]{55}\b/, 'no Stellar secret key');
  assert.equal(JSON.parse(json).schema, 'omnisafe-migration-record/1');
  assert.equal(recordFileName(v.record), `omnisafe-record-2026-12-17T18-02-11Z-${SAFE.slice(0, 8)}.json`);
  assert.throws(() => verifyView(input({ oldAccount: Keypair.random().secret() })), /oldAccount must be a G\.\.\. or C\.\.\. address/);
  assert.throws(() => verifyView(input({ tx: { move: 'not a hash', close: 'bb'.repeat(32) } })), /transaction hash/);
});
