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
import { checkMainnetRun, toStroops } from '../lib/mainnet-check.mjs';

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
  assert.deepEqual(scripts.sort(), ['deploy-release.mjs', 'mainnet-proof.mjs', 'verify-claims.mjs']);
  // verify-claims.mjs only reads mainnet: it can't reach a key, sign or send.
  const verify = readFileSync(join(ROOT, 'scripts/verify-claims.mjs'), 'utf8');
  assert.match(verify, /import \{ MAINNET \} from '\.\/lib\/mainnet\.mjs'/);
  assert.doesNotMatch(verify, /deployerKey|storedKey|Keypair|\b(invoke|classic|sendAndWait|spendFromSafe|callAsSafe)\b/);
});

test('the mainnet recheck accepts the published record only when the chain agrees with it', async () => {
  const file = (f) => JSON.parse(readFileSync(join(ROOT, 'deployments', f), 'utf8'));
  const [dep, proof, testnet] = [file('mainnet.json'), file('mainnet-proof.json'), file('testnet.json')];
  const at = (name) => proof.steps.find((s) => s.step.startsWith(name));
  const { oldAccount, issuer } = at('create the old account');
  const token = at("create PROOF's").contract;
  // A chain that agrees with the record; `change` makes it disagree.
  const chain = (change = {}) => {
    const fees = new Map([
      ...Object.entries(dep.transactions).map(([k, h]) => [h, toStroops(dep.feesXlm[k])]),
      ...proof.steps.map((s) => [s.hash, s.fee ?? 1]),
      [proof.returned.hash, toStroops(proof.returned.fee)],
    ]);
    const xlm = BigInt(at('move').xlmMoved);
    const good = {
      wasmHash: async (c) => (c === dep.mover ? testnet.moverWasmHash : testnet.safeWasmHash),
      daysLeft: async () => [119, 119, 119],
      tx: async (h) => (fees.has(h) ? { hash: h, successful: h !== at('try to').hash, fee_charged: String(fees.get(h)), signatures: ['s'] } : null),
      effects: async () => [
        { type: 'account_debited', account: oldAccount, asset_type: 'native', amount: '1.5371412' },
        { type: 'account_removed', account: oldAccount },
      ],
      exists: async () => false,
      balance: async () => 1_000_000_000n,
      decodeMove: () => ({ problems: [], amounts: new Map([[token, 1_000_000_000n]]), xlmAmount: xlm, xlmBefore: 50_000_800n }),
    };
    return { ...good, ...Object.fromEntries(Object.entries(change).map(([k, f]) => [k, f(good[k])])) };
  };
  const run = async (change, more = {}) => (await checkMainnetRun({ dep, proof, testnet, chain: chain(change), ...more })).filter((c) => !c.ok);
  assert.deepEqual(await run({}), []);
  assert.deepEqual(await run({}, { linked: [at('move').hash] }), []);

  const move = at('move').hash;
  const wrong = [
    [{ wasmHash: () => async () => '00' }, /the mover runs 00; the safe runs 00/],
    [{ daysLeft: () => async () => [null, 5, 5] }, /archived/],
    [{ tx: (f) => async (h) => (h === move ? null : f(h)) }, /17637d not found/],
    [{ tx: (f) => async (h) => ({ ...await f(h), successful: true }) }, /8eeca8 succeeded/],
    [{ tx: (f) => async (h) => ({ ...await f(h), fee_charged: '7' }) }, /17637d was charged 7 stroops, not 1553220/],
    [{ tx: (f) => async (h) => ({ ...await f(h), signatures: ['s', 't'] }) }, /2 signatures/],
    [{ decodeMove: (f) => () => ({ ...f(), problems: ['a call hidden inside the transfer'] }) }, /a call hidden/],
    [{ decodeMove: (f) => () => ({ ...f(), amounts: new Map([[token, 999_999_999n]]) }) }, /the PROOF amount differs/],
    [{ decodeMove: (f) => () => ({ ...f(), xlmAmount: 1n }) }, /the XLM amount differs/],
    [{ decodeMove: (f) => () => ({ ...f(), xlmBefore: 50_000_801n }) }, /50000800 of 50000801 stroops/],
    [{ exists: () => async (a) => a === oldAccount }, /the old account still exists/],
    [{ exists: () => async (a) => a === issuer }, /issuer still exists/],
    [{ balance: () => async () => 999_999_999n }, /the safe holds 999999999 of 1000000000/],
    [{ effects: (f) => async () => (await f()).slice(0, 1) }, /did not remove the old account/],
  ];
  for (const [change, why] of wrong) {
    const failed = await run(change);
    assert.ok(failed.length > 0 && why.test(failed.map((c) => c.detail).join(' | ')), `${why}: ${JSON.stringify(failed)}`);
  }
  // A page that links a mainnet transaction the record doesn't have.
  assert.match((await run({ tx: () => async (h) => ({ hash: h, successful: true, fee_charged: '1', signatures: ['s'] }) }, { linked: ['ab'.repeat(32)] }))[0].detail, /ababab is linked in the pages but not in the record/);
  assert.throws(() => toStroops('1e7'), /not an XLM amount/);
});
