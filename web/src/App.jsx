// The page: one screen at a time, chosen by the step flow (flow.js).
// The signer (wallet or test account) lives in a ref, never in the flow
// state, so the state stays plain data.
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Networks } from '@stellar/stellar-sdk';
import {
  MAX_PLAIN_FEE, TxError, accountExists, chargedFee, checkApprovals, checkMigrateAuth, closeOps, fingerprint, fund, funderOf, inventory, lookUpTransaction, memoRequired, migrateOp,
  planXlm, prepareCall, prepareClassic, prepareSafeCall, rotateOp, safeAddressFor, safeState, safeTransferOp, sendAndWait, toHex, tokenBalance, xlmToken,
  cancelBackupChangeOp, cancelRecoveryOp, finishBackupChangeOp, finishRecoveryOp, networkTime, noApprovalAsked, startBackupChangeOp, startRecoveryOp,
  contractsMissing, migratedEvents, operationsOf, sorobanToken, transactionRecord, wasmHashOf,
} from '../../scripts/lib/omnisafe.mjs';
import { createKeyStore, wipeOnLeave, withKeyFromWords } from './keys.js';
import dep from '../../deployments/testnet.json' with { type: 'json' };
import { blockedBy, initialState, next } from './flow.js';
import { connectWallet, WalletError } from './wallet.js';
import { createTestAccount, createTestAccountWithTokens } from './test-signer.js';
import { createContracts } from './test-tokens.js';
import { ResumeError, pastMove, safeAfterMove } from './resume.js';
import { amountText, contractIdProblem, holdingsView, noContractBlockers } from './holdings.js';
import { Connect } from './screens/Connect.jsx';
import { Open } from './screens/Open.jsx';
import { OpenError, findSafe } from './open.js';
import { Assets } from './screens/Assets.jsx';
import { Keys } from './screens/Keys.jsx';
import { Review } from './screens/Review.jsx';
import { reviewView } from './review.js';
import { Sign } from './screens/Sign.jsx';
import { Close } from './screens/Close.jsx';
import { closeView, destinationCheck } from './close.js';
import { useOneTransaction } from './useOneTransaction.js';
import { Verify } from './screens/Verify.jsx';
import { verifyView } from './verify.js';
import { Safe } from './screens/Safe.jsx';
import { ReplaceMain } from './screens/ReplaceMain.jsx';
import { KINDS, KeyChange } from './screens/KeyChange.jsx';
import {
  feeAccountProblem, keyActionLanded, keyActionProblem, pendingView, rotateKeyProblem, safeView, spendKeyProblem, whichKey,
} from './safe.js';
import { baseAccount } from './close.js';
import { patiently } from './patient.js';

// The wallets kit is loaded only when a wallet is used: on loading, it reads
// and writes its own localStorage entries, and a run with the test account
// should use no browser storage at all.
let kitLoading = null;
function kit() {
  kitLoading ??= Promise.all([
    import('@creit.tech/stellar-wallets-kit/sdk'),
    import('@creit.tech/stellar-wallets-kit/modules/freighter'),
  ]).then(([{ StellarWalletsKit }, { VarialModule, VARIAL_ID }]) => {
    StellarWalletsKit.init({ modules: [new VarialModule()], selectedWalletId: VARIAL_ID, network: Networks.TESTNET });
    return StellarWalletsKit;
  }, () => {
    kitLoading = null;
    throw new WalletError('the wallet code did not load. Check your connection and try again.');
  });
  return kitLoading;
}

const plain = (e) => (e instanceof WalletError ? e.message : 'something went wrong while connecting. Nothing was sent; try again.');
const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const READ_FAILED = 'Testnet did not answer, or answered with an error. This page was only reading. Check your connection and try again.';
// The safe's screen can come after a send that did land, so it never says "nothing was sent".
const SAFE_OLD = 'Testnet did not answer, or answered with an error. What this page shows may be from before your last change. Read the safe again before you send anything.';

/**
 * The account as it is now: { inv, safe (the address its safe has, or would
 * have), movedTo (that address if the safe exists: the account has already
 * moved), approvals (the issuer checks, and classic tokens whose own
 * contract nobody has created) }. Reads only.
 */
async function readAccount(address, sorobanTokens) {
  const [inv, safe] = await Promise.all([inventory(address, { sorobanTokens }), safeAddressFor(dep.mover, address)]);
  const none = { blockers: [], warnings: [], noContract: [] };
  if (await wasmHashOf(safe) !== null) return { inv, safe, movedTo: safe, approvals: none };
  const classic = inv.exists ? inv.tokens.filter((t) => t.kind === 'classic') : [];
  if (!classic.length) return { inv, safe, movedTo: null, approvals: none };
  const missing = await contractsMissing(classic.map((t) => t.contract));
  const noContract = classic.filter((t) => missing.includes(t.contract));
  const { blockers, warnings } = await checkApprovals(classic.filter((t) => !missing.includes(t.contract)), safe, address);
  return { inv, safe, movedTo: null, approvals: { blockers: [...noContractBlockers(noContract), ...blockers], warnings, noContract } };
}

/** Everything screen 2 shows, read from testnet. Reads only: nothing is signed or sent. */
async function readHoldings(address, sorobanTokens) {
  const { inv, movedTo, approvals } = await readAccount(address, sorobanTokens);
  return { view: holdingsView(inv, approvals, movedTo) };
}

/**
 * Everything screen 4 shows, worked out fresh: the account as it is now,
 * the safe's address, the issuer checks and the XLM plan (whose fee needs
 * both keys' signatures over the setup message). Nothing is signed by the
 * wallet or sent.
 */
