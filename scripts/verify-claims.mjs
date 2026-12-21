// Rechecks what the README and docs/ say about the code and testnet, with no keys and no account:
//   npm run verify            # everything (about 2 minutes once the contracts have built)
//   npm run verify -- --quick # skip the offline test suites (about 1.5 minutes)
//
// It only reads: it builds the contracts, runs the tests, and asks testnet
// (RPC, Horizon), GitHub's attestation store and the public records repo.
// Nothing is signed, sent or written anywhere. Needs Rust (rust-toolchain.toml),
// Stellar CLI 30.0.1 and Node.js, as in the README's requirements.
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { LEDGERS_PER_DAY, TESTNET, deploymentEntries, ledgersLeft, tokenBalance } from './lib/omnisafe.mjs';
import { RECORDS_REPO, RECORD_SCHEMA } from './lib/record.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const quick = process.argv.includes('--quick');
const dep = JSON.parse(readFileSync(`${ROOT}deployments/testnet.json`, 'utf8'));
const results = [];
let section = '';
const head = (s) => { section = s; console.log(`\n${s}`); };
const check = (claim, ok, detail = '') => {
  results.push({ section, claim, ok, detail });
  console.log(`   ${ok ? 'PASS' : 'FAIL'}  ${claim}${detail ? ` (${detail})` : ''}`);
  return ok;
};
// The Stellar CLI prints its results (Wasm hashes, attestations) to stderr, so
// both streams are kept.
const runAll = (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 });
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.replace(/\x1b\[[0-9;]*m/g, '') };
};
// Asked again, up to 4 times, only when the request got no answer at all
// (testnet RPC sometimes drops a connection: "fetch failed").
const noAnswer = (e) => (e?.isAxiosError === true && !e.response) || /fetch failed|ECONNRESET|ETIMEDOUT/.test(String(e?.message ?? e));
async function retry(fn, tries = 4) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (!noAnswer(e) || i >= tries) throw e;
      await new Promise((res) => setTimeout(res, 1500 * i));
    }
  }
}
// A claim whose check itself throws (network down, a file missing) is a FAIL
// with the reason, not a crash.
async function part(title, body) {
  head(title);
  try { await body(); } catch (e) { check('this section could run', false, String(e?.message ?? e).split('\n')[0]); }
}
const getJson = async (url, { allow404 = false } = {}) => {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url);
      if (r.status === 404 && allow404) return null;
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status} for ${url}`), { final: true });
      return url.endsWith('.md') ? r.text() : r.json();
    } catch (e) {
      if (e.final || i >= 4) throw e;
      await new Promise((res) => setTimeout(res, 1500 * i));
    }
  }
};

// ---------------------------------------------------------------- 1. build
head('1. The code in this repo is the deployed code');
const build = runAll('stellar', ['contract', 'build']);
check('the contracts build', build.ok);
for (const [name, key] of [['safe', 'safeWasmHash'], ['mover', 'moverWasmHash']]) {
  check(`the ${name} builds to the Wasm hash in deployments/testnet.json`, build.out.includes(`Wasm Hash: ${dep[key]}`), dep[key].slice(0, 16) + '…');
}

// ---------------------------------------------------------------- 2. tests
head('2. The tests pass');
if (quick) {
  console.log('   skipped (--quick)');
} else {
  const cargo = runAll('cargo', ['test']);
  const counts = [...cargo.out.matchAll(/test result: ok\. (\d+) passed; (\d+) failed/g)].map((m) => Number(m[1]));
  check('cargo test: every contract, SDK and command-line test passes', cargo.ok && !/test result: FAILED/.test(cargo.out), `${counts.reduce((a, b) => a + b, 0)} passed`);
  const npm = runAll('npm', ['test']);
  const pass = Number(npm.out.match(/^# pass (\d+)/m)?.[1] ?? 0);
  const fail = Number(npm.out.match(/^# fail (\d+)/m)?.[1] ?? 1);
  check('npm test: every client test passes', npm.ok && fail === 0, `${pass} passed`);
}

// ------------------------------------------------------- 3. on testnet now
await part('3. Testnet runs exactly that code, built and attested by GitHub', async () => {
// The CLI's own requests get the same retry: asked again up to 4 times if no hash or attestation came back.
const cli = (args, ok) => { let r; for (let i = 0; i < 4; i++) { r = runAll('stellar', args); if (ok(r.out)) break; } return r.out; };
const hashOf = (id) => (cli(['contract', 'info', 'hash', '--contract-id', id, '--network', 'testnet'], (o) => /\b[0-9a-f]{64}\b/.test(o)).match(/\b[0-9a-f]{64}\b/) ?? [])[0];
check('the deployed mover has the mover hash', hashOf(dep.mover) === dep.moverWasmHash, dep.mover);
const demo = JSON.parse(readFileSync(`${ROOT}docs/evidence/demo-latest.json`, 'utf8'));
const demoSafe = demo.steps.find((s) => s.step === 'move')?.safe;
check('a safe it created runs the safe hash', !!demoSafe && hashOf(demoSafe) === dep.safeWasmHash, demoSafe);
for (const [what, args] of [['mover', ['--contract-id', dep.mover]], ['safe code', ['--wasm-hash', dep.safeWasmHash]]]) {
  const info = cli(['contract', 'info', 'build', ...args, '--network', 'testnet'], (o) => /Attestation found|No attestation/i.test(o));
  check(`GitHub's attestation for the ${what} names release ${dep.release}, built by release.yml from Mhiah/OmniSafe`,
    /Attestation found/.test(info) && info.includes(`refs/tags/${dep.release}`) && info.includes('.github/workflows/release.yml') && info.includes('github.com/Mhiah/OmniSafe'),
    (info.match(/Git Commit:\s*(\w{7})/) ?? [])[1] ?? 'no attestation');
}
const left = await retry(() => ledgersLeft(deploymentEntries(dep).map((e) => e.key)));
check('the mover and the safe code are live on testnet (not archived)', left.every((l) => l !== null),
  left.map((l) => (l === null ? 'archived' : `${(l / LEDGERS_PER_DAY).toFixed(0)} days left`)).join(', '));
});

