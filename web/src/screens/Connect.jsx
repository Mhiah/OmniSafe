// Screen 1, Connect: two ways in, a real wallet or a labelled test account.
// Pattern: affectUI Checkpoints, rebuilt as a quiet numbered line of steps.
import { faCircleInfo, faCode, faShieldHalved, faTriangleExclamation, faVial, faWallet } from '@fortawesome/free-solid-svg-icons';
import { Button, Card, CardTitle, Icon, Notice, Screen, TestnetPill } from '../ui.jsx';

const STEPS = [
  ['See what your account holds', 'Every balance, and anything that would block the move.'],
  ['Make and save two keys', '24 words each, on paper. Nothing is stored here.'],
  ['Sign once, then close the old account', 'Your wallet signs the move. The page checks nothing was left behind.'],
];

export const SOURCE_URL = 'https://github.com/Mhiah/OmniSafe';

/**
 * busy: null, 'wallet' or 'test'. error: a sentence to show, or null.
 */
export function Connect({ busy = null, error = null, onWallet, onTest }) {
  return (
    <Screen label="Connect">
      <header className="flex min-h-11 items-center gap-3">
        <span className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight">
          <Icon icon={faShieldHalved} className="text-accent" />OmniSafe
        </span>
        <span className="flex-1" />
        <TestnetPill />
      </header>

      <section className="flex flex-col gap-3.5 pt-3">
        <h1 className="text-h1 font-semibold">Move everything to a quantum-safe safe</h1>
        <p className="text-[17px] text-muted">
          One signature moves every balance from your Stellar account into a safe that only <span className="whitespace-nowrap">ML-DSA-87</span> keys can spend. Then the old account is closed.
        </p>
      </section>

      <div className="flex flex-col gap-2.5">
        <Button primary icon={faWallet} busy={busy === 'wallet'} busyText="Waiting for your wallet…" disabled={busy !== null} onClick={onWallet}>
          Connect wallet
        </Button>
        <Button icon={faVial} busy={busy === 'test'} busyText="Making a test account…" disabled={busy !== null} onClick={onTest}>
          Try it with a test account
        </Button>
      </div>

      {error && <Notice icon={faTriangleExclamation} title="Couldn't connect">{error}</Notice>}

      <Card>
        <CardTitle>What happens</CardTitle>
        <ol className="m-0 flex list-none flex-col p-0">
          {STEPS.map(([title, detail], i) => (
            <li key={title} className="relative flex gap-3 pb-[18px] last:pb-0 [&:not(:last-child)]:before:absolute [&:not(:last-child)]:before:top-[30px] [&:not(:last-child)]:before:bottom-1 [&:not(:last-child)]:before:left-[13px] [&:not(:last-child)]:before:w-px [&:not(:last-child)]:before:bg-line [&:not(:last-child)]:before:content-['']">
              <span className="num grid size-[27px] flex-none place-items-center rounded-full border border-line bg-ground text-[13px]">{i + 1}</span>
              <div>
                <strong className="block font-semibold">{title}</strong>
                <small className="block text-sm text-muted">{detail}</small>
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <span className="flex-1" />
      <footer className="flex min-h-11 items-center justify-between gap-3 text-sm">
        <span className="text-muted"><Icon icon={faCircleInfo} className="mr-1.5" />Testnet only. Not audited.</span>
        <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-medium text-accent-ink no-underline">
          <Icon icon={faCode} className="mr-1.5" />Source
        </a>
      </footer>
    </Screen>
  );
}
