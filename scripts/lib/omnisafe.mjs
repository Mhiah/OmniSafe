// OmniSafe client library: ML-DSA-87 keys, the exact signed messages, and the
// testnet calls to list an account, move it into a safe, spend from the safe
// and close the old account. Used by scripts/demo.mjs and the web app.
import {
  Account, Address, Asset, BASE_FEE, Contract, Horizon, Keypair, Networks, Operation, SorobanDataBuilder, StrKey,
  Transaction, TransactionBuilder, authorizeEntry, nativeToScVal, rpc, scValToNative, xdr,
} from '@stellar/stellar-sdk';
import { ml_dsa87 } from '@noble/post-quantum/ml-dsa.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

// Runs the same in Node (22+) and in a browser: randomness comes from Web
// Crypto, hashing from @noble/hashes, and bytes are plain Uint8Array (no
// Node `Buffer`, no `node:crypto`). Key material stays in memory: nothing
// here logs, stores or sends a seed or secret key.

/** Cryptographically secure random bytes from Web Crypto. */
export const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
export const toHex = (b) => bytesToHex(Uint8Array.from(b));
export const fromHex = (h) => hexToBytes(h);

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

/** The network every call goes to. Testnet unless a script calls `useNetwork`; the web app never does. */
export let network = TESTNET;
export let rpcServer = new rpc.Server(TESTNET.rpcUrl);
/** Points the library at another RPC server (the offline tests pass a fake one). */
export const useRpcServer = (server) => { rpcServer = server; newestSeen = 0; landed.clear(); };
export let horizon = new Horizon.Server(TESTNET.horizonUrl);
/**
 * Points the library at another network: `{ rpcUrl, horizonUrl, passphrase,
 * explorer, inclusionFee }`. Only scripts/mainnet-proof.mjs and scripts/deploy-release.mjs
 * use it, for the one mainnet proof run, and scripts/verify-claims.mjs, to read
 * that run back; nothing under web/ may (a test checks).
 */
export function useNetwork(net) {
  network = net;
  rpcServer = new rpc.Server(net.rpcUrl);
  horizon = new Horizon.Server(net.horizonUrl);
  newestSeen = 0;
  landed.clear();
}
/**
 * The most to bid per operation for a place in a ledger, in stroops, as text.
 * The network's minimum unless the network sets its own; what is charged is
 * the going rate, not the bid.
 */
const inclusionFee = () => network.inclusionFee ?? BASE_FEE;
export const LEDGERS_PER_DAY = 17_280;
export const networkId = () => sha256(new TextEncoder().encode(network.passphrase));
export const xlmToken = () => Asset.native().contractId(network.passphrase);
export const txUrl = (h) => `${network.explorer}/tx/${h}`;
/** An integer amount of a token with `decimals` decimal places, as text. */
export const fmtUnits = (units, decimals = 7) => {
  const s = BigInt(units);
  const neg = s < 0n;
  const a = neg ? -s : s;
  if (decimals === 0) return `${neg ? '-' : ''}${a}`;
  const one = 10n ** BigInt(decimals);
  return `${neg ? '-' : ''}${a / one}.${(a % one).toString().padStart(decimals, '0')}`;
};
export const fmt = (stroops) => fmtUnits(stroops, 7);

/**
 * Exact decimal text (as Horizon returns balances, e.g. "922337203685.4775807")
 * to an integer number of units. No floating point, so large balances keep
 * every digit. Refuses anything that isn't a plain non-negative decimal with
 * at most `decimals` places.
 */
export function parseUnits(text, decimals = 7) {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(text).trim());
  if (!m) throw new TypeError(`not an amount: ${text}`);
  const frac = m[2] ?? '';
  if (frac.length > decimals) throw new RangeError(`more than ${decimals} decimal places: ${text}`);
  return BigInt(m[1]) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, '0') || '0');
}

// ------------------------------------------------------------------ keys

/** A new ML-DSA-87 key from a fresh 32-byte seed. Keep the seed secret: it recreates the key. */
export function newKey(seed = randomBytes(32)) {
  const { publicKey, secretKey } = ml_dsa87.keygen(Uint8Array.from(seed));
  return { seed: Uint8Array.from(seed), publicKey: Uint8Array.from(publicKey), secretKey };
}
export const fingerprint = (publicKey) => sha256(Uint8Array.from(publicKey));
export const signMl = (key, msg) => Uint8Array.from(ml_dsa87.sign(Uint8Array.from(msg), key.secretKey, { context: CONTEXT }));

// -------------------------------------------------------------- messages

const sym = (s) => xdr.ScVal.scvSymbol(s);
const bytes = (b) => xdr.ScVal.scvBytes(Uint8Array.from(b));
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

/**
 * A signer that never hands over its secret key, such as a browser wallet:
 * `signXdr(xdrBase64)` returns the signed transaction as base64 XDR. Every
 * function that takes a `signer` or `feePayer` accepts this or a Keypair.
 */
export const walletSigner = (publicKey, signXdr) => ({
  publicKey: () => publicKey,
  signTransaction: async (tx) => TransactionBuilder.fromXDR(await signXdr(tx.toXDR()), network.passphrase),
});

/** Signs `tx` with a Keypair, or hands it to a wallet signer. Returns the signed transaction. */
async function signWith(signer, tx) {
  if (typeof signer.signTransaction === 'function') return signer.signTransaction(tx);
  tx.sign(signer);
  return needsWrapper(tx) ? signWith(signer, wrap(signer.publicKey(), tx)) : tx;
}

// A transaction keeps its fee in 32 bits, so it can declare at most 429.4967295
// XLM, and a contract call must declare the most it could cost. Testnet's
// storage price took a move near that on 2026-12-22 (docs/BENCHMARKS.md). A fee
// bump, a second envelope around the signed transaction, has room for more. The
// same account pays, so what a move costs and where it comes from don't change.

/** The most a transaction can declare as its fee without a fee bump, in stroops. */
export const MAX_PLAIN_FEE = 4_294_967_295n;
const resourceFeeOf = (tx) => {
  const ext = tx.innerTransaction ? null : tx.toEnvelope().value.tx.ext;
  return ext?.type === 'sorobanData' ? BigInt(ext.value.resourceFee) : 0n;
};
/** Whether `tx` was assembled for more than it can declare itself: the network refuses it without its wrapper. */
const needsWrapper = (tx) => resourceFeeOf(tx) > BigInt(tx.fee ?? 0);
const wrap = (payer, signed) => TransactionBuilder.buildFeeBumpTransaction(payer, inclusionFee(), signed, network.passphrase);
/** The most `tx` can charge, in stroops, counting the wrapper it needs. */
export const mostItCosts = (tx) => (needsWrapper(tx) ? resourceFeeOf(tx) + 2n * BigInt(inclusionFee()) : BigInt(tx.fee));

/** The transaction ready to sign: `raw` with the fee and data its simulation gave. */
function assemble(raw, sim) {
  const data = sim.transactionData.build();
  const resourceFee = BigInt(data.resourceFee);
  if (BigInt(raw.fee) + resourceFee <= MAX_PLAIN_FEE) return rpc.assembleTransaction(raw, sim).build();
  const small = new SorobanDataBuilder(data).setResourceFee('0');
  const envelope = rpc.assembleTransaction(raw, { ...sim, transactionData: small }).build().toEnvelope();
  envelope.value.tx.ext.value.resourceFee = resourceFee;
  return new Transaction(envelope, network.passphrase);
}

/**
 * A signer that also signs the wrapper when a fee is too large for the
 * transaction itself. Only for the web app's test account, whose key signs
 * twice without asking anyone: a wallet would have to ask its user twice.
 */
export const paysLargeFees = (signer) => ({
  publicKey: signer.publicKey,
  signTransaction: async (tx) => {
    const signed = await signer.signTransaction(tx);
    return needsWrapper(signed) ? signer.signTransaction(wrap(signer.publicKey(), signed)) : signed;
  },
});

