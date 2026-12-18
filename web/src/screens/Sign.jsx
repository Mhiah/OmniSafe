// Screen 5, Sign the move: checkpoints while the move is checked, signed and
// sent, then one plain outcome. With no answer yet, the page keeps asking
// about the same transaction and never asks for a second signature.
import { faArrowRight, faArrowsRotate, faCircleCheck, faCircleExclamation, faRotateRight } from '@fortawesome/free-solid-svg-icons';
import { Button, Card, Header, Icon, Screen } from '../ui.jsx';
import { NoAnswer, Problem, Progress, TxLink, showProgress } from './tx.jsx';

const NOTHING_MOVED = {
  FAILED: 'Testnet included the move but it had no effect, so nothing moved. Usually the account changed (more spending, a new offer) after the review.',
  EXPIRED: 'The move was never included and its time limit has passed, so it can never land. Nothing moved.',
  NOT_ACCEPTED: 'Testnet turned the move away when it was sent. Nothing happened.',
};

/**
 * stage: 'check' | 'sign' | 'send' while running, else null. result: signAndSend()'s
 * result, or a follow-up's, or null. seconds: how long the network has been asked.
 */
export function Sign({ address, accountKind, stage, result, info, seconds, fee, checking, canGoBack, onBack, onRetry, onCheckAgain, onNext }) {
  const signer = accountKind === 'test' ? 'the test account' : 'your wallet';
  const status = result?.status;
  const title = status === 'SUCCESS' ? 'Everything is in the safe' : stage || status === 'UNKNOWN' ? 'Moving everything' : 'Sign the move';

  return (
    <Screen label="Sign the move">
      <Header onBack={canGoBack ? onBack : null} backLabel="Back: the review" accountKind={accountKind} address={address} />

      <div className="s-intro flex flex-col gap-1">
        <small className="font-mono text-[12px] font-medium uppercase tracking-[.12em] text-muted">Step 5 of 7</small>
        <h2 className="text-h2 font-semibold">{title}</h2>
      </div>

      <div className="s-body">
        {showProgress(stage, status) && (
          <Progress stage={stage} status={status} seconds={seconds} info={info} accountKind={accountKind} checked="Checked what the signature allows" />
        )}

        {status === 'SUCCESS' && (
          <Card className="gap-2 border-accent bg-accent-soft">
            <strong className="flex items-center gap-2 font-semibold text-accent-ink"><Icon icon={faCircleCheck} />Moved, with one signature</strong>
            <p className="text-sm">Your safe now holds everything the review listed.{fee ? <> The fee charged was <span className="num">{fee}</span> XLM.</> : null} Your keys have been wiped from this page; your paper is now the only copy.</p>
            <TxLink hash={result.hash} />
          </Card>
        )}

        {status === 'UNKNOWN' && <NoAnswer hash={result.hash} />}

        {NOTHING_MOVED[status] && (
          <Problem icon={faCircleExclamation} title="Nothing moved">
            <p className="text-sm">{NOTHING_MOVED[status]} You can sign again once the review is worked out afresh.</p>
            {result.hash && status !== 'NOT_ACCEPTED' && <TxLink hash={result.hash} />}
          </Problem>
        )}

        {status === 'REFUSED' && (
          <Problem icon={faCircleExclamation} title="Stopped before signing">
            <p className="text-sm">What testnet would do no longer matches the review, so {signer} wasn't asked. Usually the account changed. Nothing was signed or sent.</p>
            <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm break-words">
              {result.problems.map((p) => <li key={p}>{p}</li>)}
            </ul>
          </Problem>
        )}

        {status === 'DECLINED' && (
          <Problem icon={faCircleExclamation} title="Not signed">
            <p className="text-sm">{result.message ? result.message.charAt(0).toUpperCase() + result.message.slice(1) : `${signer} did not sign. Nothing was sent.`}</p>
          </Problem>
        )}

        {(status === 'NOT_BUILT' || status === 'RESTORE') && (
          <Problem icon={faCircleExclamation} title="Couldn't prepare the move">
            <p className="text-sm">{status === 'RESTORE' ? 'Testnet has to restore archived contract data first. Try again in a few minutes.' : 'Testnet did not answer, or could not work out the move. Check your connection and try again.'} Nothing was signed or sent.</p>
          </Problem>
        )}
      </div>

      <span className="flex-1" />
      <div className="s-act flex flex-col gap-2.5">
        {status === 'SUCCESS' && <Button primary icon={faArrowRight} onClick={onNext}>Next: close the old account</Button>}
        {status === 'UNKNOWN' && <Button icon={faArrowsRotate} busy={checking} busyText="Asking testnet…" onClick={onCheckAgain}>Check again</Button>}
        {['FAILED', 'EXPIRED', 'NOT_ACCEPTED', 'DECLINED', 'NOT_BUILT', 'RESTORE'].includes(status) && (
          <Button primary icon={faRotateRight} onClick={onRetry}>Review again, then sign</Button>
        )}
        {status === 'REFUSED' && <Button primary icon={faArrowsRotate} onClick={onBack}>Review it again</Button>}
      </div>
    </Screen>
  );
}