// ------------------------------------------------------- 4. transactions
await part('4. Every transaction linked in the README, docs and evidence happened, as described', async () => {
const expected = new Map(); // hash -> expected success, where the evidence says
// The current runs: the README's and docs' tables and the deployment point at these.
const evidenceFiles = ['demo-latest.json', 'demo-2026-12-17T15-16.json', 'browser-proof.json', 'issuer-approval.json', 'wallet-run-2026-12-18.json'];
const refused = (s) => s.status === 'FAILED' || /(wrong|replaced)[ _]key/.test(s.step ?? '');
for (const f of evidenceFiles) {
  const e = JSON.parse(readFileSync(`${ROOT}docs/evidence/${f}`, 'utf8'));
  for (const s of [...(e.steps ?? []), ...(e.results ?? [])]) {
    if (s.hash) expected.set(s.hash, !refused(s));
  }
}
for (const h of Object.values(dep.transactions)) expected.set(h, true);
const pages = ['README.md', 'web/index.html', ...readdirSync(`${ROOT}docs`).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
const text = pages.map((f) => readFileSync(`${ROOT}${f}`, 'utf8')).join('\n');
const linked = [...new Set([...text.matchAll(/stellar\.expert\/explorer\/testnet\/tx\/([0-9a-f]{64})/g)].map((m) => m[1]))];
for (const h of linked) if (!expected.has(h)) expected.set(h, null); // in the pages only: must exist
let found = 0; const missing = []; const wrong = [];
for (const [h, want] of expected) {
  const t = await getJson(`${TESTNET.horizonUrl}/transactions/${h}`, { allow404: true });
  if (!t) { missing.push(h.slice(0, 6)); continue; }
  found++;
  if (want !== null && t.successful !== want) wrong.push(`${h.slice(0, 6)} ${t.successful ? 'succeeded' : 'failed'}`);
}
check(`all ${expected.size} transactions exist on testnet (${linked.length} linked in the README, docs and landing page, the rest in docs/evidence and deployments)`,
  missing.length === 0, missing.length ? `not found: ${missing.join(', ')}` : `${found} found on Horizon`);
check('each succeeded or was refused exactly as the evidence says (refused spends failed on-chain, everything else succeeded)', wrong.length === 0, wrong.join('; '));
});

// ------------------------------------------------------- 5. records
await part(`5. Every migration record in ${RECORDS_REPO} still holds on-chain`, async () => {
const raw = (p) => `https://raw.githubusercontent.com/${RECORDS_REPO}/main/${p}`;
const index = await getJson(raw('README.md'));
const paths = [...new Set([...index.matchAll(/\]\((records\/[^)]+\.json)\)/g)].map((m) => m[1]))];
check('the records repo lists records', paths.length > 0, `${paths.length} records`);
for (const p of paths) {
  const r = await getJson(raw(p));
  const problems = [];
  if (r.schema !== RECORD_SCHEMA) problems.push('unknown schema');
  if (!r.nothingLeftBehind?.pass) problems.push('the record itself says something was left behind');
  const move = await getJson(`${TESTNET.horizonUrl}/transactions/${r.transactions.move.hash}`, { allow404: true });
  if (!move?.successful) problems.push('move transaction not found or failed');
  const old = await getJson(`${TESTNET.horizonUrl}/accounts/${r.oldAccount}`, { allow404: true });
  if (old) problems.push('the old account still exists');
  const soroban = r.assets.filter((x) => x.kind === 'soroban');
  for (const a of soroban) {
    const b = await retry(() => tokenBalance(a.contract, r.oldAccount));
    if (b !== 0n) problems.push(`${b} ${a.code} at the old address`);
  }
  check(`${p.split('/').pop()}: old account closed, nothing at the old address, move on-chain`, problems.length === 0,
    problems.join('; ') || `${soroban.map((a) => a.code).join(', ') || 'no Soroban-only token'} read at the old address: 0`);
}
});

