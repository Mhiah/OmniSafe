// The web app's key handling: keys in memory only, 24-word backups, the
// three-word check, and wiping. Offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { newKey, toHex, fingerprint } from '../../scripts/lib/omnisafe.mjs';
import {
  KeyError, createKeyStore, wordsFor, seedFrom, withKeyFromWords, wipeKey, wipeOnLeave,
} from '../src/keys.js';

const zeros = new Uint8Array(32);
const isWiped = (k) => k.seed.every((x) => x === 0) && k.secretKey.every((x) => x === 0);

test('a 32-byte seed is exactly 24 words, and back (BIP39 vectors)', () => {
  assert.equal(wordsFor(zeros).join(' '), `${'abandon '.repeat(23)}art`);
  assert.equal(wordsFor(new Uint8Array(32).fill(0xff)).join(' '), `${'zoo '.repeat(23)}vote`);
  assert.equal(wordsFor(new Uint8Array(32).fill(0x7f)).at(-1), 'title');
  assert.deepEqual(seedFrom(wordsFor(zeros)), zeros);
});

test('random seeds survive seed, words, seed, and give the same key', () => {
  for (let i = 0; i < 20; i++) {
    const k = newKey();
    const words = wordsFor(k.seed);
    assert.equal(words.length, 24);
    assert.deepEqual(seedFrom(words), k.seed);
    assert.equal(toHex(newKey(seedFrom(words)).publicKey), toHex(k.publicKey));
  }
});

test('typed words are forgiving about spaces and capitals, strict about everything else', () => {
  const words = wordsFor(new Uint8Array(32).fill(0x7f));
  assert.deepEqual(seedFrom(`  ${words.join('   ').toUpperCase()} `), new Uint8Array(32).fill(0x7f));
  assert.throws(() => seedFrom(words.slice(0, 23)), KeyError, '23 words');
  assert.throws(() => seedFrom(`${'abandon '.repeat(23)}abandon`), KeyError, 'bad checksum');
  assert.throws(() => seedFrom([...words.slice(0, 23), 'qwerty']), KeyError, 'not a word');
  assert.throws(() => wordsFor(new Uint8Array(16)), KeyError, 'only 32-byte seeds');
});

test('the store makes keys from crypto.getRandomValues', (t) => {
  const spy = t.mock.method(globalThis.crypto, 'getRandomValues');
  const store = createKeyStore();
  const fpHex = store.make('main');
  assert.ok(spy.mock.callCount() >= 1, 'Web Crypto was asked for randomness');
  assert.match(fpHex, /^[0-9a-f]{64}$/);
  assert.equal(store.fingerprint('main'), fpHex);
  store.wipeAll();
});

test('the store refuses to make a key without a working randomness source', () => {
  assert.throws(() => createKeyStore({ random: () => new Uint8Array(32) }).make('main'), KeyError, 'all-zero seed');
  assert.throws(() => createKeyStore({ random: () => new Uint8Array(16) }).make('main'), KeyError, 'short seed');
  assert.throws(() => createKeyStore({ random: undefined, crypto: {} }).make('main'), KeyError, 'no getRandomValues');
  assert.throws(() => createKeyStore().make('spare'), KeyError, 'only main and backup');
});

test('the check asks for three different positions and passes only on the right words', () => {
  const store = createKeyStore();
  store.make('backup');
  const words = store.words('backup');
  const positions = store.challenge('backup');
  assert.equal(positions.length, 3);
  assert.equal(new Set(positions).size, 3);
  assert.ok(positions.every((p) => Number.isInteger(p) && p >= 1 && p <= 24));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
  const right = Object.fromEntries(positions.map((p) => [p, words[p - 1]]));
  const wrong = { ...right, [positions[0]]: words[positions[0] - 1] === 'zoo' ? 'abandon' : 'zoo' };
  assert.equal(store.check('backup', wrong), false);
  assert.equal(store.isChecked('backup'), false);
  assert.equal(store.check('backup', { [positions[0]]: right[positions[0]] }), false, 'all three are needed');
  assert.equal(store.check('backup', Object.fromEntries(Object.entries(right).map(([p, w]) => [p, ` ${w.toUpperCase()} `]))), true);
  assert.equal(store.isChecked('backup'), true);
  store.wipeAll();
});

test('positions are spread over all 24 words', () => {
  const store = createKeyStore();
  store.make('main');
  const seen = new Set();
  for (let i = 0; i < 300; i++) store.challenge('main').forEach((p) => seen.add(p));
  assert.equal(seen.size, 24);
  store.wipeAll();
});

test('a check without a challenge, or for a missing key, fails', () => {
  const store = createKeyStore();
  assert.throws(() => store.words('main'), KeyError);
  store.make('main');
  assert.equal(store.check('main', { 1: 'abandon', 2: 'abandon', 3: 'abandon' }), false);
  store.wipeAll();
});

test('making a key again replaces and wipes the old one, and undoes its check', () => {
  const store = createKeyStore();
  store.make('main');
  const old = store.peekForTest('main');
  const pos = store.challenge('main');
  const w = store.words('main');
  store.check('main', Object.fromEntries(pos.map((p) => [p, w[p - 1]])));
  store.make('main');
  assert.ok(isWiped(old));
  assert.equal(store.isChecked('main'), false);
  store.wipeAll();
});

