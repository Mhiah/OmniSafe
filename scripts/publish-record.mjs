// Pushes migration records to the data-only repo github.com/Mhiah/omnisafe-records.
//   node scripts/publish-record.mjs docs/evidence/record-latest.json [more.json ...]
//
// Clones (or updates) the records repo in a local folder, files each record
// under records/<month>/, rewrites the index in its README, commits and
// pushes. Needs push rights to the repo; the commit uses your git identity.
// OMNISAFE_RECORDS_DIR: where to keep the clone (default: a folder in tmp).
// OMNISAFE_RECORDS_REMOTE: another repo to push to, e.g. your fork.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { INDEX_HEAD, RECORDS_REPO, RECORD_SCHEMA, indexRow, recordPath } from './lib/record.mjs';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('usage: node scripts/publish-record.mjs <record.json> [...]');
  process.exit(2);
}
const remote = process.env.OMNISAFE_RECORDS_REMOTE || `https://github.com/${RECORDS_REPO}.git`;
const dir = process.env.OMNISAFE_RECORDS_DIR || join(tmpdir(), 'omnisafe-records');
// Never wait at a hidden username prompt: with no GitHub credentials, fail at once.
process.env.GIT_TERMINAL_PROMPT = '0';
const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();

const hasCommits = () => { try { git('rev-parse', '--verify', '--quiet', 'HEAD'); return true; } catch { return false; } };
if (existsSync(join(dir, '.git'))) {
  if (hasCommits()) git('pull', '--quiet', '--ff-only', 'origin', 'main');
} else {
  execFileSync('git', ['clone', '--quiet', remote, dir], { stdio: 'inherit' });
}
if (!hasCommits()) git('checkout', '--quiet', '-B', 'main'); // a new, empty repo

const added = [];
for (const f of files) {
  const r = JSON.parse(readFileSync(f, 'utf8'));
  if (r.schema !== RECORD_SCHEMA) throw new Error(`${f}: not an ${RECORD_SCHEMA} record`);
  const p = recordPath(r);
  mkdirSync(join(dir, dirname(p)), { recursive: true });
  writeFileSync(join(dir, p), JSON.stringify(r, null, 2) + '\n');
  added.push(p);
}

// The README is rewritten from every record in the repo, newest first.
const all = [];
const walk = (d) => {
  for (const e of readdirSync(join(dir, d), { withFileTypes: true })) {
    const p = `${d}/${e.name}`;
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.json')) all.push({ p, r: JSON.parse(readFileSync(join(dir, p), 'utf8')) });
  }
};
walk('records');
all.sort((a, b) => b.r.startedAt.localeCompare(a.r.startedAt));
writeFileSync(join(dir, 'README.md'), [
  '# OmniSafe migration records',
  '',
  'Data only. One JSON file per testnet migration made by',
  '[OmniSafe](https://github.com/Mhiah/OmniSafe): what the old Stellar account held,',
  'where each asset is after the move, the transactions, and whether nothing was',
  'left behind. Written by `npm run demo:publish` in that repo, or downloaded from',
  'the web app after a move there, and filed by `scripts/publish-record.mjs`.',
  '',
  `Every record follows \`${RECORD_SCHEMA}\`. Amounts are integers in each token's`,
  'smallest unit (1 XLM = 10,000,000). `nothingLeftBehind.pass` is true only if the',
  'old account is closed, every asset is in the safe in full with none left at the',
  'old address, the XLM in the safe is what was moved, and every XLM is accounted',
  'for to the unit. Every transaction opens on stellar.expert.',
  '',
  'Public data only: addresses, amounts and transaction hashes. No keys.',
  'Testnet only. OmniSafe is not audited.',
  '',
  `## Records (${all.length})`,
  '',
  ...INDEX_HEAD,
  ...all.map(({ p, r }) => indexRow(r, p)),
  '',
].join('\n'));

git('add', 'README.md', ...added);
if (!git('status', '--porcelain').length) {
  console.log('   records repo already has these records; nothing to push');
} else {
  const first = JSON.parse(readFileSync(files[0], 'utf8'));
  git('commit', '--quiet', '-m', files.length === 1
    ? `Record: ${first.safe.slice(0, 8)} on ${first.startedAt.slice(0, 10)} (nothing left behind: ${first.nothingLeftBehind.pass ? 'yes' : 'no'})`
    : `Records: ${files.length} migrations`);
  try {
    execFileSync('git', ['-C', dir, 'push', '--quiet', 'origin', 'HEAD:main'], { stdio: 'inherit' });
  } catch {
    console.error(`   push failed: git has no credentials for ${remote}, or no push rights. The record is committed in ${dir}; push it from there.`);
    process.exit(1);
  }
  console.log(`   published ${added.join(', ')} to ${remote.replace(/\.git$/, '')}`);
}
