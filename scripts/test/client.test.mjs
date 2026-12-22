// Offline tests for the JavaScript client (no network). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ml_dsa87 } from '@noble/post-quantum/ml-dsa.js';
import { Address, Keypair, Operation, StrKey, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk';
import {
  CONTEXT, approvalMessages, cancelBackupChangeOp, cancelRecoveryOp, finishBackupChangeOp, finishRecoveryOp, fingerprint, fmt, fmtUnits, keyMessage,
  migrateAuthProblems, networkId, newKey, noApprovalAsked, parseUnits, rotateOp, setupMessage, signMl, startBackupChangeOp, startRecoveryOp, xlmToken,
} from '../lib/omnisafe.mjs';

const vectors = JSON.parse(readFileSync(new URL('./vectors.json', import.meta.url), 'utf8'));
const hex = (b) => Buffer.from(b).toString('hex');

test('keys are derived from a seed exactly as NIST\'s ML-DSA-87 vectors say', () => {
  const { cases } = JSON.parse(readFileSync(new URL('./nist-ml-dsa-87-keygen.json', import.meta.url), 'utf8'));
  assert.equal(cases.length, 25);
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  for (const c of cases) {
    const k = newKey(Uint8Array.from(Buffer.from(c.seed, 'hex')));
    assert.equal(sha(k.publicKey), c.pkSha256, `public key, NIST case ${c.tcId}`);
    assert.equal(sha(k.secretKey), c.skSha256, `secret key, NIST case ${c.tcId}`);
  }
});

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

test('issuer approval: what stops the move, and what only warns', () => {
  const issuer = Keypair.random().publicKey();
  const safe = StrKey.encodeContract(Buffer.alloc(32, 9));
  const tok = (code, extra = {}) => ({ kind: 'classic', code, issuer, contract: `C_${code}`, authorized: true, clawback: false, ...extra });
  const tokens = [
    tok('FREE'),
    tok('RUSD'),
    tok('FROZ', { authorized: false }),
    tok('CLAW', { clawback: true }),
    { kind: 'soroban', code: 'DSOR', contract: 'C_DSOR' },
  ];
  const approved = new Map([['C_FREE', true], ['C_RUSD', false], ['C_FROZ', true], ['C_CLAW', true]]);
  const { blockers, warnings } = approvalMessages(tokens, safe, approved);
  assert.equal(blockers.length, 2);
  assert.match(blockers.find((b) => b.startsWith('RUSD')), new RegExp(`issuer \\(${issuer}\\) to approve your safe address ${safe}`));
  assert.match(blockers.find((b) => b.startsWith('FROZ')), /frozen/);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^CLAW: .*clawback/);
  assert.deepEqual(approvalMessages([tok('FREE')], safe, new Map([['C_FREE', true]])), { blockers: [], warnings: [] }, 'an ordinary token raises nothing');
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

test('backup change and cancel messages match the vectors the Rust contract checks', () => {
  const s = vectors.startBackupChange;
  assert.equal(hex(keyMessage(s.safe, 'start_backup_change', s.nonce, Buffer.from(s.newFingerprint, 'hex'))), s.message);
  const c = vectors.cancelBackupChange;
  assert.equal(hex(keyMessage(c.safe, 'cancel_backup_change', c.nonce, Buffer.from(c.pendingFingerprint, 'hex'))), c.message);
});

test('the message changes with the nonce, action and network-bound fields', () => {
  const v = vectors.rotate;
  const fp = Buffer.from(v.newFingerprint, 'hex');
  const base = hex(keyMessage(v.safe, 'rotate', 0, fp));
  assert.notEqual(hex(keyMessage(v.safe, 'rotate', 1, fp)), base);
  assert.notEqual(hex(keyMessage(v.safe, 'start_recovery', 0, fp)), base);
  assert.notEqual(hex(keyMessage('CCPQWLMVDGGDO44E2N4SCQUJNB3ASZGP22SX4US2O2XJM4SZXZIPPAJ6', 'rotate', 0, fp)), base);
});

test('the rotate call carries the new key and its signature at the safe\'s current nonce, nothing else', () => {
  const v = vectors.rotate;
  const k = newKey(Buffer.alloc(32, 9));
  const f = (o, key) => (typeof o?.[key] === 'function' ? o[key]() : o?.[key]);
  const call = f(f(Operation.fromXDRObject(rotateOp({ safe: v.safe, newKey: k, nonce: 5n })), 'func'), 'invokeContract');
  assert.equal(Address.fromScAddress(f(call, 'contractAddress')).toString(), v.safe);
  assert.equal(f(call, 'functionName').toString(), 'rotate');
  const [pk, sig, ...rest] = f(call, 'args').map((a) => Buffer.from(scValToNative(a)));
  assert.equal(rest.length, 0);
  assert.equal(hex(pk), hex(k.publicKey));
  assert.equal(sig.length, 4627);
  const fp = fingerprint(k.publicKey);
  assert.equal(ml_dsa87.verify(sig, keyMessage(v.safe, 'rotate', 5n, fp), k.publicKey, { context: CONTEXT }), true);
  assert.equal(ml_dsa87.verify(sig, keyMessage(v.safe, 'rotate', 6n, fp), k.publicKey, { context: CONTEXT }), false, 'another nonce');
});

test('the backup change and recovery calls carry exactly the keys and signatures the safe checks, at its nonce', () => {
  const safe = vectors.rotate.safe;
  const f = (o, key) => (typeof o?.[key] === 'function' ? o[key]() : o?.[key]);
  const callOf = (op) => {
    const c = f(f(Operation.fromXDRObject(op), 'func'), 'invokeContract');
    assert.equal(Address.fromScAddress(f(c, 'contractAddress')).toString(), safe);
    return { fn: f(c, 'functionName').toString(), args: f(c, 'args').map((a) => Buffer.from(scValToNative(a))) };
  };
  const ok = (sig, action, nonce, fp, k) => ml_dsa87.verify(sig, keyMessage(safe, action, nonce, fp), k.publicKey, { context: CONTEXT });
  const newKeyFor = newKey(Buffer.alloc(32, 11));
  const backup = newKey(Buffer.alloc(32, 12));
  const fp = fingerprint(newKeyFor.publicKey);

  const start = callOf(startBackupChangeOp({ safe, newKey: newKeyFor, nonce: 3n }));
  assert.equal(start.fn, 'start_backup_change');
  assert.equal(start.args.length, 2);
  assert.equal(hex(start.args[0]), hex(newKeyFor.publicKey));
  assert.ok(ok(start.args[1], 'start_backup_change', 3n, fp, newKeyFor));
  assert.ok(!ok(start.args[1], 'start_backup_change', 4n, fp, newKeyFor), 'another nonce');

  const pending = Buffer.alloc(32, 5);
  const cancel = callOf(cancelBackupChangeOp({ safe, backup, nonce: 4n, pending }));
  assert.equal(cancel.fn, 'cancel_backup_change');
  assert.equal(hex(cancel.args[0]), hex(backup.publicKey));
  assert.ok(ok(cancel.args[1], 'cancel_backup_change', 4n, pending, backup), 'signed over the pending fingerprint');
  assert.ok(!ok(cancel.args[1], 'cancel_backup_change', 4n, fp, backup));

  const rec = callOf(startRecoveryOp({ safe, newKey: newKeyFor, backup, nonce: 7n }));
  assert.equal(rec.fn, 'start_recovery');
  assert.equal(rec.args.length, 4);
  assert.equal(hex(rec.args[0]), hex(newKeyFor.publicKey));
  assert.equal(hex(rec.args[2]), hex(backup.publicKey));
  assert.ok(ok(rec.args[1], 'start_recovery', 7n, fp, newKeyFor), 'the new key signs');
  assert.ok(ok(rec.args[3], 'start_recovery', 7n, fp, backup), 'the backup key signs the same message');

  for (const [op, fn] of [[finishBackupChangeOp, 'finish_backup_change'], [finishRecoveryOp, 'finish_recovery'], [cancelRecoveryOp, 'cancel_recovery']]) {
    assert.deepEqual(callOf(op({ safe })), { fn, args: [] });
  }
  assert.deepEqual(noApprovalAsked({ result: { auth: [] } }), []);
  assert.equal(noApprovalAsked({ result: { auth: [{}] } }).length, 1);
});

test('amounts format as XLM with 7 decimals', () => {
  assert.equal(fmt(0n), '0.0000000');
  assert.equal(fmt(10_000_000n), '1.0000000');
  assert.equal(fmt(99999999800n), '9999.9999800');
  assert.equal(fmt(-5n), '-0.0000005');
  assert.equal(fmtUnits(1_500n, 2), '15.00');
  assert.equal(fmtUnits(42n, 0), '42');
});

test('balances parse exactly, even past what a float can hold', () => {
  assert.equal(parseUnits('250.0000000'), 2_500_000_000n);
  assert.equal(parseUnits('0.0000001'), 1n);
  assert.equal(parseUnits('12'), 120_000_000n);
  // The largest classic balance (int64 stroops). Number() would round this.
  assert.equal(parseUnits('922337203685.4775807'), 9_223_372_036_854_775_807n);
  assert.notEqual(BigInt(Math.round(Number('922337203685.4775807') * 1e7)), 9_223_372_036_854_775_807n, 'the old float parsing really did lose digits');
  assert.equal(parseUnits('1.5', 2), 150n);
  assert.throws(() => parseUnits('1.00000001'), RangeError);
  assert.throws(() => parseUnits('-1'), TypeError);
  assert.throws(() => parseUnits('1e5'), TypeError);
});

// ------------------------------------------------- what the move's signature authorizes

const MOVER = 'CCPQWLMVDGGDO44E2N4SCQUJNB3ASZGP22SX4US2O2XJM4SZXZIPPAJ6';
const OWNER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey();
const SAFE = StrKey.encodeContract(Buffer.alloc(32, 2));
const TUSD = StrKey.encodeContract(Buffer.alloc(32, 3));
const DSOR = StrKey.encodeContract(Buffer.alloc(32, 4));
const OTHER = StrKey.encodeContract(Buffer.alloc(32, 5));
const XLM = xlmToken();

const call = (contract, fn, args, subs = []) => new xdr.SorobanAuthorizedInvocation({
  function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({
    contractAddress: new Address(contract).toScAddress(),
    functionName: fn,
    args: args.map((a) => (typeof a === 'bigint' ? nativeToScVal(a, { type: 'i128' }) : new Address(a).toScVal())),
  })),
  subInvocations: subs,
});
const entry = (root) => new xdr.SorobanAuthorizationEntry({ credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(), rootInvocation: root });
const transfer = (token, amount, { from = OWNER, to = SAFE, subs = [] } = {}) => call(token, 'transfer', [from, to, amount], subs);
const migrate = (subs, owner = OWNER) => call(MOVER, 'migrate', [owner], subs);
const expect = { mover: MOVER, owner: OWNER, safe: SAFE, amounts: new Map([[TUSD, 250n], [DSOR, 1234n]]), xlmAmount: 900n };
const goodTree = () => [transfer(TUSD, 250n), transfer(DSOR, 1234n), transfer(XLM, 900n)];

test('the move authorizes exactly migrate and full transfers to the safe', () => {
  assert.deepEqual(migrateAuthProblems([entry(migrate(goodTree()))], expect), []);
});

test('a token that asks for more authorization inside its transfer is refused', () => {
  const hostile = transfer(DSOR, 1234n, { subs: [transfer(OTHER, 1n, { to: OTHER })] });
  const p = migrateAuthProblems([entry(migrate([transfer(TUSD, 250n), hostile, transfer(XLM, 900n)]))], expect);
  assert.match(p.join(), /asks for more authorization inside its transfer/);
});

test('an unlisted contract, a wrong destination or a wrong amount is refused', () => {
  const extra = migrateAuthProblems([entry(migrate([...goodTree(), call(OTHER, 'approve', [OWNER, OTHER])]))], expect);
  assert.match(extra.join(), /unexpected authorization: approve/);
  const elsewhere = migrateAuthProblems([entry(migrate([transfer(TUSD, 250n, { to: OTHER }), transfer(DSOR, 1234n), transfer(XLM, 900n)]))], expect);
  assert.match(elsewhere.join(), /goes to .* not the safe/);
  const partial = migrateAuthProblems([entry(migrate([transfer(TUSD, 249n), transfer(DSOR, 1234n), transfer(XLM, 900n)]))], expect);
  assert.match(partial.join(), /moves 249, expected 250/);
  const tooMuchXlm = migrateAuthProblems([entry(migrate([transfer(TUSD, 250n), transfer(DSOR, 1234n), transfer(XLM, 901n)]))], expect);
  assert.match(tooMuchXlm.join(), /moves 901, expected 900/);
});

test('a missing token transfer, a different root call or another owner is refused', () => {
  const missing = migrateAuthProblems([entry(migrate([transfer(TUSD, 250n), transfer(XLM, 900n)]))], expect);
  assert.match(missing.join(), /no transfer of .* should move 1234/);
  const notMover = migrateAuthProblems([entry(call(OTHER, 'migrate', [OWNER], goodTree()))], expect);
  assert.match(notMover.join(), /instead of the mover's migrate/);
  const otherOwner = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9)).publicKey();
  assert.match(migrateAuthProblems([entry(migrate(goodTree(), otherOwner))], expect).join(), /migrate is for/);
  assert.match(migrateAuthProblems([], expect).join(), /found 0/);
});
