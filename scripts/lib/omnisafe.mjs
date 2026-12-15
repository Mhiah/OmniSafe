// OmniSafe client library: ML-DSA-87 keys, the exact signed messages, and the
// testnet calls to list an account, move it into a safe, spend from the safe
// and close the old account. Used by scripts/demo.mjs and the web app.
import {
  Address, Asset, BASE_FEE, Contract, Horizon, Keypair, Networks, Operation, SorobanDataBuilder, StrKey,
  TransactionBuilder, authorizeEntry, hash, nativeToScVal, rpc, scValToNative, xdr,
} from '@stellar/stellar-sdk';
import { ml_dsa87 } from '@noble/post-quantum/ml-dsa.js';
import { randomBytes, createHash } from 'node:crypto';

export const TESTNET = {
  rpcUrl: 'https://soroban-testnet.stellar.org',
  horizonUrl: 'https://horizon-testnet.stellar.org',
  passphrase: Networks.TESTNET,
  explorer: 'https://stellar.expert/explorer/testnet',
};
export const CONTEXT = new TextEncoder().encode('omnisafe/v1');
export const TAG = 'omnisafe_v1';
export const STROOPS = 10_000_000n;
export const BASE_RESERVE = 5_000_000n; // 0.5 XLM

export const rpcServer = new rpc.Server(TESTNET.rpcUrl);
export const horizon = new Horizon.Server(TESTNET.horizonUrl);
export const networkId = () => hash(Buffer.from(TESTNET.passphrase));
export const xlmToken = () => Asset.native().contractId(TESTNET.passphrase);
export const txUrl = (h) => `${TESTNET.explorer}/tx/${h}`;
export const fmt = (stroops) => {
  const s = BigInt(stroops);
  const neg = s < 0n;
  const a = neg ? -s : s;
  return `${neg ? '-' : ''}${a / STROOPS}.${(a % STROOPS).toString().padStart(7, '0')}`;
};

// ------------------------------------------------------------------ keys

/** A new ML-DSA-87 key from a fresh 32-byte seed. Keep the seed secret: it recreates the key. */
export function newKey(seed = randomBytes(32)) {
  const { publicKey, secretKey } = ml_dsa87.keygen(seed);
  return { seed: Buffer.from(seed), publicKey: Buffer.from(publicKey), secretKey };
}
export const fingerprint = (publicKey) => createHash('sha256').update(publicKey).digest();
export const signMl = (key, msg) => Buffer.from(ml_dsa87.sign(msg, key.secretKey, { context: CONTEXT }));

// -------------------------------------------------------------- messages

const sym = (s) => xdr.ScVal.scvSymbol(s);
const bytes = (b) => xdr.ScVal.scvBytes(Buffer.from(b));
const u64 = (n) => nativeToScVal(BigInt(n), { type: 'u64' });

/** Bytes both keys sign when the safe is created (see docs/MESSAGES.md). */
export function setupMessage(mainFp, backupFp, recoveryDelay) {
  return xdr.ScVal.scvVec([sym(TAG), bytes(networkId()), sym('setup'), bytes(mainFp), bytes(backupFp), u64(recoveryDelay)]).toXDR();
}

/** Bytes a key signs to prove itself for `rotate`, `change_backup` or `start_recovery`. */
export function keyMessage(safe, action, nonce, newFp) {
  return xdr.ScVal.scvVec([sym(TAG), bytes(networkId()), new Address(safe).toScVal(), sym(action), u64(nonce), bytes(newFp)]).toXDR();
}

// ---------------------------------------------------------- transactions

export class TxError extends Error {
  constructor(message, detail) {
    super(message);
    this.detail = detail;
  }
}

async function build(source, op, timeout = 120) {
  const acct = await rpcServer.getAccount(source);
  return new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase })
    .addOperation(op).setTimeout(timeout).build();
}

/** The first contract error code in a failed transaction's diagnostic events, if any. */
export function contractErrorCode(res) {
  const events = res?.diagnosticEventsXdr ?? [];
  const json = JSON.stringify(events.map((e) => (e.toXdrObject ? e.toXdrObject() : e)), (k, v) => (typeof v === 'bigint' ? v.toString() : v));
  const m = json.match(/"contractCode":(\d+)/);
  return m ? Number(m[1]) : undefined;
}

