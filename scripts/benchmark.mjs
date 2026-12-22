// Repeats the whole move on testnet with different holdings and measures each
// one: `node scripts/benchmark.mjs [--repeat 5] [--at-once 3] [--only 1,5]`.
//
// Every run is new throwaway accounts, new keys and a new safe. For each it
// records how long every stage took, the fees, the transaction sizes, whether
// everything arrived and every XLM is accounted for, the price of storage at
// that moment (most of a move's fee is rent) and how many requests got no answer. A run that fails is kept, with the stage and the reason; it is
// never run again to replace it.
//
// It writes docs/evidence/benchmark-<start time>.json, with every transaction,
// and one migration record per finished run in docs/evidence/benchmark-records/,
// which the separate Rust checker can recompute:
//   cargo run -q -p omnisafe-cli -- verify-record docs/evidence/benchmark-records/<file>
//
// `--table <file>` prints a saved run's results as the table in docs/BENCHMARKS.md
// and does nothing else.
//
// Throwaway keys and test XLM only; no key is printed or written.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { Address, Contract, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import {
  Asset, Keypair, Operation, checkApprovals, checkMigrateAuth, classic, closeOps, deployDemoToken, fmt, fund, inventory, invoke,
  migrateOp, newKey, planXlm, rpcServer, safeAddressFor, spendFromSafe, tokenBalance, uploadWasm, xlmToken,
} from './lib/omnisafe.mjs';
import { buildRecord } from './lib/record.mjs';

// As in verify-claims.mjs: 0.25 seconds to connect is too short on a slow connection.
setDefaultAutoSelectFamilyAttemptTimeout(5_000);

const ROOT = new URL('..', import.meta.url).pathname;
/** What the old account holds besides XLM. */
export const SCENARIOS = [
  { name: 'XLM only', classic: 0, soroban: 0 },
  { name: '1 classic token', classic: 1, soroban: 0 },
  { name: '2 classic, 1 Soroban', classic: 2, soroban: 1 },
  { name: '5 classic tokens', classic: 5, soroban: 0 },
  { name: '10 classic, 2 Soroban', classic: 10, soroban: 2 },
];
const opt = (name, otherwise) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? otherwise : process.argv[i + 1]; };
if (opt('table', null)) {
  console.log(table(JSON.parse(readFileSync(opt('table'), 'utf8'))));
  process.exit(0);
}
const REPEAT = Number(opt('repeat', 5));
const AT_ONCE = Number(opt('at-once', 3));
const only = opt('only', null)?.split(',').map(Number); // 1 is the first scenario
const scenarios = SCENARIOS.filter((s, i) => !only || only.includes(i + 1));
if (!(REPEAT > 0 && AT_ONCE > 0 && scenarios.length)) { console.error('usage: node scripts/benchmark.mjs [--repeat n] [--at-once n] [--only 1,5]'); process.exit(2); }

// Requests that got no answer (a dropped connection) or a "busy" one. The
// client asks again when that is safe; this only counts them.
const net = { requests: 0, noAnswer: 0, busy: 0 };
const ask = globalThis.fetch;
globalThis.fetch = async (...a) => {
  net.requests++;
  try {
    const r = await ask(...a);
    if (r.status === 429 || r.status >= 500) net.busy++;
    return r;
  } catch (e) { net.noAnswer++; throw e; }
};

