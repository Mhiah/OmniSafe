// Testnet proof that a safe can be used with another app after the move: an old
// account is moved into a safe and closed, the safe swaps XLM for USDC on
// Soroswap, then sends some of that USDC on. Each safe call is one ML-DSA-87
// signature. Records what happens; assumes nothing.
// Throwaway accounts and test money only. No key is printed or written.
// Results: docs/evidence/safe-swap.json
// Run: node scripts/prove-swap.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import {
  Asset, FEE_NEED, Keypair, Operation, STROOPS, callAsSafe, checkMigrateAuth, classic, closeOps, fmt, fundEnough, inventory, invoke, migrateOp,
  networkTime, newKey, planXlm, read, safeAddressFor, safeState, spendFromSafe, tokenBalance, txUrl, xlmToken,
} from './lib/omnisafe.mjs';
import { SOROSWAP_TESTNET as router, leastOut, swapFromSafe, swapOp, swapQuote } from './lib/swap.mjs';

setDefaultAutoSelectFamilyAttemptTimeout(5_000); // as in benchmark.mjs

const SELL = 10n * STROOPS;
const SLIP = 100; // 1%
// Circle's testnet USDC, the token in Soroswap's largest XLM pool on 2026-12-29.
const USDC = new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');
const usdc = USDC.contractId('Test SDF Network ; September 2015');

const dep = JSON.parse(readFileSync(new URL('../deployments/testnet.json', import.meta.url), 'utf8'));
const out = { network: 'testnet', started: new Date().toISOString(), mover: dep.mover, exchange: { name: 'Soroswap', router }, sold: 'XLM', bought: USDC.toString(), steps: [], checks: [] };
const plain = (k, v) => (typeof v === 'bigint' ? v.toString() : v);
const step = (name, data) => {
  out.steps.push({ name, ...data });
  console.log(`${name}: ${JSON.stringify(data, plain)}`);
  if (data.hash) console.log(`   ${txUrl(data.hash)}`);
};
const check = (name, pass) => { out.checks.push({ check: name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`); };

try {
  const owner = Keypair.random();
  const payer = Keypair.random(); // pays the fees after the move and receives the old account's last XLM
  await Promise.all([fundEnough(owner.publicKey()), fundEnough(payer.publicKey(), FEE_NEED.helper)]);
  const reader = payer.publicKey();

  // 1. The ordinary OmniSafe move, then the close.
  const main = newKey();
  const args = { mover: dep.mover, owner: owner.publicKey(), main, backup: newKey(), recoveryDelay: 60, tokens: [] };
  const safe = await safeAddressFor(dep.mover, owner.publicKey());
  const plan = await planXlm(args, await inventory(owner.publicKey()));
  const moved = await invoke(owner, migrateOp({ ...args, xlmAmount: plan.amount }), {
    checkSimulation: checkMigrateAuth({ mover: dep.mover, owner: owner.publicKey(), safe, amounts: new Map(), xlmAmount: plan.amount }),
  });
  step('move into the safe', { hash: moved.hash, oldAccount: owner.publicKey(), safe, xlm: fmt(plan.amount) });
  const closed = await classic(owner, closeOps(await inventory(owner.publicKey()), payer.publicKey()));
  const gone = await inventory(owner.publicKey());
  step('close the old account', { hash: closed.hash });
  check('the old account is gone before the swap, so its key can\'t have helped', gone.exists === false);

  // 2. The swap.
  const held = async () => { const [xlm, bought] = await Promise.all([xlmToken(), usdc].map((t) => tokenBalance(t, safe, reader))); return { xlm, bought }; };
  const before = await held();
  const quote = await swapQuote({ router, sell: xlmToken(), buy: usdc, amount: SELL, reader });
  const least = leastOut(quote.out, SLIP);
  const swap = { router, sell: xlmToken(), buy: usdc, amount: SELL, least, safe, deadline: BigInt(Math.floor(await networkTime()) + 300) };
  step('quote', { sell: fmt(SELL), wouldGive: fmt(quote.out), leastAccepted: fmt(least), pool: quote.pool });
  const refusal = await callAsSafe({ safe, op: swapOp(swap), key: main, feePayer: payer }).then(() => null, (e) => e.message);
  check('without being told of the payment to the pool, the client refuses to sign the real swap', /^refused to sign: the contract being called wants more/.test(refusal ?? ''));
  const swapped = await swapFromSafe({ ...swap, pool: quote.pool, key: main, feePayer: payer });
  const after = await held();
  step('swap from the safe', { hash: swapped.hash, status: swapped.status, fee: fmt(swapped.fee), envelopeBytes: swapped.envelopeBytes, before: { xlm: fmt(before.xlm), usdc: fmt(before.bought) }, after: { xlm: fmt(after.xlm), usdc: fmt(after.bought) } });
  check('exactly the XLM sold left the safe', before.xlm - after.xlm === SELL);
  check('at least the least accepted arrived in the safe', before.bought === 0n && after.bought >= least);

  // 3. What was bought is the safe's to use.
  await classic(payer, [Operation.changeTrust({ asset: USDC })]);
  const sent = await spendFromSafe({ safe, token: usdc, to: payer.publicKey(), amount: STROOPS, key: main, feePayer: payer });
  step('send 1 USDC from the safe', { hash: sent.hash, status: sent.status, fee: fmt(sent.fee) });
  check('the safe can send what it bought', after.bought - (await held()).bought === STROOPS && await tokenBalance(usdc, payer.publicKey(), reader) === STROOPS);
  const state = await safeState(safe, reader);
  check('the safe\'s keys are as they were', state.nonce === 0n || state.nonce === 0);
  check('the token bought says it is USDC', String(await read(usdc, 'symbol', [], reader)) === 'USDC');
} catch (e) {
  out.error = String(e.message).slice(0, 600);
  console.error(`stopped: ${out.error}`);
}

out.finished = new Date().toISOString();
const failed = out.checks.filter((c) => !c.pass).length;
out.result = out.error ? 'stopped before the end' : failed ? `${failed} check(s) failed` : `all ${out.checks.length} checks passed`;
writeFileSync(new URL('../docs/evidence/safe-swap.json', import.meta.url), JSON.stringify(out, plain, 2) + '\n');
console.log(`${out.result}. Saved docs/evidence/safe-swap.json`);
process.exit(out.error || failed ? 1 : 0);
