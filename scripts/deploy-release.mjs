// Deploys OmniSafe on testnet from a GitHub release, so the contracts on-chain
// are exactly the files GitHub built and attested (.github/workflows/release.yml).
//   node scripts/deploy-release.mjs v0.1.0
//
// 1. Downloads omnisafe_safe.wasm, omnisafe_mover.wasm and SHA256SUMS from the release.
// 2. Checks each file against SHA256SUMS, and with `gh attestation verify`
//    that GitHub built it from this repo.
// 3. Uploads both, deploys a new mover pointing at that safe code, extends
//    their lifetime, and writes deployments/testnet.json.
// A throwaway deployer key pays; nothing is read from your own wallet.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { Keypair, deployMover, fund, keepAlive, toHex, txUrl, uploadWasm, xlmToken } from './lib/omnisafe.mjs';

const tag = process.argv[2];
if (!/^v\d+\.\d+\.\d+$/.test(tag ?? '')) {
  console.error('usage: node scripts/deploy-release.mjs vX.Y.Z');
  process.exit(2);
}
const ROOT = new URL('..', import.meta.url).pathname;
const REPO = 'Mhiah/OmniSafe';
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

log('3. Deploying on testnet');
const deployer = Keypair.random();
await fund(deployer.publicKey());
const s = await uploadWasm(deployer, files['omnisafe_safe.wasm'].bytes);
const m = await uploadWasm(deployer, files['omnisafe_mover.wasm'].bytes);
if (toHex(s.wasmHash) !== files['omnisafe_safe.wasm'].sha || toHex(m.wasmHash) !== files['omnisafe_mover.wasm'].sha) {
  throw new Error('the network reports a different Wasm hash than the release file');
}
const d = await deployMover(deployer, m.wasmHash, s.wasmHash);
const out = {
  network: 'testnet',
  deployed: new Date().toISOString(),
  release: tag,
  releaseUrl: `https://github.com/${REPO}/releases/tag/${tag}`,
  mover: d.mover,
  safeWasmHash: toHex(s.wasmHash),
  moverWasmHash: toHex(m.wasmHash),
  xlmToken: xlmToken(),
  transactions: { uploadSafe: s.hash, uploadMover: m.hash, deployMover: d.hash },
};
const e = await keepAlive(deployer, out);
out.transactions.keepAlive = e.hash;
writeFileSync(`${ROOT}deployments/testnet.json`, JSON.stringify(out, null, 2) + '\n');
log(`   mover ${d.mover}`);
for (const [k, h] of Object.entries(out.transactions)) log(`   ${k.padEnd(12)} ${txUrl(h)}`);
log('   wrote deployments/testnet.json');