/**
 * The account a transaction is built from, for its sequence number. This is a
 * read made before anything is signed or sent, so it is asked again (up to
 * `tries` times) when testnet RPC momentarily says "Account not found" for an
 * account that exists, or gives no answer at all. Any other answer is not
 * retried.
 *
 * RPC has denied an existing account for longer than those tries take
 * (2026-12-19), so after the last one Horizon is asked too. If Horizon says
 * there is no such account either, this fails. Otherwise RPC is asked for
 * about a minute more.
 */
export async function sourceAccount(publicKey, tries = 4) {
  let most = tries;
  for (let i = 1; ; i++) {
    try {
      const acct = await rpcServer.getAccount(publicKey);
      const used = landed.get(publicKey);
      return used !== undefined && BigInt(acct.sequenceNumber()) < used ? new Account(publicKey, String(used)) : acct;
    } catch (e) {
      const notFound = /Account not found/.test(e?.message ?? '');
      const noAnswer = e?.isAxiosError === true && !e.response;
      if (!(notFound || noAnswer)) throw e;
      if (notFound && i === tries && await accountExists(publicKey).catch(() => true)) most = tries + 10;
      if (i >= most) throw e;
      await clock.sleep(Math.min(1_500 * i, 6_000));
    }
  }
}

/** How long a transaction has to be signed, sent and included, in seconds. */
export const TIME_LIMIT = 120;

/**
 * The `maxTime` for a transaction built now: TIME_LIMIT from when testnet's
 * latest ledger closed, not from this device's clock. A device running a
 * minute slow would otherwise leave half the time to sign. If testnet gives
 * no ledger time, this device's clock is used: that can only make the limit
 * too short or too long, never the decision that it has passed (`lookUp`).
 */
async function timeLimit() {
  const closed = await rpcServer.getLatestLedger().then((l) => Number(l.closeTime), () => NaN);
  return (closed > 0 ? closed : Math.floor(clock.now() / 1000)) + TIME_LIMIT;
}

/** The source account, then the time limit: waiting for the first must not use up the second. */
async function sourceAndLimit(publicKey) {
  const acct = await sourceAccount(publicKey);
  return [acct, await timeLimit()];
}

async function build(source, op) {
  const [acct, maxTime] = await sourceAndLimit(source);
  return new TransactionBuilder(acct, { fee: inclusionFee(), networkPassphrase: network.passphrase })
    .addOperation(op).setTimebounds(0, maxTime).build();
}

/** The placeholder source Stellar's own SDK uses for read-only simulations. */
export const NULL_ACCOUNT = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

/**
 * A transaction that is only simulated, never sent. A simulation doesn't need
 * the source account's sequence number, or the account to exist, so nothing
 * is fetched: one RPC answer fewer that can be momentarily wrong ("Account
 * not found" for an account that exists). Same approach as the SDK's
 * contract client.
 */
function buildRead(reader, op) {
  const source = reader && StrKey.isValidEd25519PublicKey(reader) ? reader : NULL_ACCOUNT;
  return new TransactionBuilder(new Account(source, '0'), { fee: BASE_FEE, networkPassphrase: network.passphrase })
    .addOperation(op).setTimeout(60).build();
}

/** The first contract error code in a failed transaction's diagnostic events, if any. */
export function contractErrorCode(res) {
  const events = res?.diagnosticEventsXdr ?? [];
  const json = JSON.stringify(events.map((e) => (e.toXdrObject ? e.toXdrObject() : e)), (k, v) => (typeof v === 'bigint' ? v.toString() : v));
  const m = json.match(/"contractCode":(\d+)/);
  return m ? Number(m[1]) : undefined;
}

/**
 * The newest ledger a transaction sent here was seen in. RPC is several
 * servers, and one can answer from before a transaction another has already
 * confirmed; simulations (`simulate`) don't accept an answer older than this.
 */
let newestSeen = 0;
const sawLedger = (res) => { newestSeen = Math.max(newestSeen, Number(res?.ledger) || 0); };
/**
 * The sequence number of the last transaction included for each account that
 * sent one here. RPC can also answer with an account from before that
 * transaction; the next one is then built on this number instead (a sequence
 * number never goes back). Mainnet's public RPC did this on 2026-12-21.
 */
const landed = new Map();

/** Wall clock and waiting, replaceable so the offline tests don't really wait. */
let clock = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
export const useClock = (c) => { clock = c; };

/**
 * Sends a transaction and waits for a definite answer. The status is
 * SUCCESS, FAILED (included in a ledger but its operations had no effect), or
 * EXPIRED (never included, and now never can be, because its time limit has
 * passed: safe to send again).
 *
 * If the network hasn't confirmed it after about a minute, the transaction
 * may still land, so this never guesses: it keeps looking until testnet has
 * closed a ledger past the transaction's own time limit (`maxTime`) without
 * it. This device's clock plays no part: one running fast would call a
 * transaction expired while it could still land, and a second one might then
 * be signed. If testnet never gets there, it throws with `status: 'UNKNOWN'`.
 * Refused at sending (ERROR, TRY_AGAIN_LATER) throws a TxError with
 * `notApplied: true`: it was never accepted, so nothing happened.
 */
export async function sendAndWait(tx, { attempts = 60 } = {}) {
  const inner = tx.innerTransaction ?? tx; // the account, sequence number and time limit are the wrapped one's
  let sent = await rpcServer.sendTransaction(tx);
  // A server still behind our last transaction calls the next one's sequence
  // number wrong. The same signed transaction is offered again: it can only
  // ever be included once.
  for (let i = 0; i < 8 && sent.status === 'ERROR' && sent.errorResult?.result?.type === 'txBadSeq' && Number(sent.latestLedger) < newestSeen; i++) {
    await clock.sleep(1_500);
    sent = await rpcServer.sendTransaction(tx);
  }
  const hash = sent.hash;
  const envelopeBytes = tx.toEnvelope().toXDR().length;
  if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
    throw new TxError(`not accepted by the network (${sent.status}); nothing happened, safe to send again`, { ...sent, notApplied: true });
  }
  // PENDING, or DUPLICATE (already accepted earlier): wait for it.
  let res = await rpcServer.pollTransaction(hash, { attempts, sleepStrategy: () => 1000 });
  if (res.status === 'NOT_FOUND') {
    const maxTime = Number(inner.timeBounds?.maxTime ?? 0);
    if (!maxTime) throw new TxError(`no answer for ${hash} and it has no time limit: look it up before sending again`, { hash, status: 'UNKNOWN' });
    for (let i = 0; ; i++) {
      const look = await lookUp(hash, maxTime);
      res = look.res;
      if (look.expired) return { hash, status: 'EXPIRED', res, envelopeBytes };
      if (res.status !== 'NOT_FOUND') break;
      if (i >= 60) throw new TxError(`no answer yet for ${hash}: look it up before sending again`, { hash, status: 'UNKNOWN' });
      await clock.sleep(5_000); // about one ledger
    }
  }
  sawLedger(res);
  landed.set(inner.source, BigInt(inner.sequence));
  return { hash, status: res.status, res, envelopeBytes };
}

/** Throws unless the transaction succeeded, saying plainly whether anything happened. */
function requireSuccess(what, out) {
  if (out.status === 'SUCCESS') return;
  if (out.status === 'EXPIRED') throw new TxError(`${what} expired without being included: nothing happened, safe to send again (${out.hash})`, { ...out, notApplied: true });
  throw new TxError(`${what} ${out.status}: ${out.hash}`, { ...out, notApplied: out.status === 'FAILED' });
}

/**
 * Testnet's clock: when its latest ledger closed, in seconds since 1970,
 * from Horizon. The safe's time locks run on ledger time, and a device's
 * own clock can be off (one in testing ran 64 seconds behind).
 */
