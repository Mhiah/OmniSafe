// The one mainnet proof run, for the judges. The website and the app stay on
// testnet; only this script and deploy-release.mjs send anything to mainnet. Nothing here is
// audited: it moves a few XLM between throwaway accounts, and every XLM left
// at the end goes back to an address the repo's owner names.
//
//   node scripts/mainnet-proof.mjs address          make the deployer (once) and show its G address and balance
//   node scripts/deploy-release.mjs v0.1.0 --network mainnet   deploy the release, paid by the deployer
//   node scripts/mainnet-proof.mjs rehearse         `move` then `return`, on testnet with Friendbot's XLM; writes nothing here
//   node scripts/mainnet-proof.mjs move             a throwaway account moves XLM and a token into a safe, then is closed
//   node scripts/mainnet-proof.mjs return --to G…   the deployer's XLM goes back, and its key file is deleted
//                                                   (--new when that account is still to be created)
//
// `move`, step by step:
// 1. The deployer creates a throwaway old account (5 XLM) and a throwaway
//    issuer, which gives it 100 PROOF, a token worth nothing.
// 2. The owner's ML-DSA-87 keys are made in memory; only fingerprints are shown.
// 3. Everything moves into a new safe with ONE signature from the old account,
//    after checking exactly what that signature authorizes.
// 4. The safe spends 1 XLM with the main key; the backup key is refused on-chain.
// 5. The old account is closed into the deployer; nothing is left behind.
// 6. The safe sends its remaining XLM back to the deployer (the keys are
//    forgotten when this script ends, so nothing of value stays in the safe),
//    and the issuer is closed into the deployer.
// Every hash and check is written to deployments/mainnet-proof.json.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import {
  Asset, Keypair, Operation, StrKey, STROOPS, TESTNET, accountExists, checkApprovals, checkMigrateAuth, classic, closeOps, fingerprint, fmt, fmtUnits, fund,
  horizon, inventory, invoke, memoRequired, migrateAuthProblems, migrateOp, newKey, planXlm, safeAddressFor, spendFromSafe, toHex,
  tokenBalance, txUrl, useNetwork, xlmToken,
} from './lib/omnisafe.mjs';
import { MAINNET, deployerKey, forgetKey, patientFetch, storedKey } from './lib/mainnet.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const [cmd, ...rest] = process.argv.slice(2);
// A rehearsal is the same code on testnet, bidding mainnet's fee, with its keys and record in a temporary folder.
const rehearsal = cmd === 'rehearse';
const NET = rehearsal ? { ...TESTNET, inclusionFee: MAINNET.inclusionFee } : MAINNET;
const netName = rehearsal ? 'testnet' : 'mainnet';
const dir = rehearsal ? mkdtempSync(`${tmpdir()}/omnisafe-rehearsal-`) : undefined;
const DEPLOY_FILE = `${ROOT}deployments/${netName}.json`;
const PROOF_FILE = rehearsal ? `${dir}/proof.json` : `${ROOT}deployments/mainnet-proof.json`;
const OLD_XLM = '5';
const ISSUER_XLM = '2';
/** What the deployer needs before `move`: 5 + 2 XLM for the two accounts (most comes back) and the fees. */
const NEEDED_FOR_MOVE = 12n * STROOPS;
const RECOVERY_DELAY = 7 * 24 * 3600; // a week; this run never waits for it

useNetwork(NET);
globalThis.fetch = patientFetch(globalThis.fetch);
const line = (s = '') => console.log(s);
const xlmOf = async (pk) => {
  const a = await horizon.loadAccount(pk).catch((e) => { if (e?.response?.status === 404) return null; throw e; });
  if (!a) return null;
  const [w, f = ''] = a.balances.find((b) => b.asset_type === 'native').balance.split('.');
  return BigInt(w) * STROOPS + BigInt(f.padEnd(7, '0'));
};

/**
 * Asks again for up to about 20 seconds until `done(answer)`: Horizon is
 * several servers, and one can be a few seconds behind a transaction that has
 * already landed. Returns the last answer either way, so a real "no" stays one.
 */
