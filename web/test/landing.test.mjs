// The landing page (web/index.html): it runs nothing, it looks like the app,
// its links lead somewhere, and its figures are the ones in the evidence and
// the README. Offline; npm run verify asks testnet about its transactions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const html = read('web/index.html');
const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the landing page runs no scripts, and its own policy allows none', () => {
  assert.doesNotMatch(html, /<script|\son[a-z]+=|javascript:|\sstyle=/i);
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.equal(csp, "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'");
});

test('it has the app\'s colours', () => {
  const colours = (css) => Object.fromEntries([...css.matchAll(/(--color-[a-z-]+): (#[0-9A-F]{6});/g)].map((m) => [m[1], m[2]]));
  const app = colours(read('web/src/app.css'));
  assert.ok(Object.keys(app).length >= 10);
  assert.deepEqual(colours(read('web/src/landing.css')), app);
});

test('every link to a place on the page or in this repo leads somewhere, and every picture has its real size and a description', () => {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.has(id), `#${id}`);
  assert.ok([...html.matchAll(/href="\.\/app\/"/g)].length >= 3, 'the way into the app is never far');
  assert.ok(fs.existsSync(new URL('web/app/index.html', root)));
  assert.ok(html.includes('href="./proof/"') && fs.existsSync(new URL('web/proof/index.html', root)), 'the proof page');
  const slug = (t) => t.trim().toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[^\p{L}\p{N}_\- ]/gu, '').replace(/ /g, '-');
  const headings = (f) => [...read(f).matchAll(/^#{1,6} (.*)$/gm)].map((m) => slug(m[1]));
  for (const [, file, anchor] of html.matchAll(/github\.com\/Mhiah\/OmniSafe(?:\/blob\/main\/([^"#]+))?(?:#([^"]+))?"/g)) {
    const f = file ?? 'README.md';
    assert.ok(fs.existsSync(new URL(f, root)), f);
    if (anchor) assert.ok(headings(f).includes(anchor), `${f}#${anchor}`);
  }
  const pictures = [...html.matchAll(/<img src="\.\/([^"]+)" width="(\d+)" height="(\d+)"[^>]* alt="([^"]+)"/g)];
  // The logo beside the name in the header says nothing the name doesn't, so it has an empty description.
  const logo = [...html.matchAll(/<img src="\.\/logo\.svg" alt="" width="28" height="28">/g)].length;
  assert.equal(logo, 1, 'the header logo, once');
  assert.equal(pictures.length, html.split('<img').length - 1 - logo, 'every other picture has its size and a description');
  for (const [, src, w, h, alt] of pictures) {
    const b = fs.readFileSync(new URL(`web/${src}`, root)); // WebP: the size is in its VP8X header, each side less one
    assert.equal(b.subarray(12, 16).toString(), 'VP8X', src);
    assert.deepEqual([b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1], [Number(w), Number(h)], src);
    assert.ok(alt.length > 40, src);
  }
});

test('its figures are the evidence\'s and the README\'s', () => {
  const demo = JSON.parse(read('docs/evidence/demo-2026-12-17T15-16.json'));
  const step = (name) => demo.steps.find((s) => s.step === name);
  const xlm = (stroops) => { const n = BigInt(stroops); return `${String(n / 10_000_000n).replace(/\B(?=(\d{3})+$)/g, ',')}.${String(n % 10_000_000n).padStart(7, '0')}`; };
  const [move, close] = [step('move'), step('close')];
  const parts = [move.xlmMoved, move.fee, close.lastXlm, close.fee];
  for (const p of parts) assert.ok(text.includes(xlm(p)), xlm(p));
  assert.ok(text.includes(`in XLM ${xlm(parts.reduce((a, b) => a + BigInt(b), 0n))}`), 'the parts add up to the total shown');
  for (const s of ['move', 'spend_main_key', 'spend_wrong_key', 'close']) assert.ok(html.includes(`/tx/${step(s).hash}"`), s);
  assert.ok(text.includes(`${move.safe.slice(0, 6)}…${move.safe.slice(-4)}`), 'the safe');
  assert.ok(html.includes(`/contract/${JSON.parse(read('deployments/testnet.json')).mover}"`), 'the deployed contract');
  const readme = read('README.md');
  const [rust] = readme.match(/(?<=\| Rust tests \| )\d+/);
  const [js] = readme.match(/(?<=\| JavaScript tests \| )\d+/);
  assert.ok(text.includes(`${rust} in Rust and ${js} in JavaScript`) && text.includes(`${Number(rust) + Number(js)} automated tests`), 'the test counts');
  for (const n of ['96', '600']) assert.ok(readme.includes(n) && text.includes(n), n);
});