async function workOutMove({ address, kind }, sorobanTokens, keyStore, recoveryDelay, seen) {
  const { inv, safe, movedTo, approvals } = await readAccount(address, sorobanTokens);
  if (movedTo) return { movedTo }; // moved meanwhile, perhaps by a signature whose answer never came
  if (!inv.exists) return { view: reviewView({ inv, plan: null, safe: null, seen }), inv, approvals: null };
  // Without a token's contract the plan can't be simulated: say what is missing.
  if (approvals.noContract.length) return { view: reviewView({ inv, plan: { amount: 0n, declaredFee: 0n, closeBuffer: 0n }, safe, approvals, seen }), inv, approvals };
  const tokens = inv.tokens.map((t) => t.contract);
  const plan = await keyStore.use(({ main, backup }) => planXlm({ mover: dep.mover, owner: address, main, backup, recoveryDelay, tokens }, inv));
  if (kind === 'wallet' && plan.declaredFee > MAX_PLAIN_FEE) throw new TxError('testnet storage costs too much for a wallet to pay', { feeTooLarge: plan.declaredFee });
  return { view: reviewView({ inv, plan, safe, approvals, seen }), inv, approvals };
}

const NO_REVIEW = { view: null, inv: null, loading: false, error: null, delay: null };
const NO_CLOSE = { view: null, loading: false, error: null, funder: null, sent: null };
const NO_VERIFY = { view: null, loading: false, error: null };
const NO_SAFE = { balances: null, keys: null, state: null, loading: false, error: null };
const refused = (problem) => new TxError('refused to sign', { problems: [problem] });
const NO_NEW_KEY = { fingerprint: null, checked: false };
const hexOf = (b) => (b ? toHex(b) : null);
const NO_FEE = { address: null, kind: null, busy: null, problem: null };
const NO_OPENING = { asked: false, busy: false, problem: null };
const NO_RESUMING = { busy: false, problem: null };

/** What findSafe (open.js) reads from testnet. */
const SAFE_FINDER = {
  mover: dep.mover,
  safeWasmHash: dep.safeWasmHash,
  safeAddressFor: (owner) => safeAddressFor(dep.mover, owner),
  wasmHashOf,
  operations: operationsOf,
  migratedEvents: (safe) => migratedEvents(dep.mover, safe),
  accountExists,
};

/** What pastMove (resume.js) reads from testnet. */
const PAST_MOVE = { mover: dep.mover, operations: operationsOf, transaction: transactionRecord, tokenInfo: sorobanToken, wasmHashOf };

/**
 * Everything screen 7 shows, read from testnet after the close: the old
 * address (closed, and each Soroban token read from its contract), the
 * safe's balances, and both fees as charged, put into the migration record.
 * `moved` is what the move was signed for; `closed` the balance it closed
 * from and where that went. Reads only.
 */
async function checkNothingLeft({ address, sorobanTokens, moved, closed, hashes }) {
  const { before, safe } = moved;
  const [after, moveFee, closeFee, inSafeXlm, inSafeTokens] = await Promise.all([
    inventory(address, { sorobanTokens }),
    chargedFee(hashes.move),
    chargedFee(hashes.close),
    tokenBalance(xlmToken(), safe),
    Promise.all(before.tokens.map(async (t) => [t.contract, await tokenBalance(t.contract, safe)])).then(Object.fromEntries),
  ]);
  // After a reload the safe may have been used before this check.
  const safeNow = { xlm: inSafeXlm, tokens: inSafeTokens };
  const { same, inSafe, unsure } = moved.resumed ? safeAfterMove(moved, safeNow) : { same: true, inSafe: safeNow, unsure: [] };
  const view = verifyView({
    network: 'testnet',
    startedAt: moved.startedAt,
    finishedAt: new Date().toISOString(),
    source: { tool: 'web app', repo: 'github:Mhiah/OmniSafe' },
    deployment: { mover: dep.mover, safeWasmHash: dep.safeWasmHash, moverWasmHash: dep.moverWasmHash, release: dep.release ?? null },
    oldAccount: address,
    safe,
    before: { xlm: before.xlm, tokens: before.tokens.map((t) => ({ code: t.code, kind: t.kind, contract: t.contract, balance: t.balance, decimals: t.decimals })) },
    inSafe,
    leftInOld: { exists: after.exists, tokens: Object.fromEntries(after.tokens.map((t) => [t.contract, t.balance])) },
    xlm: { moved: moved.xlmAmount, moveFee, lastXlm: closed.xlm - closeFee, closeFee, closedTo: closed.to },
    tx: hashes,
    checks: moved.resumed
      ? [
        { check: 'the one signature authorized only the move, read back from the move\'s own transaction', pass: moved.problems.length === 0, detail: moved.problems.join('; ') },
        { check: 'the safe still held exactly what moved in when this was checked', pass: same, detail: same ? '' : `it did not, so the amounts in the safe are the ones the move transferred${unsure.length ? ', except for a Soroban token that holds less: its amount is what the safe holds now' : ''}` },
      ]
      // The move is only ever signed after this check passes (screen 5).
      : [{ check: 'the one signature authorized only the move, checked against testnet\'s simulation before the wallet was asked', pass: true }],
  }, { unsure });
  return { ...view, fromMove: !same };
}