const dep = JSON.parse(readFileSync(`${ROOT}deployments/testnet.json`, 'utf8'));
const git = (...a) => { try { return execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const source = { tool: 'scripts/benchmark.mjs', repo: 'github:Mhiah/OmniSafe', commit: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain', '--', 'contracts', 'scripts/lib') !== '' };
const started = new Date().toISOString();
const out = { network: 'testnet', started, source, mover: dep.mover, repeat: REPEAT, atOnce: AT_ONCE, runs: [] };
const FILE = `docs/evidence/benchmark-${started.slice(0, 16).replaceAll(':', '-')}.json`;
const RECORDS = 'docs/evidence/benchmark-records';
mkdirSync(`${ROOT}${RECORDS}`, { recursive: true });
const save = () => writeFileSync(`${ROOT}${FILE}`, JSON.stringify(out, null, 2) + '\n');

// The tokens are made once and shared by every run, so a run's time is the
// move's and not the test tokens'.
console.log(`setting up: ${Math.max(...scenarios.map((s) => s.classic))} classic and ${Math.max(...scenarios.map((s) => s.soroban))} Soroban-only tokens`);
const issuer = Keypair.random();
const payer = Keypair.random(); // pays for spends, and receives each old account's last XLM
// The issuer pays to store every test token, so it gets five accounts' worth of test XLM.
const extra = Array.from({ length: 4 }, () => Keypair.random());
await Promise.all([issuer, payer, ...extra].map((k) => fund(k.publicKey())));
await Promise.all(extra.map((k) => classic(k, [Operation.accountMerge({ destination: issuer.publicKey() })])));
out.rentAtStart = await rent();
const assets = Array.from({ length: Math.max(...scenarios.map((s) => s.classic)) }, (_, i) => new Asset(`TOK${String.fromCharCode(65 + i)}`, issuer.publicKey()));
for (const asset of assets) await invoke(issuer, Operation.createStellarAssetContract({ asset }));
const sorobanTokens = [];
if (scenarios.some((s) => s.soroban)) {
  const code = await uploadWasm(issuer, readFileSync(`${ROOT}target/wasm32v1-none/release/omnisafe_demo_token.wasm`));
  for (let i = 0; i < Math.max(...scenarios.map((s) => s.soroban)); i++) sorobanTokens.push((await deployDemoToken(issuer, code.wasmHash, { name: `Benchmark Token ${i + 1}`, symbol: `SOR${i + 1}` })).token);
}

/** The runs that worked, by scenario: median (lowest to highest). Failures count in "Worked". */
function table({ runs }) {
  const spread = (xs, digits) => {
    const s = xs.map(Number).sort((a, b) => a - b);
    const mid = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
    const [m, lo, hi] = [mid, s[0], s.at(-1)].map((x) => x.toFixed(digits));
    return lo === hi ? m : `${m} (${lo} to ${hi})`;
  };
  const rows = [...new Set(runs.map((r) => r.scenario))].map((name) => {
    const all = runs.filter((r) => r.scenario === name);
    const ok = all.filter((r) => r.ok);
    // From reading the old account to the last check, without making the test account or the spend after.
    const whole = ok.map((r) => Object.entries(r.seconds).filter(([k]) => k !== 'setup' && k !== 'spend 1 XLM').reduce((a, [, v]) => a + v, 0));
    return [name, `${ok.length} of ${all.length}`, spread(ok.map((r) => r.seconds.move), 1), spread(ok.map((r) => r.seconds.close), 1), spread(whole, 1),
      spread(ok.map((r) => r.moveFee), 1), Number(ok[0].moveBytes).toLocaleString('en-US')];
  });
  return [['Held besides XLM', 'Worked', 'Move (s)', 'Close (s)', 'Start to finish (s)', 'Move fee (test XLM)', 'Move size (bytes)'], Array(7).fill('---'), ...rows]
    .map((r) => `| ${r.join(' | ')} |`).join('\n').replace('| XLM only |', '| nothing |');
}

/**
 * What the network charges to store 1 KB, in stroops per rent period, and what
 * it depends on. It rises gently until the network stores its target, then
 * steeply (CAP-66). Same sums as stellar-core.
 */
async function rent() {
  const plain = (x) => JSON.parse(JSON.stringify(x, (k, v) => (typeof v === 'bigint' ? v.toString() : v))).config_setting;
  const get = async (id) => plain((await rpcServer.getLedgerEntries(xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({ configSettingId: xdr.ConfigSettingId[id] })))).entries[0].val);
  const [cost, state] = await Promise.all([get('configSettingContractLedgerCostV0'), get('configSettingLiveSorobanStateSizeWindow')]);
  const c = cost.contract_ledger_cost_v0;
  const sizes = state.live_soroban_state_size_window.map(BigInt);
  const stored = sizes.reduce((a, b) => a + b, 0n) / BigInt(sizes.length);
  const [target, low, high] = [c.soroban_state_target_size_bytes, c.rent_fee1_kb_soroban_state_size_low, c.rent_fee1_kb_soroban_state_size_high].map(BigInt);
  const up = (a, b) => (a + b - 1n) / b;
  const price = stored < target ? up((high - low) * stored, target) + low
    : high + up((high - low) * (stored - target), target) * BigInt(c.soroban_state_rent_fee_growth_factor);
  return { stroopsPerKb: Number(price > 1000n ? price : 1000n), storedBytes: Number(stored), targetBytes: Number(target) };
}

/** One at a time: transactions from one account need consecutive sequence numbers. */
const line = () => { let last = Promise.resolve(); return (fn) => { const r = last.then(fn); last = r.catch(() => {}); return r; }; };
const asIssuer = line();
const asPayer = line();

async function run(scenario, n) {
  const r = { scenario: scenario.name, run: n, started: new Date().toISOString(), seconds: {}, ok: false };
  out.runs.push(r);
  let stage = 'setup';
  // The stage's name is kept, so a failure says where it happened.
  const timed = async (name, fn) => { stage = name; const t = performance.now(); try { return await fn(); } finally { r.seconds[name] = Number(((performance.now() - t) / 1000).toFixed(1)); } };
  try {
    const owner = Keypair.random();
    const mine = assets.slice(0, scenario.classic);
    const listed = sorobanTokens.slice(0, scenario.soroban);
    await timed('setup', async () => {
      await fund(owner.publicKey());
      if (mine.length) await classic(owner, mine.map((asset) => Operation.changeTrust({ asset })));
      await asIssuer(async () => {
        if (mine.length) await classic(issuer, mine.map((asset, i) => Operation.payment({ destination: owner.publicKey(), asset, amount: `${100 + i}.${n}` })));
        for (const [i, c] of listed.entries()) await invoke(issuer, new Contract(c).call('mint', new Address(owner.publicKey()).toScVal(), nativeToScVal(BigInt(1_000_000_001 + i + n), { type: 'i128' })));
      });
    });

    const main = newKey();
    const backup = newKey();
    const { before, plan, expect, args } = await timed('list and check', async () => {
      const inv = await inventory(owner.publicKey(), { sorobanTokens: listed });
      if (inv.tokens.length !== mine.length + listed.length) throw new Error(`listed ${inv.tokens.length} tokens, not ${mine.length + listed.length}`);
      if (inv.blockers.length) throw new Error(inv.blockers.join('; '));
      const safe = await safeAddressFor(dep.mover, owner.publicKey());
      const approvals = await checkApprovals(inv.tokens, safe, owner.publicKey());
      if (approvals.blockers.length) throw new Error(approvals.blockers.join('; '));
      const a = { mover: dep.mover, owner: owner.publicKey(), main, backup, recoveryDelay: 60, tokens: inv.tokens.map((t) => t.contract) };
      const p = await planXlm(a, inv);
      return { before: inv, plan: p, args: a, expect: { mover: dep.mover, owner: owner.publicKey(), safe, amounts: new Map(inv.tokens.map((t) => [t.contract, t.balance])), xlmAmount: p.amount } };
    });
    const { safe } = expect;
    r.rentPerKb = (await rent()).stroopsPerKb;
    const moved = await timed('move', () => invoke(owner, migrateOp({ ...args, xlmAmount: plan.amount }), { checkSimulation: checkMigrateAuth(expect) }));
    Object.assign(r, { oldAccount: owner.publicKey(), safe, move: moved.hash, moveFee: fmt(moved.fee), moveBytes: moved.envelopeBytes });
    const inSafe = await timed('read the safe', async () => {
      const [xlm, ...tokens] = await Promise.all([xlmToken(), ...args.tokens].map((t) => tokenBalance(t, safe)));
      return { xlm, tokens: Object.fromEntries(args.tokens.map((t, i) => [t, tokens[i]])) };
    });
    const { closed, lastXlm } = await timed('close', async () => {
      const inv = await inventory(owner.publicKey(), { sorobanTokens: listed });
      const c = await classic(owner, closeOps(inv, payer.publicKey()));
      return { closed: c, lastXlm: inv.xlm - c.fee };
    });
    Object.assign(r, { close: closed.hash, closeFee: fmt(closed.fee) });
    const after = await timed('check nothing is left', () => inventory(owner.publicKey(), { sorobanTokens: listed }));
    const record = buildRecord({
      network: 'testnet', startedAt: r.started, finishedAt: new Date().toISOString(), source,
      deployment: { mover: dep.mover, safeWasmHash: dep.safeWasmHash, moverWasmHash: dep.moverWasmHash, release: dep.release ?? null },
      oldAccount: owner.publicKey(), safe,
      before: { xlm: before.xlm, tokens: before.tokens.map((t) => ({ code: t.code, kind: t.kind, contract: t.contract, balance: t.balance })) },
      inSafe,
      leftInOld: { exists: after.exists, tokens: Object.fromEntries(after.tokens.map((t) => [t.contract, t.balance])) },
      xlm: { moved: plan.amount, moveFee: moved.fee, lastXlm, closeFee: closed.fee, closedTo: payer.publicKey() },
      tx: { move: moved.hash, close: closed.hash },
      checks: [{ check: 'the one signature authorized only the move', pass: true, detail: 'checked before signing' }],
    });
    r.nothingLeftBehind = record.nothingLeftBehind;
    r.record = `${RECORDS}/${r.started.slice(0, 19).replaceAll(':', '-')}Z-${safe.slice(0, 8)}.json`;
    writeFileSync(`${ROOT}${r.record}`, JSON.stringify(record, null, 2) + '\n');
    const spent = await timed('spend 1 XLM', () => asPayer(() => spendFromSafe({ safe, token: xlmToken(), to: payer.publicKey(), amount: 10_000_000n, key: main, feePayer: payer })));
    Object.assign(r, { spend: spent.hash, spendFee: fmt(spent.fee), spendBytes: spent.envelopeBytes });
    if (spent.status !== 'SUCCESS') throw new Error(`the spend ${spent.status}`);
    if (!record.allChecksPassed) { stage = 'check nothing is left'; throw new Error(`something was left behind: ${JSON.stringify(record.nothingLeftBehind)}`); }
    r.ok = true;
  } catch (e) {
    r.failedAt = stage;
    r.reason = String(e?.message ?? e).split('\n')[0].slice(0, 300);
  }
  save();
  const s = r.seconds;
  console.log(`${r.ok ? 'ok  ' : 'FAIL'}  ${scenario.name} #${n}  ${r.ok ? `move ${s.move}s fee ${r.moveFee} XLM ${r.moveBytes} bytes, close ${s.close}s` : `at "${r.failedAt}": ${r.reason}`}`);
}

// Scenarios take turns, so a slow minute on testnet doesn't fall on one of them.
const queue = [];
for (let n = 1; n <= REPEAT; n++) for (const s of scenarios) queue.push([s, n]);
await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let j; (j = queue.shift());) await run(...j); }));
out.finished = new Date().toISOString();
out.rentAtEnd = await rent();
out.requests = net;
save();
const ok = out.runs.filter((r) => r.ok).length;
console.log(`\n${ok} of ${out.runs.length} runs succeeded. ${net.requests} requests, ${net.noAnswer} got no answer, ${net.busy} were told the server was busy.\nwrote ${FILE}`);
process.exit(ok === out.runs.length ? 0 : 1);
