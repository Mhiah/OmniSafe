// Contract test coverage, from `cargo llvm-cov` (see .github/workflows/coverage.yml):
//   cargo llvm-cov --workspace --ignore-filename-regex "$COVERAGE_IGNORE" --json --summary-only --output-path cov.json
//   node scripts/coverage-check.mjs cov.json           # fails if docs/coverage.json is stale
//   node scripts/coverage-check.mjs cov.json --write   # updates docs/coverage.json
//
// docs/coverage.json feeds the README's coverage badge, so CI checks it is
// what the tests measure today, to a tenth of a percent. Test files are left
// out: this is coverage of the contract code itself.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';

const [file, flag] = process.argv.slice(2);
const ROOT = new URL('..', import.meta.url).pathname;
const SAVED = `${ROOT}docs/coverage.json`;
const data = JSON.parse(readFileSync(file, 'utf8')).data[0];
const pct = (c) => Math.round((c.covered / c.count) * 1000) / 10;
const rel = (f) => f.slice(f.indexOf('contracts/'));

const now = {
  about: 'Line coverage of the contract code by cargo test, measured with cargo-llvm-cov (test files excluded). Checked by .github/workflows/coverage.yml.',
  lines: pct(data.totals.lines),
  functions: pct(data.totals.functions),
  regions: pct(data.totals.regions),
  files: Object.fromEntries(data.files.map((f) => [rel(f.filename), { lines: pct(f.summary.lines), covered: f.summary.lines.covered, of: f.summary.lines.count }])),
};

const table = [
  '| File | Lines covered | Line coverage |',
  '| --- | --- | --- |',
  ...Object.entries(now.files).map(([f, v]) => `| \`${f}\` | ${v.covered} of ${v.of} | ${v.lines}% |`),
  `| **All contract code** | ${data.totals.lines.covered} of ${data.totals.lines.count} | **${now.lines}%** (functions ${now.functions}%, regions ${now.regions}%) |`,
].join('\n');
console.log(table);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Contract coverage\n\n${table}\n`);

if (flag === '--write') {
  writeFileSync(SAVED, JSON.stringify(now, null, 2) + '\n');
  console.log(`wrote ${SAVED}`);
} else {
  const saved = JSON.parse(readFileSync(SAVED, 'utf8'));
  const stale = ['lines', 'functions', 'regions'].filter((k) => Math.abs(saved[k] - now[k]) > 0.1);
  if (stale.length) {
    console.error(`docs/coverage.json is stale: ${stale.map((k) => `${k} ${saved[k]}% saved, ${now[k]}% measured`).join('; ')}. Run with --write and commit it.`);
    process.exit(1);
  }
  console.log(`docs/coverage.json matches: ${now.lines}% of lines`);
}
