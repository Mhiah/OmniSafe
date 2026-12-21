// The app's security headers: the Content-Security-Policy in web/app/index.html
// (used when the page is served without headers, as in `npm run dev:web`)
// and the headers in vercel.json (the live site) must agree, and stay strict.
// Offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TESTNET } from '../../scripts/lib/omnisafe.mjs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const parse = (csp) => Object.fromEntries(csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
  const [name, ...values] = d.split(/\s+/);
  return [name, values];
}));

const metaCsp = parse(read('../app/index.html').match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1]);
const headers = Object.fromEntries(JSON.parse(read('../../vercel.json')).headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key, h.value]));
const liveCsp = parse(headers['Content-Security-Policy']);

test('the live CSP is the page\'s own, plus the rules only a header can set', () => {
  const headerOnly = ['frame-ancestors', 'upgrade-insecure-requests'];
  assert.deepEqual(Object.keys(liveCsp).filter((d) => !headerOnly.includes(d)).sort(), Object.keys(metaCsp).sort());
  for (const [d, v] of Object.entries(metaCsp)) assert.deepEqual(liveCsp[d], v, `${d} differs between web/app/index.html and vercel.json`);
  assert.deepEqual(liveCsp['frame-ancestors'], ["'none'"], 'no site may frame the page');
});

test('the CSP runs only the site\'s own scripts and contacts only testnet', () => {
  for (const csp of [metaCsp, liveCsp]) {
    assert.deepEqual(csp['default-src'], ["'self'"]);
    assert.deepEqual(csp['script-src'], ["'self'"], 'no inline scripts, no eval, no other hosts');
    assert.deepEqual(csp['object-src'], ["'none'"]);
    assert.deepEqual(csp['base-uri'], ["'none'"]);
    assert.deepEqual(csp['form-action'], ["'none'"]);
    assert.deepEqual(csp['font-src'], ["'self'"], 'fonts come from the site itself');
    assert.deepEqual(csp['style-src'], ["'self'", "'unsafe-inline'"], 'inline styles only for the wallets kit and the dialog');
    assert.deepEqual(csp['connect-src'].sort(), ["'self'", TESTNET.rpcUrl, TESTNET.horizonUrl, 'https://friendbot.stellar.org'].sort());
    assert.ok(!Object.values(csp).flat().some((v) => v === '*' || v.includes("'unsafe-eval'") || v === 'http:' || v === 'https:'), 'no wildcards or eval');
  }
});

test('the live site sends the other security headers', () => {
  assert.match(headers['Strict-Transport-Security'], /^max-age=\d{8,}/);
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['Referrer-Policy'], 'no-referrer');
  assert.equal(headers['Cross-Origin-Opener-Policy'], 'same-origin');
  for (const f of ['camera', 'microphone', 'geolocation', 'payment', 'usb']) assert.match(headers['Permissions-Policy'], new RegExp(`(^|, )${f}=\\(\\)`), `${f} is off`);
});
