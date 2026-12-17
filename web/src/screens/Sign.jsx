// Screen 5, Sign the move: checkpoints while the move is checked, signed and
// sent, then one plain outcome. With no answer yet, the page keeps asking
// about the same transaction and never asks for a second signature.
import {
  faArrowRight, faArrowUpRightFromSquare, faArrowsRotate, faCircle, faCircleCheck, faCircleExclamation, faCircleNotch,
  faRotateRight, faTriangleExclamation,
} from '@fortawesome/free-solid-svg-icons';
import { txUrl } from '../../../scripts/lib/omnisafe.mjs';
import { Button, Card, Header, Icon, Screen, short } from '../ui.jsx';

const STAGES = ['check', 'sign', 'send', 'wait'];

function Checkpoint({ state, children, aside }) {
  const icon = state === 'done' ? faCircleCheck : state === 'now' ? faCircleNotch : faCircle;
  const tone = state === 'done' ? 'text-accent' : state === 'now' ? 'text-ink' : 'text-line';
  return (
    <li className="flex items-center gap-3 py-1.5" aria-current={state === 'now' ? 'step' : undefined}>
      <span className={`w-5 text-center ${tone}`}><Icon icon={icon} spin={state === 'now'} label={state === 'done' ? 'Done' : state === 'now' ? 'In progress' : 'Not yet'} /></span>
      <span className={`flex-1 ${state === 'later' ? 'text-muted' : ''}`}>{children}</span>
      {aside && <small className="num text-sm text-muted">{aside}</small>}
    </li>
  );
}

function TxLink({ hash }) {
  return (
    <a href={txUrl(hash)} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 flex-wrap items-center gap-x-2 self-start font-semibold text-accent-ink underline underline-offset-4">
      <span className="num whitespace-nowrap">{short(hash, 6, 4)}</span>
      <span className="whitespace-nowrap">on Stellar Expert <Icon icon={faArrowUpRightFromSquare} className="text-sm" /></span>
    </a>
  );
}

const NOTHING_MOVED = {
  FAILED: 'Testnet included the move but it had no effect, so nothing moved. Usually the account changed (more spending, a new offer) after the review.',
  EXPIRED: 'The move was never included and its time limit has passed, so it can never land. Nothing moved.',
  NOT_ACCEPTED: 'Testnet turned the move away when it was sent. Nothing happened.',
};

/**
 * stage: 'check' | 'sign' | 'send' while running, else null. result: sendMove()'s
 * result, or a follow-up's, or null. seconds: how long the network has been asked.
 */
