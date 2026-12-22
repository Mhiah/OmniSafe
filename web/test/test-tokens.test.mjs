// The test account's tokens (web/src/test-tokens.js, test-signer.js), against
// a stand-in network. Offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Account, Keypair, StrKey, TransactionBuilder, scValToNative } from '@stellar/stellar-sdk';
import { FEE_NEED, TESTNET, toHex } from '../../scripts/lib/omnisafe.mjs';
import { createTestAccount, createTestAccountWithTokens } from '../src/test-signer.js';
import { DEMO_TOKEN_WASM, giveTestTokens, makeMakers } from '../src/test-tokens.js';

const DSOR = StrKey.encodeContract(new Uint8Array(32).fill(9));

/** Records every call; builds and signs what the page would send. */
function fakeNet({ failOn } = {}) {
  const log = [];
  const build = async (signer, ops) => {
    const b = new TransactionBuilder(new Account(signer.publicKey(), '1'), { fee: '100', networkPassphrase: TESTNET.passphrase }).setTimeout(60);
    ops.forEach((o) => b.addOperation(o));
    const tx = b.build();
    if (typeof signer.signTransaction === 'function') return signer.signTransaction(tx);
    tx.sign(signer);
    return tx;
  };
  const step = (name, fn) => async (...a) => {
    if (failOn === name) throw new Error(`${name} failed`);
    const r = await fn(...a);
    log.push({ name, ...r });
    return r;
  };
  return {
    log,
    fund: step('fund', async (address, need) => ({ address, need })),
    classic: step('classic', async (s, ops) => ({ tx: await build(s, ops) })),
    invoke: step('invoke', async (s, op) => ({ tx: await build(s, [op]) })),
    deployDemoToken: step('deploy', async (s, wasmHash, { symbol }) => ({ token: DSOR, by: s.publicKey(), wasmHash, symbol })),
  };
}

test('the test account gets TUSD, TEUR and DSOR, and only the Soroban-only one has to be listed by contract', async () => {
  const net = fakeNet();
  const t = await createTestAccount({ fund: async () => {} });
  assert.deepEqual(await giveTestTokens(t.signer, await makeMakers(net), net), [DSOR]);

  const { tx } = net.log.find((l) => l.name === 'classic');
  assert.deepEqual(tx.operations.map((o) => [o.type, (o.line ?? o.asset).code, o.amount]), [
    ['changeTrust', 'TUSD', undefined], ['payment', 'TUSD', '250.0000000'], ['changeTrust', 'TEUR', undefined], ['payment', 'TEUR', '90.0000000'],
  ]);
  const issuer = tx.operations[1].source;
  assert.deepEqual(new Map(net.log.filter((l) => l.name === 'fund').map((l) => [l.address === issuer, l.need])), new Map([[true, FEE_NEED.issuer], [false, FEE_NEED.helper]]), 'each is funded for what it pays');
  assert.equal(tx.source, t.address);
  assert.ok(tx.operations.filter((o) => o.type === 'payment').every((o) => o.destination === t.address && o.source === issuer && o.asset.issuer === issuer));
  assert.equal(tx.signatures.length, 2, 'the owner and the issuer both sign');
  for (const pk of [t.address, issuer]) {
    assert.ok(tx.signatures.some((s) => { try { return Keypair.fromPublicKey(pk).verify(tx.hash(), s.signature.value ?? s.signature()); } catch { return false; } }), `${pk} signed`);
  }

  const calls = net.log.filter((l) => l.name === 'invoke').map((l) => l.tx);
  assert.equal(calls.filter((c) => c.source === issuer).length, 2, 'the contract of each classic token is created');
  const deploy = net.log.find((l) => l.name === 'deploy');
  assert.ok(deploy.wasmHash instanceof Uint8Array && deploy.wasmHash.length === 32, 'the code hash goes as 32 bytes, which is all the SDK takes');
  assert.deepEqual([toHex(deploy.wasmHash), deploy.symbol], [DEMO_TOKEN_WASM, 'DSOR']);
  const mint = calls.find((c) => c.source === deploy.by).operations[0].func.invokeContract;
  const args = (typeof mint === 'function' ? mint.call(calls.find((c) => c.source === deploy.by).operations[0].func) : mint).args;
  assert.deepEqual((typeof args === 'function' ? args() : args).map(scValToNative), [t.address, 12_345_678_901n]);
});

test('the helpers are new for every test account, and none of their secrets is handed out', async () => {
  const nets = [fakeNet(), fakeNet()];
  const accounts = [];
  for (const net of nets) accounts.push(await createTestAccountWithTokens({ fund: async () => {}, makers: () => makeMakers(net), give: (s, m) => giveTestTokens(s, m, net) }));
  const funded = nets.flatMap((n) => n.log.filter((l) => l.name === 'fund').map((l) => l.address));
  assert.equal(new Set(funded).size, 4);
  assert.doesNotMatch(JSON.stringify(accounts), /S[A-Z2-7]{55}/);
  assert.deepEqual(accounts.map((a) => [a.kind, a.sorobanTokens, a.tokens]), [['test', [DSOR], 'made'], ['test', [DSOR], 'made']]);
});

test('if any token can\'t be made, or takes too long, a new account with only XLM is used, never a half-ready one', async () => {
  const real = (failOn) => { const net = fakeNet({ failOn }); return { makers: () => makeMakers(net), give: (s, m) => giveTestTokens(s, m, net) }; };
  for (const how of [
    ...['fund', 'classic', 'invoke', 'deploy'].map(real),
    { makers: async () => ({}), give: () => new Promise(() => {}) },
    { makers: () => new Promise(() => {}), give: async () => [] },
  ]) {
    const funded = [];
    const stages = [];
    const a = await createTestAccountWithTokens({ fund: async (x) => funded.push(x), ...how, limitMs: 50, onStage: (s) => stages.push(s) });
    assert.equal(funded.length, 2);
    assert.notEqual(funded[0], funded[1]);
    assert.equal(a.address, funded[1], 'the account that may hold some of the tokens is dropped');
    assert.deepEqual([a.sorobanTokens, a.tokens], [[], 'failed']);
    assert.deepEqual(stages, ['fund', 'tokens', 'fund']);
  }
});

test('when Friendbot itself is down there is no account at all', async () => {
  await assert.rejects(createTestAccountWithTokens({ fund: async () => { throw new Error('friendbot down'); }, makers: async () => ({}), give: async () => [] }), /friendbot down/);
});