async function sendAndWait(tx) {
  const sent = await rpcServer.sendTransaction(tx);
  if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
    throw new TxError(`send failed: ${sent.status}`, sent);
  }
  const res = await rpcServer.pollTransaction(sent.hash, { attempts: 60, sleepStrategy: () => 1000 });
  return { hash: sent.hash, status: res.status, res, envelopeBytes: tx.toEnvelope().toXDR().length };
}

/** The fee a transaction actually paid, from Horizon (after any refund). */
export async function chargedFee(txHash) {
  for (let i = 0; i < 15; i++) {
    try {
      const t = await horizon.transactions().transaction(txHash).call();
      return BigInt(t.fee_charged);
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new TxError(`fee for ${txHash} not found on Horizon`);
}

/** Simulates, assembles, signs with `signer` (the source) and submits a contract call. */
export async function invoke(signer, op) {
  const raw = await build(signer.publicKey(), op);
  const sim = await rpcServer.simulateTransaction(raw);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new TxError(`simulation failed: ${sim.error ?? 'restore needed'}`, sim);
  const tx = rpc.assembleTransaction(raw, sim).build();
  tx.sign(signer);
  const out = await sendAndWait(tx);
  if (out.status !== 'SUCCESS') throw new TxError(`transaction ${out.status}: ${out.hash}`, out);
  return { hash: out.hash, fee: await chargedFee(out.hash), declaredFee: BigInt(tx.fee), envelopeBytes: out.envelopeBytes, returnValue: out.res.returnValue, sim };
}

/** Classic (non-contract) operations in one transaction, signed by `signer`. */
export async function classic(signer, ops) {
  const acct = await horizon.loadAccount(signer.publicKey());
  let b = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase }).setTimeout(120);
  ops.forEach((o) => (b = b.addOperation(o)));
  const tx = b.build();
  tx.sign(signer);
  const res = await horizon.submitTransaction(tx);
  return { hash: res.hash, fee: BigInt(res.fee_charged ?? 0) };
}

export async function fund(publicKey) {
  await rpcServer.fundAddress(publicKey);
}

/** Reads a token balance with a simulation (no fee, nothing signed). */
export async function tokenBalance(token, holder, reader) {
  const raw = await build(reader, new Contract(token).call('balance', new Address(holder).toScVal()), 60);
  const sim = await rpcServer.simulateTransaction(raw);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new TxError('balance read failed', sim);
  return BigInt(scValToNative(sim.result.retval));
}

/** Calls a read-only contract function with a simulation. */
export async function read(contract, fn, args, reader) {
  const raw = await build(reader, new Contract(contract).call(fn, ...args), 60);
  const sim = await rpcServer.simulateTransaction(raw);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new TxError(`${fn} read failed: ${sim.error}`, sim);
  return scValToNative(sim.result.retval);
}

// ---------------------------------------------------------------- deploy

export async function uploadWasm(signer, wasm) {
  const r = await invoke(signer, Operation.uploadContractWasm({ wasm }));
  return { ...r, wasmHash: Buffer.from(scValToNative(r.returnValue)) };
}

/**
 * Extends the lifetime of uploaded contract code (shared by every safe) so
 * safes keep working. Anyone can pay for this; the deploy script does it once.
 */
export async function extendCode(signer, wasmHash, ledgers = 535_679) {
  const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(wasmHash) }));
  const acct = await rpcServer.getAccount(signer.publicKey());
  const raw = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase })
    .setSorobanData(new SorobanDataBuilder().setReadOnly([key]).build())
    .addOperation(Operation.extendFootprintTtl({ extendTo: ledgers }))
    .setTimeout(120).build();
  const sim = await rpcServer.simulateTransaction(raw);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new TxError(`extend simulation failed: ${sim.error}`, sim);
  const tx = rpc.assembleTransaction(raw, sim).build();
  tx.sign(signer);
  const out = await sendAndWait(tx);
  if (out.status !== 'SUCCESS') throw new TxError(`extend ${out.status}: ${out.hash}`, out);
  return { hash: out.hash, fee: await chargedFee(out.hash) };
}

