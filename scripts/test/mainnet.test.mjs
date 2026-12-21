// The one mainnet proof run: the network switch, where its keys are kept, and
// that the website and the app can't reach it. Offline: nothing is sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, statSync, chmodSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Account, Asset, Networks, Operation } from '@stellar/stellar-sdk';
import { TESTNET, fund, network, networkId, prepareClassic, toHex, txUrl, useNetwork, useRpcServer, xlmToken } from '../lib/omnisafe.mjs';
import { MAINNET, forgetKey, keyDir, patientFetch, storedKey } from '../lib/mainnet.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;

test('the library is on testnet unless a script points it at mainnet, and Friendbot is refused there', async () => {
  assert.equal(network, TESTNET);
  assert.equal(xlmToken(), Asset.native().contractId(Networks.TESTNET));
  const testnetId = toHex(networkId());
  // The bid for a place in a ledger: the minimum on testnet, more on mainnet, whose ledgers are busy.
  const from = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
  const feeOfTwo = async () => {
    useRpcServer({ getAccount: async () => new Account(from, '1'), getLatestLedger: async () => ({ closeTime: '1797894212' }) });
    const op = Operation.bumpSequence({ bumpTo: '2' });
    return Number((await prepareClassic(from, [op, op])).tx.fee);
  };
  assert.equal(await feeOfTwo(), 200);
  useNetwork(MAINNET);
  try {
    assert.equal(MAINNET.passphrase, Networks.PUBLIC);
    assert.equal(await feeOfTwo(), 80_000, 'and closing the old account still fits in the 100,000 stroops kept for it');
    assert.equal(xlmToken(), Asset.native().contractId(Networks.PUBLIC));
    assert.notEqual(toHex(networkId()), testnetId);
    assert.match(txUrl('ab'), /^https:\/\/stellar\.expert\/explorer\/public\/tx\/ab$/);
    await assert.rejects(fund('GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'), /Friendbot is testnet only/);
  } finally {
    useNetwork(TESTNET);
  }
  assert.equal(toHex(networkId()), testnetId);
  // One dropped connection doesn't stop the run; an answer, even an error, is not asked for twice.
  let asked = 0, drops = 2, answer = () => new Response('busy', { status: 500 });
  const slept = [];
  const patient = patientFetch(async () => { asked++; if (drops-- > 0) throw new TypeError('fetch failed'); return answer(); }, { tries: 3, sleep: async (ms) => { slept.push(ms); } });
  const r = await patient('x');
  assert.deepEqual([r.status, await r.text(), asked, slept], [500, 'busy', 3, [1_000, 2_000]]);
  drops = 3;
  await assert.rejects(patient('x'), /fetch failed/, 'gives up after its tries');
  // Refused after a lost answer: it may already be waiting, so it is waited for. Refused outright: refused.
  const send = { method: 'POST', body: JSON.stringify({ method: 'sendTransaction' }) };
  for (const status of ['TRY_AGAIN_LATER', 'ERROR', 'PENDING']) {
    answer = () => new Response(JSON.stringify({ result: { status, hash: 'ab' } }));
    drops = 1;
    assert.deepEqual((await (await patient('x', send)).json()).result, { status: status === 'PENDING' ? status : 'DUPLICATE', hash: 'ab' });
    drops = 0;
    assert.equal((await (await patient('x', send)).json()).result.status, status);
  }
  assert.match(txUrl('ab'), /explorer\/testnet\/tx\/ab$/);
});

test('a mainnet key is made once, kept where only this user can read it, outside the repository', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'omnisafe-mainnet-test-')), 'keys');
  assert.throws(() => storedKey('deployer', { dir }), /no mainnet deployer key yet/);
  const a = storedKey('deployer', { dir, create: true });
  const file = join(dir, 'deployer.secret');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.equal(storedKey('deployer', { dir }).publicKey(), a.publicKey(), 'read back, not made again');
  assert.notEqual(storedKey('issuer', { dir, create: true }).publicKey(), a.publicKey());
  chmodSync(file, 0o644);
  assert.throws(() => storedKey('deployer', { dir }), /can be read by other users/);
  forgetKey('deployer', { dir });
  assert.equal(existsSync(file), false);
  assert.throws(() => keyDir(join(ROOT, 'deployments')), /outside the repository/);
  assert.throws(() => keyDir(ROOT), /outside the repository/);
  assert.throws(() => storedKey('../x', { dir, create: true }), /not a key name/);
});

test('the website and the app never reach mainnet: nothing under web/ imports mainnet.mjs or switches network', () => {
  // The page's own code (built bundles carry the SDK's list of every network,
  // and the wallet tests use mainnet's name to check a mainnet wallet is refused).
  const files = [join(ROOT, 'web/index.html'), join(ROOT, 'web/app/index.html'), join(ROOT, 'web/build-site.mjs')];
  const walk = (d) => readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p); else if (/\.(m?js|jsx)$/.test(e.name)) files.push(p);
  });
  walk(join(ROOT, 'web/src'));
  assert.ok(files.length > 20);
  const bad = files.filter((f) => /mainnet\.mjs|useNetwork|Networks\.PUBLIC/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(bad, []);
  const scripts = readdirSync(join(ROOT, 'scripts')).filter((f) => f.endsWith('.mjs'))
    .filter((f) => /useNetwork\(/.test(readFileSync(join(ROOT, 'scripts', f), 'utf8')));
  assert.deepEqual(scripts.sort(), ['deploy-release.mjs', 'mainnet-proof.mjs']);
});