export function Sign({ address, accountKind, stage, result, info, seconds, fee, checking, canGoBack, onBack, onRetry, onCheckAgain, onNext }) {
  const signer = accountKind === 'test' ? 'the test account' : 'your wallet';
  const status = result?.status;
  const running = Boolean(stage);
  const at = running ? (stage === 'send' && seconds > 2 ? 'wait' : stage) : status === 'SUCCESS' ? 'end' : status === 'UNKNOWN' ? 'wait' : null;
  const state = (name) => {
    if (at === 'end') return 'done';
    const i = STAGES.indexOf(name);
    const j = STAGES.indexOf(at);
    if (j < 0) return 'later';
    return i < j ? 'done' : i === j ? 'now' : 'later';
  };
  const title = status === 'SUCCESS' ? 'Everything is in the safe' : running || status === 'UNKNOWN' ? 'Moving everything' : 'Sign the move';

  return (
    <Screen label="Sign the move">
      <Header onBack={canGoBack ? onBack : null} backLabel="Back: the review" accountKind={accountKind} address={address} />

      <div className="flex flex-col gap-1">
        <small className="text-sm text-muted">Step 5 of 7</small>
        <h2 className="text-h2 font-semibold">{title}</h2>
      </div>

      {(running || status === 'SUCCESS' || status === 'UNKNOWN') && (
        <Card>
          <ol className="m-0 flex list-none flex-col p-0" aria-label="Progress">
            <Checkpoint state={state('check')}>Checked what the signature allows</Checkpoint>
            <Checkpoint state={state('sign')}>{accountKind === 'test' ? 'Signed with the test account' : 'Signed in your wallet'}</Checkpoint>
            <Checkpoint state={state('send')} aside={info?.bytes ? `${(info.bytes / 1024).toFixed(1)} KB` : null}>Sent to testnet</Checkpoint>
            <Checkpoint state={state('wait')} aside={at === 'wait' && seconds ? `${seconds} s` : null}>Waiting for the result</Checkpoint>
          </ol>
          {stage === 'sign' && <p role="status" className="text-sm text-muted">{accountKind === 'test' ? 'Signing…' : 'Check your wallet: it is showing the move to sign.'}</p>}
        </Card>
      )}

      {status === 'SUCCESS' && (
        <Card className="gap-2 border-accent bg-accent-soft">
          <strong className="flex items-center gap-2 font-semibold text-accent-ink"><Icon icon={faCircleCheck} />Moved, with one signature</strong>
          <p className="text-sm">Your safe now holds everything the review listed.{fee ? <> The fee charged was <span className="num">{fee}</span> XLM.</> : null} Your keys have been wiped from this page; your paper is now the only copy.</p>
          <TxLink hash={result.hash} />
        </Card>
      )}

      {status === 'UNKNOWN' && (
        <div role="alert" className="flex flex-col gap-2 rounded-card border border-warn bg-warn-soft p-4 text-warn">
          <strong className="font-semibold"><Icon icon={faTriangleExclamation} className="mr-2" />No answer yet</strong>
          <p className="text-sm">Testnet hasn't said yes or no. Don't sign again: this page keeps asking about the same transaction.</p>
          <TxLink hash={result.hash} />
        </div>
      )}

      {NOTHING_MOVED[status] && (
        <div role="alert" className="flex flex-col gap-2 rounded-card bg-warn-soft p-4 text-warn">
          <strong className="font-semibold"><Icon icon={faCircleExclamation} className="mr-2" />Nothing moved</strong>
          <p className="text-sm">{NOTHING_MOVED[status]} You can sign again once the review is worked out afresh.</p>
          {result.hash && status !== 'NOT_ACCEPTED' && <TxLink hash={result.hash} />}
        </div>
      )}

      {status === 'REFUSED' && (
        <div role="alert" className="flex flex-col gap-2 rounded-card bg-warn-soft p-4 text-warn">
          <strong className="font-semibold"><Icon icon={faCircleExclamation} className="mr-2" />Stopped before signing</strong>
          <p className="text-sm">What testnet would do no longer matches the review, so {signer} wasn't asked. Usually the account changed. Nothing was signed or sent.</p>
          <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm break-words">
            {result.problems.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </div>
      )}

      {status === 'DECLINED' && (
        <div role="alert" className="flex flex-col gap-2 rounded-card bg-warn-soft p-4 text-warn">
          <strong className="font-semibold"><Icon icon={faCircleExclamation} className="mr-2" />Not signed</strong>
          <p className="text-sm">{result.message ? result.message.charAt(0).toUpperCase() + result.message.slice(1) : `${signer} did not sign. Nothing was sent.`}</p>
        </div>
      )}

      {(status === 'NOT_BUILT' || status === 'RESTORE') && (
        <div role="alert" className="flex flex-col gap-2 rounded-card bg-warn-soft p-4 text-warn">
          <strong className="font-semibold"><Icon icon={faCircleExclamation} className="mr-2" />Couldn't prepare the move</strong>
          <p className="text-sm">{status === 'RESTORE' ? 'Testnet has to restore archived contract data first. Try again in a few minutes.' : 'Testnet did not answer, or could not work out the move. Check your connection and try again.'} Nothing was signed or sent.</p>
        </div>
      )}

      <span className="flex-1" />
      <div className="flex flex-col gap-2.5">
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
