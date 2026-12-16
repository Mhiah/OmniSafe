// OmniSafe end-to-end demo on Stellar testnet. One command: `npm run demo`.
//
// 1. Makes an "old" account holding XLM, two classic tokens and one token that
//    lives only on Soroban (no trustline, so Horizon doesn't list it).
// 2. Lists everything it holds.
// 3. Makes the owner's ML-DSA-87 main and backup keys.
// 4. Checks exactly what the old account's signature would authorize, then
//    moves everything into a new safe with ONE signature from the old account.
// 5. Spends from the safe with the main key (accepted) and the backup key (refused on-chain).
// 6. Closes the old account. Its last XLM, which can't go to a contract, goes to a G... address.
// 7. Checks automatically that nothing was left behind, reading the Soroban
//    token on-chain (closing an account doesn't remove it), and saves every hash to docs/evidence/.
//
// Throwaway keys and test XLM only. Nothing is read from or written to your own wallet.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Address, Contract, nativeToScVal } from '@stellar/stellar-sdk';
import {
  Asset, Keypair, Operation, TESTNET, checkMigrateAuth, classic, closeOps, deployDemoToken, deployMover, extendCode,
  fingerprint, fmt, fmtUnits, fund, inventory, invoke, migrateAuthProblems, migrateOp, newKey, planXlm, read,
  safeAddressFor, spendFromSafe, tokenBalance, txUrl, uploadWasm, xlmToken,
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
  const e = await extendCode(deployer, s.wasmHash);
  const out = {
    network: 'testnet',
    deployed: new Date().toISOString(),
    mover: d.mover,
    safeWasmHash: s.wasmHash.toString('hex'),
    moverWasmHash: m.wasmHash.toString('hex'),
    xlmToken: xlmToken(),
    transactions: { uploadSafe: s.hash, uploadMover: m.hash, deployMover: d.hash, extendSafeCode: e.hash },
  };
  mkdirSync(`${ROOT}deployments`, { recursive: true });
  writeFileSync(DEPLOY_FILE, JSON.stringify(out, null, 2) + '\n');
  line(`   deployed the mover ${d.mover}`);
  return out;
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
evidence.sorobanToken = { contract: DSOR, wasmHash: up.wasmHash.toString('hex'), deploy: dsorDeploy.hash, mint: minted.hash };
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
line(`   main key   ${main.publicKey.length} bytes, fingerprint ${fingerprint(main.publicKey).toString('hex').slice(0, 16)}...`);
line(`   backup key ${backup.publicKey.length} bytes, fingerprint ${fingerprint(backup.publicKey).toString('hex').slice(0, 16)}...`);
const safe = await safeAddressFor(dep.mover, owner.publicKey());
line(`   the new safe will be ${safe}`);

head(3, 'Moving everything with ONE signature from the old account');
const args = {
  mover: dep.mover, owner: owner.publicKey(), main, backup, recoveryDelay: RECOVERY_DELAY,
  tokens: before.tokens.map((t) => t.contract),
};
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
for (const t of before.tokens) {
  const inOld = mid.tokens.find((x) => x.contract === t.contract)?.balance ?? 0n;
  const inSafe = await tokenBalance(t.contract, safe, relayer.publicKey());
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

evidence.finished = new Date().toISOString();
evidence.result = failed === 0 ? 'all checks passed' : `${failed} check(s) failed`;
mkdirSync(`${ROOT}docs/evidence`, { recursive: true });
writeFileSync(`${ROOT}docs/evidence/demo-latest.json`, JSON.stringify(evidence, null, 2) + '\n');
line(`\n${failed === 0 ? 'All checks passed.' : `${failed} check(s) FAILED.`} Every transaction is in docs/evidence/demo-latest.json.`);
process.exit(failed === 0 ? 0 : 1);
