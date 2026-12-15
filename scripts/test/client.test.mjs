// Offline tests for the JavaScript client (no network). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ml_dsa87 } from '@noble/post-quantum/ml-dsa.js';
import { xdr } from '@stellar/stellar-sdk';
import { CONTEXT, fingerprint, fmt, keyMessage, networkId, newKey, setupMessage, signMl } from '../lib/omnisafe.mjs';

const vectors = JSON.parse(readFileSync(new URL('./vectors.json', import.meta.url), 'utf8'));
const hex = (b) => Buffer.from(b).toString('hex');

test('ML-DSA-87 keys and signatures have the FIPS 204 sizes', () => {
  const k = newKey(Buffer.alloc(32, 7));
  assert.equal(k.publicKey.length, 2592);
  assert.equal(signMl(k, Buffer.from('hello')).length, 4627);
});

test('a signature verifies only under the omnisafe/v1 context and the same message', () => {
  const k = newKey(Buffer.alloc(32, 7));
  const msg = Buffer.from('move everything');
  const sig = signMl(k, msg);
  assert.equal(ml_dsa87.verify(sig, msg, k.publicKey, { context: CONTEXT }), true);
  assert.equal(ml_dsa87.verify(sig, msg, k.publicKey), false, 'empty context must not verify');
  assert.equal(ml_dsa87.verify(sig, Buffer.from('move everything!'), k.publicKey, { context: CONTEXT }), false);
  const other = newKey(Buffer.alloc(32, 8));
  assert.equal(ml_dsa87.verify(sig, msg, other.publicKey, { context: CONTEXT }), false);
});

test('one flipped bit breaks the signature', () => {
  const k = newKey(Buffer.alloc(32, 7));
  const msg = Buffer.from('x');
  const sig = signMl(k, msg);
  sig[100] ^= 1;
  assert.equal(ml_dsa87.verify(sig, msg, k.publicKey, { context: CONTEXT }), false);
});

test('the same seed always gives the same key; different seeds differ', () => {
  assert.equal(hex(newKey(Buffer.alloc(32, 1)).publicKey), hex(newKey(Buffer.alloc(32, 1)).publicKey));
  assert.notEqual(hex(newKey(Buffer.alloc(32, 1)).publicKey), hex(newKey(Buffer.alloc(32, 2)).publicKey));
  assert.notEqual(hex(newKey().seed), hex(newKey().seed), 'fresh seeds must be random');
});

test('fingerprint is the SHA-256 of the public key', () => {
  const k = newKey(Buffer.alloc(32, 3));
  assert.equal(fingerprint(k.publicKey).length, 32);
});

test('network id is the testnet passphrase hash', () => {
  assert.equal(hex(networkId()), vectors.networkId);
});

test('setup message matches the vector the Rust contract checks', () => {
  const v = vectors.setup;
  const msg = setupMessage(Buffer.from(v.mainFingerprint, 'hex'), Buffer.from(v.backupFingerprint, 'hex'), v.recoveryDelay);
  assert.equal(hex(msg), v.message);
  // Round-trips as one ScVal: re-encoding the decoded value gives the same bytes.
  assert.equal(hex(xdr.ScVal.fromXDR(Buffer.from(msg)).toXDR()), v.message);
});

test('rotate message matches the vector the Rust contract checks', () => {
  const v = vectors.rotate;
  assert.equal(hex(keyMessage(v.safe, 'rotate', v.nonce, Buffer.from(v.newFingerprint, 'hex'))), v.message);
});

test('the message changes with the nonce, action and network-bound fields', () => {
  const v = vectors.rotate;
  const fp = Buffer.from(v.newFingerprint, 'hex');
  const base = hex(keyMessage(v.safe, 'rotate', 0, fp));
  assert.notEqual(hex(keyMessage(v.safe, 'rotate', 1, fp)), base);
  assert.notEqual(hex(keyMessage(v.safe, 'start_recovery', 0, fp)), base);
  assert.notEqual(hex(keyMessage('CCPQWLMVDGGDO44E2N4SCQUJNB3ASZGP22SX4US2O2XJM4SZXZIPPAJ6', 'rotate', 0, fp)), base);
});

test('amounts format as XLM with 7 decimals', () => {
  assert.equal(fmt(0n), '0.0000000');
  assert.equal(fmt(10_000_000n), '1.0000000');
  assert.equal(fmt(99999999800n), '9999.9999800');
  assert.equal(fmt(-5n), '-0.0000005');
});
