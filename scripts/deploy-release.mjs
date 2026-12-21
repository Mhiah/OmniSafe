// Deploys OmniSafe from a GitHub release, so the contracts on-chain are
// exactly the files GitHub built and attested (.github/workflows/release.yml).
//   node scripts/deploy-release.mjs v0.1.0                       testnet
//   node scripts/deploy-release.mjs v0.1.0 --network mainnet --dry-run
//   node scripts/deploy-release.mjs v0.1.0 --network mainnet     the one mainnet proof run
//
// 1. Downloads omnisafe_safe.wasm, omnisafe_mover.wasm and SHA256SUMS from the release.
// 2. Checks each file against SHA256SUMS, and with `gh attestation verify`
//    that GitHub built it from this repo.
// 3. Uploads both, deploys a new mover pointing at that safe code, makes sure
//    they stay alive, and writes deployments/<network>.json.
// On testnet a throwaway deployer funded by Friendbot pays. On mainnet the
// deployer is the one from scripts/mainnet-proof.mjs, funded with real XLM:
// the price is worked out first, and nothing is sent if it is over MAX_FEE_XLM
// or with --dry-run. Code an earlier run already put on mainnet is not paid for
// twice. Nothing is read from your own wallet.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import {
  Keypair, LEDGERS_PER_DAY, Operation, codeKey, deployMover, deploymentEntries, extendEntries, fmt, fromHex, fund, horizon, keepAlive, ledgersLeft,
  network, toHex, txUrl, uploadWasm, useNetwork, xlmToken, STROOPS,
} from './lib/omnisafe.mjs';
import { Account, TransactionBuilder, rpc } from '@stellar/stellar-sdk';

const tag = process.argv[2];
const flags = process.argv.slice(3);
const at = flags.indexOf('--network');
const net = at >= 0 ? flags[at + 1] : 'testnet';
const dryRun = flags.includes('--dry-run');
if (!/^v\d+\.\d+\.\d+$/.test(tag ?? '') || !['testnet', 'mainnet'].includes(net) || (dryRun && net !== 'mainnet')) {
  console.error('usage: node scripts/deploy-release.mjs vX.Y.Z [--network mainnet [--dry-run]]');
  process.exit(2);
}
const ROOT = new URL('..', import.meta.url).pathname;
const REPO = 'Mhiah/OmniSafe';
/** On mainnet: the most this deploy may cost in fees, in XLM. */
const MAX_FEE_XLM = 30n;
/** On mainnet: the contracts must stay alive at least this long (judging ends in January 2027). */
const MAINNET_MIN_DAYS = 45;
// GH can point at another gh, e.g. the Windows gh.exe from inside WSL; its
// file paths are then translated with wslpath.
const gh = process.env.GH || 'gh';
const ghPath = (p) => (gh.endsWith('.exe') ? execFileSync('wslpath', ['-w', p], { encoding: 'utf8' }).trim() : p);
const dir = mkdtempSync(`${process.env.OMNISAFE_TMP || tmpdir()}/omnisafe-${tag}-`);
const log = (s) => console.log(s);

log(`1. Downloading release ${tag} from github.com/${REPO}`);
execFileSync(gh, ['release', 'download', tag, '--repo', REPO, '--dir', ghPath(dir)], { stdio: 'inherit' });
const sums = Object.fromEntries(readFileSync(`${dir}/SHA256SUMS`, 'utf8').trim().split('\n')
  .map((l) => l.trim().split(/\s+/)).map(([h, f]) => [f.replace(/^\*/, ''), h]));

log('2. Checking the files');
const files = {};
for (const name of ['omnisafe_safe.wasm', 'omnisafe_mover.wasm']) {
  const bytes = readFileSync(`${dir}/${name}`);
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== sums[name]) throw new Error(`${name}: sha256 ${sha} is not ${sums[name]} from SHA256SUMS`);
  execFileSync(gh, ['attestation', 'verify', ghPath(`${dir}/${name}`), '--repo', REPO], { stdio: ['ignore', 'ignore', 'inherit'] });
  log(`   ${name}  ${sha}  attested by GitHub for ${REPO}`);
  files[name] = { bytes, sha };
}

