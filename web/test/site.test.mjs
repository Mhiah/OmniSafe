// What the live site serves besides the app: the link-preview tags, the
// preview image, the icons, and the Vercel settings that build site/.
// Offline; scripts/check-live.mjs checks the same things on the live site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tabIconSvg } from '../brand/logo.js';

const web = new URL('../', import.meta.url);
const html = fs.readFileSync(new URL('index.html', web), 'utf8');
const meta = (p) => html.match(new RegExp(`<meta (?:property|name)="${p}" content="([^"]*)"`))?.[1];
const SITE = 'https://omnisafe.myacxt.site/';

test('the page has link-preview tags, an image of the right size and its icons', () => {
  for (const p of ['og:title', 'og:description', 'og:image:alt', 'description']) assert.ok(meta(p)?.length > 20, `${p} is set`);
  assert.equal(meta('og:url'), SITE);
  assert.equal(meta('og:image'), `${SITE}og.png`, 'crawlers need the full address of the image');
  assert.equal(meta('twitter:card'), 'summary_large_image');
  assert.match(meta('og:description'), /Testnet only/);

  const png = fs.readFileSync(new URL('og.png', web));
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [Number(meta('og:image:width')), Number(meta('og:image:height'))]);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  assert.ok(png.length < 300_000, 'small enough for every app that shows previews');

  for (const [rel, file] of [['icon', 'favicon.svg'], ['apple-touch-icon', 'apple-touch-icon.png']]) {
    assert.match(html, new RegExp(`<link rel="${rel}" href="\\./${file.replace('.', '\\.')}"`));
    assert.ok(fs.statSync(new URL(file, web)).size > 0, `${file} exists`);
  }
  assert.equal(fs.readFileSync(new URL('favicon.svg', web), 'utf8'), `${tabIconSvg()}\n`, 'the tab icon is the logo in web/brand/logo.js; run node web/brand/make-images.mjs');
});

test('the website shows no logo, only the name: the logo is the tab and home-screen icon', () => {
  assert.match(html, /<a class="brand"[^>]*>\s*OmniSafe\s*<\/a>/, 'the landing page header is the name alone');
  assert.doesNotMatch(html, /<svg|<img[^>]*(?:logo|icon)/i, 'no drawing or logo picture on the landing page');
  const src = new URL('src/', web);
  for (const f of fs.readdirSync(src, { recursive: true }).filter((x) => /\.jsx?$/.test(x))) assert.doesNotMatch(fs.readFileSync(new URL(f, src), 'utf8'), /brand\/logo|<Logo|favicon/, `${f} draws no logo`);
});

test('Vercel builds site/, which holds only what the page serves', () => {
  const vercel = JSON.parse(fs.readFileSync(new URL('../vercel.json', web), 'utf8'));
  assert.equal(vercel.outputDirectory, 'site');
  assert.equal(vercel.buildCommand, 'npm run build:site');
  assert.equal(vercel.installCommand, 'npm ci');
  const cached = vercel.headers.find((h) => h.headers.some((x) => /immutable/.test(x.value)));
  assert.equal(cached.source, '/dist/(chunks|assets)/(.*)', 'only files with a content hash in their name are cached for good');
  const builder = fs.readFileSync(new URL('build-site.mjs', web), 'utf8');
  assert.match(builder, /meta\.json/, 'the metafile is left out');
  assert.ok(builder.includes("'app/index.html'") && builder.includes("'images'"), 'the app and the landing page\'s pictures are copied');
  for (const f of ['index.html', 'favicon.svg', 'apple-touch-icon.png', 'og.png', 'robots.txt']) assert.ok(builder.includes(`'${f}'`), `${f} is copied`);
});
