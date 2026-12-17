// Saves a ledger snapshot of a real account on Stellar testnet, so a Rust test
// can run a migration against the real ledger state, offline: see
// contracts/mover/src/replay.rs.
//   npm run snapshot-account          snapshot the saved account again
//   npm run snapshot-account -- --new make a new account first
//
// The account holds XLM, 6 classic tokens (one with an empty trustline, one
// holding the smallest unit, one holding the largest balance a classic asset
// allows) and a token that lives only on Soroban. Throwaway keys and test XLM
// only; no secret key is printed or saved.
//
// The snapshot is made by tools/rpc-snapshot from testnet's RPC server, not by
// `stellar snapshot create`: CLI 30.0.1 leaves out accounts, trustlines and
// contract code (docs/upstream/stellar-cli-snapshot-create.md).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Address, Contract, nativeToScVal, rpc } from '@stellar/stellar-sdk';
import {
  Asset, Keypair, Operation, TESTNET, classic, deployDemoToken, fund, invoke, toHex, txUrl, uploadWasm, xlmToken,
} from './lib/omnisafe.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = `${ROOT}contracts/mover/test_fixtures/real-account`;
const INFO = `${OUT}/account.json`;
const TOOL = `${ROOT}tools/rpc-snapshot`;
const deployment = JSON.parse(readFileSync(`${ROOT}deployments/testnet.json`, 'utf8'));
const log = (s) => console.log(s);

async function makeAccount() {
  const issuer = Keypair.random();
  const owner = Keypair.random();
  log('Funding two throwaway testnet accounts (issuer, owner)');
  await Promise.all([issuer, owner].map((k) => fund(k.publicKey())));

  // [code, amount the owner holds]; '0' leaves the trustline empty.
  const plan = [
    ['RUSD', '1250.5'],
    ['REUR', '90'],
    ['RNGN', '1500000'],
    ['RGBP', '0'],
    ['RJPY', '0.0000001'],
    ['RMAX', '922337203685.4775807'], // the largest balance a classic asset allows
  ];
  const assets = plan.map(([code]) => new Asset(code, issuer.publicKey()));
  const tx = {};
  tx.trustlines = (await classic(owner, assets.map((asset) => Operation.changeTrust({ asset })))).hash;
  tx.payments = (await classic(issuer, plan.filter(([, a]) => a !== '0').map(([code, amount]) => Operation.payment({
    destination: owner.publicKey(), asset: new Asset(code, issuer.publicKey()), amount,
  })))).hash;
  tx.assetContracts = [];
  for (const asset of assets) tx.assetContracts.push((await invoke(issuer, Operation.createStellarAssetContract({ asset }))).hash);

  const up = await uploadWasm(issuer, readFileSync(`${ROOT}target/wasm32v1-none/release/omnisafe_demo_token.wasm`));
  const demo = await deployDemoToken(issuer, up.wasmHash, { name: 'Replay Soroban Token', symbol: 'RSOR' });
  const RSOR_AMOUNT = 777_000_0000n;
  tx.uploadDemoToken = up.hash;
  tx.deployDemoToken = demo.hash;
  tx.mintDemoToken = (await invoke(issuer, new Contract(demo.token).call('mint',
    new Address(owner.publicKey()).toScVal(), nativeToScVal(RSOR_AMOUNT, { type: 'i128' })))).hash;

  const made = {
    about: 'A real testnet account, made by scripts/snapshot-account.mjs; snapshot.json is its ledger state, read from testnet RPC by tools/rpc-snapshot. Throwaway keys; no secrets.',
    network: 'testnet',
    readyAtLedger: (await new rpc.Server(TESTNET.rpcUrl).getLatestLedger()).sequence,
    snapshotLedger: null,
    owner: owner.publicKey(),
    issuer: issuer.publicKey(),
    classicTokens: plan.map(([code, amount], i) => ({ code, amount, contract: assets[i].contractId(TESTNET.passphrase) })),
    sorobanToken: { symbol: 'RSOR', contract: demo.token, amount: RSOR_AMOUNT.toString(), wasmHash: toHex(up.wasmHash) },
    xlmToken: xlmToken(),
    mover: deployment.mover,
    safeWasmHash: deployment.safeWasmHash,
    transactions: tx,
  };
  writeFileSync(INFO, JSON.stringify(made, null, 2) + '\n');
  log(`Account ready: ${owner.publicKey()}`);
  return made;
}

mkdirSync(OUT, { recursive: true });
const account = !process.argv.includes('--new') && existsSync(INFO)
  ? JSON.parse(readFileSync(INFO, 'utf8'))
  : await makeAccount();
// The account stays the same; the mover and safe code are always the ones
// deployed now, so a redeploy only needs a fresh snapshot.
account.mover = deployment.mover;
account.safeWasmHash = deployment.safeWasmHash;
log(`Account ${account.owner}`);

const args = ['run', '--quiet', '--release', '--manifest-path', `${TOOL}/Cargo.toml`, '--',
  '--out', `${OUT}/snapshot.json`, '--rpc', TESTNET.rpcUrl, '--passphrase', TESTNET.passphrase,
  '--account', account.owner,
  ...account.classicTokens.flatMap((t) => ['--asset', `${t.code}:${account.issuer}`, '--contract', t.contract]),
  '--contract', account.sorobanToken.contract, '--contract', account.xlmToken, '--contract', account.mover,
  '--wasm-hash', account.safeWasmHash];
log('Saving the snapshot with tools/rpc-snapshot');
const out = execFileSync('cargo', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
process.stdout.write(out);
account.snapshotLedger = Number(out.match(/at ledger (\d+)/)[1]);
writeFileSync(INFO, JSON.stringify(account, null, 2) + '\n');
log(`Saved ${INFO}`);
log(`Trustlines ${txUrl(account.transactions.trustlines)}`);
log(`Payments   ${txUrl(account.transactions.payments)}`);
log(`RSOR mint  ${txUrl(account.transactions.mintDemoToken)}`);
