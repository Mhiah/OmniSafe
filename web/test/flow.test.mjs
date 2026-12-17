// The web app's step flow: which screen may open when, and what each event
// may change. Pure and offline: no network, no keys (only fingerprints).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import {
  STEPS, DEFAULT_DELAY, DEMO_DELAY, FlowError, initialState, next, blockedBy, delayWarning, closeDestinationProblem,
} from '../src/flow.js';

const G = Keypair.random().publicKey();
const OTHER = Keypair.random().publicKey();
const fp = (c) => c.repeat(64);
const holdings = { xlm: '100000000000', tokens: [], blockers: [] };

/** Runs events in order from a fresh state. */
const run = (...events) => events.reduce(next, initialState());
const ready = () => run(
  { type: 'connected', address: G },
  { type: 'holdings', holdings },
  { type: 'keyMade', which: 'main', fingerprint: fp('a') },
  { type: 'keyMade', which: 'backup', fingerprint: fp('b') },
  { type: 'keyChecked', which: 'main' },
  { type: 'keyChecked', which: 'backup' },
);

test('the steps are the eight screens, in order', () => {
  assert.deepEqual(STEPS, ['connect', 'assets', 'keys', 'review', 'sign', 'close', 'verify', 'safe']);
  assert.equal(initialState().step, 'connect');
});

test('no screen opens before the one before it is done', () => {
  const s = initialState();
  for (const step of STEPS.slice(1)) assert.ok(blockedBy(s, step), `${step} should be blocked at the start`);
  assert.throws(() => next(s, { type: 'open', step: 'review' }), FlowError);
  const connected = next(s, { type: 'connected', address: G });
  assert.equal(blockedBy(connected, 'assets'), null);
  assert.ok(blockedBy(connected, 'keys'), 'keys needs the holdings first');
});

test('a blocker in the holdings keeps the keys screen closed', () => {
  const s = run({ type: 'connected', address: G }, { type: 'holdings', holdings: { ...holdings, blockers: ['an open offer locks 40 USDC'] } });
  assert.match(blockedBy(s, 'keys'), /open offer/);
  const fixed = next(s, { type: 'holdings', holdings });
  assert.equal(blockedBy(fixed, 'keys'), null);
});

test('Review opens only once both backups are checked', () => {
  const half = run(
    { type: 'connected', address: G }, { type: 'holdings', holdings },
    { type: 'keyMade', which: 'main', fingerprint: fp('a') }, { type: 'keyMade', which: 'backup', fingerprint: fp('b') },
    { type: 'keyChecked', which: 'main' },
  );
  assert.match(blockedBy(half, 'review'), /backup/);
  assert.equal(blockedBy(ready(), 'review'), null);
});

test('making a key again undoes its check and the review', () => {
  let s = next(ready(), { type: 'reviewed' });
  assert.equal(blockedBy(s, 'sign'), null);
  s = next(s, { type: 'keyMade', which: 'main', fingerprint: fp('c') });
  assert.equal(s.keys.main.checked, false);
  assert.equal(s.reviewed, false);
  assert.ok(blockedBy(s, 'review'));
});

test('a key can only be checked after it exists', () => {
  const s = run({ type: 'connected', address: G }, { type: 'holdings', holdings });
  assert.throws(() => next(s, { type: 'keyChecked', which: 'main' }), FlowError);
  assert.throws(() => next(s, { type: 'keyMade', which: 'spare', fingerprint: fp('a') }), FlowError);
});

test('the state never holds key material, only fingerprints', () => {
  const seed = 'f'.repeat(64);
  const s = next(initialState(), { type: 'connected', address: G });
  const t = next(next(s, { type: 'holdings', holdings }), { type: 'keyMade', which: 'main', fingerprint: fp('a'), seed, secretKey: seed, words: ['abandon'] });
  const json = JSON.stringify(t);
  assert.ok(!json.includes(seed), 'a seed passed in an event must not be stored');
  assert.ok(!/secretKey|words/.test(json));
  assert.throws(() => next(s, { type: 'keyMade', which: 'main', fingerprint: 'not hex' }), FlowError);
});

test('the recovery delay: 7 days by default, a warning under 1 day, 60 seconds for demos only', () => {
  assert.equal(initialState().recoveryDelay, DEFAULT_DELAY);
  assert.equal(DEFAULT_DELAY, 7 * 86_400);
  assert.equal(delayWarning(DEFAULT_DELAY), null);
  assert.equal(delayWarning(86_400), null);
  assert.equal(delayWarning(3_600), 'short');
  assert.equal(delayWarning(DEMO_DELAY), 'demo');
  const s = ready();
  assert.equal(next(s, { type: 'delay', seconds: DEMO_DELAY }).recoveryDelay, 60);
  for (const bad of [59, 0, -1, 1.5, '600', 10 * 366 * 86_400]) {
    assert.throws(() => next(s, { type: 'delay', seconds: bad }), FlowError, `delay ${bad} should be refused`);
  }
});