const settled = async (ask, done) => {
  for (let i = 0; ; i++) {
    const a = await ask();
    if (done(a) || i >= 10) return a;
    await new Promise((ok) => setTimeout(ok, 2_000));
  }
};

if (cmd === 'address') {
  const d = deployerKey({ create: true });
  const bal = await xlmOf(d.publicKey());
  line(`mainnet deployer ${d.publicKey()}`);
  line(bal === null ? 'not funded yet: send it about 40 XLM from your own wallet' : `holds ${fmt(bal)} XLM`);
  line('its key is in ~/.omnisafe-mainnet/ (only you can read it); it is never printed');
} else if (cmd === 'move') {
  await move();
} else if (rehearsal) {
  const isNew = rest.includes('--new');
  const back = Keypair.random().publicKey();
  await Promise.all([fund(deployerKey({ dir, create: true }).publicKey()), isNew ? null : fund(back)]);
  await move();
  await giveBack(back, isNew);
} else if (cmd === 'return' && rest[0] === '--to' && rest[1]) {
  await giveBack(rest[1], rest.includes('--new'));
} else {
  console.error('usage: node scripts/mainnet-proof.mjs address | rehearse | move | return --to G...');
  process.exit(2);
}

async function move() {
  if (!existsSync(DEPLOY_FILE)) throw new Error('deploy first: node scripts/deploy-release.mjs v0.1.0 --network mainnet');
  if (existsSync(PROOF_FILE)) throw new Error('deployments/mainnet-proof.json exists: the proof run has already been done');
  const dep = JSON.parse(readFileSync(DEPLOY_FILE, 'utf8'));
  const deployer = deployerKey({ dir });
  const start = await xlmOf(deployer.publicKey());
  if (start === null || start < NEEDED_FOR_MOVE) throw new Error(`the deployer holds ${start === null ? 'nothing' : fmt(start)} XLM; the run needs ${fmt(NEEDED_FOR_MOVE)}. Nothing was sent.`);

  const proof = { network: netName, started: new Date().toISOString(), release: dep.release, mover: dep.mover, steps: [], checks: [] };
  let failed = 0;
  const step = (name, data) => { proof.steps.push({ step: name, ...data }); if (data.hash) line(`   tx ${txUrl(data.hash)}`); };
  const check = (name, ok, detail = '') => {
    proof.checks.push({ check: name, pass: ok, detail });
    line(`   ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`);
    if (!ok) failed++;
  };
  const save = () => writeFileSync(PROOF_FILE, JSON.stringify(proof, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n');

  line(`1. A throwaway old account holding XLM and a token (deployer ${deployer.publicKey()}, ${fmt(start)} XLM)`);
  // Kept in files beside the deployer's until each account is closed, so a
  // run that stops halfway loses nothing.
  const owner = storedKey('old-account', { dir, create: true });
  const issuer = storedKey('issuer', { dir, create: true });
  const made = await classic(deployer, [
    Operation.createAccount({ destination: owner.publicKey(), startingBalance: OLD_XLM }),
    Operation.createAccount({ destination: issuer.publicKey(), startingBalance: ISSUER_XLM }),
  ]);
  step('create the old account and the issuer', { hash: made.hash, fee: made.fee, oldAccount: owner.publicKey(), issuer: issuer.publicKey() });
  save(); // from here on, the file says where the XLM is
  const PROOF = new Asset('PROOF', issuer.publicKey());
  const both = { publicKey: () => owner.publicKey(), signTransaction: async (tx) => { tx.sign(owner, issuer); return tx; } };
  const given = await classic(both, [
    Operation.changeTrust({ asset: PROOF }),
    Operation.payment({ source: issuer.publicKey(), destination: owner.publicKey(), asset: PROOF, amount: '100' }),
  ]);
  step('give the old account 100 PROOF', { hash: given.hash, fee: given.fee });
  const sac = await invoke(deployer, Operation.createStellarAssetContract({ asset: PROOF }));
  step("create PROOF's contract", { hash: sac.hash, fee: sac.fee, contract: PROOF.contractId(NET.passphrase) });
  const before = await inventory(owner.publicKey());
  line(`   old account ${owner.publicKey()}: ${fmt(before.xlm)} XLM, ${before.tokens.map((t) => `${fmtUnits(t.balance, t.decimals)} ${t.code}`).join(', ')}`);
  check('nothing blocks a full move', before.blockers.length === 0, before.blockers.join('; '));

  line("2. The owner's ML-DSA-87 keys, in memory only");
  const main = newKey();
  const backup = newKey();
  line(`   main ${toHex(fingerprint(main.publicKey)).slice(0, 16)}..., backup ${toHex(fingerprint(backup.publicKey)).slice(0, 16)}...`);
  const safe = await safeAddressFor(dep.mover, owner.publicKey());
  line(`   the safe will be ${safe}`);

  line('3. Moving everything with ONE signature from the old account');
  const args = { mover: dep.mover, owner: owner.publicKey(), main, backup, recoveryDelay: RECOVERY_DELAY, tokens: before.tokens.map((t) => t.contract) };
  const approvals = await checkApprovals(before.tokens, safe, owner.publicKey());
  check('the safe can receive every token', approvals.blockers.length === 0, approvals.blockers.join('; '));
  const plan = await planXlm(args, before);
  const expectAuth = { mover: dep.mover, owner: owner.publicKey(), safe, amounts: new Map(before.tokens.map((t) => [t.contract, t.balance])), xlmAmount: plan.amount };
  const moved = await invoke(owner, migrateOp({ ...args, xlmAmount: plan.amount }), { checkSimulation: checkMigrateAuth(expectAuth) });
  step('move', { hash: moved.hash, fee: moved.fee, envelopeBytes: moved.envelopeBytes, xlmMoved: plan.amount, safe });
  const authProblems = migrateAuthProblems(moved.sim.result.auth, expectAuth);
  check('the one signature authorized only migrate and one full transfer per asset into the safe', authProblems.length === 0, authProblems.join('; '));
  const reader = deployer.publicKey();
  for (const t of before.tokens) {
    const inSafe = await tokenBalance(t.contract, safe, reader);
    check(`${t.code}: all of it is in the safe`, inSafe === t.balance, `${fmtUnits(inSafe, t.decimals)}`);
  }
  const safeXlm = await tokenBalance(xlmToken(), safe, reader);
  check('the XLM above the reserve is in the safe', safeXlm === plan.amount, `${fmt(safeXlm)} XLM`);
  save();

  line('4. Spending from the safe');
  const one = STROOPS;
  const ok = await spendFromSafe({ safe, token: xlmToken(), to: deployer.publicKey(), amount: one, key: main, feePayer: deployer });
  step('spend 1 XLM with the main key', { hash: ok.hash, status: ok.status, fee: ok.fee, envelopeBytes: ok.envelopeBytes });
  check('the main key can spend', ok.status === 'SUCCESS');
  const bad = await spendFromSafe({ safe, token: xlmToken(), to: deployer.publicKey(), amount: one, key: backup, goodKey: main, feePayer: deployer, expectFailure: true });
  step('try to spend with the backup key', { hash: bad.hash, status: bad.status, safeError: bad.errorCode });
  check("the backup key is refused on-chain with the safe's WrongKey error (#1)", bad.status === 'FAILED' && bad.errorCode === 1, `contract error #${bad.errorCode}`);
  save();

  line('5. Closing the old account');
  const preClose = await inventory(owner.publicKey());
  const closed = await classic(owner, closeOps(preClose, deployer.publicKey()));
  step('close the old account into the deployer', { hash: closed.hash, fee: closed.fee, lastXlm: preClose.xlm - closed.fee });
  const after = await settled(() => inventory(owner.publicKey(), { reader }), (a) => !a.exists);
  check('the old account no longer exists: no XLM, no trustlines left behind', after.exists === false);
  if (after.exists === false) forgetKey('old-account', { dir });
  const accounted = plan.amount + moved.fee + (preClose.xlm - closed.fee) + closed.fee;
  check('every XLM of the old account is accounted for', accounted === before.xlm, `${fmt(accounted)} of ${fmt(before.xlm)}`);
  save();

  line('6. Giving the XLM back to the deployer');
  const rest = await tokenBalance(xlmToken(), safe, reader);
  const back = await spendFromSafe({ safe, token: xlmToken(), to: deployer.publicKey(), amount: rest, key: main, feePayer: deployer });
  step("send the safe's remaining XLM to the deployer", { hash: back.hash, status: back.status, fee: back.fee, xlm: rest });
  check('the safe sent all its XLM', back.status === 'SUCCESS' && (await tokenBalance(xlmToken(), safe, reader)) === 0n);
  check('the safe still holds the 100 PROOF it was given', (await tokenBalance(PROOF.contractId(NET.passphrase), safe, reader)) === 100n * STROOPS);
  const issuerGone = await classic(issuer, [Operation.accountMerge({ destination: deployer.publicKey() })]);
  step('close the issuer into the deployer', { hash: issuerGone.hash, fee: issuerGone.fee });
  const issuerClosed = !(await settled(() => accountExists(issuer.publicKey()), (there) => !there));
  check('the issuer no longer exists', issuerClosed);
  if (issuerClosed) forgetKey('issuer', { dir });

  // The deployer's balance once the issuer's XLM is in it.
  const merged = (await horizon.transactions().transaction(issuerGone.hash).call()).ledger_attr;
  await settled(() => horizon.loadAccount(deployer.publicKey()), (a) => a.last_modified_ledger >= merged);
  const end = await xlmOf(deployer.publicKey());
  proof.finished = new Date().toISOString();
  proof.deployerXlm = { before: fmt(start), after: fmt(end), spent: fmt(start - end) };
  proof.passed = failed === 0;
  save();
  line(`\n${failed === 0 ? 'Every check passed' : `${failed} check(s) FAILED`}. The run cost ${fmt(start - end)} XLM; the deployer holds ${fmt(end)} XLM.`);
  line(`wrote ${rehearsal ? PROOF_FILE : 'deployments/mainnet-proof.json'}`);
  if (failed) process.exit(1);
}

/** `isNew`: the account doesn't exist yet, so the same transaction creates it (1 XLM) before the rest is merged into it. */
async function giveBack(to, isNew) {
  const deployer = deployerKey({ dir });
  if (!StrKey.isValidEd25519PublicKey(to)) throw new Error('--to must be a G... address');
  if (to === deployer.publicKey()) throw new Error('--to is the deployer itself');
  const there = await accountExists(to);
  if (!there && !isNew) throw new Error(`${to} is not an account on ${netName} yet: add --new to create it. Nothing was sent.`);
  if (there && isNew) throw new Error(`${to} already exists on ${netName}: leave out --new. Nothing was sent.`);
  if (there && await memoRequired(to)) throw new Error(`${to} asks for a memo (an exchange?): return it to your own wallet instead. Nothing was sent.`);
  const xlm = await xlmOf(deployer.publicKey());
  const r = await classic(deployer, [
    ...(isNew ? [Operation.createAccount({ destination: to, startingBalance: '1' })] : []),
    Operation.accountMerge({ destination: to }),
  ]);
  line(`returned ${fmt(xlm - r.fee)} XLM (fee ${fmt(r.fee)})`);
  line(`   tx ${txUrl(r.hash)}`);
  if (await settled(() => accountExists(deployer.publicKey()), (there) => !there)) throw new Error('the deployer still exists; its key file was kept');
  forgetKey('deployer', { dir });
  line('the deployer account is closed and its key file deleted');
  line(`${to} now holds ${fmt(await settled(() => xlmOf(to), (x) => x !== null) ?? 0n)} XLM`);
  if (existsSync(PROOF_FILE)) {
    const proof = JSON.parse(readFileSync(PROOF_FILE, 'utf8'));
    proof.returned = { hash: r.hash, xlm: fmt(xlm - r.fee), fee: fmt(r.fee) };
    writeFileSync(PROOF_FILE, JSON.stringify(proof, null, 2) + '\n');
    line(`added the return to ${rehearsal ? PROOF_FILE : 'deployments/mainnet-proof.json'}`);
  }
}
