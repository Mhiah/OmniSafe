// The page: one screen at a time, chosen by the step flow (flow.js).
// The signer (wallet or test account) lives in a ref, never in the flow
// state, so the state stays plain data.
import { useReducer, useRef, useState } from 'react';
import { StellarWalletsKit } from '@creit.tech/stellar-wallets-kit/sdk';
import { VarialModule, VARIAL_ID } from '@creit.tech/stellar-wallets-kit/modules/freighter';
import { Networks } from '@stellar/stellar-sdk';
import { faArrowLeft } from '@fortawesome/free-solid-svg-icons';
import { initialState, next } from './flow.js';
import { connectWallet, WalletError } from './wallet.js';
import { createTestAccount } from './test-signer.js';
import { Connect } from './screens/Connect.jsx';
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

export function App() {
  const [state, dispatch] = useReducer(next, undefined, initialState);
  const account = useRef(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  async function connectWith(kind, make) {
    setBusy(kind);
    setError(null);
    try {
      account.current = await make();
      dispatch({ type: 'connected', address: account.current.address });
    } catch (e) {
      setError(sentence(kind === 'test' && !(e instanceof WalletError) ? 'Friendbot could not fund a test account just now. Nothing was sent; try again in a minute.' : plain(e)));
    } finally {
      setBusy(null);
    }
  }

  if (state.step === 'connect' && !state.address) {
    return <Connect busy={busy} error={error} onWallet={() => connectWith('wallet', () => connectWallet(kit()))} onTest={() => connectWith('test', () => createTestAccount())} />;
  }

  // Screens 2 to 8 are built next, one at a time (plan, step 4).
  return (
    <Screen label="Connected">
      <header className="flex min-h-11 items-center gap-3">
        <span className="flex-1" />
        {account.current?.kind === 'test' && <Pill>Test account</Pill>}
        <TestnetPill />
      </header>
      <Card>
        <h2 className="text-h2 font-semibold">Connected</h2>
        <p className="num">{short(state.address, 6, 6)}</p>
        <p className="text-sm text-muted">The next screen, What your account holds, is built next.</p>
      </Card>
      <Button icon={faArrowLeft} onClick={() => { account.current = null; dispatch({ type: 'reset' }); }}>Start again</Button>
    </Screen>
  );
}