export async function networkTime() {
  const { records } = await horizon.ledgers().order('desc').limit(1).call();
  const t = Date.parse(records[0].closed_at);
  if (!Number.isFinite(t)) throw new TxError('testnet gave no ledger time');
  return t / 1000;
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

/**
 * Simulates, assembles, signs with `signer` (the source) and submits a contract call.
 * `checkSimulation(sim)` may return a list of problems; if it returns any,
 * nothing is signed or sent. The move uses it to check exactly what the old
 * account's signature would authorize (see `migrateAuthProblems`).
 */
export async function invoke(signer, op, { checkSimulation } = {}) {
  const { raw, sim, restored } = await simulateReady(signer, () => build(signer.publicKey(), op));
  if (!rpc.Api.isSimulationSuccess(sim)) throw new TxError(`simulation failed: ${sim.error}`, sim);
  const problems = checkSimulation ? checkSimulation(sim) : [];
  if (problems.length) throw new TxError(`refused to sign: ${problems.join('; ')}`, { problems, sim });
  const tx = await signWith(signer, assemble(raw, sim));
  const out = await sendAndWait(tx);
  requireSuccess('transaction', out);
  return { hash: out.hash, fee: await chargedFee(out.hash), declaredFee: BigInt(tx.fee), envelopeBytes: out.envelopeBytes, returnValue: out.res.returnValue, sim, restored };
}

/**
 * Builds, simulates and assembles a contract call for `source` to sign, and
 * neither signs nor sends it: for a wallet, whose signature is asked for
 * separately. Refuses (TxError) when the simulation fails, when it needs
 * archived entries restored first (that would be a second transaction to
 * sign), when `checkSimulation(sim)` returns problems, or when the most it
 * can charge is over `maxFee` (stroops), the most the user was shown.
 * Returns { tx, sim }.
 */
export async function prepareCall(source, op, { checkSimulation, maxFee = null } = {}) {
  const raw = await build(source, op);
  const sim = await simulate(raw);
  if (rpc.Api.isSimulationRestore(sim)) throw new TxError('testnet must restore archived contract data before this call; nothing was signed', { sim, restoreNeeded: true });
  if (!rpc.Api.isSimulationSuccess(sim)) throw new TxError(`simulation failed: ${sim.error}`, sim);
  const problems = checkSimulation ? [...checkSimulation(sim)] : [];
  const tx = assemble(raw, sim);
  const most = mostItCosts(tx);
  if (maxFee !== null && most > BigInt(maxFee)) problems.push(`the fee could now reach ${fmt(most)} XLM, more than the ${fmt(BigInt(maxFee))} XLM you were shown`);
  if (problems.length) throw new TxError(`refused to sign: ${problems.join('; ')}`, { problems, sim });
  return { tx, sim };
}

/**
 * Looks a transaction up. `expired` is true only when testnet itself shows it
 * can never land: it is not found, though a ledger has closed past its time
 * limit (and the network's history still reaches back before that limit). It
 * is looked up once more before saying so. Reads only.
 */
async function lookUp(hash, maxTime) {
  const gone = (r) => r.status === 'NOT_FOUND' && maxTime > 0
    && Number(r.latestLedgerCloseTime ?? 0) > maxTime && Number(r.oldestLedgerCloseTime ?? 0) < maxTime;
  let res = await rpcServer.getTransaction(hash);
  if (!gone(res)) return { res, expired: false };
  res = await rpcServer.getTransaction(hash);
  return { res, expired: gone(res) };
}

/** A transaction's status as the network knows it now: SUCCESS, FAILED, EXPIRED (it can never land; needs `maxTime`) or NOT_FOUND. Nothing is sent. */
export const lookUpTransaction = (hash, maxTime = 0) => lookUp(hash, maxTime).then((l) => (l.expired ? 'EXPIRED' : l.res.status));

/**
 * Simulates the transaction `makeRaw()` builds. If the simulation says
 * archived entries (for example contract code whose lifetime ran out) must be
 * restored first, `signer` sends that restore, then the transaction is built
 * again (new sequence number) and simulated again. Stellar's library counts a
 * "restore needed" simulation as a success, so without this the call would be
 * sent and fail.
 */
export async function simulateReady(signer, makeRaw) {
  let raw = await makeRaw();
  let sim = await simulate(raw);
  let restored;
  if (rpc.Api.isSimulationRestore(sim)) {
    restored = await restoreEntries(signer, sim.restorePreamble);
    raw = await makeRaw();
    sim = await simulate(raw);
    if (rpc.Api.isSimulationRestore(sim)) throw new TxError('still needs a restore after restoring', sim);
  }
  return { raw, sim, restored };
}

/** Sends the restore a simulation asked for (its `restorePreamble`). Anyone can pay for it. */
export async function restoreEntries(signer, preamble) {
  const [acct, maxTime] = await sourceAndLimit(signer.publicKey());
  const data = preamble.transactionData instanceof SorobanDataBuilder ? preamble.transactionData.build() : preamble.transactionData;
  const tx = await signWith(signer, new TransactionBuilder(acct, {
    fee: (BigInt(inclusionFee()) + BigInt(preamble.minResourceFee)).toString(),
    networkPassphrase: network.passphrase,
  }).setSorobanData(data).addOperation(Operation.restoreFootprint({})).setTimebounds(0, maxTime).build());
  const out = await sendAndWait(tx);
  requireSuccess('restore', out);
  return { hash: out.hash };
}

/** Classic (non-contract) operations in one transaction, signed by `signer`. */
/** An unsigned classic transaction from `source` carrying `ops`, for a wallet to sign: { tx }. Nothing is signed or sent. */
export async function prepareClassic(source, ops) {
  const [acct, maxTime] = await sourceAndLimit(source);
  let b = new TransactionBuilder(acct, { fee: inclusionFee(), networkPassphrase: network.passphrase }).setTimebounds(0, maxTime);
  ops.forEach((o) => (b = b.addOperation(o)));
  return { tx: b.build() };
}

/** Whether `publicKey` is an account on testnet now. One read from Horizon. */
export async function accountExists(publicKey) {
  try {
    await horizon.loadAccount(publicKey);
    return true;
  } catch (e) {
    if (e?.response?.status === 404) return false;
    throw e;
  }
}

/**
 * Whether the account `publicKey` asks for a memo on every payment and
 * account merge it receives (SEP-29: a data entry `config.memo_required` set
 * to "1"), as exchanges may. One read from Horizon. The stock check lives in
 * Horizon's submit call, which this library doesn't use.
 */
export async function memoRequired(publicKey) {
  const acct = await horizon.loadAccount(publicKey);
  return acct.data_attr?.['config.memo_required'] === 'MQ=='; // "1" in base64
}

/** The account that created `publicKey` (for a test account, Friendbot's), or null. One read from Horizon. */
export async function funderOf(publicKey) {
  const page = await horizon.operations().forAccount(publicKey).order('asc').limit(1).call();
  const op = page.records[0];
  return op?.type === 'create_account' && op.account === publicKey ? op.funder : null;
}

export async function classic(signer, ops) {
  // Sent through RPC like every other transaction, so a slow confirmation
  // gets the same definite answer (see sendAndWait) instead of a timeout.
  const { tx: unsigned } = await prepareClassic(signer.publicKey(), ops);
  const tx = await signWith(signer, unsigned);
  const out = await sendAndWait(tx);
  requireSuccess('transaction', out);
  return { hash: out.hash, fee: await chargedFee(out.hash) };
}

/**
 * Funds a new testnet account from Friendbot. Friendbot sometimes doesn't
 * answer, so it is asked up to `tries` times, waiting 2 then 4 seconds. It
 * can't fund one account twice: after a failed try, if the account exists, an
 * earlier try got through and that is the answer.
 */
export async function fund(publicKey, tries = 3) {
  if (network.passphrase !== TESTNET.passphrase) throw new Error('Friendbot is testnet only: on this network an account must be funded with real XLM');
  for (let i = 1; ; i++) {
    try {
      await rpcServer.fundAddress(publicKey);
      return;
    } catch (e) {
      if (await rpcServer.getAccount(publicKey).then(() => true, () => false)) return;
      if (i >= tries) throw e;
      await clock.sleep(2_000 * i);
    }
  }
}

/**
 * What the network charges to store 1 KB, in stroops per rent period, and what
 * it depends on. It rises gently until the network stores its target, then
 * steeply (CAP-66). Same sums as stellar-core.
 */
export async function storagePrice() {
  const plain = (x) => JSON.parse(JSON.stringify(x, (k, v) => (typeof v === 'bigint' ? v.toString() : v))).config_setting;
  const get = async (id) => plain((await rpcServer.getLedgerEntries(xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({ configSettingId: xdr.ConfigSettingId[id] })))).entries[0].val);
  const [cost, state] = await Promise.all([get('configSettingContractLedgerCostV0'), get('configSettingLiveSorobanStateSizeWindow')]);
  const c = cost.contract_ledger_cost_v0;
  const sizes = state.live_soroban_state_size_window.map(BigInt);
  const stored = sizes.reduce((a, b) => a + b, 0n) / BigInt(sizes.length);
  const [target, low, high] = [c.soroban_state_target_size_bytes, c.rent_fee1_kb_soroban_state_size_low, c.rent_fee1_kb_soroban_state_size_high].map(BigInt);
  const up = (a, b) => (a + b - 1n) / b;
  const price = stored < target ? up((high - low) * stored, target) + low
    : high + up((high - low) * (stored - target), target) * BigInt(c.soroban_state_rent_fee_growth_factor);
  return { stroopsPerKb: Number(price > 1000n ? price : 1000n), storedBytes: Number(stored), targetBytes: Number(target) };
}