let deployer;
if (net === 'mainnet') {
  const { MAINNET, deployerKey } = await import('./lib/mainnet.mjs');
  useNetwork(MAINNET);
  log(`3. Pricing the upload on mainnet (${MAINNET.rpcUrl}); a simulation, nothing is sent`);
  const { rpcServer } = await import('./lib/omnisafe.mjs');
  let price = 0n;
  const live = await ledgersLeft(Object.values(files).map((f) => codeKey(f.sha)));
  for (const [i, [name, f]] of Object.entries(files).entries()) {
    f.live = live[i] !== null;
    if (f.live) { log(`   ${name}  already on mainnet: not uploaded again`); continue; }
    const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), '0'), { fee: '100', networkPassphrase: network.passphrase })
      .addOperation(Operation.uploadContractWasm({ wasm: f.bytes })).setTimeout(60).build();
    const sim = await rpcServer.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new Error(`${name}: mainnet simulation failed: ${sim.error}`);
    price += BigInt(sim.minResourceFee);
    log(`   ${name}  about ${fmt(BigInt(sim.minResourceFee))} XLM`);
  }
  log(`   uploads about ${fmt(price)} XLM; the mover's deploy and lifetime cost a little more`);
  if (price > MAX_FEE_XLM * STROOPS) throw new Error(`the uploads would cost ${fmt(price)} XLM, over the ${MAX_FEE_XLM} XLM limit; nothing was sent`);
  if (dryRun) { log('   --dry-run: nothing was sent'); process.exit(0); }
  deployer = deployerKey();
  const bal = await horizon.loadAccount(deployer.publicKey()).then((a) => a.balances.find((b) => b.asset_type === 'native').balance, () => null);
  if (bal === null) throw new Error(`the deployer ${deployer.publicKey()} has not been funded on mainnet yet; nothing was sent`);
  log(`   deployer ${deployer.publicKey()} holds ${bal} XLM`);
  log('4. Deploying on mainnet');
} else {
  log('3. Deploying on testnet');
  deployer = Keypair.random();
  await fund(deployer.publicKey());
}
/**
 * Uploads one file's code. If it is already there (its hash is its address),
 * this deployer's earlier upload is looked up on Horizon instead, for the record.
 */
async function upload(f) {
  if (!f.live) return uploadWasm(deployer, f.bytes);
  const { records } = await horizon.transactions().forAccount(deployer.publicKey()).order('desc').limit(50).call();
  const t = records.find((r) => r.successful && Buffer.from(r.envelope_xdr, 'base64').includes(f.bytes));
  return { wasmHash: fromHex(f.sha), hash: t?.hash, fee: BigInt(t?.fee_charged ?? 0) };
}
const s = await upload(files['omnisafe_safe.wasm']);
const m = await upload(files['omnisafe_mover.wasm']);
if (toHex(s.wasmHash) !== files['omnisafe_safe.wasm'].sha || toHex(m.wasmHash) !== files['omnisafe_mover.wasm'].sha) {
  throw new Error('the network reports a different Wasm hash than the release file');
}
const d = await deployMover(deployer, m.wasmHash, s.wasmHash);
const out = {
  network: net,
  deployed: new Date().toISOString(),
  release: tag,
  releaseUrl: `https://github.com/${REPO}/releases/tag/${tag}`,
  mover: d.mover,
  safeWasmHash: toHex(s.wasmHash),
  moverWasmHash: toHex(m.wasmHash),
  xlmToken: xlmToken(),
  transactions: { uploadSafe: s.hash, uploadMover: m.hash, deployMover: d.hash },
};
const fees = { uploadSafe: s.fee, uploadMover: m.fee, deployMover: d.fee };
if (net === 'mainnet') {
  // Mainnet's charges for the longest lifetime are far higher than testnet's,
  // so the contracts are kept alive only as long as judging needs.
  const keys = deploymentEntries(out).map((e) => e.key);
  let left = await ledgersLeft(keys);
  if (left.some((l) => l === null || l < MAINNET_MIN_DAYS * LEDGERS_PER_DAY)) {
    const e = await extendEntries(deployer, keys, MAINNET_MIN_DAYS * LEDGERS_PER_DAY);
    out.transactions.keepAlive = e.hash;
    fees.keepAlive = e.fee;
    left = await ledgersLeft(keys);
  }
  out.daysLeftAtDeploy = Object.fromEntries(deploymentEntries(out).map((e, i) => [e.name, left[i] === null ? null : Math.floor(left[i] / LEDGERS_PER_DAY)]));
  out.feesXlm = Object.fromEntries(Object.entries(fees).map(([k, f]) => [k, fmt(f)]));
} else {
  const e = await keepAlive(deployer, out);
  out.transactions.keepAlive = e.hash;
}
writeFileSync(`${ROOT}deployments/${net}.json`, JSON.stringify(out, null, 2) + '\n');
log(`   mover ${d.mover}`);
for (const [k, h] of Object.entries(out.transactions)) if (h) log(`   ${k.padEnd(12)} ${txUrl(h)}`);
if (out.feesXlm) log(`   fees ${Object.entries(out.feesXlm).map(([k, f]) => `${k} ${f}`).join(', ')} XLM`);
log(`   wrote deployments/${net}.json`);
