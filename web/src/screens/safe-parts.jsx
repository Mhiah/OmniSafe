// Parts shared by screen 8's actions (a send, replacing the main key): the
// field the 24 words are typed into, the confirm dialog, and what the page
// says about the one transaction each action sends.
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { faCircleExclamation, faXmark } from '@fortawesome/free-solid-svg-icons';
import { KeyError, seedFrom } from '../keys.js';
import { Button } from '../ui.jsx';
import { NoAnswer, Problem, Progress, TxLink, showProgress } from './tx.jsx';

export const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** A key's fingerprint as screen 3 shows it: its first 12 hex digits, in fours. */
export const groups = (hex) => hex.slice(0, 12).match(/.{4}/g).join(' ');

/** The words typed are checked here only for shape; the key is made from them when the action is prepared. */
export function wordsProblem(text) {
  try {
    seedFrom(text).fill(0);
    return null;
  } catch (e) {
    return e instanceof KeyError ? e.message : 'these words could not be read';
  }
}

/**
 * A field for 24 words. Uncontrolled: the words stay in the field (`inputRef`),
 * never in React state, and the caller empties it as the action starts.
 */
export function WordsField({ id, inputRef, label, note, problem, onChange }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-semibold">{label}</label>
      <textarea id={id} ref={inputRef} rows={3} onChange={onChange} autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} data-1p-ignore data-lpignore="true"
        aria-invalid={problem ? true : undefined} aria-describedby={`${id}-note`} className={`num w-full rounded-btn border bg-card px-3.5 py-3 text-[15px] ${problem ? 'border-warn' : 'border-line'}`} />
      <small id={`${id}-note`} className={`text-sm ${problem ? 'text-warn' : 'text-muted'}`} role={problem ? 'alert' : undefined}>
        {problem ? `${sentence(problem)}.` : note}
      </small>
    </div>
  );
}

/** The confirm dialog, with its trigger. `children` is what it says. */
export function Confirm({ open, onOpenChange, trigger, title, children, action, actionIcon, onAction }) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger}
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 bg-ink/40" />
        <AlertDialog.Content className="fixed inset-x-0 bottom-0 mx-auto flex max-h-[90dvh] w-full max-w-[560px] flex-col gap-4 overflow-y-auto rounded-t-card bg-card p-5 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-lg md:inset-y-0 md:my-auto md:h-fit md:rounded-card">
          <AlertDialog.Title className="text-[20px] font-semibold leading-tight">{title}</AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="flex flex-col gap-2 text-[15px]">{children}</div>
          </AlertDialog.Description>
          <div className="flex flex-col gap-2.5">
            <AlertDialog.Action asChild>
              <Button primary icon={actionIcon} onClick={onAction}>{action}</Button>
            </AlertDialog.Action>
            <AlertDialog.Cancel asChild>
              <Button icon={faXmark}>Not yet</Button>
            </AlertDialog.Cancel>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

export const RETRY = ['FAILED', 'EXPIRED', 'NOT_ACCEPTED', 'DECLINED', 'NOT_BUILT', 'RESTORE', 'REFUSED'];

/**
 * Where one action's transaction stands, and how it ended. `what` names it
 * ("send", "change"); `notSent` says, per status, that nothing happened;
 * `success` is drawn on SUCCESS; `notBuilt` explains a dry run turned down.
 */
export function Outcome({ tx, feeKind, checked, what, notSent, success, notBuilt }) {
  const status = tx.result?.status;
  const signer = feeKind === 'test' ? 'the test fee account' : 'your wallet';
  return (
    <>
      {showProgress(tx.stage, status) && <Progress stage={tx.stage} status={status} seconds={tx.seconds} info={tx.info} accountKind={feeKind} checked={checked} />}
      {status === 'SUCCESS' && success}
      {status === 'UNKNOWN' && <NoAnswer hash={tx.result.hash} />}
      {notSent[status] && (
        <Problem icon={faCircleExclamation} title={`Not ${what === 'send' ? 'sent' : 'made'}`}>
          <p className="text-sm">{notSent[status]}</p>
          {tx.result.hash && status !== 'NOT_ACCEPTED' && <TxLink hash={tx.result.hash} />}
        </Problem>
      )}
      {status === 'REFUSED' && (
        <Problem icon={faCircleExclamation} title="Stopped before signing">
          <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm break-words">
            {tx.result.problems.map((p) => <li key={p}>{sentence(p)}.</li>)}
          </ul>
        </Problem>
      )}
      {status === 'DECLINED' && (
        <Problem icon={faCircleExclamation} title="Not signed">
          <p className="text-sm">{tx.result.message ? sentence(tx.result.message) : `${sentence(signer)} did not sign. Nothing was sent.`}</p>
        </Problem>
      )}
      {(status === 'NOT_BUILT' || status === 'RESTORE') && (
        <Problem icon={faCircleExclamation} title={`Couldn't prepare the ${what}`}>
          <p className="text-sm">{notBuilt}</p>
        </Problem>
      )}
    </>
  );
}
