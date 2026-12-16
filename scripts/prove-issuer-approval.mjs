// Testnet experiment for review finding M3: what happens to the move when a
// token needs its issuer's approval (AUTH_REQUIRED), and can the issuer
// approve the safe before the move? Records what happens; assumes nothing.
// Throwaway accounts only. Results: docs/evidence/issuer-approval.json
// Run: node scripts/prove-issuer-approval.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { Address, Contract, nativeToScVal } from '@stellar/stellar-sdk';
import {
  Asset, Keypair, Operation, TESTNET, checkApprovals, checkMigrateAuth, classic, fmtUnits, fund, inventory, invoke, migrateOp, newKey,
  planXlm, read, safeAddressFor, spendFromSafe, tokenBalance, txUrl,
} from './lib/omnisafe.mjs';

const dep = JSON.parse(readFileSync(new URL('../deployments/testnet.json', import.meta.url), 'utf8'));
const out = { network: 'testnet', started: new Date().toISOString(), mover: dep.mover, results: [] };
const note = (name, data) => {
  out.results.push({ name, ...data });
  console.log(`${name}: ${JSON.stringify(data, (k, v) => (typeof v === 'bigint' ? v.toString() : v))}`);
  if (data.hash) console.log(`   ${txUrl(data.hash)}`);
};

const issuer = Keypair.random();
const owner = Keypair.random();
const relayer = Keypair.random();
await Promise.all([issuer, owner, relayer].map((k) => fund(k.publicKey())));

// A regulated token: holders need the issuer's approval (AUTH_REQUIRED),
// and the issuer can withdraw it (AUTH_REVOCABLE).
const RUSD = new Asset('RUSD', issuer.publicKey());
note('issuer requires approval', { hash: (await classic(issuer, [Operation.setOptions({ setFlags: 1 | 2 })])).hash });
await classic(owner, [Operation.changeTrust({ asset: RUSD })]);
await classic(relayer, [Operation.changeTrust({ asset: RUSD })]);
await classic(issuer, [
  Operation.setTrustLineFlags({ trustor: owner.publicKey(), asset: RUSD, flags: { authorized: true } }),
  Operation.setTrustLineFlags({ trustor: relayer.publicKey(), asset: RUSD, flags: { authorized: true } }),
  Operation.payment({ destination: owner.publicKey(), asset: RUSD, amount: '100' }),
]);
await invoke(issuer, Operation.createStellarAssetContract({ asset: RUSD }));
const sac = RUSD.contractId(TESTNET.passphrase);

const before = await inventory(owner.publicKey());
const main = newKey();
const backup = newKey();
const safe = await safeAddressFor(dep.mover, owner.publicKey());
const authorized = async () => read(sac, 'authorized', [new Address(safe).toScVal()], relayer.publicKey()).catch((e) => `read failed: ${e.message}`);
note('setup', { owner: owner.publicKey(), safe, sac, ownerHolds: fmtUnits(before.tokens[0].balance), safeAuthorized: await authorized() });

const args = { mover: dep.mover, owner: owner.publicKey(), main, backup, recoveryDelay: 60, tokens: before.tokens.map((t) => t.contract) };

let failed = 0;
const expect = (name, ok) => { note(`check: ${name}`, { pass: ok }); if (!ok) failed++; };

// A1. What the client says before signing, with the safe not yet approved.
const pre = await checkApprovals(before.tokens, safe, relayer.publicKey());
note('A1: client check before signing', pre);
expect('the client stops before signing and says the issuer must approve the safe',
  pre.blockers.length === 1 && pre.blockers[0].includes(safe) && pre.blockers[0].includes(issuer.publicKey()));

// A2. What the network does if the move were sent anyway.
try {
  const plan = await planXlm(args, before);
  const moved = await invoke(owner, migrateOp({ ...args, xlmAmount: plan.amount }));
  note('A2: move without approval', { outcome: 'succeeded', hash: moved.hash });
  expect('without approval the move does not go through', false);
} catch (e) {
  const after = await inventory(owner.publicKey());
  expect('without approval the move is refused before anything is sent, and nothing moves',
    !e.detail?.hash && after.tokens[0].balance === before.tokens[0].balance && after.xlm === before.xlm);
  note('A2: move without approval', {
    outcome: 'refused', sentToNetwork: Boolean(e.detail?.hash), error: String(e.message).slice(0, 400),
    ownerStillHolds: fmtUnits(after.tokens[0].balance), xlmUnchanged: after.xlm === before.xlm,
  });
}

// B. The issuer approves the safe's address first (it is known before the
//    safe exists), then the same move.
try {
  const ok = await invoke(issuer, new Contract(sac).call('set_authorized', new Address(safe).toScVal(), nativeToScVal(true)));
  note('B1: issuer approves the safe before it exists', { outcome: 'succeeded', hash: ok.hash, safeAuthorized: await authorized() });
  const post = await checkApprovals((await inventory(owner.publicKey())).tokens, safe, relayer.publicKey());
  note('B1: client check after approval', post);
  expect('after approval the client finds nothing in the way', post.blockers.length === 0);
} catch (e) {
  note('B1: issuer approves the safe before it exists', { outcome: 'refused', error: String(e.message).slice(0, 400) });
}
try {
  const now = await inventory(owner.publicKey());
  const plan = await planXlm(args, now);
  const wanted = { mover: dep.mover, owner: owner.publicKey(), safe, amounts: new Map(now.tokens.map((t) => [t.contract, t.balance])), xlmAmount: plan.amount };
  const moved = await invoke(owner, migrateOp({ ...args, xlmAmount: plan.amount }), { checkSimulation: checkMigrateAuth(wanted) });
  const after = await inventory(owner.publicKey());
  const inSafe = await tokenBalance(sac, safe, relayer.publicKey());
  note('B2: move after approval', { outcome: 'succeeded', hash: moved.hash, inSafe: fmtUnits(inSafe), leftInOld: fmtUnits(after.tokens[0].balance) });
  expect('after approval all of it moves into the safe, none left', inSafe === before.tokens[0].balance && after.tokens[0].balance === 0n);

  // C. Can the safe then spend it (to another approved holder)?
  try {
    const s = await spendFromSafe({ safe, token: sac, to: relayer.publicKey(), amount: 10_000_000n, key: main, feePayer: relayer });
    note('C: safe spends 1 RUSD to an approved holder', { outcome: s.status, hash: s.hash, relayerHolds: fmtUnits(await tokenBalance(sac, relayer.publicKey(), relayer.publicKey())) });
    expect('the safe can spend it', s.status === 'SUCCESS');
  } catch (e) {
    note('C: safe spends 1 RUSD to an approved holder', { outcome: 'refused', error: String(e.message).slice(0, 400) });
    expect('the safe can spend it', false);
  }
} catch (e) {
  note('B2: move after approval', { outcome: 'refused', error: String(e.message).slice(0, 400) });
  expect('after approval all of it moves into the safe, none left', false);
}

out.finished = new Date().toISOString();
out.result = failed === 0 ? 'all checks passed' : `${failed} check(s) failed`;
writeFileSync(new URL('../docs/evidence/issuer-approval.json', import.meta.url), JSON.stringify(out, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 2) + '\n');
console.log(`${out.result}. Saved docs/evidence/issuer-approval.json`);
process.exit(failed === 0 ? 0 : 1);