export async function deployMover(signer, moverWasmHash, safeWasmHash) {
  const r = await invoke(signer, Operation.createCustomContract({
    address: new Address(signer.publicKey()),
    wasmHash: moverWasmHash,
    salt: randomBytes(32),
    constructorArgs: [bytes(safeWasmHash), new Address(xlmToken()).toScVal()],
  }));
  return { ...r, mover: Address.fromScVal(r.returnValue).toString() };
}

// ------------------------------------------------------------- inventory

/**
 * Everything an account holds or has open, from Horizon. `blockers` lists
 * anything the move can't take along automatically, so it's never silently left.
 */
export async function inventory(publicKey) {
  let acct;
  try {
    acct = await horizon.loadAccount(publicKey);
  } catch (e) {
    if (e?.response?.status === 404) return { exists: false, xlm: 0n, tokens: [], blockers: [] };
    throw e;
  }
  const native = acct.balances.find((b) => b.asset_type === 'native');
  const toStroops = (s) => BigInt(Math.round(Number(s) * 1e7));
  const tokens = acct.balances
    .filter((b) => b.asset_type === 'credit_alphanum4' || b.asset_type === 'credit_alphanum12')
    .map((b) => {
      const asset = new Asset(b.asset_code, b.asset_issuer);
      return { code: b.asset_code, issuer: b.asset_issuer, asset, contract: asset.contractId(TESTNET.passphrase), balance: toStroops(b.balance) };
    });
  const blockers = [];
  const pools = acct.balances.filter((b) => b.asset_type === 'liquidity_pool_shares');
  if (pools.length) blockers.push(`${pools.length} liquidity pool position(s): withdraw them first`);
  const offers = await horizon.offers().forAccount(publicKey).limit(200).call();
  if (offers.records.length) blockers.push(`${offers.records.length} open trade offer(s): they lock funds, cancel them first`);
  const claimables = await horizon.claimableBalances().claimant(publicKey).limit(200).call();
  if (claimables.records.length) blockers.push(`${claimables.records.length} unclaimed balance(s) waiting for this account: claim them first`);
  if (Object.keys(acct.data_attr ?? {}).length) blockers.push(`${Object.keys(acct.data_attr).length} data entr(ies): remove them before closing`);
  if (acct.signers.length > 1) blockers.push(`${acct.signers.length - 1} extra signer(s): remove them before closing`);
  if (Number(acct.num_sponsoring ?? 0) > 0) blockers.push('this account sponsors reserves for others: end the sponsorships before closing');
  for (const b of acct.balances) {
    if (Number(b.selling_liabilities ?? 0) > 0 || Number(b.buying_liabilities ?? 0) > 0) {
      if (!offers.records.length) blockers.push(`liabilities on ${b.asset_code ?? 'XLM'}: cancel open offers first`);
    }
  }
  return {
    exists: true,
    xlm: toStroops(native.balance),
    subentries: acct.subentry_count,
    minBalance: (2n + BigInt(acct.subentry_count) + BigInt(acct.num_sponsoring ?? 0) - BigInt(acct.num_sponsored ?? 0)) * BASE_RESERVE,
    tokens,
    blockers,
  };
}

// ------------------------------------------------------------------ move

/** The safe's address for `owner`, known before the move. */
export const safeAddressFor = (mover, owner) => read(mover, 'safe_address', [new Address(owner).toScVal()], owner).then(String);

/** The mover call that creates the safe and moves `tokens` in full plus `xlmAmount` stroops of XLM. */
export function migrateOp({ mover, owner, main, backup, recoveryDelay, tokens, xlmAmount }) {
  const msg = setupMessage(fingerprint(main.publicKey), fingerprint(backup.publicKey), recoveryDelay);
  return new Contract(mover).call(
    'migrate',
    new Address(owner).toScVal(),
    bytes(main.publicKey), bytes(signMl(main, msg)),
    bytes(backup.publicKey), bytes(signMl(backup, msg)),
    u64(recoveryDelay),
    xdr.ScVal.scvVec(tokens.map((t) => new Address(t).toScVal())),
    nativeToScVal(xlmAmount, { type: 'i128' }),
  );
}

/**
 * Works out how much XLM can move: everything above the minimum balance the
 * open account must keep, minus the most this transaction can charge and a
 * small amount for closing the account afterwards. Stellar takes the full
 * declared fee before running the transaction and refunds the unused part
 * after, so the declared fee (not an estimate) is what must be held back.
 */
