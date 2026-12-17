// The web app's key handling. Keys live in this module's memory and nowhere
// else: no storage, no cookies, no console, no network. Each key is backed up
// as the 24 BIP39 words of its 32-byte seed, which the user writes on paper
// and proves by typing three of them back. Keys are wiped (zeroed) after use,
// when replaced, on reset and when the page is left.
import { entropyToMnemonic, mnemonicToEntropy } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { fingerprint, newKey, toHex } from '../../scripts/lib/omnisafe.mjs';

export class KeyError extends Error {}

const NAMES = ['main', 'backup'];
const SEED_BYTES = 32;
const WORDS = 24;
const CHECKS = 3;
const words = new Set(wordlist);

/** Zeroes a key's seed and secret key in place. */
export function wipeKey(key) {
  key?.seed?.fill(0);
  key?.secretKey?.fill(0);
}

/** The 24 words for a 32-byte seed. */
export function wordsFor(seed) {
  if (!(seed instanceof Uint8Array) || seed.length !== SEED_BYTES) throw new KeyError('a seed is 32 bytes');
  return entropyToMnemonic(seed, wordlist).split(' ');
}

/**
 * The seed back from its 24 words, given as an array or as typed text.
 * Spaces and capitals don't matter; anything else that is wrong is refused.
 * Errors never repeat the words.
 */
export function seedFrom(input) {
  const list = (Array.isArray(input) ? input.join(' ') : String(input ?? '')).trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (list.length !== WORDS) throw new KeyError(`a backup is ${WORDS} words; this has ${list.length}`);
  const unknown = list.map((w, i) => (words.has(w) ? 0 : i + 1)).filter(Boolean);
  if (unknown.length) throw new KeyError(`word ${unknown.join(', ')} is not a backup word: check the spelling`);
  try {
    return mnemonicToEntropy(list.join(' '), wordlist);
  } catch {
    throw new KeyError('these words don\'t make a valid backup: one may be wrong or out of order');
  }
}

/** Runs `fn(key)` with the key from 24 words, then wipes it, also on an error. */
export async function withKeyFromWords(input, fn) {
  const seed = seedFrom(input);
  const key = newKey(seed);
  seed.fill(0);
  try {
    return await fn(key);
  } finally {
    wipeKey(key);
  }
}

/** A uniform random integer in [0, n), from `random` bytes, by rejection. */
function randomBelow(n, random) {
  const limit = 256 - (256 % n);
  for (;;) {
    for (const b of random(16)) if (b < limit) return b % n;
  }
}

/**
 * The page's keys. `random(n)` must return n cryptographically secure bytes;
 * by default it is Web Crypto's getRandomValues (from `crypto`, normally the
 * browser's own).
 */
export function createKeyStore({ random, crypto = globalThis.crypto } = {}) {
  const rand = random ?? ((n) => {
    if (typeof crypto?.getRandomValues !== 'function') throw new KeyError('this browser has no secure randomness (crypto.getRandomValues)');
    return crypto.getRandomValues(new Uint8Array(n));
  });
  const held = new Map(); // name -> { key, checked, challenge }
  const name = (which) => {
    if (!NAMES.includes(which)) throw new KeyError(`no such key: ${which}`);
    return which;
  };
  const entry = (which) => {
    const e = held.get(name(which));
    if (!e) throw new KeyError(`the ${which} key has not been made`);
    return e;
  };
  const wipe = (which) => {
    const e = held.get(which);
    if (e) wipeKey(e.key);
    held.delete(which);
  };

  return {
    /** Makes (or replaces) a key from a fresh random seed. Returns its fingerprint as hex. */
    make(which) {
      name(which);
      const seed = rand(SEED_BYTES);
      if (!(seed instanceof Uint8Array) || seed.length !== SEED_BYTES) throw new KeyError('the randomness source gave the wrong number of bytes');
      if (seed.every((x) => x === 0)) throw new KeyError('the randomness source gave all zeros');
      wipe(which);
      const key = newKey(seed);
      seed.fill(0);
      held.set(which, { key, checked: false, challenge: null });
      return toHex(fingerprint(key.publicKey));
    },
    fingerprint: (which) => toHex(fingerprint(entry(which).key.publicKey)),
    /** The 24 words, only when the user asks to see them. */
    words: (which) => wordsFor(entry(which).key.seed),
    /** Three different random word positions (1 to 24, in order) to type back. */
    challenge(which) {
      const e = entry(which);
      const picked = new Set();
      while (picked.size < CHECKS) picked.add(randomBelow(WORDS, rand) + 1);
      e.challenge = [...picked].sort((a, b) => a - b);
      return [...e.challenge];
    },
    /** True, and the key counts as saved, only if every asked position has its right word. */
    check(which, answers) {
      const e = entry(which);
      if (!e.challenge) return false;
      const list = wordsFor(e.key.seed);
      const ok = e.challenge.every((p) => String(answers?.[p] ?? '').trim().toLowerCase() === list[p - 1]);
      if (ok) e.checked = true;
      return ok;
    },
    isChecked: (which) => held.get(name(which))?.checked === true,
    /**
     * Runs `fn({ main, backup })` and keeps both keys: for working out the
     * move (its fee needs the keys' signatures) before it is signed. Both
     * backups must be checked first.
     */
    async use(fn) {
      const missing = NAMES.filter((k) => !held.get(k)?.checked);
      if (missing.length) throw new KeyError(`check the ${missing.join(' and ')} key backup first`);
      return fn({ main: entry('main').key, backup: entry('backup').key });
    },
    /**
     * Runs `fn(key)` with one key whose backup is checked, and keeps it: for
     * a new key that takes over in the safe (screen 8), so a call that
     * didn't go through can be tried again. Wipe it once the safe has it.
     */
    async useOne(which, fn) {
      if (!held.get(name(which))?.checked) throw new KeyError(`check the new ${which} key's backup first`);
      return fn(entry(which).key);
    },
    /** Runs `fn({ main, backup })`, then wipes both keys, also on an error. */
    async withKeys(fn) {
      const main = entry('main').key;
      const backup = entry('backup').key;
      try {
        return await fn({ main, backup });
      } finally {
        wipe('main');
        wipe('backup');
      }
    },
    wipe: (which) => wipe(name(which)),
    wipeAll: () => NAMES.forEach(wipe),
    get size() {
      return held.size;
    },
    /** Tests only: the key object, to check that it gets wiped. */
    peekForTest: (which) => entry(which).key,
  };
}

/** Wipes every key in `store` when the page is left. Returns a function that stops this. */
export function wipeOnLeave(store, target = globalThis) {
  const onLeave = () => store.wipeAll();
  target.addEventListener('pagehide', onLeave);
  return () => target.removeEventListener('pagehide', onLeave);
}