/**
 * The most each kind of test account declares in fees, in stroops, for every
 * stroop of the storage price. Measured on testnet on 2026-12-22: a move with
 * three tokens declared 200.8 XLM at 1,285,000; making a Soroban token, 99 XLM
 * at 1,464,581; creating two classic tokens' contracts, 16 XLM.
 */
export const FEE_NEED = { move: 1_563n, helper: 676n, issuer: 110n };

/**
 * How many Friendbot accounts' worth of test XLM (10,000 each) an account
 * needs: twice its fees at today's price, since it can rise before they are
 * paid, plus 100 XLM. One, unless testnet's storage price is about 20 times
 * what it was on 2026-12-22. Never more than 10.
 */
export function friendbotAccounts(need, stroopsPerKb) {
  const each = 9_999n * STROOPS;
  const total = need * BigInt(stroopsPerKb) * 2n + 100n * STROOPS;
  return Math.min(10, Number((total + each - 1n) / each));
}

/**
 * Funds a new testnet account with enough for its fees: from Friendbot, and,
 * when storage costs that much, with the XLM of more Friendbot accounts merged
 * into it. If the price can't be read, or an extra account fails, it goes on
 * with what it has.
 */
export async function fundEnough(publicKey, need = FEE_NEED.move) {
  const [accounts] = await Promise.all([
    storagePrice().then((p) => friendbotAccounts(need, p.stroopsPerKb), () => 1),
    fund(publicKey),
  ]);
  await Promise.allSettled(Array.from({ length: accounts - 1 }, async () => {
    const extra = Keypair.random();
    await fund(extra.publicKey());
    await classic(extra, [Operation.accountMerge({ destination: publicKey })]);
  }));
}

/**
 * Simulates a read, or a transaction about to be signed. Simulating never moves
 * anything, so if the connection drops before any answer arrives, or the server
 * says it was too busy to look, it is safe to ask again (up to
 * `tries` times). An answer from the network, refusal included, is never
 * retried, unless it comes from before the last transaction sent here: that
 * would show an old balance as today's, so it is asked again for about 12
 * seconds and then refused.
 */
async function simulate(raw, tries = 4) {
  for (let i = 1, old = 0; ; i++) {
    try {
      const sim = await rpcServer.simulateTransaction(raw);
      if (Number(sim.latestLedger) >= newestSeen || !newestSeen) return sim;
      if (++old > 8) throw new TxError('testnet answered from before the last transaction', { answeredFrom: sim.latestLedger, need: newestSeen });
      await clock.sleep(1_500);
      i--; // an old answer is not a dropped connection
    } catch (e) {
      // Retried only when the request got no response at all (the HTTP
      // client's error carries no `response`), such as "fetch failed".
      const noAnswer = e?.isAxiosError === true && !e.response;
      // RPC's words when too many simulations are waiting (seen on testnet on
      // 2026-12-22): it never looked at this one. A plain object, not an Error.
      const busy = /preflight queue full/.test(e?.message ?? '');
      if (!(noAnswer || busy) || i >= tries) throw e;
      await clock.sleep(1_000 * i);
    }
  }
}

/** Reads a token balance with a simulation (no fee, nothing signed). */
export async function tokenBalance(token, holder, reader) {
  const raw = buildRead(reader, new Contract(token).call('balance', new Address(holder).toScVal()));
  const sim = await simulate(raw);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new TxError('balance read failed', sim);
  return BigInt(scValToNative(sim.result.retval));
}

/** Calls a read-only contract function with a simulation. */
export async function read(contract, fn, args, reader) {
  const raw = buildRead(reader, new Contract(contract).call(fn, ...args));
  const sim = await simulate(raw);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new TxError(`${fn} read failed: ${sim.error}`, sim);
  return scValToNative(sim.result.retval);
}

// ---------------------------------------------------------------- deploy

export async function uploadWasm(signer, wasm) {
  const r = await invoke(signer, Operation.uploadContractWasm({ wasm }));
  return { ...r, wasmHash: Uint8Array.from(scValToNative(r.returnValue)) };
}

// -------------------------------------------------------------- lifetime
//
// Everything stored on Soroban has a lifetime (TTL) that someone must pay to
// extend. When it runs out the entry is archived: nothing is lost, but it
// can't be used until it is restored. The safe code and the mover are shared
// by every user, so the deployer keeps them alive with `keepAlive`.

/** The longest lifetime the network allows for an entry, in ledgers. */
export async function maxEntryTtl() {
  const key = xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({ configSettingId: xdr.ConfigSettingId.configSettingStateArchival }));
  const { entries } = await rpcServer.getLedgerEntries(key);
  const g = (o, k) => (typeof o[k] === 'function' ? o[k]() : o[k]);
  return Number(g(g(g(entries[0].val, 'configSetting'), 'stateArchivalSettings'), 'maxEntryTtl'));
}

export const codeKey = (wasmHash) =>
  xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: typeof wasmHash === 'string' ? fromHex(wasmHash) : Uint8Array.from(wasmHash) }));
export const instanceKey = (contract) =>
  xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(contract).toScAddress(),
    key: xdr.ScVal.scvLedgerKeyContractInstance(),
    durability: xdr.ContractDataDurability.persistent,
  }));

/** The entries every safe needs: the mover's code and record, and the safe code. */
export const deploymentEntries = (d) => [
  { name: 'safe code', key: codeKey(d.safeWasmHash) },
  { name: 'mover code', key: codeKey(d.moverWasmHash) },
  { name: 'mover record', key: instanceKey(d.mover) },
];

/** How many ledgers each entry has left; `null` if it is archived or gone. */
export async function ledgersLeft(keys) {
  let got = await rpcServer.getLedgerEntries(...keys);
  for (let i = 0; i < 8 && Number(got.latestLedger) < newestSeen; i++) { // from before our last transaction
    await clock.sleep(1_500);
    got = await rpcServer.getLedgerEntries(...keys);
  }
  const { entries } = got;
  const latest = await rpcServer.getLatestLedger();
  const live = new Map(entries.map((e) => [e.key.toXDR('base64'), e.liveUntilLedgerSeq]));
  return keys.map((k) => {
    const until = live.get(k.toXDR('base64'));
    return until === undefined || until < latest.sequence ? null : until - latest.sequence;
  });
}

/**
 * Extends every entry in `keys` to `ledgers` from now (default: the most the
 * network allows), in one transaction paid by `signer`. Anyone can do this.
 */