export async function planXlm(args, inv, closeBuffer = 100_000n) {
  const raw = await build(args.owner, migrateOp({ ...args, xlmAmount: 1n }));
  const sim = await rpcServer.simulateTransaction(raw);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new TxError(`migrate simulation failed: ${sim.error}`, sim);
  const declaredFee = BigInt(rpc.assembleTransaction(raw, sim).build().fee);
  const amount = inv.xlm - inv.minBalance - declaredFee - closeBuffer;
  return { amount: amount > 0n ? amount : 0n, declaredFee, closeBuffer };
}

// ----------------------------------------------------------------- spend

/**
 * Signs a safe's authorization entry with an ML-DSA-87 key. Stellar's library
 * builds the exact payload (network, nonce, expiry ledger, calls) and hands
 * its 32-byte hash to us; the safe's __check_auth reads the signature as a map
 * of the full public key and the ML-DSA-87 signature over that hash.
 */
export function signSafeEntry(entry, key, expiryLedger) {
  return authorizeEntry(
    entry,
    async (_preimage, payload) => ({
      signatureScVal: nativeToScVal(
        { public_key: key.publicKey, signature: signMl(key, Buffer.from(payload)) },
        { type: { public_key: ['symbol', null], signature: ['symbol', null] } },
      ),
    }),
    expiryLedger,
    TESTNET.passphrase,
  );
}

/**
 * Moves `amount` of `token` out of `safe` to `to`, authorized by `key`.
 * `feePayer` submits and pays (it can be anyone). With `expectFailure`, the
 * transaction is sized with `goodKey` (so the network accepts it for
 * execution) and then carries `key`'s signature instead, so the refusal
 * happens on-chain and leaves a transaction anyone can look up.
 */
export async function spendFromSafe({ safe, token, to, amount, key, feePayer, expectFailure = false, goodKey }) {
  const op = new Contract(token).call('transfer', new Address(safe).toScVal(), new Address(to).toScVal(), nativeToScVal(amount, { type: 'i128' }));
  const raw = await build(feePayer.publicKey(), op);
  // 1. Record which authorization the safe must give.
  const rec = await rpcServer.simulateTransaction(raw);
  if (!rpc.Api.isSimulationSuccess(rec)) throw new TxError(`simulation failed: ${rec.error}`, rec);
  const expiry = (await rpcServer.getLatestLedger()).sequence + 100;
  const entries = rec.result.auth;
  const func = raw.operations[0].func;
  const withAuth = async (auth) => build(feePayer.publicKey(), Operation.invokeHostFunction({ func, auth }));
  // 2. Sign with ML-DSA-87 and simulate again, so the fee covers __check_auth.
  const sizing = await Promise.all(entries.map((e) => signSafeEntry(e, expectFailure ? goodKey : key, expiry)));
  const sizedTx = await withAuth(sizing);
  const sim2 = await rpcServer.simulateTransaction(sizedTx);
  if (!rpc.Api.isSimulationSuccess(sim2)) throw new TxError(`signed simulation failed: ${sim2.error}`, sim2);
  let tx;
  if (expectFailure) {
    const badAuth = await Promise.all(entries.map((e) => signSafeEntry(e, key, expiry)));
    tx = rpc.assembleTransaction(await withAuth(badAuth), sim2).build();
  } else {
    tx = rpc.assembleTransaction(sizedTx, sim2).build();
  }
  tx.sign(feePayer);
  const out = await sendAndWait(tx);
  if (!expectFailure && out.status !== 'SUCCESS') throw new TxError(`transaction ${out.status}: ${out.hash}`, out);
  return {
    hash: out.hash, status: out.status, fee: await chargedFee(out.hash), envelopeBytes: out.envelopeBytes,
    cpu: Number(sim2.cost?.cpuInsns ?? 0), errorCode: out.status === 'SUCCESS' ? undefined : contractErrorCode(out.res),
  };
}

// ----------------------------------------------------------------- close

/** Removes the old account's (now empty) trustlines and closes it into `destination` (a G... address). */
export function closeOps(inv, destination) {
  return [
    ...inv.tokens.map((t) => Operation.changeTrust({ asset: t.asset, limit: '0' })),
    Operation.accountMerge({ destination }),
  ];
}

export { Keypair, Asset, Operation, StrKey, Address };
