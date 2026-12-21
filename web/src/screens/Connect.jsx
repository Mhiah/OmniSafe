// Screen 1, Connect: two ways in, a real wallet or a labelled test account.
// Pattern: affectUI Checkpoints, rebuilt as a quiet numbered line of steps.
import { faCircleInfo, faCode, faFolderOpen, faTriangleExclamation, faVial, faWallet } from '@fortawesome/free-solid-svg-icons';
import { Button, Card, CardTitle, Icon, Logo, Notice, Screen, TestnetPill } from '../ui.jsx';

const STEPS = [
  ['See what your account holds', 'Every balance, and anything that would block the move.'],
  ['Make and save two keys', '24 words each, on paper. Nothing is stored here.'],
  ['Sign once, then close the old account', 'Your wallet signs the move. The page checks nothing was left behind.'],
];

export const SOURCE_URL = 'https://github.com/Mhiah/OmniSafe';

/**
 * busy: null, 'wallet' or 'test'; testStage: 'fund' or 'tokens' while a test account is made. error: a sentence to show, or null.
 */
export function Connect({ busy = null, testStage = null, error = null, onWallet, onTest, onOpen }) {
  return (
    <Screen label="Connect">
      <header className="s-head flex min-h-11 items-center gap-3">
        <span className="inline-flex items-center gap-2.5 font-mono text-lg font-semibold tracking-[-0.02em]">
          <Logo />OmniSafe
        </span>
        <span className="flex-1" />
        <TestnetPill />
      </header>

      <section className="s-intro flex flex-col gap-3.5 pt-3">
        {/* U+2011 keeps "post‑quantum" on one line. */}
        <h1 className="text-h1 font-semibold">Move everything into a post‑quantum safe</h1>
        <p className="text-[17px] text-muted">
          Stellar accounts are signed with Ed25519 keys, which a large quantum computer could break. One signature moves every balance into a safe that only <span className="whitespace-nowrap">ML-DSA-87</span> keys can spend, then the old account is closed.
        </p>
      </section>

      <div className="s-act flex flex-col gap-2.5">
        <Button primary icon={faWallet} busy={busy === 'wallet'} busyText="Waiting for your wallet…" disabled={busy !== null} onClick={onWallet}>
          Connect wallet
        </Button>
        <Button icon={faVial} busy={busy === 'test'} busyText={testStage === 'tokens' ? 'Adding three test tokens…' : 'Making a test account…'} disabled={busy !== null} onClick={onTest}>
          Try it with a test account
        </Button>
        <small role="status" className="text-center text-sm text-muted">
          {busy === 'test' ? 'Real testnet transactions, so this takes about 20 seconds.' : 'No wallet needed. It comes with XLM and three test tokens.'}
        </small>
        <button type="button" disabled={busy !== null} onClick={onOpen} className="inline-flex min-h-11 items-center justify-center gap-2 font-medium text-accent-ink disabled:opacity-60">
          <Icon icon={faFolderOpen} />Already have a safe? Open it
        </button>
      </div>

      <div className="s-body">
        {error && <Notice icon={faTriangleExclamation} title="Couldn't connect">{error}</Notice>}

        <Card>
          <CardTitle>What happens</CardTitle>
          <ol className="m-0 flex list-none flex-col p-0">
            {STEPS.map(([title, detail], i) => (
              <li key={title} className="relative flex gap-3 pb-[18px] last:pb-0 [&:not(:last-child)]:before:absolute [&:not(:last-child)]:before:top-[30px] [&:not(:last-child)]:before:bottom-1 [&:not(:last-child)]:before:left-[13px] [&:not(:last-child)]:before:w-px [&:not(:last-child)]:before:bg-line [&:not(:last-child)]:before:content-['']">
                <span className="num grid size-[27px] flex-none place-items-center rounded-full border border-line bg-ground text-[13px]">{i + 1}</span>
                <div>
                  <strong className="block font-mono font-semibold tracking-[-0.02em]">{title}</strong>
                  <small className="block text-sm text-muted">{detail}</small>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <span className="flex-1" />
      <footer className="s-foot flex min-h-11 items-center justify-between gap-3 text-sm">
        <span className="text-muted"><Icon icon={faCircleInfo} className="mr-1.5" />Testnet only. Not audited.</span>
        <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-medium text-accent-ink no-underline">
          <Icon icon={faCode} className="mr-1.5" />Source
        </a>
      </footer>
    </Screen>
  );
}