export async function extendEntries(signer, keys, ledgers) {
  const extendTo = ledgers ?? (await maxEntryTtl()) - 1;
  const [acct, maxTime] = await sourceAndLimit(signer.publicKey());
  const raw = new TransactionBuilder(acct, { fee: inclusionFee(), networkPassphrase: network.passphrase })
    .setSorobanData(new SorobanDataBuilder().setReadOnly(keys).build())
    .addOperation(Operation.extendFootprintTtl({ extendTo }))
    .setTimebounds(0, maxTime).build();
  const sim = await simulate(raw);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new TxError(`extend simulation failed: ${sim.error}`, sim);
  if (rpc.Api.isSimulationRestore(sim)) throw new TxError('an entry is archived: restore it before extending', sim);
  const tx = await signWith(signer, assemble(raw, sim));
  const out = await sendAndWait(tx);
  requireSuccess('extend', out);
  return { hash: out.hash, fee: await chargedFee(out.hash), extendTo };
}

/** Extends uploaded contract code (shared by every safe). */
export const extendCode = (signer, wasmHash, ledgers) => extendEntries(signer, [codeKey(wasmHash)], ledgers);

/** Extends the mover's code and record and the safe code to the most the network allows. */
export const keepAlive = (signer, deployment) => extendEntries(signer, deploymentEntries(deployment).map((e) => e.key));

export async function deployMover(signer, moverWasmHash, safeWasmHash) {
  const r = await invoke(signer, Operation.createCustomContract({
    address: new Address(signer.publicKey()),
    wasmHash: moverWasmHash,
    salt: randomBytes(32),
    constructorArgs: [bytes(safeWasmHash), new Address(xlmToken()).toScVal()],
  }));
  return { ...r, mover: Address.fromScVal(r.returnValue).toString() };
}

/**
 * DEMO ONLY: deploys contracts/demo-token, a token that lives purely on
 * Soroban, with `signer` as its admin (who can mint).
 */
export async function deployDemoToken(signer, wasmHash, { decimals = 7, name, symbol }) {
  const r = await invoke(signer, Operation.createCustomContract({
    address: new Address(signer.publicKey()),
    wasmHash,
    salt: randomBytes(32),
    constructorArgs: [
      new Address(signer.publicKey()).toScVal(),
      nativeToScVal(decimals, { type: 'u32' }),
      nativeToScVal(name, { type: 'string' }),
      nativeToScVal(symbol, { type: 'string' }),
    ],
  }));
  return { ...r, token: Address.fromScVal(r.returnValue).toString() };
}

// ------------------------------------------------------------- inventory

/**
 * Reads a token that lives only on Soroban (no classic asset, no trustline):
 * its symbol, decimals and `holder`'s balance, straight from the token
 * contract. Horizon's account balances never list these, and closing the
 * account does not remove them, so the user names them by contract ID.
 */
export async function sorobanToken(contract, holder, reader) {
  if (!StrKey.isValidContract(contract)) throw new TypeError(`not a token contract ID (C...): ${contract}`);
  const [symbol, decimals, balance] = await Promise.all([
    read(contract, 'symbol', [], reader),
    read(contract, 'decimals', [], reader),
    tokenBalance(contract, holder, reader),
  ]);
  return { kind: 'soroban', code: String(symbol), contract, decimals: Number(decimals), balance };
}

/**
 * Everything an account holds or has open. Classic tokens and XLM come from
 * Horizon. Tokens that live only on Soroban can't be discovered from the
 * account, so the caller lists them by contract ID in `sorobanTokens`; each is
 * read from its contract. `reader` is only the source shown in the read-only
 * simulations (it signs nothing, and nothing about it is fetched); it defaults
 * to `publicKey`, and still works once that account is closed. `blockers` lists anything the
 * move can't take along automatically, so it's never silently left.
 *
 * A closed account still reports its Soroban token balances: those are
 * contract data keyed by the address and outlive the account.
 */
export async function inventory(publicKey, { sorobanTokens: extra = [], reader = publicKey } = {}) {
  const xlmId = xlmToken();
  const wanted = [...new Set(extra)];
  if (wanted.includes(xlmId)) throw new TypeError('XLM is read from the account itself; do not list its token contract');

  let acct;
  try {
    acct = await horizon.loadAccount(publicKey);
  } catch (e) {
    if (e?.response?.status !== 404) throw e;
  }
  const classicTokens = !acct ? [] : acct.balances
    .filter((b) => b.asset_type === 'credit_alphanum4' || b.asset_type === 'credit_alphanum12')
    .map((b) => {
      const asset = new Asset(b.asset_code, b.asset_issuer);
      return {
        kind: 'classic', code: b.asset_code, issuer: b.asset_issuer, asset, contract: asset.contractId(network.passphrase), decimals: 7, balance: parseUnits(b.balance),
        // The issuer's say over this holding: a frozen trustline can't send,
        // and clawback lets the issuer take the token back.
        authorized: b.is_authorized !== false, clawback: b.is_clawback_enabled === true,
      };
    });
  // A listed contract that is a classic token the account already holds is
  // that same balance (its Stellar Asset Contract), so it isn't counted twice.
  const known = new Set(classicTokens.map((t) => t.contract));
  const soroban = await Promise.all(wanted.filter((c) => !known.has(c)).map((c) => sorobanToken(c, publicKey, reader)));
  const tokens = [...classicTokens, ...soroban];
  if (!acct) return { exists: false, xlm: 0n, tokens, blockers: [] };

  const native = acct.balances.find((b) => b.asset_type === 'native');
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
    xlm: parseUnits(native.balance),
    subentries: acct.subentry_count,
    minBalance: (2n + BigInt(acct.subentry_count) + BigInt(acct.num_sponsoring ?? 0) - BigInt(acct.num_sponsored ?? 0)) * BASE_RESERVE,
    tokens,
    blockers,
  };
}

// ------------------------------------------------------- issuer approval
//
// Some classic tokens need the issuer's approval to hold them (AUTH_REQUIRED).
// Tested on testnet (scripts/prove-issuer-approval.mjs): a move into a safe the
// issuer hasn't approved is refused in simulation with the token's error #11,
// so nothing is sent; the issuer can approve the safe's address before the
// safe exists, and the move then goes through in full.

/**
 * What stands in the way of each token reaching the safe, from what is
 * already known: `safeApproved` maps a token contract to whether it accepts
 * the safe as a holder. Blockers stop the move; warnings don't.
 */
export function approvalMessages(tokens, safe, safeApproved) {
  const blockers = [];
  const warnings = [];
  for (const t of tokens.filter((x) => x.kind === 'classic')) {
    if (t.authorized === false) {
      blockers.push(`${t.code}: the issuer (${t.issuer}) has frozen this account's ${t.code}, so it can't be sent. Ask the issuer to unfreeze it first.`);
    }
    if (safeApproved.get(t.contract) === false) {
      blockers.push(`${t.code} needs its issuer (${t.issuer}) to approve your safe address ${safe} before the move. Nothing is sent until then.`);
    }
    if (t.clawback) {
      warnings.push(`${t.code}: its issuer can take it back (clawback) and keeps that power over the safe's ${t.code} too.`);
    }
  }
  return { blockers, warnings };
}

