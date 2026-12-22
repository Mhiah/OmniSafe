// The proof page (web/proof/index.html): it runs nothing, its links lead
// somewhere, and its transactions and figures are the ones in the saved
// evidence. Offline; npm run verify asks the networks about its transactions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const json = (p) => JSON.parse(read(p));
const html = read('web/proof/index.html');
const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the proof page runs no scripts, and every link and picture on it is there', () => {
  assert.doesNotMatch(html, /<script|\son[a-z]+=|javascript:|\sstyle=/i);
  const csp = (page) => page.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.equal(csp(html), csp(read('web/index.html')));
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.has(id), `#${id}`);
  for (const [, to] of html.matchAll(/(?:href|src)="\.\.\/([^"]*)"/g)) {
    if (!to.startsWith('dist/')) assert.ok(fs.existsSync(new URL(`web/${to}`, root)), to);
  }
  const slug = (t) => t.trim().toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[^\p{L}\p{N}_\- ]/gu, '').replace(/ /g, '-');
  for (const [, file = 'README.md', anchor] of html.matchAll(/github\.com\/Mhiah\/OmniSafe(?:\/blob\/main\/([^"#]+))?(?:#([^"]+))?"/g)) {
    assert.ok(fs.existsSync(new URL(file, root)), file);
    if (anchor) assert.ok([...read(file).matchAll(/^#{1,6} (.*)$/gm)].some((m) => slug(m[1]) === anchor), `${file}#${anchor}`);
  }
});

test('its three runs are the saved ones: every transaction, on its own network, and every XLM', () => {
  const xlm = (n) => `${String(n / 10_000_000n).replace(/\B(?=(\d{3})+$)/g, ',')}.${String(n % 10_000_000n).padStart(7, '0')}`;
  const units = (s) => { const [a, b = ''] = s.split('.'); return BigInt(a + b.padEnd(7, '0')); };
  const demo = json('docs/evidence/demo-2026-12-17T15-16.json').steps;
  const main = json('deployments/mainnet-proof.json').steps;
  const hand = json('docs/evidence/wallet-run-2026-12-22.json').steps;
  const by = (steps, name) => steps.find((s) => s.step.startsWith(name));
  const wanted = [
    ['testnet', by(demo, 'move')], ['public', by(main, 'move')], ['testnet', by(hand, 'move')],
    ['testnet', by(demo, 'spend_wrong_key')], ['public', by(main, 'try to spend with the backup key')],
    ['testnet', by(demo, 'close')], ['public', by(main, 'close')], ['testnet', by(hand, 'close')],
  ].map(([network, s]) => `${network}/tx/${s.hash}`);
  const shown = [...html.matchAll(/stellar\.expert\/explorer\/((?:testnet|public)\/tx\/[0-9a-f]{64})">([0-9a-f]{6})…([0-9a-f]{4})</g)];
  assert.deepEqual(shown.map((m) => m[1]), wanted);
  for (const [, link, first, last] of shown) assert.ok(link.split('/tx/')[1].startsWith(first) && link.endsWith(last), link);
  const sum = (...n) => n.reduce((a, b) => a + BigInt(b), 0n);
  const total = sum(by(demo, 'move').xlmMoved, by(demo, 'move').fee, by(demo, 'close').lastXlm, by(demo, 'close').fee);
  const byHand = sum(...hand.flatMap((s) => [s.movedXlm ?? s.sentXlm, s.feeXlm]).map(units));
  for (const n of [total, byHand]) assert.ok(text.includes(`All ${xlm(n)}`), xlm(n));
  assert.ok(text.includes('All 5.0000800') && read('docs/VERIFY.md').includes('50000800 of 50000800 stroops'), 'mainnet, as npm run verify reads it back');
  assert.ok(text.includes(`${Number(by(hand, 'move').feeXlm).toFixed(2)} test XLM`) && text.includes(`${(Number(by(main, 'move').fee) / 1e7).toFixed(2)} XLM`), 'both fees');
});

test('its counts are the README\'s, the benchmark\'s and the last full check\'s', () => {
  const readme = read('README.md');
  const count = (what) => Number(readme.match(new RegExp(`(?<=\\| ${what} tests \\| )\\d+`))[0]);
  assert.ok(text.includes(`${count('Rust') + count('JavaScript')} automated tests`), 'the test count');
  const runs = json('docs/evidence/benchmark-2026-12-22T12-03.json').runs;
  assert.ok(text.includes(`${runs.filter((r) => r.ok).length} of ${runs.length} measured moves`), 'the measured moves');
  const [, claims] = read('docs/VERIFY.md').match(/^(\d+) of \1 claims rechecked and true/m);
  assert.ok(text.includes(`${claims} claims, one command`) && text.includes(`recheck ${claims} claims`), 'the claims');
  const findings = [...read('docs/SECURITY-REVIEW.md').matchAll(/^\| \[\d+\]\(#.*\| ([^|]+) \|$/gm)].map((m) => m[1]);
  const fixed = findings.filter((s) => s.startsWith('**Fixed**')).length;
  assert.ok(text.includes(`found ${findings.length} problems. We fixed ${fixed},`) && text.includes(`The other ${findings.length - fixed} are`), 'the findings');
  assert.ok(text.includes('all 495 of its checks') && read('docs/BENCHMARKS.md').includes('All 495 checks'), 'the Rust checks');
});
