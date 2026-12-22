// Offline: the README, JUDGING.md and docs/ point only at files, headings and
// tests that exist, so a renamed test or a moved file can't leave a claim
// without its proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const pages = ['README.md', 'JUDGING.md', 'AGENTS.md', ...readdirSync(new URL('docs/', root)).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
const slug = (t) => t.trim().toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[^\p{L}\p{N}_\- ]/gu, '').replace(/ /g, '-');
const headings = (path) => [...read(path).matchAll(/^#{1,6} (.*)$/gm)].map((m) => slug(m[1]));
/** Every link in a page to something in this repo, as { text, path, anchor }, the path from the repo's root. */
const links = (page) => [...read(page).matchAll(/\[((?:[^[\]]|\[[^\]]*\])*)\]\(([^)\s]+)\)/g)]
  .filter(([, , to]) => !/^[a-z]+:/.test(to))
  .map(([, text, to]) => {
    const [file, anchor] = to.split('#');
    return { text, anchor, path: file ? decodeURIComponent(new URL(file, new URL(page, root)).href.slice(root.href.length)) : page };
  });

test('every link between the README, JUDGING.md and docs/ opens a file and a heading that exist', () => {
  for (const page of pages) {
    for (const { path, anchor } of links(page)) {
      assert.ok(existsSync(new URL(path, root)), `${page} links to ${path}, which doesn't exist`);
      if (anchor && path.endsWith('.md')) assert.ok(headings(path).includes(anchor), `${page} links to ${path}#${anchor}, which has no such heading`);
    }
  }
});

test('every test that docs/EVIDENCE.md names is in the file it links to', () => {
  const named = links('docs/EVIDENCE.md').filter((l) => /^`[^`]+`$/.test(l.text) && statSync(new URL(l.path, root)).isFile());
  assert.ok(named.length >= 20, `${named.length} found`);
  for (const { text, path } of named) {
    const name = text.slice(1, -1);
    if (path.endsWith(`/${name}`)) continue; // the file itself
    const at = path.endsWith('.rs') ? `fn ${name}(` : `test('${name}`;
    assert.ok(read(path).includes(at), `docs/EVIDENCE.md names the test "${name}", which is not in ${path}`);
  }
});