/** Asks each classic token whether it accepts `safe` as a holder, then reports as `approvalMessages`. */
export async function checkApprovals(tokens, safe, reader) {
  const classicTokens = tokens.filter((t) => t.kind === 'classic');
  const answers = await Promise.all(classicTokens.map((t) => read(t.contract, 'authorized', [new Address(safe).toScVal()], reader)));
  return approvalMessages(tokens, safe, new Map(classicTokens.map((t, i) => [t.contract, Boolean(answers[i])])));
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

/** One authorized call in an authorization tree, decoded: contract, function, args, children. */
// XDR fields are plain properties in stellar-sdk 17 and accessor methods in
// older versions; read either.
const field = (o, k) => (typeof o?.[k] === 'function' ? o[k]() : o?.[k]);

function decodeInvocation(inv) {
  const fn = field(inv, 'function');
  const subs = (field(inv, 'subInvocations') ?? []).map(decodeInvocation);
  let c;
  try {
    c = field(fn, 'contractFn');
  } catch {
    c = undefined; // older SDKs throw when the union holds another arm
  }
  if (!c) return { kind: 'not a contract call (e.g. a contract deployment)', subs };
  return {
    kind: 'call',
    contract: Address.fromScAddress(field(c, 'contractAddress')).toString(),
    fn: String(field(c, 'functionName')),
    args: field(c, 'args').map((a) => scValToNative(a)),
    subs,
  };
}

/**
 * Checks what the old account's one signature on the move would authorize,
 * from the move's simulation, before anything is signed. Listing a Soroban
 * token means running that token's code with the owner's authorization in
 * effect, and a hostile token could try to use it for something else (move
 * another token, approve a spender). So the only tree accepted is:
 *
 *   mover.migrate(owner, ...)
 *     token.transfer(owner, safe, amount)   for each listed token, its full balance
 *     xlm.transfer(owner, safe, xlmAmount)  if any XLM moves
 *
 * with nothing under any transfer. Returns the problems found; empty means
 * the signature authorizes exactly the move and nothing else.
 *
 * `amounts` maps each listed token's contract ID to the balance that must move.
 */
export function migrateAuthProblems(entries, { mover, owner, safe, amounts, xlmAmount }) {
  const problems = [];
  const xlm = xlmToken();
  const expected = new Map([...amounts].map(([k, v]) => [k, BigInt(v)]));
  if (xlmAmount > 0n) expected.set(xlm, BigInt(xlmAmount));
  if (entries.length !== 1) problems.push(`expected one authorization (the old account's), found ${entries.length}`);
  for (const entry of entries) {
    const root = decodeInvocation(field(entry, 'rootInvocation'));
    if (root.kind !== 'call' || root.contract !== mover || root.fn !== 'migrate') {
      problems.push(`authorizes ${root.fn ?? root.kind} on ${root.contract ?? '?'} instead of the mover's migrate`);
      continue;
    }
    if (root.args[0] !== owner) problems.push(`migrate is for ${root.args[0]}, not ${owner}`);
    const seen = new Set();
    for (const sub of root.subs) {
      const where = `${sub.fn ?? sub.kind} on ${sub.contract ?? '?'}`;
      if (sub.kind !== 'call' || sub.fn !== 'transfer' || !expected.has(sub.contract)) {
        problems.push(`unexpected authorization: ${where}`);
        continue;
      }
      if (seen.has(sub.contract)) problems.push(`token ${sub.contract} is moved twice`);
      seen.add(sub.contract);
      const [from, to, amount] = sub.args;
      if (from !== owner) problems.push(`transfer on ${sub.contract} is from ${from}, not the old account`);
      if (to !== safe) problems.push(`transfer on ${sub.contract} goes to ${to}, not the safe ${safe}`);
      if (BigInt(amount) !== expected.get(sub.contract)) problems.push(`transfer on ${sub.contract} moves ${amount}, expected ${expected.get(sub.contract)}`);
      if (sub.subs.length) problems.push(`token ${sub.contract} asks for more authorization inside its transfer: ${sub.subs.map((s) => s.fn ?? s.kind).join(', ')}`);
    }
    for (const [c, amt] of expected) {
      if (amt > 0n && !seen.has(c)) problems.push(`no transfer of ${c} in the authorization, but it should move ${amt}`);
    }
  }
  return problems;
}

/**
 * What a past move was signed for, from Horizon's record `t` of its
 * transaction, which outlives RPC's: { hash, at (ledger time), xlmBefore (the
 * old account's balance just before it), xlmAmount, amounts (contract ID to
 * amount, for every token it named), problems }. The amounts are the ones the
 * owner's signature authorized, which the mover then had to match exactly;
 * `problems` is migrateAuthProblems for that same signature.
 */
export function moveFromRecord(t, { mover, owner, safe }) {
  const sent = TransactionBuilder.fromXDR(t.envelope_xdr, network.passphrase);
  // Wrapped only when its fee was too large for it, and then the old account pays for the wrapper too.
  const tx = sent.innerTransaction && sent.feeSource === owner ? sent.innerTransaction : sent;
  const auth = tx.operations?.length === 1 ? tx.operations[0].auth ?? [] : [];
  const root = auth.length === 1 ? decodeInvocation(field(auth[0], 'rootInvocation')) : {};
  if (t.successful !== true || tx.source !== owner || root.contract !== mover || root.fn !== 'migrate' || root.args.length !== 8) {
    throw new TxError(`${t.hash} is not a completed move by ${owner}`);
  }
  const amounts = new Map(root.args[6].map((c) => [String(c), 0n]));
  for (const s of root.subs) if (s.fn === 'transfer' && amounts.has(s.contract)) amounts.set(s.contract, BigInt(s.args[2]));
  const xlmAmount = BigInt(root.args[7]);
  // fee_meta_xdr is a list of ledger entry changes, encoded as an
  // OperationMeta is; its first is the account before the fee was taken.
  const before = xdr.OperationMeta.fromXDR(t.fee_meta_xdr, 'base64').changes
    .map((c) => (c.type === 'ledgerEntryState' ? c.state.data.account : null)).find(Boolean);
  if (!before) throw new TxError(`${t.hash} has no record of the balance before it`);
  return {
    hash: t.hash, at: new Date(t.created_at).toISOString(), xlmBefore: BigInt(before.balance), xlmAmount, amounts,
    problems: migrateAuthProblems(auth, { mover, owner, safe, amounts, xlmAmount }),
  };
}

/** Horizon's record of the transaction `hash`. */
export const transactionRecord = (hash) => horizon.transactions().transaction(hash).call();

/** `invoke` hook for the move: checks the simulated authorization with `migrateAuthProblems`. */
export const checkMigrateAuth = (expect) => (sim) => migrateAuthProblems(sim.result?.auth ?? [], expect);

/**
 * Works out how much XLM can move: everything above the minimum balance the
 * open account must keep, minus the most this transaction can charge and a
 * small amount for closing the account afterwards. Stellar takes the full
 * declared fee before running the transaction and refunds the unused part
 * after, so the declared fee (not an estimate) is what must be held back.
 */
export async function planXlm(args, inv, closeBuffer = 100_000n) {
  const raw = await build(args.owner, migrateOp({ ...args, xlmAmount: 1n }));
  const sim = await simulate(raw);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new TxError(`migrate simulation failed: ${sim.error}`, sim);
  const declaredFee = mostItCosts(assemble(raw, sim));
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
        { public_key: key.publicKey, signature: signMl(key, payload) },
        { type: { public_key: ['symbol', null], signature: ['symbol', null] } },
      ),
    }),
    expiryLedger,
    network.passphrase,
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
  const op = safeTransferOp({ safe, token, to, amount });
  return callAsSafe({ safe, op, key, feePayer, expectFailure, goodKey });
}

/**
 * Checks what a call asks to be approved, from its simulation, before the
 * safe's key signs. `func` is the call itself, as it will be sent. Sending a
 * Soroban token runs that token's code with the safe's approval in effect,
 * and a hostile token could ask the same signature to cover something else
 * (the safe's XLM, a new main key). The safe's contract approves whatever its
 * main key signed, so this is where that is stopped. The only thing accepted
 * is one approval, asked of the safe, for exactly this call (same contract,
 * function and arguments, compared byte for byte) with nothing under it.
 * Returns the problems found; empty means the signature approves this call
 * and nothing else. Same idea as migrateAuthProblems for the move.
 *
 * `within` lists calls that must happen inside this one, as operations: an
 * exchange takes the amount sold with a transfer of its own (lib/swap.mjs).
 * Each must be there once, exactly as given, with nothing under it.
 */