// ------------------------------------------------------- 6. the Rust checker
// Sections 3 to 5 share code with the client that made the moves. These two
// don't: crates/omnisafe-sdk is separate Rust code, and also rechecks amounts,
// fees and signatures.
await part('6. A separate checker, written in Rust, agrees', async () => {
// Its own requests are asked again when they get no answer (exit status 2 after that).
const omnisafe = (...args) => {
  const r = spawnSync('cargo', ['run', '--quiet', '--locked', '-p', 'omnisafe-cli', '--', ...args, '--json'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0 && r.status !== 1) throw new Error(`omnisafe ${args.join(' ')}: ${(r.stderr || 'could not run').trim().split('\n').pop()}`);
  return JSON.parse(r.stdout);
};
const bad = (checks) => checks.filter((c) => !c.pass).map((c) => `${c.claim}: ${c.detail}`).join('; ');
const s = omnisafe('status');
check('omnisafe status: testnet runs the published contracts', s.pass, bad(s.checks) || `${s.checks.length} checks`);
const v = omnisafe('verify-record', '--all');
const all = v.reports.flatMap((r) => r.checks);
check('omnisafe verify-record --all: every amount, fee and signature in every record matches the chain', v.pass,
  bad(all) || `${v.reports.length} records, ${all.length} checks`);
});

// ---------------------------------------------------------------- summary
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} claims rechecked and true.${quick ? ' (Tests skipped: --quick.)' : ''}`);
console.log('Not rechecked here: the Scout scan (it needs Docker or its own install) and coverage (it needs cargo-llvm-cov); see their badges, docs/scout/reviewed.json and docs/coverage.json.');
if (failed.length) {
  console.log('\nFailed:');
  failed.forEach((f) => console.log(`   ${f.section.split('.')[0]}. ${f.claim}${f.detail ? ` (${f.detail})` : ''}`));
}
process.exit(failed.length ? 1 : 0);
