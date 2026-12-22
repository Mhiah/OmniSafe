// Puts together site/, the folder Vercel serves: the page, its built files
// and its icons, nothing else (no sources, tests or esbuild's metafile).
// Run after `npm run build:web`; `npm run build:site` does both.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const web = path.join(root, 'web');
const site = path.join(root, 'site');

fs.rmSync(site, { recursive: true, force: true });
fs.mkdirSync(site);
for (const f of ['index.html', 'favicon.svg', 'logo.svg', 'apple-touch-icon.png', 'og.png', 'robots.txt']) {
  fs.copyFileSync(path.join(web, f), path.join(site, f));
}
// The app has its own page, /app/, so the landing page loads none of its code.
fs.mkdirSync(path.join(site, 'app'));
fs.copyFileSync(path.join(web, 'app/index.html'), path.join(site, 'app/index.html'));
// The proof page: plain HTML and the landing page's styles.
fs.mkdirSync(path.join(site, 'proof'));
fs.copyFileSync(path.join(web, 'proof/index.html'), path.join(site, 'proof/index.html'));
fs.cpSync(path.join(web, 'images'), path.join(site, 'images'), { recursive: true });
fs.cpSync(path.join(web, 'dist'), path.join(site, 'dist'), {
  recursive: true,
  filter: (src) => !src.endsWith('meta.json') && !src.endsWith('.map') && !src.includes(`${path.sep}preview`) && !/compare-.*\.html$/.test(src),
});

const files = fs.readdirSync(site, { recursive: true }).filter((f) => fs.statSync(path.join(site, f)).isFile());
const bytes = files.reduce((s, f) => s + fs.statSync(path.join(site, f)).size, 0);
console.log(`site/: ${files.length} files, ${(bytes / 1024).toFixed(0)} KB`);
for (const f of files.sort()) console.log(`  ${f}`);
