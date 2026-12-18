// Pieces shared by the screens that send a transaction (5, the move, and 6,
// the close): the checkpoints while it runs, its link, and "No answer yet".
import { faArrowUpRightFromSquare, faCircle, faCircleCheck, faCircleNotch, faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
import { txUrl } from '../../../scripts/lib/omnisafe.mjs';
import { Card, Icon, short } from '../ui.jsx';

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

/** Whether to show the checkpoints: while running, and after a send that landed or has no answer yet. */
export const showProgress = (stage, status) => Boolean(stage) || status === 'SUCCESS' || status === 'UNKNOWN';

/**
 * Freighter can show a newly funded account as empty and warn that it can't
 * pay the fee (Mia's run, 2026-12-18). Only that one warning is explained:
 * any other is a reason to stop.
 */
function FeeWarningNote() {
  return (
    <div role="note" className="mt-1 flex flex-col gap-1 border-t border-line pt-3 text-sm">
      <strong className="font-semibold">If it says "Insufficient funds for fee"</strong>
      <p className="text-muted">Freighter can show a newly funded account as empty. Check that it is on Testnet and on the right account, then close that warning to see the transaction. If the account really can't pay, testnet refuses it and nothing happens.</p>
      <p className="text-muted">If it warns about anything else, say no.</p>
    </div>
  );
}

/** The four checkpoints. `checked` names the first one (what was checked before signing). */
export function Progress({ stage, status, seconds, info, accountKind, checked }) {
  const at = stage ? (stage === 'send' && seconds > 2 ? 'wait' : stage) : status === 'SUCCESS' ? 'end' : status === 'UNKNOWN' ? 'wait' : null;
  const state = (name) => {
    if (at === 'end') return 'done';
    const i = STAGES.indexOf(name);
    const j = STAGES.indexOf(at);
    if (j < 0) return 'later';
    return i < j ? 'done' : i === j ? 'now' : 'later';
  };
  return (
    <Card>
      <ol className="m-0 flex list-none flex-col p-0" aria-label="Progress">
        <Checkpoint state={state('check')}>{checked}</Checkpoint>
        <Checkpoint state={state('sign')}>{accountKind === 'test' ? 'Signed with the test account' : 'Signed in your wallet'}</Checkpoint>
        <Checkpoint state={state('send')} aside={info?.bytes ? `${(info.bytes / 1024).toFixed(1)} KB` : null}>Sent to testnet</Checkpoint>
        <Checkpoint state={state('wait')} aside={at === 'wait' && seconds ? `${seconds} s` : null}>Waiting for the result</Checkpoint>
      </ol>
      {stage === 'sign' && <p role="status" className="text-sm text-muted">{accountKind === 'test' ? 'Signing…' : 'Check your wallet: it is showing the transaction to sign. You have about 2 minutes.'}</p>}
      {stage === 'sign' && accountKind !== 'test' && <FeeWarningNote />}
    </Card>
  );
}

export function TxLink({ hash }) {
  return (
    <a href={txUrl(hash)} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 flex-wrap items-center gap-x-2 self-start font-semibold text-accent-ink underline underline-offset-4">
      <span className="num whitespace-nowrap">{short(hash, 6, 4)}</span>
      <span className="whitespace-nowrap">on Stellar Expert <Icon icon={faArrowUpRightFromSquare} className="text-sm" /></span>
    </a>
  );
}

export function NoAnswer({ hash }) {
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-card border border-warn bg-warn-soft p-4 text-warn">
      <strong className="font-semibold"><Icon icon={faTriangleExclamation} className="mr-2" />No answer yet</strong>
      <p className="text-sm">Testnet hasn't said yes or no. Don't sign again: this page keeps asking about the same transaction.</p>
      <TxLink hash={hash} />
    </div>
  );
}

/** A warning box with a title and a sentence or list. */
export function Problem({ icon, title, children }) {
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-card bg-warn-soft p-4 text-warn">
      <strong className="font-semibold"><Icon icon={icon} className="mr-2" />{title}</strong>
      {children}
    </div>
  );
}
