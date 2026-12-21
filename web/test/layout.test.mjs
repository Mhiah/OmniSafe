// The desktop layout (app.css, layout A, split) places each screen's parts
// by their marks: s-head, s-intro, s-body and s-act. A screen that loses a
// mark would still work on a phone but fall apart on a wide screen, so each
// screen must carry every mark exactly once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const dir = new URL('../src/screens/', import.meta.url);
const SCREENS = ['Connect', 'Open', 'Assets', 'Keys', 'Review', 'Sign', 'Close', 'Verify', 'Safe', 'ReplaceMain', 'KeyChange'];
const count = (src, mark) => (src.match(new RegExp(`className="${mark}[ "]`, 'g')) ?? []).length;

test('every screen marks its intro, details and buttons once, for the desktop layout', () => {
  for (const name of SCREENS) {
    const src = fs.readFileSync(new URL(`${name}.jsx`, dir), 'utf8');
    assert.match(src, /<Screen /, `${name} uses the shared frame`);
    for (const mark of ['s-intro', 's-body', 's-act']) assert.equal(count(src, mark), 1, `${name} has one ${mark}`);
    assert.ok(name === 'Connect' ? count(src, 's-head') === 1 : /<Header /.test(src), `${name} has its top row`);
  }
});

test('the desktop layout gives each mark its own place, and phones keep one column', () => {
  const css = fs.readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.s-body \{ display: contents; \}/, 'below 1024 px the details sit in the single column');
  const wide = css.slice(css.indexOf('@media (min-width: 1024px)'));
  for (const [mark, area] of [['s-head', 'head'], ['s-intro', 'intro'], ['s-act', 'act'], ['s-body', 'body'], ['s-foot', 'foot']]) {
    assert.match(wide, new RegExp(`\\.layout-split > \\.${mark} \\{ grid-area: ${area};`), `${mark} has its area`);
  }
});
