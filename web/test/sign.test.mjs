// Screen 5's steps against stand-ins for the network and the wallet:
// nothing is signed before the check passes, the hash is noted before
// sending, every outcome is plain, and a second transaction is never signed
// while the first may still land. Offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Account, Contract, Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { TxError, toHex, xlmToken } from '../../scripts/lib/omnisafe.mjs';
import { EXPIRY_MARGIN_MS, followUp, signAndSend } from '../src/sign.js';
import { blockedBy, initialState, next } from '../src/flow.js';

const kp = Keypair.random();
const unsigned = () => new TransactionBuilder(new Account(kp.publicKey(), '100'), { fee: '100', networkPassphrase: Networks.TESTNET })
  .addOperation(new Contract(xlmToken()).call('decimals')).setTimeout(120).build();

function run(over = {}) {
  const log = [];
  const tx = unsigned();
  const deps = {
    prepare: async () => { log.push('prepare'); return { tx }; },
    sign: async (t) => { log.push('sign'); t.sign(kp); return t; },
    send: async () => { log.push('send'); return { status: 'SUCCESS' }; },
    onStage: (s) => log.push(`stage:${s}`),
    onSigned: (info) => log.push({ signed: info }),
    ...over,
  };
  return { log, tx, result: signAndSend(deps) };
}

test('checks, then signs, then notes the hash, then sends: in that order', async () => {
  const { log, tx, result } = run();
  const r = await result;
  assert.equal(r.status, 'SUCCESS');
  assert.equal(r.hash, toHex(tx.hash()));
  const names = log.map((x) => (typeof x === 'string' ? x : 'signed'));
  assert.deepEqual(names, ['stage:check', 'prepare', 'stage:sign', 'sign', 'signed', 'stage:send', 'send']);
  const { signed } = log.find((x) => typeof x === 'object');
  assert.equal(signed.hash, r.hash);
  assert.ok(signed.maxTime > Date.now() / 1000, 'the time limit is noted with the hash');
  assert.ok(signed.bytes > 0);
});

test('a check that finds anything beyond the move stops before the wallet is asked', async () => {
  const problems = ['unexpected authorization: approve on CABC'];
  const { log, result } = run({ prepare: async () => { throw new TxError('refused to sign', { problems }); } });
  const r = await result;
  assert.equal(r.status, 'REFUSED');
  assert.deepEqual(r.problems, problems);
  assert.ok(!log.includes('sign') && !log.includes('send'));
});

test('a needed restore or a network failure while building signs nothing', async () => {
  for (const [err, status] of [[new TxError('restore', { restoreNeeded: true }), 'RESTORE'], [new Error('fetch failed'), 'NOT_BUILT']]) {
    const { log, result } = run({ prepare: async () => { throw err; } });
    assert.equal((await result).status, status);
    assert.ok(!log.includes('sign') && !log.includes('send'));
  }
});

test('a wallet that says no sends nothing, and notes no hash', async () => {
  const { log, result } = run({ sign: async () => { throw new Error('the wallet said no, or its window was closed. Nothing was sent.'); } });
  const r = await result;
  assert.equal(r.status, 'DECLINED');
  assert.match(r.message, /said no/);
  assert.ok(!log.includes('send'));
  assert.ok(!log.some((x) => typeof x === 'object'), 'no hash noted');
});

test('every answer from the network becomes one plain outcome', async () => {
  for (const status of ['FAILED', 'EXPIRED']) {
    assert.equal((await run({ send: async () => ({ status }) }).result).status, status);
  }
  const refused = await run({ send: async () => { throw new TxError('not accepted', { notApplied: true }); } }).result;
  assert.equal(refused.status, 'NOT_ACCEPTED');
  const dropped = await run({ send: async () => { throw new Error('socket hang up'); } }).result;
  assert.equal(dropped.status, 'UNKNOWN');
  assert.match(dropped.hash, /^[0-9a-f]{64}$/, 'the hash is kept, to ask about that same transaction');
});

test('with no answer yet the flow refuses a second signature; nothing-happened outcomes allow one', () => {
  let s = next(initialState(), { type: 'connected', address: kp.publicKey() });
  s = next(s, { type: 'holdings', holdings: { xlm: '1', tokens: [], blockers: [] } });
  for (const k of ['main', 'backup']) {
    s = next(s, { type: 'keyMade', which: k, fingerprint: 'ab'.repeat(32) });
    s = next(s, { type: 'keyChecked', which: k });
  }
  s = next(s, { type: 'reviewed' });
  const sent = next(s, { type: 'moveSent', hash: 'cd'.repeat(32) });
  const unknown = next(sent, { type: 'moveResult', status: 'UNKNOWN' });
  assert.throws(() => next(unknown, { type: 'moveSent', hash: 'ef'.repeat(32) }), /never sign a second one/);
  assert.equal(blockedBy(unknown, 'review'), 'the move has been sent, so the earlier steps are closed');
  for (const status of ['NOT_ACCEPTED', 'FAILED', 'EXPIRED']) {
    const after = next(sent, { type: 'moveResult', status });
    assert.equal(after.move.hash, null);
    assert.equal(after.move.last, status);
    assert.doesNotThrow(() => next(after, { type: 'moveSent', hash: 'ef'.repeat(32) }));
  }
});

test('a later look at a transaction with no answer', async () => {
  const hash = 'ab'.repeat(32);
  const maxTime = 1_000_000;
  const at = (ms) => () => ms;
  assert.equal(await followUp({ hash, maxTime, lookUp: async () => 'SUCCESS', now: at(0) }), 'SUCCESS');
  assert.equal(await followUp({ hash, maxTime, lookUp: async () => 'FAILED', now: at(0) }), 'FAILED');
  assert.equal(await followUp({ hash, maxTime, lookUp: async () => 'NOT_FOUND', now: at(maxTime * 1000) }), 'UNKNOWN', 'not yet past its time limit');
  assert.equal(await followUp({ hash, maxTime, lookUp: async () => 'NOT_FOUND', now: at(maxTime * 1000 + EXPIRY_MARGIN_MS + 1) }), 'EXPIRED');
  assert.equal(await followUp({ hash, maxTime, lookUp: async () => { throw new Error('offline'); }, now: at(0) }), 'UNKNOWN');
});
