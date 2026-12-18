// Lists every package in the web app's bundle, with its size, split into
// what the page loads at once and what it loads later, only when called
// (the wallet code, loaded when a wallet is connected); then fails if the bundle holds a package that
// web/bundle-packages.json does not list with a reason, or if a package
// listed as wallet-only is loaded at once.
// Usage: node web/check-bundle.mjs web/dist/meta.json
import fs from 'node:fs';

const meta = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const { packages: allowed } = JSON.parse(fs.readFileSync(new URL('./bundle-packages.json', import.meta.url), 'utf8'));

const pkgOf = (input) => {
  const i = input.lastIndexOf('node_modules/');
  if (i < 0) return '(this repo)';
  const parts = input.slice(i + 'node_modules/'.length).split('/');
  return parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
};

// The entry file and what it imports statically load at once; the rest
// (dynamic imports) load later.
const entry = Object.keys(meta.outputs).find((o) => meta.outputs[o].entryPoint && o.endsWith('.js'));
const atOnce = new Set();
const walk = (o) => {
  if (atOnce.has(o)) return;
  atOnce.add(o);
  for (const imp of meta.outputs[o].imports ?? []) if (imp.kind === 'import-statement') walk(imp.path);
};
walk(entry);

const sizes = new Map();
for (const [file, output] of Object.entries(meta.outputs)) {
  if (!/\.(js|css)$/.test(file)) continue;
  const when = file.endsWith('.css') || atOnce.has(file) ? 'now' : 'later';
  for (const [input, { bytesInOutput }] of Object.entries(output.inputs ?? {})) {
    if (!bytesInOutput) continue;
    const key = `${pkgOf(input)}\t${when}`;
    sizes.set(key, (sizes.get(key) ?? 0) + bytesInOutput);
  }
}
const rows = [...sizes].map(([k, n]) => [...k.split('\t'), n]).sort((a, b) => b[2] - a[2]);
const kb = (n) => (n / 1024).toFixed(1).padStart(8);
for (const when of ['now', 'later']) {
  const these = rows.filter((r) => r[1] === when);
  const total = these.reduce((s, r) => s + r[2], 0);
  console.log(when === 'now' ? 'Loaded with the page:' : 'Loaded later, only when called (the wallet code, and parts of the Stellar SDK the app does not call):');
  for (const [name, , n] of these) console.log(`${kb(n)} KB  ${name}`);
  console.log(`${kb(total)} KB  total, ${these.length} packages`);
}

const problems = [];
for (const [name, when] of rows) {
  if (!(name in allowed)) problems.push(`${name} is in the bundle but not in web/bundle-packages.json: add it with the reason it is there, or remove what pulls it in`);
  else if (when === 'now' && allowed[name].startsWith('wallet:')) problems.push(`${name} is wallet-only but loads with the page`);
}
const present = new Set(rows.map((r) => r[0]));
const gone = Object.keys(allowed).filter((n) => !present.has(n));
if (gone.length) console.log(`Listed but no longer in the bundle (remove from web/bundle-packages.json): ${gone.join(', ')}`);
if (problems.length) {
  for (const p of problems) console.error(`FAIL  ${p}`);
  process.exit(1);
}
console.log(`Every package in the bundle is listed in web/bundle-packages.json with its reason (${present.size}).`);
