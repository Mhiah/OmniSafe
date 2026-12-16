// Browser proof: runs scripts/lib/omnisafe.mjs inside a web page, with no
// Node `Buffer` or `node:crypto`, and moves a throwaway testnet account into
// a new safe from the browser. Build and serve: npm run browser-proof
//
// The old account signs through `walletSigner`, the same interface a browser
// wallet gives the web app: the library sees only its public key and the
// signed transaction, never its secret key. Here that "wallet" is a clearly
// labelled testnet-only signer in this page, since wallet extensions can't be
// driven by a test. Throwaway keys only; the page shows public fingerprints only.
import { Address, TransactionBuilder } from '@stellar/stellar-sdk';
import { ml_dsa87 } from '@noble/post-quantum/ml-dsa.js';
import {
  Asset, CONTEXT, Keypair, Operation, TESTNET, checkApprovals, checkMigrateAuth, classic, fingerprint, fmt, fmtUnits, fromHex, fund,
  inventory, invoke, keyMessage, migrateAuthProblems, migrateOp, networkId, newKey, planXlm, safeAddressFor, setupMessage, signMl,
  spendFromSafe, toHex, tokenBalance, txUrl, walletSigner, xlmToken,
} from '../lib/omnisafe.mjs';
import vectors from '../test/vectors.json' with { type: 'json' };
import dep from '../../deployments/testnet.json' with { type: 'json' };