test('changing the delay undoes the review', () => {
  const s = next(next(ready(), { type: 'reviewed' }), { type: 'delay', seconds: 86_400 });
  assert.equal(s.reviewed, false);
});

test('once the move is sent, the keys, the delay and the earlier screens are locked', () => {
  assert.equal(initialState().move.hash, null);
  const sent = next(next(ready(), { type: 'reviewed' }), { type: 'moveSent', hash: fp('d') });
  for (const e of [{ type: 'keyMade', which: 'main', fingerprint: fp('e') }, { type: 'delay', seconds: 86_400 }, { type: 'reviewed' }, { type: 'moveSent', hash: fp('e') }]) {
    assert.throws(() => next(sent, e), FlowError, `${e.type} should be refused after the move is sent`);
  }
  assert.throws(() => next(sent, { type: 'open', step: 'keys' }), FlowError);
  assert.equal(next(sent, { type: 'open', step: 'sign' }).step, 'sign');
});

test('an unknown result keeps the same transaction: never sign a second one', () => {
  const sent = next(next(ready(), { type: 'reviewed' }), { type: 'moveSent', hash: fp('d') });
  const unknown = next(sent, { type: 'moveResult', status: 'UNKNOWN' });
  assert.equal(unknown.move.hash, fp('d'));
  assert.throws(() => next(unknown, { type: 'moveSent', hash: fp('e') }), FlowError);
  assert.ok(blockedBy(unknown, 'close'), 'close waits for a definite yes');
});

test('an expired or failed move unlocks signing again, since nothing moved', () => {
  for (const status of ['EXPIRED', 'FAILED']) {
    const sent = next(next(ready(), { type: 'reviewed' }), { type: 'moveSent', hash: fp('d') });
    const s = next(sent, { type: 'moveResult', status });
    assert.equal(s.move.hash, null);
    assert.equal(s.move.last, status);
    assert.equal(next(s, { type: 'moveSent', hash: fp('e') }).move.hash, fp('e'));
  }
});

test('close opens after a successful move, verify after the close, the safe after nothing left behind', () => {
  let s = next(next(ready(), { type: 'reviewed' }), { type: 'moveSent', hash: fp('d') });
  assert.ok(blockedBy(s, 'close'));
  s = next(s, { type: 'moveResult', status: 'SUCCESS' });
  assert.equal(blockedBy(s, 'close'), null);
  assert.ok(blockedBy(s, 'verify'));
  s = next(s, { type: 'closeResult', destination: OTHER, hash: fp('f'), status: 'SUCCESS' });
  assert.equal(blockedBy(s, 'verify'), null);
  assert.ok(blockedBy(s, 'safe'));
  assert.ok(blockedBy(next(s, { type: 'verified', pass: false }), 'safe'), 'a failed check keeps the safe screen closed');
  s = next(s, { type: 'verified', pass: true });
  assert.equal(next(s, { type: 'open', step: 'safe' }).step, 'safe');
});

test('reset forgets everything', () => {
  const s = next(next(ready(), { type: 'reviewed' }), { type: 'reset' });
  assert.deepEqual(s, initialState());
});

test('an unknown event or a bad address is refused', () => {
  assert.throws(() => next(initialState(), { type: 'teleport' }), FlowError);
  assert.throws(() => next(initialState(), { type: 'connected', address: 'GABC' }), FlowError);
  assert.throws(() => next(initialState(), { type: 'connected', address: StrKey.encodeContract(new Uint8Array(32)) }), FlowError);
});

test('close destination: a G or M address that isn\'t the old account', () => {
  const muxed = StrKey.encodeMed25519PublicKey(new Uint8Array([...StrKey.decodeEd25519PublicKey(OTHER), 0, 0, 0, 0, 0, 0, 0, 7]));
  assert.equal(closeDestinationProblem(OTHER, G), null);
  assert.equal(closeDestinationProblem(muxed, G), null);
  assert.match(closeDestinationProblem(G, G), /old account/);
  assert.match(closeDestinationProblem(StrKey.encodeContract(new Uint8Array(32)), G), /contract/);
  assert.match(closeDestinationProblem('nope', G), /not a Stellar address/);
  assert.match(closeDestinationProblem('', G), /not a Stellar address/);
});
