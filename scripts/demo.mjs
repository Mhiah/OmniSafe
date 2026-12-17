// OmniSafe end-to-end demo on Stellar testnet. One command: `npm run demo`.
//
// 1. Makes an "old" account holding XLM, two classic tokens and one token that
//    lives only on Soroban (no trustline, so Horizon doesn't list it).
// 2. Lists everything it holds.
// 3. Makes the owner's ML-DSA-87 main and backup keys.
// 4. Checks that every token can reach the safe (no issuer approval missing)
//    and exactly what the old account's signature would authorize, then
//    moves everything into a new safe with ONE signature from the old account.
// 5. Spends from the safe with the main key (accepted) and the backup key (refused on-chain).
// 6. Closes the old account. Its last XLM, which can't go to a contract, goes to a G... address.
// 7. Checks automatically that nothing was left behind, reading the Soroban
//    token on-chain (closing an account doesn't remove it).
// 8. Runs every key change on the safe: rotate; a backup change cancelled by
//    the backup key; a recovery cancelled by the main key; a backup change and
//    a recovery each finished after the wait; then spends with the recovered
//    key and shows the replaced key refused. Saves every hash to docs/evidence/.
//
// 9. Writes a migration record (scripts/lib/record.mjs) to
//    docs/evidence/record-latest.json. With `--publish` (npm run demo:publish)
//    it also pushes it to github.com/Mhiah/omnisafe-records, which needs push
//    rights to that repo.
//
// Throwaway keys and test XLM only. Nothing is read from or written to your own wallet.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { buildRecord } from './lib/record.mjs';
import { Address, Contract, nativeToScVal } from '@stellar/stellar-sdk';
import {
  Asset, Keypair, Operation, TESTNET, cancelBackupChange, checkApprovals, cancelRecovery, checkMigrateAuth, classic, closeOps,
  LEDGERS_PER_DAY, deployDemoToken, toHex, deployMover, deploymentEntries, finishBackupChange, keepAlive, ledgersLeft, finishRecovery, fingerprint, fmt, fmtUnits, fund,
  inventory, invoke, migrateAuthProblems, migrateOp, newKey, planXlm, read, rotateMain, safeAddressFor, safeState,
  spendFromSafe, startBackupChange, startRecovery, tokenBalance, txUrl, uploadWasm, whenReady, xlmToken,
} from './lib/omnisafe.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const DEPLOY_FILE = `${ROOT}deployments/testnet.json`;
const RECOVERY_DELAY = 60; // seconds; a real owner would choose days
const evidence = { network: 'testnet', started: new Date().toISOString(), steps: [], checks: [] };
let failed = 0;

