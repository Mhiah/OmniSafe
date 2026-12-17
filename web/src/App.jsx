// The page: one screen at a time, chosen by the step flow (flow.js).
// The signer (wallet or test account) lives in a ref, never in the flow
// state, so the state stays plain data.
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { StellarWalletsKit } from '@creit.tech/stellar-wallets-kit/sdk';
import { VarialModule, VARIAL_ID } from '@creit.tech/stellar-wallets-kit/modules/freighter';
import { Networks } from '@stellar/stellar-sdk';
import { faArrowLeft } from '@fortawesome/free-solid-svg-icons';
import {
  TxError, accountExists, chargedFee, checkApprovals, checkMigrateAuth, closeOps, fund, funderOf, inventory, lookUpTransaction, migrateOp, planXlm,
  prepareCall, prepareClassic, safeAddressFor, sendAndWait, tokenBalance, xlmToken,
} from '../../scripts/lib/omnisafe.mjs';
import dep from '../../deployments/testnet.json' with { type: 'json' };
import { blockedBy, initialState, next } from './flow.js';
import { connectWallet, WalletError } from './wallet.js';
import { createTestAccount } from './test-signer.js';
import { amountText, contractIdProblem, holdingsView } from './holdings.js';
import { Connect } from './screens/Connect.jsx';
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
import { Button, Card, Pill, Screen, TestnetPill, short } from './ui.jsx';

let kitReady = false;
function kit() {
  if (!kitReady) {
    StellarWalletsKit.init({ modules: [new VarialModule()], selectedWalletId: VARIAL_ID, network: Networks.TESTNET });
    kitReady = true;
  }
  return StellarWalletsKit;
}

const plain = (e) => (e instanceof WalletError ? e.message : 'something went wrong while connecting. Nothing was sent; try again.');
const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const READ_FAILED = 'Testnet did not answer, or answered with an error. Nothing was sent. Check your connection and try again.';

/** Everything screen 2 shows, read from testnet. Reads only: nothing is signed or sent. */
async function readHoldings(address, sorobanTokens) {
  const inv = await inventory(address, { sorobanTokens });
  if (!inv.exists) return { view: holdingsView(inv), safe: null };
  const safe = await safeAddressFor(dep.mover, address);
  const approvals = inv.tokens.some((t) => t.kind === 'classic') ? await checkApprovals(inv.tokens, safe, address) : { blockers: [], warnings: [] };
  return { view: holdingsView(inv, approvals), safe };
}

/**
 * Everything screen 4 shows, worked out fresh: the account as it is now,
 * the safe's address, the issuer checks and the XLM plan (whose fee needs
 * both keys' signatures over the setup message). Nothing is signed by the
 * wallet or sent.
 */
async function workOutMove(address, sorobanTokens, keyStore, recoveryDelay, seen) {
  const inv = await inventory(address, { sorobanTokens });
  if (!inv.exists) return { view: reviewView({ inv, plan: null, safe: null, seen }), inv, approvals: null };
  const safe = await safeAddressFor(dep.mover, address);
  const approvals = inv.tokens.some((t) => t.kind === 'classic') ? await checkApprovals(inv.tokens, safe, address) : { blockers: [], warnings: [] };
  const tokens = inv.tokens.map((t) => t.contract);
  const plan = await keyStore.use(({ main, backup }) => planXlm({ mover: dep.mover, owner: address, main, backup, recoveryDelay, tokens }, inv));
  return { view: reviewView({ inv, plan, safe, approvals, seen }), inv, approvals };
}

const NO_REVIEW = { view: null, inv: null, loading: false, error: null, delay: null };
const NO_CLOSE = { view: null, loading: false, error: null, funder: null, sent: null };
const NO_VERIFY = { view: null, loading: false, error: null };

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
  return verifyView({
    network: 'testnet',
    startedAt: moved.startedAt,
    finishedAt: new Date().toISOString(),
    source: { tool: 'web app', repo: 'github:Mhiah/OmniSafe' },
    deployment: { mover: dep.mover, safeWasmHash: dep.safeWasmHash, moverWasmHash: dep.moverWasmHash, release: dep.release ?? null },
    oldAccount: address,
    safe,
    before: { xlm: before.xlm, tokens: before.tokens.map((t) => ({ code: t.code, kind: t.kind, contract: t.contract, balance: t.balance, decimals: t.decimals })) },
    inSafe: { xlm: inSafeXlm, tokens: inSafeTokens },
    leftInOld: { exists: after.exists, tokens: Object.fromEntries(after.tokens.map((t) => [t.contract, t.balance])) },
    xlm: { moved: moved.xlmAmount, moveFee, lastXlm: closed.xlm - closeFee, closeFee, closedTo: closed.to },
    tx: hashes,
    // The move is only ever signed after this check passes (screen 5).
    checks: [{ check: 'the one signature authorized only the move, checked against testnet\'s simulation before the wallet was asked', pass: true }],
  });
}

export function App({ keyStore }) {
  const [state, dispatch] = useReducer(next, undefined, initialState);
  const account = useRef(null);
  const [busy, setBusy] = useState(null);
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

  async function connectWith(kind, make) {
    setBusy(kind);
    setError(null);
    try {
      account.current = await make();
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
      const { view, inv, approvals } = await workOutMove(state.address, sorobanTokens, keyStore, delay, seen);
      if (run !== reviewRun.current) return;
      // The flow keeps the account as it is now, so a new blocker also stops signing there.
      dispatch({ type: 'holdings', holdings: holdingsView(inv, approvals ?? undefined).forFlow });
      setReview({ view, inv, loading: false, error: null, delay });
    } catch {
      if (run !== reviewRun.current) return;
      setReview({ ...NO_REVIEW, error: 'Testnet did not answer, or could not work out the move. Nothing was signed or sent. Check your connection and try again.', delay });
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
      }), { checkSimulation: checkMigrateAuth(expect) })),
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

  function startAgain() {
    keyStore.wipeAll();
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

  if (state.step === 'connect') {
    return <Connect busy={busy} error={error} onWallet={() => connectWith('wallet', () => connectWallet(kit()))} onTest={() => connectWith('test', () => createTestAccount())} />;
  }

  if (state.step === 'assets') {
    return (
      <Assets
        address={state.address}
        accountKind={account.current?.kind}
        view={holdings.view}
        loading={holdings.loading}
        error={holdings.error}
        funding={holdings.funding}
        blockedReason={!holdings.view ? null : holdings.view.blockers.length ? 'fix the things listed above first' : blockedBy(state, 'keys')}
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
        view={closing.view}
        loading={closing.loading}
        error={closing.error}
        funder={closing.funder}
        tx={closeTx}
        sent={closing.sent}
        onCheck={(destination) => destinationCheck(destination, state.address, accountExists)}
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
        onNext={() => dispatch({ type: 'open', step: 'safe' })}
      />
    );
  }

  // Screen 8 is built next (plan, step 4).
  return (
    <Screen label="Coming next">
      <header className="flex min-h-11 items-center gap-3">
        <span className="flex-1" />
        {account.current?.kind === 'test' && <Pill>Test account</Pill>}
        <TestnetPill />
      </header>
      <Card>
        <h2 className="text-h2 font-semibold">Your safe</h2>
        <p className="num">{short(moveSigned.current?.safe, 6, 6)}</p>
        <p className="text-sm text-muted">This screen is built next. Nothing was left behind.</p>
      </Card>
      <Button icon={faArrowLeft} onClick={() => dispatch({ type: 'open', step: 'verify' })}>Back to the check</Button>
    </Screen>
  );
}
