// Makes the site's icons and its link-preview image from the page's own look
// (direction A, Ledger: web/src/app.css), and writes them into web/:
//   favicon.svg           the logo (web/src/logo.js), as in the page header
//   apple-touch-icon.png  180 x 180, for a phone's home screen
//   og.png                1200 x 630, shown when the link is shared
// Run with `node web/brand/make-images.mjs` after changing the look, the logo
// or the words; the results are committed. Uses Playwright's Chromium.
import fs from 'node:fs';
import { chromium } from '@playwright/test';
import { logoSvg } from '../src/logo.js';

const web = new URL('../', import.meta.url);
const font = (f) => `data:font/woff2;base64,${fs.readFileSync(new URL(`../../node_modules/@fontsource-variable/${f}`, import.meta.url)).toString('base64')}`;

const C = { ground: '#F6F6F3', card: '#FFFFFF', ink: '#15171A', muted: '#585D65', line: '#E1E1DA', accent: '#0D6A4D', accentInk: '#0B5C42', warnSoft: '#FBF1DC', warn: '#7A4F00' };

// The tab icon: the logo as it is in the page header, on its rounded square.
fs.writeFileSync(new URL('favicon.svg', web), `${logoSvg()}\n`);

const css = `
@font-face { font-family: Geist; src: url(${font('geist/files/geist-latin-wght-normal.woff2')}) format('woff2'); font-weight: 100 900; }
@font-face { font-family: Geist Mono; src: url(${font('geist-mono/files/geist-mono-latin-wght-normal.woff2')}) format('woff2'); font-weight: 100 900; }
* { box-sizing: border-box; margin: 0; }
html, body { width: 100%; height: 100%; }
body { background: ${C.ground}; color: ${C.ink}; font-family: Geist, sans-serif; -webkit-font-smoothing: antialiased; }
.num { font-family: 'Geist Mono', monospace; font-variant-numeric: tabular-nums; }
`;

const steps = [
  ['See what your account holds', 'Every balance, and anything that would block the move.'],
  ['Make and save two keys', '24 words each, on paper. Nothing is stored here.'],
  ['Sign once, close the old account', 'The page checks nothing was left behind.'],
];

const og = `<!doctype html><html><head><meta charset="utf-8"><style>${css}
.wrap { position: absolute; inset: 0; padding: 60px 64px 56px; display: flex; flex-direction: column; }
.top { display: flex; align-items: center; gap: 14px; }
.brand { display: flex; align-items: center; gap: 16px; font-family: 'Geist Mono', monospace; font-size: 34px; font-weight: 600; letter-spacing: -0.02em; }
.pill { margin-left: auto; display: inline-flex; align-items: center; gap: 10px; border: 1.5px solid ${C.line}; background: ${C.card}; border-radius: 999px; padding: 8px 20px; font-family: 'Geist Mono', monospace; font-size: 18px; font-weight: 500; text-transform: uppercase; letter-spacing: .12em; color: ${C.muted}; }
.main { flex: 1; display: flex; gap: 40px; align-items: center; padding: 26px 0 10px; }
.left { flex: 1; display: flex; flex-direction: column; gap: 22px; }
h1 { font-family: 'Geist Mono', monospace; text-transform: uppercase; font-size: 54px; line-height: 1.08; font-weight: 600; letter-spacing: -0.035em; text-wrap: balance; }
.sub { font-size: 25px; line-height: 1.4; color: ${C.muted}; max-width: 620px; text-wrap: pretty; }
.card { width: 400px; background: ${C.card}; border: 1.5px solid ${C.line}; border-radius: 18px; padding: 24px 26px 26px; display: flex; flex-direction: column; gap: 18px; }
.card h2 { font-family: 'Geist Mono', monospace; font-size: 16px; font-weight: 500; text-transform: uppercase; letter-spacing: .12em; color: ${C.muted}; }
.step { display: flex; gap: 16px; }
.n { flex: none; width: 38px; height: 38px; border-radius: 50%; border: 1.5px solid ${C.line}; background: ${C.ground}; display: grid; place-items: center; font-size: 18px; }
.step strong { display: block; font-family: 'Geist Mono', monospace; font-size: 19px; font-weight: 600; line-height: 1.3; letter-spacing: -0.02em; }
.step small { display: block; font-size: 18px; line-height: 1.35; color: ${C.muted}; margin-top: 3px; }
.foot { display: flex; align-items: center; justify-content: space-between; font-size: 22px; color: ${C.muted}; }
.foot b { color: ${C.accentInk}; font-weight: 600; }
</style></head><body><div class="wrap">
  <div class="top">
    <span class="brand">${logoSvg({ size: 46 })}OmniSafe</span>
    <span class="pill">Testnet</span>
  </div>
  <div class="main">
    <div class="left">
      <h1>Move everything into a post&#8209;quantum safe</h1>
      <p class="sub">One signature moves every balance from a Stellar account into a safe that only <span style="white-space:nowrap">ML-DSA-87</span> keys can spend.</p>
    </div>
    <div class="card">
      <h2>What happens</h2>
      ${steps.map(([t, s], i) => `<div class="step"><span class="n num">${i + 1}</span><div><strong>${t}</strong><small>${s}</small></div></div>`).join('')}
    </div>
  </div>
  <div class="foot"><b>omnisafe.myacxt.site</b><span>Testnet only. Not audited. Open source.</span></div>
</div></body></html>`;

// The home-screen icon fills its square: phones round the corners themselves.
const touch = `<!doctype html><html><head><style>${css} svg { display: block; }</style></head><body>${logoSvg({ size: 180, radius: 0 })}</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(og);
  await page.evaluate(() => document.fonts.ready);
  const over = await page.evaluate(() => [...document.querySelectorAll('.wrap *')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().bottom > 630).map((e) => e.className || e.tagName));
  if (over.length) throw new Error(`the preview image overflows: ${over.join(', ')}`);
  await page.screenshot({ path: new URL('og.png', web).pathname });
  await page.setViewportSize({ width: 180, height: 180 });
  await page.setContent(touch);
  await page.screenshot({ path: new URL('apple-touch-icon.png', web).pathname });
} finally {
  await browser.close();
}
for (const f of ['favicon.svg', 'apple-touch-icon.png', 'og.png']) console.log(`web/${f}: ${(fs.statSync(new URL(f, web)).size / 1024).toFixed(1)} KB`);
