// Compares a Scout JSON report with docs/scout/reviewed.json. Exits 1 if Scout
// reports anything we have not reviewed. Used by CI after every Scout scan.
//   node scripts/scout-check.mjs <scout-report.json> [scout-output.txt]
// The second file is what Scout printed. "Use the latest version of Soroban"
// names the version only there, not in the JSON, and our review of it counts
// only while that version is the latest (`latest` in reviewed.json). Without
// the file, or with another version in it, the finding is new.
// The report comes from: cargo scout-audit --output-format json --output-path <file>

import { readFileSync, appendFileSync } from 'node:fs';

const path = process.argv[2];
if (!path) {
  console.error('usage: node scripts/scout-check.mjs <scout-report.json>');
  process.exit(2);
}
const report = JSON.parse(readFileSync(path, 'utf8'));
const { reviewed } = JSON.parse(readFileSync(new URL('../docs/scout/reviewed.json', import.meta.url), 'utf8'));

const printed = process.argv[3] ? readFileSync(process.argv[3], 'utf8').replace(/\x1b\[[0-9;]*m/g, '') : '';
const latest = new Set([...printed.matchAll(/The latest Soroban version is "([^"]+)"/g)].map((m) => m[1]));
const current = (r) => !r.latest || (latest.size === 1 && latest.has(r.latest));

const norm = (s) => s.replace(/\s+/g, ' ').replace(/\( /g, '(').trim();
const used = reviewed.map(() => 0);
const unreviewed = [];

for (const f of report.findings) {
  const code = norm(f.code_snippet);
  const i = reviewed.findIndex(
    (r, j) => r.detector === f.vulnerability_id && r.file === f.file_path && code.startsWith(norm(r.code)) && used[j] < r.count && current(r),
  );
  if (i < 0) unreviewed.push(f);
  else used[i] += 1;
}

const out = [];
out.push(`### Scout: ${report.findings.length} findings, ${report.findings.length - unreviewed.length} reviewed, ${unreviewed.length} new`);
const verdicts = {};
reviewed.forEach((r, j) => { if (used[j]) verdicts[r.verdict] = (verdicts[r.verdict] || 0) + used[j]; });
out.push('', '| Verdict | Findings |', '| --- | --- |', ...Object.entries(verdicts).map(([v, n]) => `| ${v} | ${n} |`));
if (unreviewed.length) {
  out.push('', '**Not reviewed yet (fails the build):**', '');
  for (const f of unreviewed) out.push(`- \`${f.vulnerability_id}\` ${f.file_path} ${f.span}: \`${norm(f.code_snippet).slice(0, 100)}\``);
}
const gone = reviewed.filter((r, j) => used[j] === 0);
if (gone.length) {
  out.push('', 'Reviewed findings Scout no longer reports (can be removed from the list):', '');
  for (const r of gone) out.push(`- \`${r.detector}\` ${r.file}: \`${r.code}\``);
}
const text = out.join('\n');
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
process.exit(unreviewed.length ? 1 : 0);