const out = { network: 'testnet', runIn: navigator.userAgent, started: new Date().toISOString(), mover: dep.mover, steps: [], checks: [] };
let failed = 0;
const log = document.getElementById('log');
const line = (s, cls) => {
  const el = document.createElement('div');
  if (cls) el.className = cls;
  el.textContent = s;
  log.append(el);
};
const link = (label, hash) => {
  const a = document.createElement('a');
  a.href = txUrl(hash);
  a.textContent = `${label}: ${hash.slice(0, 12)}…`;
  a.target = '_blank';
  log.append(a);
  out.steps.push({ step: label, hash });
};
const check = (name, ok, detail = '') => {
  out.checks.push({ check: name, pass: ok, detail });
  line(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`, ok ? 'pass' : 'fail');
  if (!ok) failed++;
};
const head = (s) => line(s, 'head');

async function run() {
  head('1. This page has no Node');
  check('no Buffer exists in this page, so nothing can be using it', typeof globalThis.Buffer === 'undefined');
  check('Web Crypto randomness is available', typeof globalThis.crypto?.getRandomValues === 'function');

  head('2. ML-DSA-87 in the browser');
  const k = newKey(new Uint8Array(32).fill(7));
  const msg = new TextEncoder().encode('move everything');
  const sig = signMl(k, msg);
  check('key and signature have the FIPS 204 sizes', k.publicKey.length === 2592 && sig.length === 4627, `${k.publicKey.length} and ${sig.length} bytes`);
  check('the signature verifies under the omnisafe/v1 context only', ml_dsa87.verify(sig, msg, k.publicKey, { context: CONTEXT }) && !ml_dsa87.verify(sig, msg, k.publicKey));
  const flipped = Uint8Array.from(sig);
  flipped[100] ^= 1;
  check('one flipped bit breaks it', !ml_dsa87.verify(flipped, msg, k.publicKey, { context: CONTEXT }));
  check('fresh keys come from fresh random seeds', toHex(newKey().seed) !== toHex(newKey().seed));

  head('3. Signed messages match the vectors the contracts check');
  const v = vectors;
  check('network id', toHex(networkId()) === v.networkId);
  check('setup', toHex(setupMessage(fromHex(v.setup.mainFingerprint), fromHex(v.setup.backupFingerprint), v.setup.recoveryDelay)) === v.setup.message);
  check('rotate', toHex(keyMessage(v.rotate.safe, 'rotate', v.rotate.nonce, fromHex(v.rotate.newFingerprint))) === v.rotate.message);
  const s = v.startBackupChange;
  const c = v.cancelBackupChange;
  check('backup change and its cancel',
    toHex(keyMessage(s.safe, 'start_backup_change', s.nonce, fromHex(s.newFingerprint))) === s.message
    && toHex(keyMessage(c.safe, 'cancel_backup_change', c.nonce, fromHex(c.pendingFingerprint))) === c.message);

  head('4. A real move on testnet, from this page');
  const issuer = Keypair.random();
  const ownerKeys = Keypair.random(); // the "wallet": testnet only, never handed to the library
  const relayer = Keypair.random();
  await Promise.all([issuer, ownerKeys, relayer].map((x) => fund(x.publicKey())));
  let walletCalls = 0;
  const owner = walletSigner(ownerKeys.publicKey(), async (xdrB64) => {
    walletCalls++;
    const tx = TransactionBuilder.fromXDR(xdrB64, TESTNET.passphrase);
    tx.sign(ownerKeys);
    return tx.toXDR();
  });
  const TUSD = new Asset('TUSD', issuer.publicKey());
  await classic(owner, [Operation.changeTrust({ asset: TUSD })]);
  await classic(issuer, [Operation.payment({ destination: owner.publicKey(), asset: TUSD, amount: '250' })]);
  await invoke(issuer, Operation.createStellarAssetContract({ asset: TUSD }));
  line(`old account ${owner.publicKey()} holds XLM and 250 TUSD`);

  const before = await inventory(owner.publicKey());
  check('nothing blocks a full move', before.blockers.length === 0, before.blockers.join('; '));
  const main = newKey();
  const backup = newKey();
  line(`main key fingerprint ${toHex(fingerprint(main.publicKey)).slice(0, 16)}…, backup ${toHex(fingerprint(backup.publicKey)).slice(0, 16)}…`);
  const safe = await safeAddressFor(dep.mover, owner.publicKey());
  line(`the new safe will be ${safe}`);
  const approvals = await checkApprovals(before.tokens, safe, owner.publicKey());
  check('every token can be received by the safe', approvals.blockers.length === 0, approvals.blockers.join('; '));

  const args = { mover: dep.mover, owner: owner.publicKey(), main, backup, recoveryDelay: 60, tokens: before.tokens.map((t) => t.contract) };
  const plan = await planXlm(args, before);
  const wanted = { mover: dep.mover, owner: owner.publicKey(), safe, amounts: new Map(before.tokens.map((t) => [t.contract, t.balance])), xlmAmount: plan.amount };
  const callsBefore = walletCalls;
  const moved = await invoke(owner, migrateOp({ ...args, xlmAmount: plan.amount }), { checkSimulation: checkMigrateAuth(wanted) });
  link('move', moved.hash);
  check('the wallet signed the move once, and the library never held its secret key', walletCalls - callsBefore === 1);
  const problems = migrateAuthProblems(moved.sim.result.auth, wanted);
  check('the one signature authorized only the move', problems.length === 0, problems.join('; '));
  const after = await inventory(owner.publicKey());
  const t = before.tokens[0];
  const inSafe = await tokenBalance(t.contract, safe, relayer.publicKey());
  const left = after.tokens.find((x) => x.contract === t.contract)?.balance ?? 0n;
  check(`${t.code}: all of it is in the safe, none left`, inSafe === t.balance && left === 0n, `${fmtUnits(inSafe)} in safe, ${fmtUnits(left)} left`);
  const safeXlm = await tokenBalance(xlmToken(), safe, relayer.publicKey());
  check('XLM above the reserve is in the safe', safeXlm === plan.amount, `${fmt(safeXlm)} XLM`);

  head('5. Spending from the safe, signed in this page');
  const amount = 10n * 10_000_000n;
  const ok = await spendFromSafe({ safe, token: xlmToken(), to: relayer.publicKey(), amount, key: main, feePayer: relayer });
  link('spend with the main key', ok.hash);
  check('the main key can spend', ok.status === 'SUCCESS');
  const bad = await spendFromSafe({ safe, token: xlmToken(), to: relayer.publicKey(), amount, key: backup, goodKey: main, feePayer: relayer, expectFailure: true });
  link('spend with the wrong key', bad.hash);
  check('the wrong key is refused on-chain with the safe\'s WrongKey error (#1)', bad.status === 'FAILED' && bad.errorCode === 1, `${bad.status}, error #${bad.errorCode}`);
  out.safe = safe;
  out.oldAccount = owner.publicKey();
}

try {
  await run();
} catch (e) {
  check('the run finished without an error', false, String(e?.message ?? e).slice(0, 300));
}
out.finished = new Date().toISOString();
out.result = failed === 0 ? `all ${out.checks.length} checks passed` : `${failed} of ${out.checks.length} checks failed`;
line(out.result, failed === 0 ? 'pass head' : 'fail head');
document.getElementById('evidence').textContent = JSON.stringify(out, null, 2);
document.body.dataset.done = failed === 0 ? 'pass' : 'fail';
