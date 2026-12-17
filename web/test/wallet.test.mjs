// Connecting a wallet and the test account. Offline: the wallet is a stand-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Account, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { TESTNET } from '../../scripts/lib/omnisafe.mjs';
import { WalletError, checkedSigner, connectWallet, walletErrorMessage } from '../src/wallet.js';
import { createTestAccount } from '../src/test-signer.js';

const kp = Keypair.random();
const someTx = (source = kp.publicKey(), memoSeq = '1') => new TransactionBuilder(new Account(source, memoSeq), { fee: '100', networkPassphrase: TESTNET.passphrase })
  .addOperation(Operation.bumpSequence({ bumpTo: '0' })).setTimeout(60).build();

/** A stand-in for StellarWalletsKit. */
function fakeKit({ address = kp.publicKey(), network = { network: 'TESTNET', networkPassphrase: Networks.TESTNET }, sign, fetchError } = {}) {
  const calls = [];
  return {
    calls,
    fetchAddress: async () => {
      if (fetchError) throw fetchError;
      return { address };
    },
    getNetwork: async () => network,
    signTransaction: async (xdrB64, opts) => {
      calls.push(opts);
      if (sign) return sign(xdrB64);
      const tx = TransactionBuilder.fromXDR(xdrB64, opts.networkPassphrase);
      tx.sign(kp);
      return { signedTxXdr: tx.toXDR() };
    },
  };
}

test('a wallet on testnet connects and signs the transaction it is given, once, for testnet', async () => {
  const kit = fakeKit();
  const w = await connectWallet(kit);
  assert.equal(w.address, kp.publicKey());
  assert.equal(w.kind, 'wallet');
  const tx = someTx();
  const signed = await w.signer.signTransaction(tx);
  assert.equal(signed.hash().toString('hex'), tx.hash().toString('hex'));
  assert.equal(signed.signatures.length, 1);
  assert.equal(kit.calls.length, 1);
  assert.deepEqual(kit.calls[0], { address: kp.publicKey(), networkPassphrase: Networks.TESTNET });
});

test('a wallet on another network is refused, with the network named', async () => {
  await assert.rejects(connectWallet(fakeKit({ network: { network: 'PUBLIC', networkPassphrase: Networks.PUBLIC } })), (e) => e instanceof WalletError && /"PUBLIC", not testnet/.test(e.message));
  await assert.rejects(connectWallet(fakeKit({ network: null })), /another network, not testnet/);
});

test('a wallet that returns a different transaction is refused, so nothing is sent', async () => {
  const w = await connectWallet(fakeKit({ sign: () => ({ signedTxXdr: someTx(kp.publicKey(), '41').toXDR() }) }));
  await assert.rejects(w.signer.signTransaction(someTx()), (e) => e instanceof WalletError && /different transaction/.test(e.message));
  const odd = checkedSigner(kp.publicKey(), async () => undefined);
  await assert.rejects(odd.signTransaction(someTx()), WalletError);
});

test('a refusal, a missing wallet and a bad address each give a plain message', async () => {
  await assert.rejects(connectWallet(fakeKit({ fetchError: new Error('User declined access') })), /said no/);
  await assert.rejects(connectWallet(fakeKit({ fetchError: new Error('Freighter is not installed') })), /no wallet was found/);
  await assert.rejects(connectWallet(fakeKit({ address: 'GABC' })), /did not give an account address/);
  const w = await connectWallet(fakeKit({ sign: () => { throw new Error('User rejected the request'); } }));
  await assert.rejects(w.signer.signTransaction(someTx()), /said no.*Nothing was sent/);
  assert.match(walletErrorMessage({ code: -3 }), /could not be reached/);
});

test('the test account is funded once and signs without ever exposing its secret', async () => {
  const funded = [];
  const own = Keypair.random();
  const t = await createTestAccount({ fund: async (a) => funded.push(a), random: () => own });
  assert.deepEqual(funded, [own.publicKey()]);
  assert.equal(t.kind, 'test');
  const json = JSON.stringify(t);
  assert.ok(!json.includes(own.secret()), 'the secret must not be reachable from the account object');
  assert.ok(!Object.values(t).some((v) => v === own), 'the keypair itself is not handed out');
  const tx = someTx(own.publicKey());
  const signed = await t.signer.signTransaction(tx);
  assert.equal(signed.signatures.length, 1);
  // Ed25519 signatures are deterministic: the test key's own signature of this hash.
  assert.equal(signed.signatures[0].toXDR('base64'), own.signDecorated(tx.hash()).toXDR('base64'));
});

test('a failed Friendbot funding leaves no test account', async () => {
  await assert.rejects(createTestAccount({ fund: async () => { throw new Error('friendbot down'); } }), /friendbot down/);
});