export function App({ keyStore }) {
  const [state, dispatch] = useReducer(next, undefined, initialState);
  const account = useRef(null);
  const [busy, setBusy] = useState(null);
  const [testStage, setTestStage] = useState(null); // 'fund' or 'tokens', while a test account is made
  const [error, setError] = useState(null);
  const [holdings, setHoldings] = useState({ view: null, loading: false, error: null, funding: false });
  const [sorobanTokens, setSorobanTokens] = useState([]);
  const [review, setReview] = useState(NO_REVIEW);
  const reviewRun = useRef(0); // only the latest work-out may land
  // The move, then the close: each one transaction, never a second signed
  // while the first may still land (useOneTransaction).
  const moveTx = useOneTransaction(lookUpTransaction);
  const [moveFee, setMoveFee] = useState(null);
  const closeTx = useOneTransaction(lookUpTransaction);
  const [closing, setClosing] = useState(NO_CLOSE);
  const closeRead = useRef(0); // only the latest read of the old account may land
  const closeSent = useRef(null); // { xlm, to }: the balance the close was built from, and where it goes
  const moveSigned = useRef(null); // { startedAt, before, xlmAmount, safe }: what the move was signed for
  const [verify, setVerify] = useState(NO_VERIFY);
  const verifyRead = useRef(0);
  // The safe on screen 8, just moved into or opened again: { safe, tokens
  // ({ code, contract, decimals }), oldAccount (if known to be closed) }.
  const home = useRef(null);
  const [opening, setOpening] = useState(NO_OPENING);
  const [resuming, setResuming] = useState(NO_RESUMING); // an account that moved before this page was loaded
  const [creating, setCreating] = useState(NO_RESUMING); // a token's missing contract being created
  const [opened, setOpened] = useState(null); // what Safe.jsx says of a safe made earlier
  // Screen 8: the safe's balances, the account that pays its fees (a G...
  // account: the old one is closed, and the safe can't pay), and one send at a time.
  const [safeHold, setSafeHold] = useState(NO_SAFE);
  const safeRead = useRef(0);
  const feeAccount = useRef(null); // { address, kind, signer }
  const [fee, setFee] = useState(NO_FEE);
  const spendTx = useOneTransaction(lookUpTransaction);
  const spending = useRef(null); // { asset, amount, to }: the send that is out
  const [spent, setSpent] = useState(null);
  // Replacing the main key: the new key lives in a store of its own (as
  // 'main') until the safe has it, then is wiped; one change at a time.
  const [safePage, setSafePage] = useState('home');
  const [newKeys] = useState(() => createKeyStore());
  useEffect(() => wipeOnLeave(newKeys), [newKeys]);
  const [newMain, setNewMain] = useState(NO_NEW_KEY);
  const rotateTx = useOneTransaction(lookUpTransaction);
  const [replaced, setReplaced] = useState(null); // { fingerprint, onChain }
  // The time-locked changes (backup change, recovery): one at a time, its
  // result read back from testnet; a clock ticks while one is waiting.
  const keyTx = useOneTransaction(lookUpTransaction);
  const [keyAction, setKeyAction] = useState(null);
  const [landed, setLanded] = useState(null);
  const [newChange, setNewChange] = useState(NO_NEW_KEY);
  // The time locks run on testnet's clock: this device's clock, corrected by
  // how far it is from testnet's latest ledger (read with the safe).
  const clockOffset = useRef(0);
  const netNow = () => Date.now() / 1000 + clockOffset.current;
  const [now, setNow] = useState(netNow);
  const pending = safeHold.state ? pendingView(safeHold.state, now) : null;
  const ticking = state.step === 'safe' && Boolean(pending?.backup || pending?.recovery);
  useEffect(() => {
    if (!ticking) return undefined;
    setNow(netNow());
    const i = setInterval(() => setNow(netNow()), 1000);
    return () => clearInterval(i);
  }, [ticking]);

  async function connectWith(kind, make) {
    setBusy(kind);
    setError(null);
    try {
      account.current = await make();
      setSorobanTokens(account.current.sorobanTokens ?? []); // a test account's own; a wallet's are added by hand
      dispatch({ type: 'connected', address: account.current.address });
      dispatch({ type: 'open', step: 'assets' });
    } catch (e) {
      setError(sentence(kind === 'test' && !(e instanceof WalletError) ? 'Friendbot could not fund a test account just now. Nothing was sent; try again in a minute.' : plain(e)));
    } finally {
      setBusy(null);
    }
  }

  const load = useCallback(async (tokens) => {
    setHoldings((h) => ({ ...h, loading: true, error: null }));
    try {
      const { view } = await readHoldings(state.address, tokens);
      setHoldings((h) => ({ ...h, view, loading: false }));
      dispatch({ type: 'holdings', holdings: view.forFlow });
      return null;
    } catch (e) {
      setHoldings((h) => ({ ...h, loading: false, error: READ_FAILED }));
      return e;
    }
  }, [state.address]);

  useEffect(() => {
    if (state.step === 'assets' && state.address && !holdings.view && !holdings.loading && !holdings.error) load(sorobanTokens);
  }, [state.step, state.address, holdings, load, sorobanTokens]);

  const workOut = useCallback(async (delay) => {
    const run = ++reviewRun.current;
    const seen = state.holdings;
    setReview((r) => ({ ...r, loading: true, error: null, delay })); // the old numbers stay, dimmed, until the new ones land
    try {
      const { view, inv, approvals, movedTo } = await workOutMove({ address: state.address, kind: account.current?.kind }, sorobanTokens, keyStore, delay, seen);
      if (run !== reviewRun.current) return;
      if (movedTo) { // back to Assets, which reads the account again and says so
        keyStore.wipeAll();
        setReview(NO_REVIEW);
        setHoldings({ view: null, loading: false, error: null, funding: false });
        dispatch({ type: 'open', step: 'assets' });
        return;
      }
      // The flow keeps the account as it is now, so a new blocker also stops signing there.
      dispatch({ type: 'holdings', holdings: holdingsView(inv, approvals ?? undefined).forFlow });
      setReview({ view, inv, loading: false, error: null, delay });
    } catch (e) {
      if (run !== reviewRun.current) return;
      const fee = e?.detail?.feeTooLarge;
      setReview({ ...NO_REVIEW, error: fee
        ? `Testnet's storage price is very high right now: this move could cost ${amountText(fee, 7)} XLM, more than a wallet can pay in one transaction (429.4967295 XLM). Nothing was signed or sent. The test account can still move.`
        : 'Testnet did not answer, or could not work out the move. Nothing was signed or sent. Check your connection and try again.', delay });
    }
  }, [state.address, state.holdings, sorobanTokens, keyStore]);

  useEffect(() => {
    if (state.step === 'review' && review.delay !== state.recoveryDelay) workOut(state.recoveryDelay);
  }, [state.step, state.recoveryDelay, review.delay, workOut]);

  async function moveLanded(hash) {
    keyStore.wipeAll(); // the move is done: the paper is the only copy now
    setMoveFee(await chargedFee(hash).then((f) => amountText(f, 7)).catch(() => null));
  }

  function signTheMove() {
    if (!review.view?.move) return;
    const { move, safe } = review.view;
    const owner = state.address;
    const expect = { mover: dep.mover, owner, safe, amounts: move.amounts, xlmAmount: move.xlmAmount };
    moveSigned.current = { startedAt: new Date().toISOString(), before: review.inv, xlmAmount: move.xlmAmount, safe };
    moveTx.run({
      prepare: () => keyStore.use(({ main, backup }) => prepareCall(owner, migrateOp({
        mover: dep.mover, owner, main, backup, recoveryDelay: state.recoveryDelay, tokens: move.tokens, xlmAmount: move.xlmAmount,
      }), { checkSimulation: checkMigrateAuth(expect), maxFee: move.maxFee })),
      sign: (tx) => account.current.signer.signTransaction(tx),
      send: (signed) => sendAndWait(signed),
      onSigned: ({ hash }) => dispatch({ type: 'moveSent', hash }),
      onOutcome: (status, hash) => {
        dispatch({ type: 'moveResult', status });
        if (status === 'SUCCESS') moveLanded(hash);
      },
    });
  }

  // The confirm dialog on Review is the go-ahead: signing starts on arrival.
  useEffect(() => {
    if (state.step === 'sign' && !moveTx.stage && !moveTx.result && !moveTx.outstanding() && !moveTx.busy()) signTheMove();
  }); // eslint-disable-line react-hooks/exhaustive-deps

  /** For an account that moved before this page was loaded: reads its move back, then goes on to close it. Reads only. */
  async function resumeMove() {
    const { address } = state;
    setResuming({ busy: true, problem: null });
    try {
      const m = await pastMove(address, holdings.view.movedTo, PAST_MOVE);
      if (account.current?.address !== address) return; // left meanwhile
      moveSigned.current = m.moved;
      setSorobanTokens((added) => [...new Set([...added, ...m.sorobanTokens])]);
      dispatch({ type: 'resumed', hash: m.hash });
      setResuming(NO_RESUMING);
    } catch (e) {
      setResuming({ busy: false, problem: e instanceof ResumeError ? e.message : 'testnet did not answer, or answered with an error. Nothing was signed or sent. Check your connection and try again' });
    }
  }

  /** Leaves the move and opens `safe` as one made earlier. */
  function leaveForSafe(safe) {
    startAgain();
    openSafe(safe);
  }

  /** Creates the missing contracts of the account's tokens, then reads the account again. */
  async function createMissing() {
    setCreating({ busy: true, problem: null });
    try {
      const { approvals } = await readAccount(state.address, sorobanTokens);
      if (approvals.noContract.length) await createContracts(approvals.noContract);
      setCreating(NO_RESUMING);
    } catch {
      setCreating({ busy: false, problem: 'the contract could not be created just now. Your account was not touched. Try again in a minute' });
    }
    await load(sorobanTokens);
  }

  /** The old account as it is now, for screen 6, and (for a test account) who funded it. Reads only. */
  const readClose = useCallback(async () => {
    const run = ++closeRead.current;
    setClosing((c) => ({ ...c, loading: true, error: null }));
    try {
      const inv = await inventory(state.address, { sorobanTokens });
      const funder = account.current?.kind === 'test' ? await funderOf(state.address).catch(() => null) : null;
      if (run !== closeRead.current) return;
      setClosing((c) => ({ ...c, view: closeView(inv), funder, loading: false }));
    } catch {
      if (run !== closeRead.current) return;
      setClosing((c) => ({ ...c, loading: false, error: READ_FAILED }));
    }
  }, [state.address, sorobanTokens]);

  useEffect(() => {
    if (state.step === 'close' && !closing.view && !closing.loading && !closing.error && !closeTx.result && !closeTx.stage) readClose();
  }, [state.step, closing, closeTx.result, closeTx.stage, readClose]);

  async function closeLanded(hash) {
    const c = closeSent.current;
    const fee = await chargedFee(hash).catch(() => null);
    setClosing((s) => ({ ...s, sent: fee === null ? null : { amount: amountText(c.xlm - fee, 7), to: c.to } }));
  }

  function closeIt(destination) {
    const owner = state.address;
    closeTx.run({
      // Read again just before signing: anything that arrived since stops it.
      prepare: async () => {
        const inv = await inventory(owner, { sorobanTokens });
        const v = closeView(inv);
        if (!v.canClose) throw new TxError('refused to sign', { problems: v.blockers });
        closeSent.current = { xlm: inv.xlm, to: destination };
        return prepareClassic(owner, closeOps(inv, destination));
      },
      sign: (tx) => account.current.signer.signTransaction(tx),
      send: (signed) => sendAndWait(signed),
      onOutcome: (status, hash) => {
        dispatch({ type: 'closeResult', destination, hash, status });
        if (status === 'SUCCESS') closeLanded(hash);
      },
    });
  }

  const readVerify = useCallback(async () => {
    const run = ++verifyRead.current;
    setVerify((v) => ({ ...v, loading: true, error: null }));
    try {
      const view = await checkNothingLeft({
        address: state.address, sorobanTokens, moved: moveSigned.current, closed: closeSent.current, hashes: { move: state.move.hash, close: state.close.hash },
      });
      if (run !== verifyRead.current) return;
      dispatch({ type: 'verified', pass: view.pass });
      setVerify({ view, loading: false, error: null });
    } catch {
      if (run !== verifyRead.current) return;
      setVerify((v) => ({ ...v, loading: false, error: READ_FAILED }));
    }
  }, [state.address, state.move.hash, state.close.hash, sorobanTokens]);

  useEffect(() => {
    if (state.step === 'verify' && !verify.view && !verify.loading && !verify.error) readVerify();
  }, [state.step, verify, readVerify]);

  /** Opens a safe made earlier, from its address or the old account's. Reads only. */
  async function openSafe(typed) {
    setOpening({ asked: true, busy: true, problem: null });
    try {
      const found = await findSafe(typed, SAFE_FINDER);
      const read = await Promise.all((found.tokens ?? []).map((t) => sorobanToken(t, found.safe).catch(() => null)));
      const tokens = read.filter(Boolean).map(({ code, contract, decimals }) => ({ code, contract, decimals }));
      home.current = { safe: found.safe, tokens, oldAccount: found.oldOpen === false ? found.owner : null };
      setOpened({ owner: found.owner, oldOpen: found.oldOpen === true, listed: found.tokens !== null, unread: read.length - tokens.length });
      dispatch({ type: 'opened', safe: found.safe });
      setOpening(NO_OPENING);
    } catch (e) {
      setOpening({ asked: true, busy: false, problem: e instanceof OpenError ? e.message : 'testnet did not answer, or answered with an error. Check your connection and try again' });
    }
  }

  /** Lists one more token on screen 8. Returns why it can't be, or null. Reads only. */
  async function addSafeToken(id) {
    if (id === xlmToken()) return 'XLM is already listed';
    const problem = contractIdProblem(id, home.current.tokens.map((t) => t.contract));
    if (problem) return problem;
    try {
      const { code, contract, decimals } = await sorobanToken(id, home.current.safe);
      home.current = { ...home.current, tokens: [...home.current.tokens, { code, contract, decimals }] };
    } catch {
      return 'that contract could not be read as a token on testnet (it needs symbol, decimals and balance)';
    }
    readSafe();
    return null;
  }

  /** What the safe holds now: XLM and each token that moved in. Reads only. */
  const readSafe = useCallback(async () => {
    const run = ++safeRead.current;
    setSafeHold((s) => ({ ...s, loading: true, error: null }));
    try {
      const { safe, tokens } = home.current;
      const assets = [{ code: 'XLM', contract: xlmToken(), decimals: 7 }, ...tokens];
      const reader = feeAccount.current?.address;
      const [rows, st, net] = await patiently(() => Promise.all([
        Promise.all(assets.map(async (a) => ({ ...a, balance: await tokenBalance(a.contract, safe, reader) }))),
        safeState(safe, reader),
        networkTime().catch(() => null), // without it, this device's clock is used
      ]), { wanted: () => run === safeRead.current });
      if (run !== safeRead.current) return;
      if (net !== null) clockOffset.current = net - Date.now() / 1000;
      setNow(netNow());
      setSafeHold({ balances: safeView(rows), keys: { main: hexOf(st.mainKey), backup: hexOf(st.backupKey) }, state: st, loading: false, error: null });
    } catch {
      if (run !== safeRead.current) return;
      setSafeHold((s) => ({ ...s, loading: false, error: s.balances ? SAFE_OLD : READ_FAILED }));
    }
  }, []);

  useEffect(() => {
    if (state.step === 'safe' && !safeHold.balances && !safeHold.loading && !safeHold.error) readSafe();
  }, [state.step, safeHold, readSafe]);

  /** The account that pays the safe's fees: a new Friendbot account ('test'), or the wallet's account now ('wallet'). */
  async function chooseFeeAccount(kind, make) {
    setFee({ ...NO_FEE, busy: kind });
    try {
      const acct = await make();
      const problem = feeAccountProblem(acct.address, { oldAccount: home.current.oldAccount, safe: home.current.safe })
        ?? (await accountExists(acct.address) ? null : 'that account is not on testnet yet. Fund it, or switch your wallet to another account');
      if (problem) {
        setFee({ ...NO_FEE, problem });
        return;
      }
      feeAccount.current = acct;
      setFee({ ...NO_FEE, address: acct.address, kind });
    } catch (e) {
      setFee({ ...NO_FEE, problem: kind === 'test' ? 'Friendbot could not fund a test fee account just now. Try again in a minute' : plain(e).replace(/\.$/, '') });
    }
  }

  function sendFromSafe({ contract, amount, to, words }) {
    const { safe } = home.current;
    const payer = feeAccount.current;
    const asset = safeHold.balances.find((b) => b.contract === contract);
    setSpent(null);
    spending.current = { asset, amount, to };
    spendTx.run({
      // The main key exists only inside this: made from the words, checked
      // against the safe, used to approve the transfer, then wiped.
      prepare: () => withKeyFromWords(words, async (key) => {
        const problem = spendKeyProblem(whichKey(toHex(fingerprint(key.publicKey)), await safeState(safe, payer.address)));
        if (problem) throw new TxError('refused to sign', { problems: [problem] });
        return prepareSafeCall(payer.address, safe, safeTransferOp({ safe, token: contract, to, amount }), key);
      }),
      sign: (tx) => payer.signer.signTransaction(tx),
      send: (signed) => sendAndWait(signed),
      onOutcome: (status) => {
        if (status !== 'SUCCESS') return;
        setSpent(spending.current);
        readSafe();
      },
    });
  }

  /**
   * Replaces the main key. The current key exists only inside this: made
   * from the words, checked against the safe, used to approve the change,
   * then wiped. The new key must be checked (saved) already; it is wiped
   * once the change has landed.
   */
  function replaceMain({ words }) {
    const { safe } = home.current;
    const payer = feeAccount.current;
    const want = newMain.fingerprint;
    setReplaced(null);
    rotateTx.run({
      prepare: () => withKeyFromWords(words, (current) => newKeys.useOne('main', async (incoming) => {
        const st = await safeState(safe, payer.address);
        const fp = (k) => toHex(fingerprint(k.publicKey));
        const problem = rotateKeyProblem(whichKey(fp(current), st), whichKey(fp(incoming), st));
        if (problem) throw new TxError('refused to sign', { problems: [problem] });
        return prepareSafeCall(payer.address, safe, rotateOp({ safe, newKey: incoming, nonce: st.nonce }), current);
      })),
      sign: (tx) => payer.signer.signTransaction(tx),
      send: (signed) => sendAndWait(signed),
      onOutcome: async (status) => {
        if (status !== 'SUCCESS') return;
        newKeys.wipe('main');
        let onChain = null;
        try {
          onChain = hexOf((await safeState(safe, payer.address)).mainKey);
        } catch { /* shown as not confirmed; reading the safe again tells */ }
        setReplaced({ fingerprint: want, onChain });
        readSafe();
      },
    });
  }

  /**
   * One step of a time-locked key change: `kind` 'backup' or 'recovery',
   * `action` one of the safe's calls. A key typed in exists only inside
   * this (made from its words, checked against the safe, used, wiped); the
   * new key of a start is wiped once the change is under way. Calls that
   * ask the safe's approval get it from the main key (prepareSafeCall); the
   * rest carry their signatures in their arguments, and the fee account is
   * refused if they ask it to approve anything.
   */
  function keyChange(kind, action, words) {
    const { safe } = home.current;
    const payer = feeAccount.current;
    const { slot } = KINDS[kind];
    const fpOf = (k) => toHex(fingerprint(k.publicKey));
    const plainCall = (op) => prepareCall(payer.address, op, { checkSimulation: noApprovalAsked });
    let expected = null;
    setKeyAction(action);
    setLanded(null);
    keyTx.run({
      prepare: async () => {
        const st = await safeState(safe, payer.address);
        if (action === 'finishBackupChange' || action === 'finishRecovery') {
          expected = hexOf(action === 'finishBackupChange' ? st.pendingBackup : st.recoveryKey);
          return plainCall(action === 'finishBackupChange' ? finishBackupChangeOp({ safe }) : finishRecoveryOp({ safe }));
        }
        return withKeyFromWords(words, async (typedKey) => {
          const typed = whichKey(fpOf(typedKey), st);
          if (action === 'cancelBackupChange' || action === 'cancelRecovery') {
            const problem = keyActionProblem(action, typed);
            if (problem) throw refused(problem);
            return action === 'cancelBackupChange'
              ? plainCall(cancelBackupChangeOp({ safe, backup: typedKey, nonce: st.nonce, pending: st.pendingBackup }))
              : prepareSafeCall(payer.address, safe, cancelRecoveryOp({ safe }), typedKey);
          }
          return newKeys.useOne(slot, async (incoming) => {
            const problem = keyActionProblem(action, typed, whichKey(fpOf(incoming), st));
            if (problem) throw refused(problem);
            expected = fpOf(incoming);
            return action === 'startBackupChange'
              ? prepareSafeCall(payer.address, safe, startBackupChangeOp({ safe, newKey: incoming, nonce: st.nonce }), typedKey)
              : plainCall(startRecoveryOp({ safe, newKey: incoming, backup: typedKey, nonce: st.nonce }));
          });
        });
      },
      sign: (tx) => payer.signer.signTransaction(tx),
      send: (signed) => sendAndWait(signed),
      onOutcome: async (status) => {
        if (status !== 'SUCCESS') return;
        if (action.startsWith('start')) newKeys.wipe(slot);
        try {
          setLanded(keyActionLanded(action, await safeState(safe, payer.address), expected));
        } catch {
          setLanded(false);
        }
        readSafe();
      },
    });
  }

  /** Leaves a key change screen: a new key not yet in the safe is wiped. */
  function leaveKeyChange() {
    if (!keyTx.reset({ startAgain: keyTx.result?.status === 'SUCCESS' })) return;
    newKeys.wipeAll();
    setNewChange(NO_NEW_KEY);
    setKeyAction(null);
    setLanded(null);
    setSafePage('home');
  }

  /** Leaves the Replace screen: a new key not yet in the safe is wiped. */
  function leaveReplace() {
    if (!rotateTx.reset({ startAgain: rotateTx.result?.status === 'SUCCESS' })) return;
    newKeys.wipeAll();
    setNewMain(NO_NEW_KEY);
    setReplaced(null);
    setSafePage('home');
  }

  function startAgain() {
    keyStore.wipeAll();
    newKeys.wipeAll();
    setNewMain(NO_NEW_KEY);
    rotateTx.reset({ startAgain: true });
    setReplaced(null);
    keyTx.reset({ startAgain: true });
    setNewChange(NO_NEW_KEY);
    setKeyAction(null);
    setLanded(null);
    setSafePage('home');
    reviewRun.current++;
    setReview(NO_REVIEW);
    // Only reachable before a move is out: Assets is closed once one is.
    moveTx.reset({ startAgain: true });
    closeTx.reset({ startAgain: true });
    setMoveFee(null);
    closeRead.current++;
    setClosing(NO_CLOSE);
    verifyRead.current++;
    setVerify(NO_VERIFY);
    safeRead.current++;
    setSafeHold(NO_SAFE);
    home.current = null;
    setOpened(null);
    setOpening(NO_OPENING);
    setResuming(NO_RESUMING);
    setCreating(NO_RESUMING);
    moveSigned.current = null;
    closeSent.current = null;
    setSpent(null);
    spendTx.reset({ startAgain: true });
    feeAccount.current = null;
    setFee(NO_FEE);
    account.current = null;
    setHoldings({ view: null, loading: false, error: null, funding: false });
    setSorobanTokens([]);
    dispatch({ type: 'reset' });
  }

  async function addToken(id) {
    const problem = contractIdProblem(id, sorobanTokens);
    if (problem) return problem;
    const tokens = [...sorobanTokens, id];
    const failed = await load(tokens);
    if (failed) {
      load(sorobanTokens); // show the account as it was, without the token
      return 'that contract could not be read as a token on testnet (it needs symbol, decimals and balance)';
    }
    setSorobanTokens(tokens);
    return null;
  }

  async function fundAccount() {
    setHoldings((h) => ({ ...h, funding: true }));
    try {
      await fund(state.address);
      setHoldings((h) => ({ ...h, funding: false }));
      await load(sorobanTokens);
    } catch {
      setHoldings((h) => ({ ...h, funding: false, error: 'Friendbot could not fund this account just now. Nothing was sent; try again in a minute.' }));
    }
  }

  if (state.step === 'connect' && opening.asked) {
    return (
      <Open busy={opening.busy} problem={opening.problem} onOpen={openSafe}
        onTyping={() => setOpening((o) => (o.problem ? { ...o, problem: null } : o))} onBack={() => setOpening(NO_OPENING)} />
    );
  }

  if (state.step === 'connect') {
    return <Connect busy={busy} testStage={testStage} error={error} onWallet={() => connectWith('wallet', () => kit().then(connectWallet))} onTest={() => connectWith('test', () => createTestAccountWithTokens({ onStage: setTestStage }))} onOpen={() => { setError(null); setOpening({ ...NO_OPENING, asked: true }); }} />;
  }

  if (state.step === 'assets') {
    return (
      <Assets
        address={state.address}
        accountKind={account.current?.kind}
        testTokens={account.current?.tokens ?? null}
        view={holdings.view}
        loading={holdings.loading}
        error={holdings.error}
        funding={holdings.funding}
        resuming={resuming}
        creating={creating}
        onResume={resumeMove}
        onOpenSafe={() => leaveForSafe(holdings.view.movedTo)}
        onCreateContracts={createMissing}
        blockedReason={!holdings.view ? null : holdings.view.blockers.length ? 'fix what is listed first' : blockedBy(state, 'keys')}
        onBack={startAgain}
        onRefresh={() => load(sorobanTokens)}
        onFund={fundAccount}
        onAddToken={addToken}
        onNext={() => dispatch({ type: 'open', step: 'keys' })}
      />
    );
  }

  if (state.step === 'keys') {
    return (
      <Keys
        store={keyStore}
        keys={state.keys}
        address={state.address}
        accountKind={account.current?.kind}
        blockedReason={blockedBy(state, 'review')}
        onMade={(which, fingerprint) => dispatch({ type: 'keyMade', which, fingerprint })}
        onChecked={(which) => dispatch({ type: 'keyChecked', which })}
        onBack={() => dispatch({ type: 'open', step: 'assets' })}
        onNext={() => dispatch({ type: 'open', step: 'review' })}
      />
    );
  }

  if (state.step === 'review') {
    return (
      <Review
        address={state.address}
        accountKind={account.current?.kind}
        view={review.view}
        loading={review.loading}
        error={review.error}
        delay={state.recoveryDelay}
        onDelay={(seconds) => dispatch({ type: 'delay', seconds })}
        onBack={() => {
          reviewRun.current++;
          setReview(NO_REVIEW);
          dispatch({ type: 'open', step: 'keys' });
        }}
        onRefresh={() => workOut(state.recoveryDelay)}
        onConfirm={() => {
          dispatch({ type: 'reviewed' });
          dispatch({ type: 'open', step: 'sign' });
        }}
      />
    );
  }

  if (state.step === 'sign') {
    const backToReview = () => {
      if (!moveTx.reset()) return; // a move that may still land keeps this screen
      reviewRun.current++;
      setReview(NO_REVIEW); // worked out again on arrival
      dispatch({ type: 'open', step: 'review' });
    };
    return (
      <Sign
        address={state.address}
        accountKind={account.current?.kind}
        stage={moveTx.stage}
        result={moveTx.result}
        info={moveTx.info}
        seconds={moveTx.seconds}
        fee={moveFee}
        checking={moveTx.checking}
        canGoBack={!moveTx.stage && !moveTx.outstanding() && blockedBy(state, 'review') === null}
        onBack={backToReview}
        onRetry={backToReview}
        onCheckAgain={moveTx.checkAgain}
        onNext={() => dispatch({ type: 'open', step: 'close' })}
      />
    );
  }

  if (state.step === 'close') {
    const readAgain = () => {
      if (!closeTx.reset()) return; // a close that may still land keeps its outcome
      closeRead.current++;
      setClosing(NO_CLOSE); // read again on arrival
    };
    return (
      <Close
        address={state.address}
        accountKind={account.current?.kind}
        onBack={state.resumed && !closeTx.stage && !closeTx.outstanding() && closeTx.result?.status !== 'SUCCESS' ? startAgain : null}
        view={closing.view}
        loading={closing.loading}
        error={closing.error}
        funder={closing.funder}
        tx={closeTx}
        sent={closing.sent}
        onCheck={(destination) => destinationCheck(destination, state.address, accountExists, memoRequired)}
        onConfirm={closeIt}
        onRefresh={readAgain}
        onRetry={readAgain}
        onCheckAgain={closeTx.checkAgain}
        onNext={() => dispatch({ type: 'open', step: 'verify' })}
      />
    );
  }

  if (state.step === 'verify') {
    return (
      <Verify
        address={state.address}
        accountKind={account.current?.kind}
        view={verify.view}
        loading={verify.loading}
        error={verify.error}
        hashes={{ move: state.move.hash, close: state.close.hash }}
        onRefresh={readVerify}
        onOpenSafe={() => leaveForSafe(moveSigned.current.safe)}
        onNext={() => {
          const { safe, before } = moveSigned.current;
          home.current = { safe, tokens: before.tokens.map(({ code, contract, decimals }) => ({ code, contract, decimals })), oldAccount: state.address };
          dispatch({ type: 'open', step: 'safe' });
        }}
      />
    );
  }

  const kind = account.current?.kind;
  const feeKind = fee.kind ?? kind ?? null; // null: a safe made earlier, no fee account chosen yet
  const closedTo = state.close.destination ? baseAccount(state.close.destination) : null;
  if (safePage === 'backup' || safePage === 'recovery') {
    return (
      <KeyChange
        kind={safePage}
        safe={home.current?.safe}
        accountKind={kind}
        feeKind={feeKind}
        pending={pending?.[safePage] ?? null}
        delay={Number(safeHold.state?.recoveryDelay ?? 0)}
        store={newKeys}
        newKey={newChange}
        onMade={(_, fingerprint) => setNewChange({ fingerprint, checked: false })}
        onChecked={() => setNewChange((k) => ({ ...k, checked: true }))}
        tx={keyTx}
        action={keyAction}
        landed={landed}
        onStart={({ words }) => keyChange(safePage, KINDS[safePage].start, words)}
        onStop={({ words }) => keyChange(safePage, KINDS[safePage].stop, words)}
        onFinish={() => keyChange(safePage, KINDS[safePage].finish)}
        onAgain={() => keyTx.reset()}
        onCheckAgain={keyTx.checkAgain}
        onBack={leaveKeyChange}
        onDone={leaveKeyChange}
      />
    );
  }
  if (safePage === 'replace') {
    return (
      <ReplaceMain
        safe={home.current?.safe}
        accountKind={kind}
        feeKind={feeKind}
        store={newKeys}
        newKey={newMain}
        onMade={(_, fingerprint) => setNewMain({ fingerprint, checked: false })}
        onChecked={() => setNewMain((k) => ({ ...k, checked: true }))}
        tx={rotateTx}
        replaced={replaced}
        onReplace={replaceMain}
        onAgain={() => rotateTx.reset()}
        onCheckAgain={rotateTx.checkAgain}
        onBack={leaveReplace}
        onDone={leaveReplace}
      />
    );
  }
  return (
    <Safe
      safe={home.current?.safe}
      opened={opened}
      onBack={startAgain}
      onAddToken={addSafeToken}
      accountKind={kind}
      balances={safeHold.balances}
      keys={safeHold.keys}
      pending={pending}
      loading={safeHold.loading}
      error={safeHold.error}
      fee={fee.address}
      feeKind={feeKind}
      feeBusy={fee.busy}
      feeProblem={fee.problem}
      suggestion={kind === 'wallet' ? closedTo : null}
      tx={spendTx}
      sent={spent}
      onUseWallet={() => chooseFeeAccount('wallet', () => kit().then(connectWallet))}
      onUseTest={() => chooseFeeAccount('test', () => createTestAccount())}
      onRefresh={readSafe}
      onSend={sendFromSafe}
      onSendMore={() => spendTx.reset({ startAgain: spendTx.result?.status === 'SUCCESS' })}
      onCheckAgain={spendTx.checkAgain}
      onReplaceMain={() => setSafePage('replace')}
      onChangeBackup={() => setSafePage('backup')}
      onRecover={() => setSafePage('recovery')}
    />
  );
}
