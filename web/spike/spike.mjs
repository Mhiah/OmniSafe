// Wallet spike (web app plan, step 1): can a real wallet sign the move?
//
// One bare page. It connects Freighter (the kit calls it Varial) through
// Stellar Wallets Kit 2.8.0, builds the real move transaction for the
// connected testnet account, asks the wallet to sign it once, sends it, and
// checks the result. Nothing else: no screens, no design.
//
// TESTNET ONLY. The two ML-DSA-87 keys are made in this page and thrown away
// at the end, so whatever this moves into the safe stays there. Use a new,
// empty testnet account: the page funds it from Friendbot. Only public
// fingerprints are shown. Keys never leave memory.
//
// With ?signer=test the page uses a labelled testnet-only signer instead of a
// wallet, so the same path can be checked without an extension.
import { StellarWalletsKit } from '@creit.tech/stellar-wallets-kit/sdk';
import { VarialModule, VARIAL_ID } from '@creit.tech/stellar-wallets-kit/modules/freighter';
import { Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import {
  TESTNET, checkMigrateAuth, fingerprint, fmt, fund, horizon, inventory, invoke, migrateAuthProblems, migrateOp, newKey,
  planXlm, safeAddressFor, toHex, tokenBalance, txUrl, walletSigner, xlmToken,
} from '../../scripts/lib/omnisafe.mjs';
import dep from '../../deployments/testnet.json' with { type: 'json' };

const testMode = new URLSearchParams(location.search).get('signer') === 'test';
const out = { network: 'testnet', page: 'wallet spike', signer: testMode ? 'testnet-only test signer' : 'Freighter via Stellar Wallets Kit 2.8.0', runIn: navigator.userAgent, mover: dep.mover, checks: [] };
let failed = 0;
const $ = (id) => document.getElementById(id);
const line = (s, cls) => {
  const el = document.createElement('div');
  if (cls) el.className = cls;
  el.textContent = s;
  $('log').append(el);
};
const check = (name, ok, detail = '') => {
  out.checks.push({ check: name, pass: ok, detail });
  line(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`, ok ? 'pass' : 'fail');
  if (!ok) failed++;
};
const b64Bytes = (b64) => atob(b64).length;
const wipe = (...keys) => keys.forEach((k) => { k.seed.fill(0); k.secretKey.fill(0); });

$('mode').textContent = testMode ? 'Signer: testnet-only test signer (no wallet)' : 'Signer: your wallet (Freighter)';

/** The connected account as a walletSigner, plus a record of every signing request. */
async function connect() {
  const calls = [];
  if (testMode) {
    const kp = Keypair.random(); // testnet only; never handed to the library
    return {
      address: kp.publicKey(),
      calls,
      signer: walletSigner(kp.publicKey(), async (xdrB64) => {
        const tx = TransactionBuilder.fromXDR(xdrB64, TESTNET.passphrase);
        tx.sign(kp);
        calls.push({ sentBytes: b64Bytes(xdrB64), returnedBytes: b64Bytes(tx.toXDR()), sameHash: true });
        return tx.toXDR();
      }),
    };
  }
  StellarWalletsKit.init({ modules: [new VarialModule()], selectedWalletId: VARIAL_ID, network: Networks.TESTNET });
  const { address } = await StellarWalletsKit.fetchAddress();
  const net = await StellarWalletsKit.getNetwork();
  if (net.networkPassphrase !== TESTNET.passphrase) {
    throw new Error(`the wallet is on "${net.network}", not testnet: switch it to Testnet and reload`);
  }
  return {
    address,
    calls,
    signer: walletSigner(address, async (xdrB64) => {
      const built = TransactionBuilder.fromXDR(xdrB64, TESTNET.passphrase);
      const { signedTxXdr } = await StellarWalletsKit.signTransaction(xdrB64, { address, networkPassphrase: TESTNET.passphrase });
      const signed = TransactionBuilder.fromXDR(signedTxXdr, TESTNET.passphrase);
      calls.push({ sentBytes: b64Bytes(xdrB64), returnedBytes: b64Bytes(signedTxXdr), sameHash: toHex(signed.hash()) === toHex(built.hash()) });
      return signedTxXdr;
    }),
  };
}

async function run() {
  $('go').disabled = true;
  line('1. Connect');
  const w = await connect();
  out.oldAccount = w.address;
  line(`account ${w.address}`);

  line('2. Make sure the account exists on testnet');
  let exists = true;
  try {
    await horizon.loadAccount(w.address);
  } catch {
    exists = false;
  }
  if (!exists) {
    await fund(w.address);
    line('funded from Friendbot');
  }
  const before = await inventory(w.address);
  check('nothing blocks a full move', before.blockers.length === 0, before.blockers.join('; '));
  line(`holds ${fmt(before.xlm)} XLM and ${before.tokens.length} other token(s)`);

  line('3. Make two throwaway ML-DSA-87 keys in this page');
  const main = newKey();
  const backup = newKey();
  line(`main ${toHex(fingerprint(main.publicKey)).slice(0, 16)}…, backup ${toHex(fingerprint(backup.publicKey)).slice(0, 16)}…`);
  const safe = await safeAddressFor(dep.mover, w.address);
  out.safe = safe;
  line(`the safe will be ${safe}`);

  line('4. Build the move and ask the wallet to sign it once');
  const args = { mover: dep.mover, owner: w.address, main, backup, recoveryDelay: 60, tokens: before.tokens.map((t) => t.contract) };
  const plan = await planXlm(args, before);
  const wanted = { mover: dep.mover, owner: w.address, safe, amounts: new Map(before.tokens.map((t) => [t.contract, t.balance])), xlmAmount: plan.amount };
  let moved;
  try {
    moved = await invoke(w.signer, migrateOp({ ...args, xlmAmount: plan.amount }), { checkSimulation: checkMigrateAuth(wanted) });
  } finally {
    wipe(main, backup);
  }
  out.moveHash = moved.hash;
  out.envelopeBytes = moved.envelopeBytes;
  out.signingRequests = w.calls;
  const a = document.createElement('a');
  a.href = txUrl(moved.hash);
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = `move transaction: ${moved.hash}`;
  $('log').append(a);

  line('5. Check what happened');
  check('the wallet was asked to sign exactly once', w.calls.length === 1, `${w.calls.length} request(s)`);
  check('the wallet signed the transaction it was given, unchanged', w.calls.every((c) => c.sameHash));
  check('the move succeeded on testnet', true, `${moved.envelopeBytes} bytes sent`);
  const problems = migrateAuthProblems(moved.sim.result.auth, wanted);
  check('the one signature authorized only the move', problems.length === 0, problems.join('; '));
  const inSafe = await tokenBalance(xlmToken(), safe, w.address);
  check('XLM above the reserve is in the safe', inSafe === plan.amount, `${fmt(inSafe)} XLM`);
  check('the keys were wiped from memory', main.seed.every((x) => x === 0) && backup.seed.every((x) => x === 0));
}

$('go').addEventListener('click', async () => {
  try {
    await run();
  } catch (e) {
    check('the run finished without an error', false, String(e?.message ?? e?.code ?? e).slice(0, 300));
  }
  out.finished = new Date().toISOString();
  out.result = failed === 0 ? `all ${out.checks.length} checks passed` : `${failed} of ${out.checks.length} checks failed`;
  line(out.result, failed === 0 ? 'pass head' : 'fail head');
  $('evidence').textContent = JSON.stringify(out, null, 2);
  document.body.dataset.done = failed === 0 ? 'pass' : 'fail';
});
