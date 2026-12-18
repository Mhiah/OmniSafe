// What the page says while a wallet is asked to sign (screens/tx.jsx), drawn
// to HTML with React's server renderer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: {
    contents: "import { renderToStaticMarkup } from 'react-dom/server'; import { createElement } from 'react'; import { Progress } from './tx.jsx'; export const draw = (p) => renderToStaticMarkup(createElement(Progress, p));",
    resolveDir: fileURLToPath(new URL('../src/screens/', import.meta.url)),
    loader: 'js',
  },
  bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic', logLevel: 'error',
});
const mod = { exports: {} };
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url));
const draw = (p) => mod.exports.draw({ stage: 'sign', status: undefined, seconds: 0, info: null, accountKind: 'wallet', checked: 'Checked', ...p });

test('while a wallet is asked to sign, its mistaken fee warning is explained, and no other warning is', () => {
  const html = draw({});
  assert.match(html, /You have about 2 minutes/);
  assert.match(html, /Insufficient funds for fee/);
  assert.match(html, /on Testnet and on the right account/);
  assert.match(html, /If it warns about anything else, say no\./);
  for (const other of [{ accountKind: 'test' }, { stage: 'check' }, { stage: 'send' }, { stage: null, status: 'SUCCESS' }]) {
    assert.doesNotMatch(draw(other), /Insufficient funds/, JSON.stringify(other));
  }
});
