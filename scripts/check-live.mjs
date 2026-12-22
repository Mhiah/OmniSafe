// Checks the live site against vercel.json: every security header sent as
// written, the link-preview tags and image, the icons, HTTPS only, long
// caching only for files whose names change with their content, and nothing
// served beyond the page itself (no sources, no metafile).
// Usage: npm run check:live [-- https://omnisafe.myacxt.site]
import fs from 'node:fs';

const base = (process.argv[2] ?? 'https://omnisafe.myacxt.site').replace(/\/$/, '');
const config = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const wanted = config.headers.find((h) => h.source === '/(.*)').headers;

let failed = 0;
const check = (ok, what, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${!ok && detail ? `: ${detail}` : ''}`);
  if (!ok) failed++;
};
const get = (path, init) => fetch(`${base}${path}`, { redirect: 'manual', ...init });

const page = await get('/');
const html = await page.text();
check(page.status === 200 && /text\/html/.test(page.headers.get('content-type')), 'the page is served', `${page.status} ${page.headers.get('content-type')}`);
for (const { key, value } of wanted) check(page.headers.get(key) === value, `header ${key}`, `got ${JSON.stringify(page.headers.get(key))}`);

const meta = (prop) => html.match(new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`))?.[1];
for (const p of ['og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt', 'twitter:card']) check(Boolean(meta(p)), `link-preview tag ${p}`);
check(meta('og:url') === `${base}/` || !base.includes('omnisafe.myacxt.site'), 'og:url is this site', meta('og:url'));

const ogUrl = meta('og:image');
if (ogUrl) {
  const img = await fetch(ogUrl);
  const buf = Buffer.from(await img.arrayBuffer());
  const png = buf.subarray(1, 4).toString() === 'PNG';
  check(img.status === 200 && png && buf.readUInt32BE(16) === 1200 && buf.readUInt32BE(20) === 630, 'the preview image is a 1200 x 630 PNG', `${img.status}, ${png ? `${buf.readUInt32BE(16)} x ${buf.readUInt32BE(20)}` : 'not a PNG'}`);
}
// The landing page explains and links; the app, with its code and the keys, is a page of its own.
check(!/<script/i.test(html) && html.includes('href="./app/"'), 'the landing page runs no script and links to the app');
const app = await get('/app/');
const appHtml = await app.text();
check(app.status === 200 && appHtml.includes('../dist/main.js'), 'the app is served at /app/', String(app.status));
for (const { key, value } of wanted) check(app.headers.get(key) === value, `/app/ header ${key}`, `got ${JSON.stringify(app.headers.get(key))}`);
const proof = await get('/proof/');
const proofHtml = await proof.text();
check(proof.status === 200 && proofHtml.includes('id="runs"') && !/<script/i.test(proofHtml), 'the proof page is served at /proof/ and runs no script', String(proof.status));
for (const { key, value } of wanted) check(proof.headers.get(key) === value, `/proof/ header ${key}`, `got ${JSON.stringify(proof.headers.get(key))}`);
for (const [, src] of html.matchAll(/<img src="\.(\/[^"]+)"/g)) {
  const r = await get(src);
  check(r.status === 200 && (r.headers.get('content-type') ?? '').startsWith('image/'), `picture ${src} is served`, `${r.status} ${r.headers.get('content-type')}`);
}
for (const [path, type] of [['/dist/landing.css', 'text/css'], ['/favicon.svg', 'image/svg+xml'], ['/apple-touch-icon.png', 'image/png'], ['/dist/main.js', 'javascript'], ['/dist/main.css', 'text/css'], ['/robots.txt', 'text/plain']]) {
  const r = await get(path);
  check(r.status === 200 && (r.headers.get('content-type') ?? '').includes(type), `${path} is served as ${type}`, `${r.status} ${r.headers.get('content-type')}`);
}

// Fonts and split-off chunks have content hashes in their names, so they can be cached for good.
const css = await (await get('/dist/main.css')).text();
const font = css.match(/url\("?\.?\/?(assets\/[^")]+\.woff2)"?\)/)?.[1];
if (font) {
  const r = await get(`/dist/${font}`);
  check(r.status === 200 && /immutable/.test(r.headers.get('cache-control') ?? ''), 'a font is cached for good', `${r.status} ${r.headers.get('cache-control')}`);
} else check(false, 'a font is linked from main.css');
const main = await get('/dist/main.js');
check(!/immutable/.test(main.headers.get('cache-control') ?? ''), 'main.js, whose name stays the same, is not cached for good', main.headers.get('cache-control'));

for (const path of ['/dist/meta.json', '/src/App.jsx', '/web/src/App.jsx', '/package.json', '/vercel.json', '/.env', '/web/e2e/journey.spec.mjs']) {
  const r = await get(path);
  check(r.status === 404, `${path} is not served`, String(r.status));
}

if (base.startsWith('https://')) {
  const r = await fetch(base.replace('https://', 'http://'), { redirect: 'manual' });
  check([301, 308].includes(r.status) && (r.headers.get('location') ?? '').startsWith('https://'), 'plain HTTP is sent to HTTPS', `${r.status} ${r.headers.get('location')}`);
}

console.log(failed ? `${failed} check(s) failed on ${base}` : `Every check passed on ${base}.`);
process.exit(failed ? 1 : 0);