export function safeAuthProblems(entries, { safe, func, within = [] }) {
  const others = entries.map((e) => {
    // Address credentials come as sorobanCredentialsAddress or, on Protocol 30
    // testnet, sorobanCredentialsAddressV2; source-account credentials would
    // make the fee account's signature approve part of the call.
    const c = field(e, 'credentials');
    const arm = c?.type ?? c?.switch?.().name;
    if (arm === 'sorobanCredentialsSourceAccount') return 'the fee account itself';
    const creds = arm === 'sorobanCredentialsAddress' ? field(c, 'address') : arm === 'sorobanCredentialsAddressV2' ? field(c, 'addressV2') : null;
    if (!creds) return `an approval of a kind this page doesn't check (${arm})`;
    const who = Address.fromScAddress(field(creds, 'address')).toString();
    return who === safe ? null : who;
  }).filter(Boolean);
  if (others.length) return [`the call asks for approval from ${others.join(', ')}, not only the safe`];
  if (!entries.length) return ['the call asks nothing of the safe'];

  const problems = [];
  if (entries.length > 1) problems.push(`the safe would approve ${entries.length} calls, not one`);
  const name = (c) => `${c.fn ?? c.kind} on ${c.contract ?? '?'}`;
  const under = (c) => c.subs.flatMap((x) => [name(x), ...under(x)]);
  const want = field(func, 'invokeContract').toXDR('base64');
  const called = (inv) => field(field(inv, 'function'), 'contractFn').toXDR('base64');
  for (const e of entries) {
    const inv = field(e, 'rootInvocation');
    const root = decodeInvocation(inv);
    if (root.kind !== 'call' || called(inv) !== want) {
      problems.push(`the safe would approve ${name(root)}, which is not the call you asked for`);
    }
    const due = within.map((op) => ({ op, xdr: field(Operation.fromXDRObject(op).func, 'invokeContract').toXDR('base64') }));
    const extra = root.subs.filter((sub, i) => {
      const at = sub.kind === 'call' && !sub.subs.length ? due.findIndex((d) => d.xdr === called(field(inv, 'subInvocations')[i])) : -1;
      if (at >= 0) due.splice(at, 1);
      return at < 0;
    });
    if (extra.length) problems.push(`the contract being called wants more than you asked for: ${under({ subs: extra }).join(', ')}`);
    for (const { op } of due) {
      const c = field(Operation.fromXDRObject(op).func, 'invokeContract');
      problems.push(`the contract being called doesn't ask for the ${field(c, 'functionName')} on ${Address.fromScAddress(field(c, 'contractAddress'))} it should`);
    }
  }
  return problems;
}

/** Throws unless `sim` asks exactly one thing: the safe's approval of `func`, with only the calls `within` it. Returns the entries to sign. */
function safeEntries(sim, safe, func, within) {
  const entries = sim.result?.auth ?? [];
  const problems = safeAuthProblems(entries, { safe, func, within });
  if (problems.length) throw new TxError(`refused to sign: ${problems.join('; ')}`, { problems, sim });
  return entries;
}

/**
 * Prepares a contract call that only `safe` authorizes, signed for the safe
 * with the ML-DSA-87 `key`, for `source` (the fee account, often a wallet)
 * to sign and send. Nothing is signed by `source` and nothing is sent. The
 * call is simulated twice: once to learn which authorization it needs, and
 * again with the safe's signature in place, so its fee covers the safe's
 * __check_auth. Refuses (TxError) a failed simulation, one that needs a
 * restore first, and any authorization beyond the safe's approval of exactly
 * this call (`safeAuthProblems`): the fee account's signature must only pay.
 * Returns { tx, sim }.
 */
export async function prepareSafeCall(source, safe, op, key) {
  const raw = await build(source, op);
  const rec = await simulate(raw);
  if (rpc.Api.isSimulationRestore(rec)) throw new TxError('testnet must restore archived contract data before this call; nothing was signed', { sim: rec, restoreNeeded: true });
  if (!rpc.Api.isSimulationSuccess(rec)) throw new TxError(`simulation failed: ${rec.error}`, rec);
  const entries = safeEntries(rec, safe, raw.operations[0].func);
  const expiry = (await rpcServer.getLatestLedger()).sequence + 100;
  const auth = await Promise.all(entries.map((e) => signSafeEntry(e, key, expiry)));
  const signed = await build(source, Operation.invokeHostFunction({ func: raw.operations[0].func, auth }));
  const sim = await simulate(signed);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new TxError(`signed simulation failed: ${sim.error}`, sim);
  return { tx: assemble(signed, sim), sim };
}

/** The transfer of `amount` of `token` out of `safe` to `to`, as an operation for prepareSafeCall. */
export const safeTransferOp = ({ safe, token, to, amount }) => new Contract(token).call(
  'transfer', new Address(safe).toScVal(), new Address(to).toScVal(), nativeToScVal(amount, { type: 'i128' }),
);

/**
 * Submits any contract call that needs the safe's authorization (a spend, or
 * the safe's own `rotate`, `start_backup_change`, `cancel_recovery`), signed
 * with the ML-DSA-87 `key`. Same options as `spendFromSafe`. Refuses, before
 * any signing, anything beyond the safe's approval of exactly this call
 * (`safeAuthProblems`), and of the calls `within` it if any are given.
 */
export async function callAsSafe({ safe, op, key, feePayer, expectFailure = false, goodKey, within }) {
  // 1. Record which authorization the safe must give (restoring archived
  //    entries first if the network asks, paid by `feePayer`).
  const { raw, sim: rec } = await simulateReady(feePayer, () => build(feePayer.publicKey(), op));
  if (!rpc.Api.isSimulationSuccess(rec)) throw new TxError(`simulation failed: ${rec.error}`, rec);
  const expiry = (await rpcServer.getLatestLedger()).sequence + 100;
  const func = raw.operations[0].func;
  const entries = safeEntries(rec, safe, func, within);
  const withAuth = async (auth) => build(feePayer.publicKey(), Operation.invokeHostFunction({ func, auth }));
  // 2. Sign with ML-DSA-87 and simulate again, so the fee covers __check_auth.
  const sizing = await Promise.all(entries.map((e) => signSafeEntry(e, expectFailure ? goodKey : key, expiry)));
  const sizedTx = await withAuth(sizing);
  const sim2 = await simulate(sizedTx);
  if (!rpc.Api.isSimulationSuccess(sim2)) throw new TxError(`signed simulation failed: ${sim2.error}`, sim2);
  let tx;
  if (expectFailure) {
    const badAuth = await Promise.all(entries.map((e) => signSafeEntry(e, key, expiry)));
    tx = assemble(await withAuth(badAuth), sim2);
  } else {
    tx = assemble(sizedTx, sim2);
  }
  tx = await signWith(feePayer, tx);
  const out = await sendAndWait(tx);
  // A refusal on-chain (FAILED) is the expected outcome with `expectFailure`;
  // never having been included (EXPIRED) is not an answer either way.
  if (!expectFailure || out.status === 'EXPIRED') requireSuccess('transaction', out);
  return {
    hash: out.hash, status: out.status, fee: await chargedFee(out.hash), envelopeBytes: out.envelopeBytes,
    cpu: Number(sim2.cost?.cpuInsns ?? 0), errorCode: out.status === 'SUCCESS' ? undefined : contractErrorCode(out.res),
  };
}

// ----------------------------------------------------------- key changes
//
// Each key change is proven by a signature over `keyMessage(safe, action,
// nonce, fingerprint)` at the safe's current nonce (docs/MESSAGES.md). Calls
// the main key approves go through `callAsSafe`; calls proven only by
// signatures in their arguments (the backup key's) can be sent by anyone.

/** The safe's stored state: key fingerprints, nonce, pending recovery and backup change. */
export async function safeState(safe, reader) {
  const s = await read(safe, 'state', [], reader);
  const fp = (b) => (b ? Uint8Array.from(b) : null);
  return {
    mainKey: fp(s.main_key), backupKey: fp(s.backup_key), recoveryDelay: BigInt(s.recovery_delay), nonce: BigInt(s.nonce),
    recoveryKey: fp(s.recovery_key), recoveryReadyAt: BigInt(s.recovery_ready_at),
    pendingBackup: fp(s.pending_backup), backupReadyAt: BigInt(s.backup_ready_at),
  };
}

/**
 * The hash of the code `contract` runs, as hex: null if nothing is at that
 * address, '' if it runs no uploaded code (a classic asset's own contract).
 */
export async function wasmHashOf(contract) {
  const { entries } = await rpcServer.getLedgerEntries(instanceKey(contract));
  if (!entries.length) return null;
  const { executable } = entries[0].val.contractData.val.instance;
  return executable.type === 'contractExecutableWasm' ? toHex(executable.wasmHash.value) : '';
}