test('withKeys hands over both keys and wipes them afterwards, even on an error', async () => {
  const store = createKeyStore();
  store.make('main');
  store.make('backup');
  let held;
  await store.withKeys(async (keys) => {
    held = keys;
    assert.equal(keys.main.publicKey.length, 2592);
  });
  assert.ok(isWiped(held.main) && isWiped(held.backup));
  assert.equal(store.size, 0);

  store.make('main');
  store.make('backup');
  await assert.rejects(store.withKeys(async (keys) => {
    held = keys;
    throw new Error('network down');
  }), /network down/);
  assert.ok(isWiped(held.main) && isWiped(held.backup));
  assert.equal(store.size, 0);
});

const checkKey = (store, which) => {
  const pos = store.challenge(which);
  const w = store.words(which);
  return store.check(which, Object.fromEntries(pos.map((p) => [p, w[p - 1]])));
};

test('use lends both keys for working out the move, keeps them, and needs both backups checked', async () => {
  const store = createKeyStore();
  store.make('main');
  store.make('backup');
  await assert.rejects(store.use(async () => {}), KeyError, 'no backup checked yet');
  checkKey(store, 'main');
  await assert.rejects(store.use(async () => {}), /backup/, 'the backup is not checked yet');
  checkKey(store, 'backup');
  const fp = await store.use(async ({ main, backup }) => [toHex(fingerprint(main.publicKey)), backup.publicKey.length]);
  assert.deepEqual(fp, [store.fingerprint('main'), 2592]);
  await assert.rejects(store.use(async () => { throw new Error('simulation failed'); }), /simulation failed/);
  assert.ok(!isWiped(store.peekForTest('main')) && !isWiped(store.peekForTest('backup')), 'still there for signing');
  assert.equal(store.size, 2);
  store.wipeAll();
});

test('useOne lends one checked key, keeps it until wiped, and refuses an unchecked or missing one', async () => {
  const store = createKeyStore();
  await assert.rejects(store.useOne('main', async () => {}), KeyError, 'not made');
  store.make('main');
  await assert.rejects(store.useOne('main', async () => {}), /backup first/, 'not checked');
  checkKey(store, 'main');
  const fp = await store.useOne('main', async (key) => toHex(fingerprint(key.publicKey)));
  assert.equal(fp, store.fingerprint('main'));
  await assert.rejects(store.useOne('main', async () => { throw new Error('not sent'); }), /not sent/);
  const key = store.peekForTest('main');
  assert.ok(!isWiped(key), 'kept for another try');
  store.wipe('main');
  assert.ok(isWiped(key));
  assert.equal(store.size, 0);
});

test('withKeys refuses when a key is missing', async () => {
  const store = createKeyStore();
  store.make('main');
  await assert.rejects(store.withKeys(async () => {}), KeyError);
  store.wipeAll();
});

test('a key loaded from its words is used for one action, then wiped', async () => {
  const k = newKey();
  const words = wordsFor(k.seed);
  let held;
  const out = await withKeyFromWords(words, async (key) => {
    held = key;
    return toHex(fingerprint(key.publicKey));
  });
  assert.equal(out, toHex(fingerprint(k.publicKey)));
  assert.ok(isWiped(held));
  await assert.rejects(withKeyFromWords(words, async (key) => {
    held = key;
    throw new Error('refused');
  }), /refused/);
  assert.ok(isWiped(held));
});

test('wipeKey zeroes the seed and the secret key', () => {
  const k = newKey();
  wipeKey(k);
  assert.ok(isWiped(k));
});

test('leaving the page wipes every key', () => {
  const store = createKeyStore();
  store.make('main');
  const k = store.peekForTest('main');
  const target = new EventTarget();
  const stop = wipeOnLeave(store, target);
  target.dispatchEvent(new Event('pagehide'));
  assert.ok(isWiped(k));
  assert.equal(store.size, 0);
  stop();
});

test('nothing in key handling writes to the console', (t) => {
  const spies = ['log', 'info', 'warn', 'error', 'debug', 'trace'].map((m) => t.mock.method(console, m));
  const store = createKeyStore();
  store.make('main');
  store.make('backup');
  const pos = store.challenge('main');
  store.check('main', Object.fromEntries(pos.map((p) => [p, 'wrong'])));
  store.words('backup');
  try { seedFrom('not words'); } catch { /* expected */ }
  store.wipeAll();
  assert.equal(spies.reduce((n, s) => n + s.mock.callCount(), 0), 0);
});

test('a key error never carries the words or the seed', () => {
  const words = wordsFor(new Uint8Array(32).fill(0x7f));
  for (const bad of [[...words.slice(0, 23), 'qwerty'], words.slice(0, 20)]) {
    try {
      seedFrom(bad);
      assert.fail('should throw');
    } catch (e) {
      assert.ok(e instanceof KeyError);
      for (const w of bad) if (w.length > 3) assert.ok(!e.message.includes(w), `message must not include "${w}"`);
    }
  }
});

test('the web app code never uses storage, cookies, the console or the network for keys', () => {
  // Every script file under web/src, found here, so a new one can't be left out.
  const files = fs.readdirSync(fileURLToPath(new URL('../src/', import.meta.url)), { recursive: true })
    .map(String).filter((f) => /\.(js|jsx|mjs)$/.test(f)).map((f) => f.replaceAll('\\', '/'));
  assert.ok(files.length >= 20 && files.includes('App.jsx') && files.includes('screens/KeyChange.jsx'), `found ${files.length} files under web/src`);
  for (const f of files) {
    const src = fs.readFileSync(fileURLToPath(new URL(`../src/${f}`, import.meta.url)), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const banned of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie', 'console.', 'fetch(', 'XMLHttpRequest', 'navigator.sendBeacon', 'location.hash', 'history.']) {
      assert.ok(!src.includes(banned), `${f} must not use ${banned}`);
    }
  }
});
