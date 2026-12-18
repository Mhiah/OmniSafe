// Screen 4, Review the move: every number before the wallet is asked to
// sign, the recovery delay (which can be changed here), and a confirm dialog
// that says exactly what the wallet will be asked for.
import { useState } from 'react';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import {
  faArrowsRotate, faCircleExclamation, faCircleInfo, faClock, faPen, faSignature, faTriangleExclamation, faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { DELAY_CHOICES, delayText } from '../review.js';
import { delayWarning } from '../flow.js';
import { Button, Card, CardTitle, Header, Icon, Notice, Screen, short } from '../ui.jsx';

const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const DELAY_NOTE = {
  short: 'Under a day is short: if someone takes your main key, you have less than a day to notice and cancel a recovery.',
  demo: '60 seconds is for demos only. With it, the backup key can take over the safe a minute after asking.',
};

function Row({ label, note, amount }) {
  return (
    <li className="flex flex-col gap-0.5 border-b border-line px-4 py-3 last:border-b-0">
      <div className="flex items-baseline gap-3">
        <span className="min-w-0 flex-1">{label}</span>
        <span className="num whitespace-nowrap text-right">{amount}</span>
      </div>
      {note && <small className="block text-sm text-muted">{note}</small>}
    </li>
  );
}

function DelayCard({ delay, onDelay }) {
  const [open, setOpen] = useState(false);
  const warning = delayWarning(delay);
  return (
    <Card className="gap-3">
      <div className="flex items-center gap-3">
        <span className="grid size-10 flex-none place-items-center rounded-[10px] bg-accent-soft text-accent-ink"><Icon icon={faClock} /></span>
        <strong className="min-w-0 flex-1 font-semibold">Recovery delay</strong>
        <span className="num whitespace-nowrap font-semibold">{delayText(delay)}</span>
      </div>
      <small className="-mt-1 block text-sm text-muted">How long the backup key must wait, after asking, before it can take over. Your main key can cancel during that time.</small>
      {!open && (
        <Button fit icon={faPen} onClick={() => setOpen(true)} aria-label={`Change the recovery delay, now ${delayText(delay)}`} className="self-start">Change</Button>
      )}
      {open && (
        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
          <legend className="mb-1.5 text-sm font-semibold">Choose the recovery delay</legend>
          {DELAY_CHOICES.map((c) => (
            <label key={c.seconds} className={`flex min-h-11 items-center gap-3 rounded-btn border px-3 ${c.seconds === delay ? 'border-accent bg-accent-soft' : 'border-line'}`}>
              <input type="radio" name="delay" value={c.seconds} checked={c.seconds === delay} onChange={() => onDelay(c.seconds)} className="size-4 accent-accent" />
              <span className="flex-1">{c.label}</span>
              {c.recommended && <small className="text-sm text-accent-ink">Recommended</small>}
              {c.warning === 'demo' && <small className="text-sm text-warn">Demos only</small>}
              {c.warning === 'short' && <small className="text-sm text-warn">Short</small>}
            </label>
          ))}
          <Button fit onClick={() => setOpen(false)} className="mt-1 self-start">Done</Button>
        </fieldset>
      )}
      {warning && (
        <p className="flex gap-2 rounded-btn bg-warn-soft p-3 text-sm text-warn">
          <Icon icon={faTriangleExclamation} className="pt-0.5" /><span>{DELAY_NOTE[warning]}</span>
        </p>
      )}
    </Card>
  );
}

/** view: reviewView() or null while it is worked out. error: a sentence or null. */
export function Review({ address, accountKind, view, loading, error, delay, onDelay, onBack, onRefresh, onConfirm }) {
  const signer = accountKind === 'test' ? 'the test account' : 'your wallet';
  return (
    <Screen label="Review the move">
      <Header onBack={onBack} backLabel="Back: your keys" accountKind={accountKind} address={address} />

      <div className="s-intro flex flex-col gap-1">
        <small className="font-mono text-[12px] font-medium uppercase tracking-[.12em] text-muted">Step 4 of 7</small>
        <h2 className="text-h2 font-semibold">Review the move</h2>
        <p className="pt-1 text-muted">Every number, before {signer} is asked to sign.</p>
      </div>

      <div className="s-body">
        {error && <Notice icon={faCircleExclamation} title="Couldn't work out the move">{error}</Notice>}

        {loading && (
          <Card aria-busy="true">
            <p role="status" className="text-muted"><Icon icon={faArrowsRotate} spin className="mr-2" />{view ? 'Working out the move again…' : 'Reading your account and working out the fee on testnet…'}</p>
          </Card>
        )}

        {view && (
          <>
            {view.changed && view.move && (
              <div role="status" className="flex gap-3 rounded-card border border-line bg-card p-4">
                <span className="pt-0.5 text-accent-ink"><Icon icon={faCircleInfo} /></span>
                <p className="text-sm">Your account changed since it was last read. These are the amounts as they are now.</p>
              </div>
            )}

            <Card className="gap-1.5">
              <CardTitle>Your new safe</CardTitle>
              <p className="num break-all text-[15px] leading-relaxed">{view.safe}</p>
              <small className="block text-sm text-muted">A contract account that answers only to your two keys. Your wallet will show this address.</small>
            </Card>

            {view.move && (
              <Card flush aria-busy={loading || undefined} className={`transition-opacity duration-150 ${loading ? 'opacity-50' : ''}`}>
                <h3 className="px-4 pt-3.5 pb-1 font-mono text-[12px] font-medium uppercase tracking-[.12em] text-muted">Moves into the safe</h3>
                <ul className="m-0 list-none p-0">
                  {view.rows.map((r) => <Row key={r.code} label={<strong className="font-semibold">{r.code}</strong>} amount={r.amount} />)}
                  <Row label="Network fee, at most" note="Whatever isn't used is refunded." amount={`${view.feeMax} XLM`} />
                  <Row label="Stays for the close" note="The reserve, and a little for closing. Step 6 sends it to an address you choose." amount={`${view.staysForClose} XLM`} />
                </ul>
              </Card>
            )}

            {view.move && <DelayCard delay={delay} onDelay={onDelay} />}

            {view.blockers.length > 0 && (
              <div role="alert" className="flex flex-col gap-2 rounded-card bg-warn-soft p-4 text-warn">
                <strong className="font-semibold"><Icon icon={faTriangleExclamation} className="mr-2" />{view.blockers.length === 1 ? '1 thing to fix first' : `${view.blockers.length} things to fix first`}</strong>
                <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm">
                  {view.blockers.map((b) => <li key={b}>{sentence(b)}.</li>)}
                </ul>
                <p className="text-sm">Nothing has been signed or moved.</p>
              </div>
            )}

            {view.warnings.length > 0 && (
              <Card>
                <CardTitle>Worth knowing</CardTitle>
                <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm text-muted">
                  {view.warnings.map((w) => <li key={w}>{w}</li>)}
                </ul>
              </Card>
            )}

            <p className="text-sm text-muted">A safe can't be turned back into a normal account. Testnet only. Not audited.</p>
          </>
        )}
      </div>

      <span className="flex-1" />
      <div className="s-act flex flex-col gap-2.5">
        {(error || (view && !view.canSign)) && <Button icon={faArrowsRotate} busy={loading} busyText="Checking…" onClick={onRefresh}>Check again</Button>}
        {view?.canSign && !loading && (
          <AlertDialog.Root>
            <AlertDialog.Trigger asChild>
              <Button primary icon={faSignature}>Sign the move</Button>
            </AlertDialog.Trigger>
            <AlertDialog.Portal>
              <AlertDialog.Overlay className="fixed inset-0 bg-ink/40" />
              <AlertDialog.Content className="fixed inset-x-0 bottom-0 mx-auto flex max-h-[90dvh] w-full max-w-[560px] flex-col gap-4 overflow-y-auto rounded-t-card bg-card p-5 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-lg md:inset-y-0 md:my-auto md:h-fit md:rounded-card">
                <AlertDialog.Title className="text-[20px] font-semibold leading-tight">Ask {signer} to sign the move?</AlertDialog.Title>
                <AlertDialog.Description asChild>
                  <div className="flex flex-col gap-2 text-[15px]">
                    <p>{sentence(signer)} will show one transaction. Signing it creates your safe and moves into it:</p>
                    <ul className="m-0 flex list-disc flex-col gap-0.5 pl-5">
                      {view.rows.map((r) => <li key={r.code}><span className="num">{r.amount}</span> {r.code}</li>)}
                    </ul>
                    <p>The safe is <span className="num">{short(view.safe, 6, 6)}</span>, with a recovery delay of {delayText(delay)}. It can't be undone into a normal account.</p>
                    <p className="text-sm text-muted">Before anything is sent, this page checks that the signature allows exactly this move and nothing else.</p>
                  </div>
                </AlertDialog.Description>
                <div className="flex flex-col gap-2.5">
                  <AlertDialog.Action asChild>
                    <Button primary icon={faSignature} onClick={onConfirm}>{accountKind === 'test' ? 'Sign with the test account' : 'Ask my wallet to sign'}</Button>
                  </AlertDialog.Action>
                  <AlertDialog.Cancel asChild>
                    <Button icon={faXmark}>Not yet</Button>
                  </AlertDialog.Cancel>
                </div>
              </AlertDialog.Content>
            </AlertDialog.Portal>
          </AlertDialog.Root>
        )}
      </div>
    </Screen>
  );
}
