// Step 1 proofs on Stellar testnet. Throwaway keys, test XLM only.
// A. Can a G account close (account merge) into a contract (C) address?
// B. Can a G account move XLM into a C address through the XLM token contract, and how much must stay?
// C. Can a G account move an issued token (classic asset) into a C address? Does the C side need a trustline?
// D. After moving, remove the trustline and close the old account into a G address.
import {
  Keypair, Asset, Operation, TransactionBuilder, Networks, BASE_FEE, rpc, Horizon,
  Address, nativeToScVal, scValToNative, StrKey,
} from '@stellar/stellar-sdk';
import { writeFileSync } from 'node:fs';

const RPC = new rpc.Server('https://soroban-testnet.stellar.org');
const HZ = new Horizon.Server('https://horizon-testnet.stellar.org');
const PASS = Networks.TESTNET;
const XLM_SAC = Asset.native().contractId(PASS);
const log = [];
const note = (k, v) => { log.push({ step: k, ...v }); console.log(k, JSON.stringify(v)); };

async function fund(kp) {
  await RPC.fundAddress(kp.publicKey());
}

async function classic(kp, ops) {
  const acct = await HZ.loadAccount(kp.publicKey());
  let b = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: PASS }).setTimeout(120);
  ops.forEach((o) => (b = b.addOperation(o)));
  const tx = b.build();
  tx.sign(kp);
  const res = await HZ.submitTransaction(tx);
  return res.hash;
}

async function soroban(kp, op) {
  const acct = await RPC.getAccount(kp.publicKey());
  const raw = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: PASS })
    .addOperation(op).setTimeout(120).build();
  const sim = await RPC.simulateTransaction(raw);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error('sim failed: ' + (sim.error || JSON.stringify(sim)));
  const tx = rpc.assembleTransaction(raw, sim).build();
  tx.sign(kp);
  const sent = await RPC.sendTransaction(tx);
  if (sent.status === 'ERROR') throw new Error('send failed ' + JSON.stringify(sent.errorResult));
  const done = await RPC.pollTransaction(sent.hash, { attempts: 40 });
  if (done.status !== 'SUCCESS') throw new Error('tx ' + done.status + ' ' + sent.hash);
  return { hash: sent.hash };
}

async function sacBalance(sac, addr) {
  const acct = await RPC.getAccount(funder.publicKey());
  const raw = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: PASS })
    .addOperation(Operation.invokeContractFunction({ contract: sac, function: 'balance', args: [Address.fromString(addr).toScVal()] }))
    .setTimeout(60).build();
  const sim = await RPC.simulateTransaction(raw);
  return scValToNative(sim.result.retval);
}

const transferOp = (sac, from, to, amount) =>
  Operation.invokeContractFunction({
    contract: sac, function: 'transfer',
    args: [Address.fromString(from).toScVal(), Address.fromString(to).toScVal(), nativeToScVal(amount, { type: 'i128' })],
  });

const old = Keypair.random();
const issuer = Keypair.random();
const funder = Keypair.random();
const sink = Keypair.random();
await Promise.all([fund(old), fund(issuer), fund(funder), fund(sink)]);
note('funded', { old: old.publicKey(), issuer: issuer.publicKey(), sink: sink.publicKey() });

// A token like USDC: issued by our test issuer, held by the old account.
const TUSD = new Asset('TUSD', issuer.publicKey());
note('trustline', { hash: await classic(old, [Operation.changeTrust({ asset: TUSD })]) });
note('issue', { hash: await classic(issuer, [Operation.payment({ destination: old.publicKey(), asset: TUSD, amount: '100' })]) });
const deploySac = await soroban(funder, Operation.createStellarAssetContract({ asset: TUSD }));
const TUSD_SAC = TUSD.contractId(PASS);
note('tusd_token_contract', { hash: deploySac.hash, contract: TUSD_SAC });

// The receiving C address. Any contract address can hold token balances; the
// XLM token contract's own address is a live contract we don't need to deploy.
const C = TUSD_SAC;

// ---- A: account merge into a C address
try {
  Operation.accountMerge({ destination: C });
  note('A_merge_into_C', { result: 'SDK accepted it (unexpected)' });
} catch (e) {
  note('A_merge_into_C', { result: 'refused by the transaction format', error: String(e.message).slice(0, 160) });
}

// ---- C: issued token G -> C, full balance, no trustline on the C side
note('C_token_to_C', { hash: (await soroban(old, transferOp(TUSD_SAC, old.publicKey(), C, 100_0000000n))).hash });
note('C_balances', { old_tusd: String(await sacBalance(TUSD_SAC, old.publicKey())), c_tusd: String(await sacBalance(TUSD_SAC, C)) });

// ---- B: XLM G -> C. Try everything first, to see the network's own floor.
const before = await HZ.loadAccount(old.publicKey());
const xlm = BigInt(Math.round(Number(before.balances.find((b) => b.asset_type === 'native').balance) * 1e7));
note('B_before', { xlm_stroops: String(xlm), subentries: before.subentry_count });
try {
  await soroban(old, transferOp(XLM_SAC, old.publicKey(), C, xlm));
  note('B_move_all_xlm', { result: 'accepted (unexpected)' });
} catch (e) {
  note('B_move_all_xlm', { result: 'refused', error: String(e.message).slice(0, 200) });
}
// Move all but the minimum balance (2 base reserves + 1 per subentry, 0.5 XLM each) and a fee buffer.
const minBal = BigInt((2 + before.subentry_count) * 5_000_000);
const buffer = 2_000_000n; // 0.2 XLM for the remaining fees
const amt = xlm - minBal - buffer;
const bx = await soroban(old, transferOp(XLM_SAC, old.publicKey(), C, amt));
note('B_move_xlm_above_reserve', { hash: bx.hash, moved_stroops: String(amt) });
const mid = await HZ.loadAccount(old.publicKey());
note('B_left_in_old', { xlm: mid.balances.find((b) => b.asset_type === 'native').balance, subentries: mid.subentry_count });

// ---- D: remove the now-empty trustline and close into a G address
const close = await classic(old, [
  Operation.changeTrust({ asset: TUSD, limit: '0' }),
  Operation.accountMerge({ destination: sink.publicKey() }),
]);
let gone = false;
try { await HZ.loadAccount(old.publicKey()); } catch { gone = true; }
note('D_close_old_into_G', { hash: close, old_account_deleted: gone });

// The saved run is step1-facts.json; a new one goes beside it.
writeFileSync(new URL('../docs/evidence/step1-facts-latest.json', import.meta.url), JSON.stringify({ when: new Date().toISOString(), network: 'testnet', log }, null, 2));
