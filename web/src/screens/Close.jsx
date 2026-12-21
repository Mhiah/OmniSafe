// Screen 6, Close the old account: its empty trustlines removed and its last
// XLM sent to an address the user chooses, in one transaction. The address
// is checked (on testnet, not the old account, not a contract) before a
// confirm dialog; then the same checkpoints and outcomes as the move.
import { useId, useState } from 'react';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import {
  faArrowRight, faArrowsRotate, faCircleCheck, faCircleExclamation, faCircleInfo, faDoorClosed, faHandHoldingHeart,
  faRotateRight, faTriangleExclamation, faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { amountText } from '../holdings.js';
import { Button, Card, Header, Icon, Notice, Screen, short } from '../ui.jsx';
import { NoAnswer, Problem, Progress, TxLink, showProgress } from './tx.jsx';

const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const NOT_CLOSED = {
  FAILED: 'Testnet included the close but it had no effect, so the old account is still open. Usually something arrived at the account after it was read.',
  EXPIRED: 'The close was never included and its time limit has passed, so it can never land. The old account is still open.',
  NOT_ACCEPTED: 'Testnet turned the close away when it was sent. Nothing happened.',
};

function Row({ label, note, value }) {
  return (
    <li className="flex flex-col gap-0.5 border-b border-line px-4 py-3 last:border-b-0">
      <div className="flex items-baseline gap-3">
        <span className="min-w-0 flex-1">{label}</span>
        <span className="num whitespace-nowrap text-right">{value}</span>
      </div>
      {note && <small className="block text-sm text-muted">{note}</small>}
    </li>
  );
}

/**
 * view: closeView() of the old account, or null while it is read. tx: the
 * page's hold on the close (stage, result, info, seconds, checking). sent:
 * the XLM the close sent, once it landed. onCheck(destination) resolves to a
 * problem or null; onConfirm(destination) starts the close. onBack: only for
 * an account that moved before this page was loaded.
 */
export function Close({ address, accountKind, view, loading, error, funder, tx, sent, onBack = null, onCheck, onConfirm, onRefresh, onRetry, onCheckAgain, onNext }) {
  const [destination, setDestination] = useState('');
  const [problem, setProblem] = useState(null);
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const fieldId = useId();
  const signer = accountKind === 'test' ? 'the test account' : 'your wallet';
  const status = tx.result?.status;
  const running = Boolean(tx.stage);
  const started = running || status === 'SUCCESS' || status === 'UNKNOWN';
  const title = status === 'SUCCESS' ? 'The old account is closed' : started ? 'Closing the old account' : 'Close the old account';
  const dest = destination.trim();

  async function check() {
    setChecking(true);
    setProblem(null);
    const why = await onCheck(dest);
    setChecking(false);
    if (why) setProblem(why);
    else setConfirming(true);
  }

  return (
    <Screen label="Close the old account">
      <Header onBack={onBack} backLabel="Back to the start" accountKind={accountKind} address={address} />

      <div className="s-intro flex flex-col gap-1">
        <small className="font-mono text-[12px] font-medium uppercase tracking-[.12em] text-muted">Step 6 of 7</small>
        <h2 className="text-h2 font-semibold">{title}</h2>
        {!started && <p className="text-muted">Everything has moved into your safe. Closing removes the old account from the ledger: its empty trustlines go, and its last XLM goes to an address you choose.</p>}
      </div>

      <div className="s-body">
        {error && <Notice icon={faCircleExclamation} title="Couldn't read the old account">{error}</Notice>}
        {loading && !view && <Card><p role="status" className="text-muted">Reading the old account on testnet…</p></Card>}

        {showProgress(tx.stage, status) && (
          <Progress stage={tx.stage} status={status} seconds={tx.seconds} info={tx.info} accountKind={accountKind} checked="Read the old account again" />
        )}

        {status === 'SUCCESS' && (
          <Card className="gap-2 border-accent bg-accent-soft">
            <strong className="flex items-center gap-2 font-semibold text-accent-ink"><Icon icon={faCircleCheck} />Closed</strong>
            <p className="text-sm">The old account is gone from the ledger{sent ? <>, and its last <span className="num">{sent.amount}</span> XLM went to <span className="num">{short(sent.to, 6, 6)}</span></> : null}. Next, check that nothing was left behind.</p>
            <TxLink hash={tx.result.hash} />
          </Card>
        )}

        {status === 'UNKNOWN' && <NoAnswer hash={tx.result.hash} />}

        {NOT_CLOSED[status] && (
          <Problem icon={faCircleExclamation} title="Not closed">
            <p className="text-sm">{NOT_CLOSED[status]} You can try again once the account is read afresh.</p>
            {tx.result.hash && status !== 'NOT_ACCEPTED' && <TxLink hash={tx.result.hash} />}
          </Problem>
        )}

        {status === 'REFUSED' && (
          <Problem icon={faCircleExclamation} title="Stopped before signing">
            <p className="text-sm">The old account changed since it was read, so {signer} wasn't asked. Nothing was signed or sent.</p>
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

        {status === 'NOT_BUILT' && (
          <Problem icon={faCircleExclamation} title="Couldn't prepare the close">
            <p className="text-sm">Testnet did not answer. Check your connection and try again. Nothing was signed or sent.</p>
          </Problem>
        )}

        {view && !status && !running && (
          <>
            {view.blockers.length > 0 && (
              <Problem icon={faTriangleExclamation} title={view.blockers.length === 1 ? '1 thing to fix first' : `${view.blockers.length} things to fix first`}>
                <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm break-words">
                  {view.blockers.map((b) => <li key={b}>{sentence(b)}.</li>)}
                </ul>
                <p className="text-sm">Nothing has been signed or sent.</p>
              </Problem>
            )}

            {view.canClose && (
              <>
                <div className="flex flex-col gap-2">
                  <label htmlFor={fieldId} className="font-semibold">Send the last XLM to</label>
                  <input
                    id={fieldId}
                    value={destination}
                    onChange={(e) => { setDestination(e.target.value); setProblem(null); }}
                    placeholder="G… or M…"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    aria-invalid={problem ? true : undefined}
                    aria-describedby={problem ? `${fieldId}-problem` : undefined}
                    className={`num min-h-[52px] w-full rounded-btn border bg-card px-3.5 text-[15px] ${problem ? 'border-warn' : 'border-line'}`}
                  />
                  {problem && <p id={`${fieldId}-problem`} role="alert" className="text-sm text-warn">{sentence(problem)}.</p>}
                  {accountKind === 'test' && funder && (
                    <Button fit icon={faHandHoldingHeart} onClick={() => { setDestination(funder); setProblem(null); }} aria-label="Give it back to Friendbot, the account that funded this test account" className="self-start">Give it back to Friendbot</Button>
                  )}
                </div>

                <Card className="gap-1.5">
                  <strong className="flex items-center gap-2 font-semibold"><Icon icon={faCircleInfo} className="text-muted" />Sending to an exchange?</strong>
                  <small className="text-sm text-muted">It's safer to use an address from your own wallet. Closing an account is not a normal payment, so an exchange may not credit it, and OmniSafe doesn't add a memo.</small>
                </Card>

                <Card flush>
                  <ul className="m-0 list-none p-0">
                    <Row label="Sent to that address" value={`${amountText(view.amount)} XLM`} />
                    <Row label="Network fee" value={`${amountText(view.fee)} XLM`} />
                    <Row label="Trustlines removed" value={view.trustlines.length ? view.trustlines.join(', ') : 'None'} note={view.trustlines.length ? 'Empty since the move. Removed in the same transaction.' : null} />
                  </ul>
                </Card>
              </>
            )}
          </>
        )}
      </div>

      <span className="flex-1" />
      <div className="s-act flex flex-col gap-2.5">
        {status === 'SUCCESS' && <Button primary icon={faArrowRight} onClick={onNext}>Next: check nothing's left</Button>}
        {status === 'UNKNOWN' && <Button icon={faArrowsRotate} busy={tx.checking} busyText="Asking testnet…" onClick={onCheckAgain}>Check again</Button>}
        {['FAILED', 'EXPIRED', 'NOT_ACCEPTED', 'DECLINED', 'NOT_BUILT', 'REFUSED'].includes(status) && (
          <Button primary icon={faRotateRight} onClick={onRetry}>Read the account again</Button>
        )}
        {!status && !running && (error || (view && !view.canClose)) && <Button icon={faArrowsRotate} busy={loading} busyText="Reading…" onClick={onRefresh}>Check again</Button>}
        {!status && !running && view?.canClose && (
          <AlertDialog.Root open={confirming} onOpenChange={setConfirming}>
            <Button primary icon={faDoorClosed} busy={checking} busyText="Checking the address…" disabled={!dest || loading} onClick={check}>Close the account</Button>
            <AlertDialog.Portal>
              <AlertDialog.Overlay className="fixed inset-0 bg-ink/40" />
              <AlertDialog.Content className="fixed inset-x-0 bottom-0 mx-auto flex max-h-[90dvh] w-full max-w-[560px] flex-col gap-4 overflow-y-auto rounded-t-card bg-card p-5 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-lg md:inset-y-0 md:my-auto md:h-fit md:rounded-card">
                <AlertDialog.Title className="text-[20px] font-semibold leading-tight">Close the old account?</AlertDialog.Title>
                <AlertDialog.Description asChild>
                  <div className="flex flex-col gap-2 text-[15px]">
                    <p>{sentence(signer)} will show one transaction. Signing it sends <span className="num">{amountText(view.amount)}</span> XLM to <span className="num break-all">{dest}</span> and removes the old account <span className="num">{short(address, 6, 6)}</span> from the ledger.</p>
                    <p className="text-sm text-muted">Check the address: XLM sent to the wrong one can't be called back.</p>
                  </div>
                </AlertDialog.Description>
                <div className="flex flex-col gap-2.5">
                  <AlertDialog.Action asChild>
                    <Button primary icon={faDoorClosed} onClick={() => onConfirm(dest)}>{accountKind === 'test' ? 'Close it with the test account' : 'Ask my wallet to sign'}</Button>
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
