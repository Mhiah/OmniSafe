// Test coverage, from `cargo llvm-cov` (the commands are in .github/workflows/coverage.yml):
//   node scripts/coverage-check.mjs cov.json           # the contracts: fails if docs/coverage.json is stale
//   node scripts/coverage-check.mjs sdk.json --sdk     # the Rust SDK and CLI: docs/coverage-sdk.json
//   add --write to update the file
//
// The two are kept apart so the SDK's number can't raise or hide the contracts'.
// docs/coverage.json feeds the README's coverage badge, so CI checks it is
// what the tests measure today, to a tenth of a percent. Test files are left
// out: this is coverage of the contract code itself.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';

const [file, ...flags] = process.argv.slice(2);
const sdk = flags.includes('--sdk');
const what = sdk ? 'Rust SDK and CLI' : 'contract';
const ROOT = new URL('..', import.meta.url).pathname;
const NAME = sdk ? 'docs/coverage-sdk.json' : 'docs/coverage.json';
const SAVED = ROOT + NAME;
const data = JSON.parse(readFileSync(file, 'utf8')).data[0];
const pct = (c) => Math.round((c.covered / c.count) * 1000) / 10;
const rel = (f) => f.slice(f.indexOf(sdk ? 'crates/' : 'contracts/'));

const now = {
  about: `Line coverage of the ${what} code by cargo test, measured with cargo-llvm-cov (test files excluded). Checked by .github/workflows/coverage.yml.`,
  lines: pct(data.totals.lines),
  functions: pct(data.totals.functions),
  regions: pct(data.totals.regions),
  files: Object.fromEntries(data.files.map((f) => [rel(f.filename), { lines: pct(f.summary.lines), covered: f.summary.lines.covered, of: f.summary.lines.count }])),
};

const table = [
  '| File | Lines covered | Line coverage |',
  '| --- | --- | --- |',
  ...Object.entries(now.files).map(([f, v]) => `| \`${f}\` | ${v.covered} of ${v.of} | ${v.lines}% |`),
  `| **All ${what} code** | ${data.totals.lines.covered} of ${data.totals.lines.count} | **${now.lines}%** (functions ${now.functions}%, regions ${now.regions}%) |`,
].join('\n');
console.log(table);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Coverage: ${what}\n\n${table}\n`);

if (flags.includes('--write')) {
  writeFileSync(SAVED, JSON.stringify(now, null, 2) + '\n');
  console.log(`wrote ${SAVED}`);
} else {
  const saved = JSON.parse(readFileSync(SAVED, 'utf8'));
  const stale = ['lines', 'functions', 'regions'].filter((k) => Math.abs(saved[k] - now[k]) > 0.1);
  if (stale.length) {
    console.error(`${NAME} is stale: ${stale.map((k) => `${k} ${saved[k]}% saved, ${now[k]}% measured`).join('; ')}. Run with --write and commit it.`);
    process.exit(1);
  }
  console.log(`${NAME} matches: ${now.lines}% of lines`);
}