const line = (s = '') => console.log(s);
const head = (n, s) => line(`\n${n}. ${s}`);
const step = (name, data) => {
  evidence.steps.push({ step: name, ...data });
  if (data.hash) line(`   tx ${txUrl(data.hash)}`);
};
const check = (name, ok, detail = '') => {
  evidence.checks.push({ check: name, pass: ok, detail });
  line(`   ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failed++;
};

// ------------------------------------------------------------------ deploy
async function contracts(deployer) {
  const safeWasm = readFileSync(`${ROOT}target/wasm32v1-none/release/omnisafe_safe.wasm`);
  const moverWasm = readFileSync(`${ROOT}target/wasm32v1-none/release/omnisafe_mover.wasm`);
  const localSafeHash = createHash('sha256').update(safeWasm).digest('hex');
  if (existsSync(DEPLOY_FILE)) {
    const d = JSON.parse(readFileSync(DEPLOY_FILE, 'utf8'));
    if (d.safeWasmHash !== localSafeHash) {
      line('   your built safe differs from the saved deployment; deploying your build');
    } else {
      try {
        await read(d.mover, 'safe_address', [new Address(deployer.publicKey()).toScVal()], deployer.publicKey());
        line(`   using the deployed mover ${d.mover}`);
        return d;
      } catch {
        line('   saved deployment not found on testnet (testnet may have reset); deploying again');
      }
    }
  }
  const s = await uploadWasm(deployer, safeWasm);
  const m = await uploadWasm(deployer, moverWasm);
  const d = await deployMover(deployer, m.wasmHash, s.wasmHash);
  const out = {
    network: 'testnet',
    deployed: new Date().toISOString(),
    mover: d.mover,
    safeWasmHash: toHex(s.wasmHash),
    moverWasmHash: toHex(m.wasmHash),
    xlmToken: xlmToken(),
    transactions: { uploadSafe: s.hash, uploadMover: m.hash, deployMover: d.hash },
  };
  const e = await keepAlive(deployer, out);
  out.transactions.keepAlive = e.hash;
  mkdirSync(`${ROOT}deployments`, { recursive: true });
  writeFileSync(DEPLOY_FILE, JSON.stringify(out, null, 2) + '\n');
  line(`   deployed the mover ${d.mover}`);
  return out;
}

/**
 * The mover's code and record and the safe code are shared by every user.
 * If any has under `minDays` left, extend all of them to the most the
 * network allows (anyone may pay for this), and record it.
 */
const MIN_DAYS = 60;
async function ensureAlive(payer, d) {
  const entries = deploymentEntries(d);
  const days = async () => (await ledgersLeft(entries.map((e) => e.key))).map((l) => (l === null ? null : l / LEDGERS_PER_DAY));
  let left = await days();
  line(`   lifetime left: ${entries.map((e, i) => `${e.name} ${left[i] === null ? 'archived' : `${left[i].toFixed(1)} days`}`).join(', ')}`);
  if (left.some((x) => x === null || x < MIN_DAYS)) {
    const e = await keepAlive(payer, d);
    left = await days();
    line(`   extended all three to ${(e.extendTo / LEDGERS_PER_DAY).toFixed(0)} days`);
    step('keep the deployment alive', { hash: e.hash, fee: e.fee.toString() });
    d.transactions.keepAlive = e.hash;
    writeFileSync(DEPLOY_FILE, JSON.stringify(d, null, 2) + '\n');
  }
  check(`the mover and the safe code have at least ${MIN_DAYS} days of lifetime left`, left.every((x) => x !== null && x >= MIN_DAYS),
    left.map((x) => (x === null ? 'archived' : `${x.toFixed(1)} d`)).join(', '));
}

function table(rows) {
  const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
  rows.forEach((r, j) => {
    line('   ' + r.map((c, i) => String(c).padEnd(w[i])).join('   '));
    if (j === 0) line('   ' + w.map((x) => '-'.repeat(x)).join('   '));
  });
}

// --------------------------------------------------------------------- run
const deployer = Keypair.random();
const issuer = Keypair.random();
const owner = Keypair.random();
const relayer = Keypair.random(); // pays fees for safe spends; also stands in for "an address you choose"

head(0, 'Setting up throwaway testnet accounts and the OmniSafe contracts');
await Promise.all([deployer, issuer, owner, relayer].map((k) => fund(k.publicKey())));
const dep = await contracts(deployer);
evidence.mover = dep.mover;
await ensureAlive(deployer, dep);

// An everyday account: XLM plus two tokens.
const TUSD = new Asset('TUSD', issuer.publicKey());
const TEUR = new Asset('TEUR', issuer.publicKey());
await classic(owner, [Operation.changeTrust({ asset: TUSD }), Operation.changeTrust({ asset: TEUR })]);
await classic(issuer, [
  Operation.payment({ destination: owner.publicKey(), asset: TUSD, amount: '250' }),
  Operation.payment({ destination: owner.publicKey(), asset: TEUR, amount: '90' }),
]);
for (const a of [TUSD, TEUR]) await invoke(issuer, Operation.createStellarAssetContract({ asset: a }));

// And a token that lives only on Soroban: no classic asset, no trustline.
const demoWasm = readFileSync(`${ROOT}target/wasm32v1-none/release/omnisafe_demo_token.wasm`);
const up = await uploadWasm(issuer, demoWasm);
const dsorDeploy = await deployDemoToken(issuer, up.wasmHash, { name: 'Demo Soroban Token', symbol: 'DSOR' });
const DSOR = dsorDeploy.token;
const DSOR_AMOUNT = 12_345_678_901n; // 1234.5678901 DSOR
const minted = await invoke(issuer, new Contract(DSOR).call('mint', new Address(owner.publicKey()).toScVal(), nativeToScVal(DSOR_AMOUNT, { type: 'i128' })));
evidence.sorobanToken = { contract: DSOR, wasmHash: toHex(up.wasmHash), deploy: dsorDeploy.hash, mint: minted.hash };
line(`   old account ${owner.publicKey()}`);
line(`   it also holds DSOR, a token that lives only on Soroban: ${DSOR} (contracts/demo-token, demo only)`);
const listed = [DSOR]; // what the owner adds by contract ID; the web app asks for these

head(1, 'Everything the old account holds');
const before = await inventory(owner.publicKey(), { sorobanTokens: listed });
const where = (t) => (t.kind === 'classic' ? 'classic asset (trustline, listed by Horizon)' : 'Soroban only (no trustline, read from its contract)');
table([
  ['asset', 'amount', 'where it lives'],
  ['XLM', fmt(before.xlm), 'the account itself'],
  ...before.tokens.map((t) => [t.code, fmtUnits(t.balance, t.decimals), where(t)]),
]);
line(`   Stellar requires this account to keep ${fmt(before.minBalance)} XLM while it is open.`);
check('nothing that blocks a full move (offers, pools, unclaimed balances, extra signers...)', before.blockers.length === 0, before.blockers.join('; '));
const horizonOnly = await inventory(owner.publicKey());
check('DSOR is found even though Horizon\'s balance list does not show it',
  !horizonOnly.tokens.some((t) => t.contract === DSOR) && before.tokens.some((t) => t.contract === DSOR && t.balance === DSOR_AMOUNT),
  `Horizon lists ${horizonOnly.tokens.map((t) => t.code).join(', ')}; the token contract says ${fmtUnits(DSOR_AMOUNT)} DSOR`);
evidence.before = { xlm: String(before.xlm), tokens: before.tokens.map((t) => ({ code: t.code, kind: t.kind, contract: t.contract, balance: String(t.balance) })) };

head(2, 'Making the owner\'s ML-DSA-87 keys (main for everyday use, backup kept offline)');
const main = newKey();
const backup = newKey();
line(`   main key   ${main.publicKey.length} bytes, fingerprint ${toHex(fingerprint(main.publicKey)).slice(0, 16)}...`);
line(`   backup key ${backup.publicKey.length} bytes, fingerprint ${toHex(fingerprint(backup.publicKey)).slice(0, 16)}...`);
const safe = await safeAddressFor(dep.mover, owner.publicKey());
line(`   the new safe will be ${safe}`);

head(3, 'Moving everything with ONE signature from the old account');
const args = {
  mover: dep.mover, owner: owner.publicKey(), main, backup, recoveryDelay: RECOVERY_DELAY,
  tokens: before.tokens.map((t) => t.contract),
};
// Before anything is signed: a token whose issuer must approve holders
// (scripts/prove-issuer-approval.mjs) can only reach the safe once the issuer
// has approved it, and a frozen holding can't be sent at all.
const approvals = await checkApprovals(before.tokens, safe, owner.publicKey());
approvals.warnings.forEach((w) => line(`   note: ${w}`));
check('every token can be received by the safe (no issuer approval missing, nothing frozen)', approvals.blockers.length === 0,
  approvals.blockers.join('; ') || `${before.tokens.filter((t) => t.kind === 'classic').length} classic tokens checked`);
const plan = await planXlm(args, before);
// Before signing: the simulation shows every call the signature would
// authorize. Anything beyond migrate + full transfers to the safe is refused
// (a hostile token could otherwise piggyback on the owner's signature).
const expectAuth = { mover: dep.mover, owner: owner.publicKey(), safe, amounts: new Map(before.tokens.map((t) => [t.contract, t.balance])), xlmAmount: plan.amount };
const moved = await invoke(owner, migrateOp({ ...args, xlmAmount: plan.amount }), { checkSimulation: checkMigrateAuth(expectAuth) });
line(`   moved ${before.tokens.map((t) => `${fmtUnits(t.balance, t.decimals)} ${t.code}`).join(', ')} and ${fmt(plan.amount)} XLM`);
line(`   fee ${fmt(moved.fee)} XLM (held back ${fmt(plan.declaredFee)} XLM, the most it could charge), transaction size ${moved.envelopeBytes.toLocaleString()} bytes`);
step('move', { hash: moved.hash, fee: String(moved.fee), envelopeBytes: moved.envelopeBytes, xlmMoved: String(plan.amount), safe });
const authProblems = migrateAuthProblems(moved.sim.result.auth, expectAuth);
check('the one signature authorized only the move: migrate, plus one full transfer per asset into the safe',
  authProblems.length === 0, authProblems.length ? authProblems.join('; ') : `${before.tokens.length + 1} transfers, all from the old account to ${safe.slice(0, 8)}...`);

const mid = await inventory(owner.publicKey(), { sorobanTokens: listed });
const inSafeTokens = {};
for (const t of before.tokens) {
  const inOld = mid.tokens.find((x) => x.contract === t.contract)?.balance ?? 0n;
  const inSafe = await tokenBalance(t.contract, safe, relayer.publicKey());
  inSafeTokens[t.contract] = inSafe;
  check(`${t.code}: all of it is in the safe, none in the old account`, inOld === 0n && inSafe === t.balance,
    `${fmtUnits(inSafe, t.decimals)} in safe, ${fmtUnits(inOld, t.decimals)} left`);
}
const safeXlm = await tokenBalance(xlmToken(), safe, relayer.publicKey());
check('XLM above the reserve is in the safe', safeXlm === plan.amount, `${fmt(safeXlm)} XLM`);

head(4, 'Spending from the safe');
const spendAmt = 10n * 10_000_000n;
const ok = await spendFromSafe({ safe, token: xlmToken(), to: relayer.publicKey(), amount: spendAmt, key: main, feePayer: relayer });
line(`   main key: sent 10 XLM, accepted (${ok.envelopeBytes.toLocaleString()} byte transaction, fee ${fmt(ok.fee)} XLM)`);
step('spend_main_key', { hash: ok.hash, status: ok.status, fee: String(ok.fee), envelopeBytes: ok.envelopeBytes });
check('the main key can spend', ok.status === 'SUCCESS');

const bad = await spendFromSafe({ safe, token: xlmToken(), to: relayer.publicKey(), amount: spendAmt, key: backup, goodKey: main, feePayer: relayer, expectFailure: true });
line(`   backup key used to spend: ${bad.status === 'SUCCESS' ? 'ACCEPTED (wrong!)' : 'refused by the safe on-chain'}`);
step('spend_wrong_key', { hash: bad.hash, status: bad.status, safeError: bad.errorCode });
check('any other key is refused on-chain', bad.status === 'FAILED');
check('refused for the right reason: the safe\'s WrongKey error (#1)', bad.errorCode === 1, `contract error #${bad.errorCode}`);
const afterSpend = await tokenBalance(xlmToken(), safe, relayer.publicKey());
check('the refused attempt moved nothing', afterSpend === safeXlm - spendAmt, `${fmt(afterSpend)} XLM in safe`);

head(5, 'Closing the old account');
const preClose = await inventory(owner.publicKey(), { sorobanTokens: listed });
const closed = await classic(owner, closeOps(preClose, relayer.publicKey()));
const lastXlm = preClose.xlm - closed.fee;
line(`   removed ${preClose.tokens.filter((t) => t.kind === 'classic').length} empty trustlines and closed the account`);
line(`   its last ${fmt(lastXlm)} XLM went to ${relayer.publicKey().slice(0, 8)}... (an account can't be closed into a contract)`);
step('close', { hash: closed.hash, fee: String(closed.fee), lastXlm: String(lastXlm), sentTo: relayer.publicKey() });

head(6, 'Nothing left behind?');
const after = await inventory(owner.publicKey(), { sorobanTokens: listed, reader: relayer.publicKey() });
check('the old account no longer exists, so it has no XLM and no trustlines', after.exists === false);
// Closing an account does not remove Soroban token balances: they are contract
// data keyed by the address. So each is read from its contract, not assumed.
for (const t of after.tokens.filter((x) => x.kind === 'soroban')) {
  check(`${t.code}: nothing left at the old address, read on-chain from the token contract`, t.balance === 0n, `${fmtUnits(t.balance, t.decimals)} ${t.code}`);
}
const rows = [['asset', 'before', 'now in safe', 'left at the old address']];
for (const t of before.tokens) {
  const left = t.kind === 'classic' ? '0 (account closed)' : `${fmtUnits(after.tokens.find((x) => x.contract === t.contract)?.balance ?? 0n, t.decimals)} (read on-chain)`;
  rows.push([t.code, fmtUnits(t.balance, t.decimals), fmtUnits(await tokenBalance(t.contract, safe, relayer.publicKey()), t.decimals), left]);
}
rows.push(['XLM', fmt(before.xlm), `${fmt(plan.amount)} (10 since spent)`, '0 (account closed)']);
table(rows);
const accounted = plan.amount + moved.fee + lastXlm + closed.fee;
check('every XLM is accounted for: moved + fees + last XLM at close', accounted === before.xlm,
  `${fmt(plan.amount)} + ${fmt(moved.fee)} + ${fmt(lastXlm)} + ${fmt(closed.fee)} = ${fmt(accounted)} of ${fmt(before.xlm)}`);
const migration = {
  oldAccount: owner.publicKey(),
  safe,
  before: { xlm: before.xlm, tokens: before.tokens.map((t) => ({ code: t.code, kind: t.kind, contract: t.contract, balance: t.balance })) },
  inSafe: { xlm: safeXlm, tokens: inSafeTokens },
  leftInOld: { exists: after.exists, tokens: Object.fromEntries(after.tokens.map((t) => [t.contract, t.balance])) },
  xlm: { moved: plan.amount, moveFee: moved.fee, lastXlm, closeFee: closed.fee, closedTo: relayer.publicKey() },
  tx: { move: moved.hash, close: closed.hash },
};

head(7, `Changing keys on the safe (recovery delay ${RECOVERY_DELAY} s for the demo)`);
const hex16 = (b) => `${toHex(b).slice(0, 16)}...`;
const fpHex = (k) => toHex(fingerprint(k.publicKey));
const st = () => safeState(safe, relayer.publicKey());
const keyStep = (name, r, extra = {}) => step(name, { hash: r.hash, fee: String(r.fee), ...extra });

// a. Rotate: the main key replaces itself at once.
const main2 = newKey();
const rot = await rotateMain({ safe, main, newKey: main2, feePayer: relayer });
line(`   rotate: main key is now ${hex16(fingerprint(main2.publicKey))} (approved by the old main key, signed by the new one)`);
keyStep('rotate_main_key', rot);
check('rotate replaced the main key at once', toHex((await st()).mainKey) === fpHex(main2));

// b. A backup change waits, and the backup key can cancel it. This is what
//    stops someone who has stolen the main key from quietly swapping the backup.
const unwanted = newKey();
const sb1 = await startBackupChange({ safe, main: main2, newBackup: unwanted, feePayer: relayer });
const afterStart = await st();
line(`   backup change started by the main key: waits until ${new Date(Number(afterStart.backupReadyAt) * 1000).toISOString()}`);
keyStep('start_backup_change', sb1);
check('a backup change does not take effect at once', toHex(afterStart.backupKey) === fpHex(backup) && (afterStart.pendingBackup && toHex(afterStart.pendingBackup)) === fpHex(unwanted));
const cb = await cancelBackupChange({ safe, backup, feePayer: relayer });
line('   the current backup key cancelled it');
keyStep('cancel_backup_change_by_backup_key', cb);
const afterCancel = await st();
check('the backup key can cancel a backup change it did not start', afterCancel.pendingBackup === null && toHex(afterCancel.backupKey) === fpHex(backup));

// c. A recovery the main key didn't want: the main key cancels it.
const intruder = newKey();
const sr1 = await startRecovery({ safe, backup, newMain: intruder, feePayer: relayer });
keyStep('start_recovery', sr1);
const cr = await cancelRecovery({ safe, main: main2, feePayer: relayer });
line('   a recovery was started with the backup key, and the main key cancelled it');
keyStep('cancel_recovery_by_main_key', cr);
check('the main key can cancel a recovery', (await st()).recoveryKey === null);

// d. A wanted backup change, finished after the wait.
const backup2 = newKey();
const sb2 = await startBackupChange({ safe, main: main2, newBackup: backup2, feePayer: relayer });
keyStep('start_backup_change', sb2);
const ready2 = (await st()).backupReadyAt;
line(`   new backup change started; finishing it after the wait...`);
const fb = await whenReady(ready2, () => finishBackupChange({ safe, feePayer: relayer }));
keyStep('finish_backup_change', fb);
check('after the wait, the backup change takes effect', toHex((await st()).backupKey) === fpHex(backup2));

// e. Lost main key: the new backup key recovers the safe after the wait.
const main3 = newKey();
const sr2 = await startRecovery({ safe, backup: backup2, newMain: main3, feePayer: relayer });
keyStep('start_recovery', sr2);
const ready3 = (await st()).recoveryReadyAt;
line('   recovery started with the backup key; finishing it after the wait...');
const fr = await whenReady(ready3, () => finishRecovery({ safe, feePayer: relayer }));
keyStep('finish_recovery', fr);
check('after the wait, recovery makes the new key the main key', toHex((await st()).mainKey) === fpHex(main3));

const spend3 = await spendFromSafe({ safe, token: xlmToken(), to: relayer.publicKey(), amount: 10_000_000n, key: main3, feePayer: relayer });
line(`   the recovered main key sent 1 XLM from the safe`);
step('spend_recovered_key', { hash: spend3.hash, status: spend3.status, fee: String(spend3.fee) });
check('the recovered main key can spend', spend3.status === 'SUCCESS');
const old = await spendFromSafe({ safe, token: xlmToken(), to: relayer.publicKey(), amount: 10_000_000n, key: main2, goodKey: main3, feePayer: relayer, expectFailure: true });
step('spend_replaced_key', { hash: old.hash, status: old.status, safeError: old.errorCode });
line(`   the replaced main key tried to spend: ${old.status === 'SUCCESS' ? 'ACCEPTED (wrong!)' : 'refused on-chain'}`);
check('a replaced main key is refused on-chain with WrongKey (#1)', old.status === 'FAILED' && old.errorCode === 1, `contract error #${old.errorCode}`);

evidence.finished = new Date().toISOString();
evidence.result = failed === 0 ? 'all checks passed' : `${failed} check(s) failed`;
mkdirSync(`${ROOT}docs/evidence`, { recursive: true });
// Each run keeps its own file, so hashes quoted from an earlier run stay findable.
const runFile = `docs/evidence/demo-${evidence.started.slice(0, 16).replaceAll(':', '-')}.json`;
for (const f of [runFile, 'docs/evidence/demo-latest.json']) writeFileSync(`${ROOT}${f}`, JSON.stringify(evidence, null, 2) + '\n');
line(`\n${failed === 0 ? 'All checks passed.' : `${failed} check(s) FAILED.`} Every transaction is in ${runFile} (and demo-latest.json).`);

head(8, 'Migration record');
const git = (...a) => { try { return execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const record = buildRecord({
  network: 'testnet',
  startedAt: evidence.started,
  finishedAt: evidence.finished,
  source: { tool: 'npm run demo', repo: 'github:Mhiah/OmniSafe', commit: git('rev-parse', 'HEAD'), dirty: (() => { const s = git('status', '--porcelain', '--', 'contracts', 'scripts'); return s === null ? null : s !== ''; })() },
  deployment: { mover: dep.mover, safeWasmHash: dep.safeWasmHash, moverWasmHash: dep.moverWasmHash, release: dep.release ?? null },
  ...migration,
  checks: evidence.checks,
});
const recordFile = `${ROOT}docs/evidence/record-latest.json`;
writeFileSync(recordFile, JSON.stringify(record, null, 2) + '\n');
line(`   nothing left behind: ${record.nothingLeftBehind.pass ? 'yes' : 'NO'}; saved docs/evidence/record-latest.json`);
if (process.argv.includes('--publish')) {
  execFileSync('node', [`${ROOT}scripts/publish-record.mjs`, recordFile], { stdio: 'inherit' });
} else {
  line('   not published (run `npm run demo:publish` to push it to github.com/Mhiah/omnisafe-records)');
}
process.exit(failed === 0 ? 0 : 1);
