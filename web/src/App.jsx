// The page: one screen at a time, chosen by the step flow (flow.js).
// The signer (wallet or test account) lives in a ref, never in the flow
// state, so the state stays plain data.
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { StellarWalletsKit } from '@creit.tech/stellar-wallets-kit/sdk';
import { VarialModule, VARIAL_ID } from '@creit.tech/stellar-wallets-kit/modules/freighter';
import { Networks } from '@stellar/stellar-sdk';
import { faArrowLeft } from '@fortawesome/free-solid-svg-icons';
import { checkApprovals, fund, inventory, safeAddressFor } from '../../scripts/lib/omnisafe.mjs';
import dep from '../../deployments/testnet.json' with { type: 'json' };
import { blockedBy, initialState, next } from './flow.js';
import { connectWallet, WalletError } from './wallet.js';
import { createTestAccount } from './test-signer.js';
import { contractIdProblem, holdingsView } from './holdings.js';
import { Connect } from './screens/Connect.jsx';
import { Assets } from './screens/Assets.jsx';
import { Keys } from './screens/Keys.jsx';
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

export function App({ keyStore }) {
  const [state, dispatch] = useReducer(next, undefined, initialState);
  const account = useRef(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [holdings, setHoldings] = useState({ view: null, loading: false, error: null, funding: false });
  const [sorobanTokens, setSorobanTokens] = useState([]);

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

  function startAgain() {
    keyStore.wipeAll();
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
        accountKind={account.current?.kind}
        blockedReason={blockedBy(state, 'review')}
        onMade={(which, fingerprint) => dispatch({ type: 'keyMade', which, fingerprint })}
        onChecked={(which) => dispatch({ type: 'keyChecked', which })}
        onBack={() => dispatch({ type: 'open', step: 'assets' })}
        onNext={() => dispatch({ type: 'open', step: 'review' })}
      />
    );
  }

  // Screens 4 to 8 are built next, one at a time (plan, step 4).
  return (
    <Screen label="Coming next">
      <header className="flex min-h-11 items-center gap-3">
        <span className="flex-1" />
        {account.current?.kind === 'test' && <Pill>Test account</Pill>}
        <TestnetPill />
      </header>
      <Card>
        <h2 className="text-h2 font-semibold">Review the move</h2>
        <p className="num">{short(state.address, 6, 6)}</p>
        <p className="text-sm text-muted">This screen is built next.</p>
      </Card>
      <Button icon={faArrowLeft} onClick={() => dispatch({ type: 'open', step: 'keys' })}>Back to your keys</Button>
    </Screen>
  );
}
