// Lists every package that ended up in a bundle, with its size in the output,
// from an esbuild metafile. Usage: node web/spike/bundle-report.mjs <meta.json> [--json out.json]
import fs from 'node:fs';

const [metaPath, flag, jsonOut] = process.argv.slice(2);
const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
const sizes = new Map();
for (const output of Object.values(meta.outputs)) {
  for (const [input, { bytesInOutput }] of Object.entries(output.inputs ?? {})) {
    // The package is the path after the last node_modules/ (nested copies count as their own package).
    const i = input.lastIndexOf('node_modules/');
    const parts = i < 0 ? [] : input.slice(i + 'node_modules/'.length).split('/');
    const name = i < 0 ? '(this repo)' : parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
    sizes.set(name, (sizes.get(name) ?? 0) + bytesInOutput);
  }
}
const rows = [...sizes].sort((a, b) => b[1] - a[1]);
const total = rows.reduce((s, [, n]) => s + n, 0);
for (const [name, n] of rows) console.log(`${(n / 1024).toFixed(1).padStart(8)} KB  ${name}`);
console.log(`${(total / 1024).toFixed(1).padStart(8)} KB  total, ${rows.length} packages`);
if (flag === '--json' && jsonOut) {
  fs.writeFileSync(jsonOut, `${JSON.stringify({ totalBytes: total, packages: Object.fromEntries(rows) }, null, 2)}\n`);
}