/**
 * Which of `contracts` nobody has created on testnet. A classic asset's own
 * contract has a known address before it exists, but can't be called, so a
 * token can't move into a safe, until someone creates it. One read.
 */
export async function contractsMissing(contracts) {
  if (!contracts.length) return [];
  const { entries } = await rpcServer.getLedgerEntries(...contracts.map(instanceKey));
  const found = new Set(entries.map((e) => Address.fromScAddress(e.val.contractData.contract).toString()));
  return contracts.filter((c) => !found.has(c));
}

/**
 * The `migrated` events about `safe` that `mover` published, decoded, newest
 * first. RPC keeps events for about a week and searches 10,000 ledgers a
 * request, so this asks for the whole window in parts, four at a time.
 */
export async function migratedEvents(mover, safe) {
  const SPAN = 10_000;
  const { oldestLedger, latestLedger } = await rpcServer.getHealth();
  const parts = [];
  for (let end = latestLedger; end > oldestLedger; end -= SPAN) parts.push(Math.max(end - SPAN + 1, oldestLedger + 10));
  const filters = [{ type: 'contract', contractIds: [mover], topics: [['*', '*', new Address(safe).toScVal().toXDR('base64')]] }];
  for (let i = 0; i < parts.length; i += 4) {
    const found = await Promise.all(parts.slice(i, i + 4).filter((s) => s <= latestLedger).map((startLedger) => rpcServer.getEvents({ startLedger, filters, limit: 10 })));
    const events = found.flatMap((r) => r.events).sort((a, b) => b.ledger - a.ledger);
    if (events.length) return events.map((e) => ({ topic: e.topic.map((t) => String(scValToNative(t))), value: scValToNative(e.value) }));
  }
  return [];
}

/** `publicKey`'s operations from Horizon, newest first, up to `pages` × 200. Works for a closed account too. */
export async function operationsOf(publicKey, { pages = 5 } = {}) {
  const all = [];
  let page = await horizon.operations().forAccount(publicKey).order('desc').limit(200).call();
  for (let i = 1; ; i++) {
    all.push(...page.records);
    if (page.records.length < 200 || i >= pages) return all;
    page = await page.next();
  }
}

/**
 * The safe's `rotate` call: `newKey`'s public key and its signature over
 * keyMessage(safe, 'rotate', nonce, its fingerprint), at the safe's current
 * `nonce`. The current main key approves the call itself (prepareSafeCall or
 * callAsSafe).
 */
export const rotateOp = ({ safe, newKey, nonce }) => new Contract(safe).call(
  'rotate', bytes(newKey.publicKey), bytes(signMl(newKey, keyMessage(safe, 'rotate', nonce, fingerprint(newKey.publicKey)))),
);

/** Replaces the main key at once. Approved by the current main key; `newKey` signs too. */
export async function rotateMain({ safe, main, newKey, feePayer }) {
  const { nonce } = await safeState(safe, feePayer.publicKey());
  return callAsSafe({ safe, op: rotateOp({ safe, newKey, nonce }), key: main, feePayer });
}

// The safe's key-change calls, built at its current `nonce` (from
// safeState). Those marked "the safe approves" need the main key's approval
// of the call itself (prepareSafeCall or callAsSafe); the others carry their
// keys' signatures in their arguments, ask no approval, and any account can
// send them.

/** `start_backup_change`, signed by `newKey` (the new backup key). The safe approves. */
export const startBackupChangeOp = ({ safe, newKey, nonce }) => new Contract(safe).call(
  'start_backup_change', bytes(newKey.publicKey), bytes(signMl(newKey, keyMessage(safe, 'start_backup_change', nonce, fingerprint(newKey.publicKey)))),
);

/** `cancel_backup_change`, signed by the current `backup` key over the `pending` fingerprint. */
export const cancelBackupChangeOp = ({ safe, backup, nonce, pending }) => new Contract(safe).call(
  'cancel_backup_change', bytes(backup.publicKey), bytes(signMl(backup, keyMessage(safe, 'cancel_backup_change', nonce, pending))),
);

/** `start_recovery`, signed by both the `backup` key and `newKey` (the new main key). */
export function startRecoveryOp({ safe, newKey, backup, nonce }) {
  const msg = keyMessage(safe, 'start_recovery', nonce, fingerprint(newKey.publicKey));
  return new Contract(safe).call('start_recovery', bytes(newKey.publicKey), bytes(signMl(newKey, msg)), bytes(backup.publicKey), bytes(signMl(backup, msg)));
}

/** `finish_backup_change`, `finish_recovery` (no keys) and `cancel_recovery` (the safe approves). */
export const finishBackupChangeOp = ({ safe }) => new Contract(safe).call('finish_backup_change');
export const finishRecoveryOp = ({ safe }) => new Contract(safe).call('finish_recovery');
export const cancelRecoveryOp = ({ safe }) => new Contract(safe).call('cancel_recovery');

/**
 * For prepareCall's checkSimulation, on a call that asks no approval: a call
 * that asks the sending account to approve anything (beyond paying) is refused.
 */
export const noApprovalAsked = (sim) => ((sim.result?.auth ?? []).length ? ['the call asks for an approval it should not need'] : []);

/** Starts a time-locked backup change. Approved by the main key; `newBackup` signs too. */
export async function startBackupChange({ safe, main, newBackup, feePayer }) {
  const { nonce } = await safeState(safe, feePayer.publicKey());
  return callAsSafe({ safe, op: startBackupChangeOp({ safe, newKey: newBackup, nonce }), key: main, feePayer });
}

/** Cancels a pending backup change. Signed by the current backup key; anyone can send it. */
export async function cancelBackupChange({ safe, backup, feePayer }) {
  const { pendingBackup, nonce } = await safeState(safe, feePayer.publicKey());
  if (!pendingBackup) throw new TxError('no backup change is pending');
  return invoke(feePayer, cancelBackupChangeOp({ safe, backup, nonce, pending: pendingBackup }));
}

/** Finishes a backup change once its delay is over. Anyone can send it. */
export const finishBackupChange = ({ safe, feePayer }) => invoke(feePayer, finishBackupChangeOp({ safe }));

/** Starts recovery of a lost main key. The backup key and the new main key sign; anyone can send it. */
export async function startRecovery({ safe, backup, newMain, feePayer }) {
  const { nonce } = await safeState(safe, feePayer.publicKey());
  return invoke(feePayer, startRecoveryOp({ safe, newKey: newMain, backup, nonce }));
}

/** Cancels a pending recovery. Approved by the main key. */
export const cancelRecovery = ({ safe, main, feePayer }) => callAsSafe({ safe, op: cancelRecoveryOp({ safe }), key: main, feePayer });

/** Finishes a recovery once its delay is over. Anyone can send it. */
export const finishRecovery = ({ safe, feePayer }) => invoke(feePayer, finishRecoveryOp({ safe }));

/**
 * Runs `send` once the network's clock has reached `readyAt` (seconds). Waits
 * on the wall clock first, then retries while the contract still says "not
 * ready", since ledger time can trail the wall clock by a few seconds.
 */
export async function whenReady(readyAt, send, { tries = 12, gapMs = 5000 } = {}) {
  const wait = Number(readyAt) * 1000 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait + 2000));
  for (let i = 1; ; i++) {
    try {
      return await send();
    } catch (e) {
      if (i >= tries || !/NotReady|Error\(Contract, #(4|7)\)/.test(`${e.message} ${JSON.stringify(e.detail?.error ?? '')}`)) throw e;
      await new Promise((r) => setTimeout(r, gapMs));
    }
  }
}

// ----------------------------------------------------------------- close

/**
 * Removes the old account's (now empty) trustlines and closes it into
 * `destination` (a G... address). Soroban-only tokens have no trustline;
 * their balances outlive the account, which is why the move must take them.
 */
export function closeOps(inv, destination) {
  return [
    ...inv.tokens.filter((t) => t.kind === 'classic').map((t) => Operation.changeTrust({ asset: t.asset, limit: '0' })),
    Operation.accountMerge({ destination }),
  ];
}

export { Keypair, Asset, Operation, StrKey, Address };
