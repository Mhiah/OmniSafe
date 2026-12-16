// Keeps the shared OmniSafe deployment on testnet alive: extends the mover's
// code and record and the safe code to the longest lifetime the network
// allows. Anyone can run it; a throwaway Friendbot account pays.
// Run: npm run keep-alive
import { readFileSync, writeFileSync } from 'node:fs';
import { Keypair } from '@stellar/stellar-sdk';
import { LEDGERS_PER_DAY, deploymentEntries, fund, keepAlive, ledgersLeft, txUrl } from './lib/omnisafe.mjs';

const FILE = new URL('../deployments/testnet.json', import.meta.url);
const d = JSON.parse(readFileSync(FILE, 'utf8'));
const entries = deploymentEntries(d);
const show = async (label) => {
  const left = await ledgersLeft(entries.map((e) => e.key));
  console.log(`${label}: ${entries.map((e, i) => `${e.name} ${left[i] === null ? 'archived' : `${(left[i] / LEDGERS_PER_DAY).toFixed(1)} days`}`).join(', ')}`);
  return left;
};

await show('before');
const payer = Keypair.random();
await fund(payer.publicKey());
const out = await keepAlive(payer, d);
console.log(`extended to ${(out.extendTo / LEDGERS_PER_DAY).toFixed(0)} days: ${txUrl(out.hash)}`);
const left = await show('after');
d.transactions.keepAlive = out.hash;
writeFileSync(FILE, JSON.stringify(d, null, 2) + '\n');
if (left.some((l) => l === null)) process.exit(1);
