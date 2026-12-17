// Screen 8, Use the safe: what it holds, the account that pays its fees, and
// sending from it. A send is approved by the main key, loaded from its 24
// words for that one send and wiped after; the fee account only signs to pay.
// Key changes and recovery are added next.
import { useId, useRef, useState } from 'react';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import {
  faArrowRight, faArrowsRotate, faCircleCheck, faCircleExclamation, faFlask, faPaperPlane, faRotateRight, faWallet, faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { amountText } from '../holdings.js';
import { spendCheck } from '../safe.js';
import { KeyError, seedFrom } from '../keys.js';
import { Button, Card, Header, Icon, Notice, Screen, short } from '../ui.jsx';
import { NoAnswer, Problem, Progress, TxLink, showProgress } from './tx.jsx';

const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const FIELD = 'min-h-[52px] w-full rounded-btn border bg-card px-3.5 text-[15px]';

const NOT_SENT = {
  FAILED: 'Testnet included the send but it had no effect, so nothing left the safe.',
  EXPIRED: 'The send was never included and its time limit has passed, so it can never land. Nothing left the safe.',
  NOT_ACCEPTED: 'Testnet turned the send away when it was sent. Nothing happened.',
};

/** The words typed are checked here only for shape; the key is made from them when the send is prepared. */
function wordsProblem(text) {
  try {
    seedFrom(text).fill(0);
    return null;
  } catch (e) {
    return e instanceof KeyError ? e.message : 'these words could not be read';
  }
}

function FeeAccount({ fee, feeKind, suggestion, busy, problem, onUseWallet, onUseTest }) {
  if (fee) {
    return (
      <Card className="gap-1">
        <small className="text-sm text-muted">Fees are paid by</small>
        <span><span className="num">{short(fee, 4, 4)}</span> {feeKind === 'test' ? 'a test account, funded by Friendbot' : 'in your wallet'}</span>
      </Card>
    );
  }
  return (
    <Card className="gap-2.5">
      <strong className="font-semibold">Who pays the fees?</strong>
      <p className="text-sm text-muted">
        A safe can't pay its own network fees, so another account pays them, and only that: your main key approves every send.
        {feeKind === 'wallet' && suggestion ? <> Switch your wallet to an account on testnet (<span className="num">{short(suggestion, 4, 4)}</span>, where the last XLM went, if it's yours).</> : null}
        {feeKind === 'wallet' && !suggestion ? ' Switch your wallet to another account on testnet.' : null}
      </p>
      {problem && <p role="alert" className="text-sm text-warn">{sentence(problem)}.</p>}
      {feeKind === 'test'
        ? <Button icon={faFlask} busy={busy} busyText="Asking Friendbot…" onClick={onUseTest}>Make a test fee account</Button>
        : <Button icon={faWallet} busy={busy} busyText="Asking your wallet…" onClick={onUseWallet}>Use my wallet's account</Button>}
    </Card>
  );
}

/**
 * safe: its C... address. balances: safeView() rows, or null while read.
 * fee: the fee account's address, or null; feeKind: 'test' or 'wallet'.
 * tx: the page's hold on one send. onSend({ contract, amount, to, words })
 * starts a send; the words go no further than preparing it.
 */
export function Safe({ safe, accountKind, balances, loading, error, fee, feeKind, feeBusy, feeProblem, suggestion, tx, sent, onUseWallet, onUseTest, onRefresh, onSend, onSendMore, onCheckAgain }) {
  const [mode, setMode] = useState('home');
  const [contract, setContract] = useState('');
  const [amount, setAmount] = useState('');
  const [to, setTo] = useState('');
  const [problem, setProblem] = useState(null);
  const [wordsWrong, setWordsWrong] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(null); // { asset, amount, to }: what the dialog shows
  const words = useRef(null); // the 24 words stay in the field, never in React state
  const ids = { what: useId(), amount: useId(), to: useId(), words: useId() };
  const status = tx.result?.status;
  const running = Boolean(tx.stage);
  const inFlight = running || Boolean(status);
  const asset = balances?.find((b) => b.contract === (contract || balances[0]?.contract));
  const signer = feeKind === 'test' ? 'the test fee account' : 'your wallet';

  function review() {
    const c = spendCheck({ contract: asset?.contract, amountText: amount, to, safe, balances: balances ?? [] });
    setProblem(c.problem);
    const w = wordsProblem(words.current?.value ?? '');
    setWordsWrong(w);
    if (c.problem || w) return;
    setPending({ asset, amount: c.amount, to: to.trim() });
    setConfirming(true);
  }

  function send() {
    const typed = words.current.value;
    words.current.value = ''; // gone from the page; the key lives only while the send is prepared
    onSend({ contract: pending.asset.contract, amount: pending.amount, to: pending.to, words: typed });
  }

  const back = () => { setMode('home'); setProblem(null); setWordsWrong(null); if (words.current) words.current.value = ''; };
  const sending = mode === 'send';

  return (
    <Screen label="Your safe">
      <Header onBack={sending && !inFlight ? back : null} backLabel="Back to your safe" accountKind={accountKind} address={safe} />

      <div className="flex flex-col gap-1">
        <h2 className="text-h2 font-semibold">{sending ? 'Send from your safe' : 'Your safe'}</h2>
        {!sending && <p className="text-muted">Everything from the old account is here, held by your ML-DSA-87 keys.</p>}
      </div>

      {error && <Notice icon={faCircleExclamation} title="Couldn't read your safe">{error}</Notice>}
      {loading && !balances && <Card><p role="status" className="text-muted">Reading your safe on testnet…</p></Card>}

      {!sending && balances && (
        <>
          <Card flush aria-busy={loading || undefined} className={loading ? 'opacity-50' : ''}>
            <ul className="m-0 list-none p-0" aria-label="What the safe holds">
              {balances.map((b) => (
                <li key={b.contract} className="flex items-baseline gap-3 border-b border-line px-4 py-3 last:border-b-0">
                  <span className="flex-1 font-semibold">{b.code}</span>
                  <span className="num whitespace-nowrap">{b.text}</span>
                </li>
              ))}
            </ul>
          </Card>
          <FeeAccount fee={fee} feeKind={feeKind} suggestion={suggestion} busy={feeBusy} problem={feeProblem} onUseWallet={onUseWallet} onUseTest={onUseTest} />
        </>
      )}

      {sending && showProgress(tx.stage, status) && (
        <Progress stage={tx.stage} status={status} seconds={tx.seconds} info={tx.info} accountKind={feeKind} checked="Main key checked against the safe" />
      )}

      {sending && status === 'SUCCESS' && (
        <Card className="gap-2 border-accent bg-accent-soft">
          <strong className="flex items-center gap-2 font-semibold text-accent-ink"><Icon icon={faCircleCheck} />Sent</strong>
          {sent && <p className="text-sm"><span className="num">{amountText(sent.amount, sent.asset.decimals)}</span> {sent.asset.code} went to <span className="num">{short(sent.to, 6, 6)}</span>, approved by your main key. The key has been wiped from this page.</p>}
          <TxLink hash={tx.result.hash} />
        </Card>
      )}
      {sending && status === 'UNKNOWN' && <NoAnswer hash={tx.result.hash} />}
      {sending && NOT_SENT[status] && (
        <Problem icon={faCircleExclamation} title="Not sent">
          <p className="text-sm">{NOT_SENT[status]}</p>
          {tx.result.hash && status !== 'NOT_ACCEPTED' && <TxLink hash={tx.result.hash} />}
        </Problem>
      )}
      {sending && status === 'REFUSED' && (
        <Problem icon={faCircleExclamation} title="Stopped before signing">
          <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm break-words">
            {tx.result.problems.map((p) => <li key={p}>{sentence(p)}.</li>)}
          </ul>
        </Problem>
      )}
      {sending && status === 'DECLINED' && (
        <Problem icon={faCircleExclamation} title="Not signed">
          <p className="text-sm">{tx.result.message ? sentence(tx.result.message) : `${sentence(signer)} did not sign. Nothing was sent.`}</p>
        </Problem>
      )}
      {sending && (status === 'NOT_BUILT' || status === 'RESTORE') && (
        <Problem icon={faCircleExclamation} title="Couldn't prepare the send">
          <p className="text-sm">Testnet turned it down in a dry run, or did not answer. Nothing was signed or sent. A G… address must already be on testnet, and for a token other than XLM it must hold a trustline for it.</p>
        </Problem>
      )}

      {sending && !inFlight && balances && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <label htmlFor={ids.what} className="font-semibold">What to send</label>
            <select id={ids.what} value={asset?.contract ?? ''} onChange={(e) => { setContract(e.target.value); setProblem(null); }} className={`${FIELD} border-line`}>
              {balances.map((b) => <option key={b.contract} value={b.contract}>{b.code}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor={ids.amount} className="font-semibold">Amount</label>
            <div className="flex gap-2">
              <input id={ids.amount} value={amount} onChange={(e) => { setAmount(e.target.value); setProblem(null); }} inputMode="decimal" autoComplete="off" placeholder="0" className={`num min-w-0 flex-1 ${FIELD} border-line`} />
              <Button fit onClick={() => { setAmount(amountText(asset.balance, asset.decimals).replaceAll(',', '')); setProblem(null); }}>All</Button>
            </div>
            <small className="text-sm text-muted">The safe holds <span className="num">{asset?.text}</span> {asset?.code}.</small>
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor={ids.to} className="font-semibold">To</label>
            <input id={ids.to} value={to} onChange={(e) => { setTo(e.target.value); setProblem(null); }} placeholder="G… or C…" autoComplete="off" autoCapitalize="characters" spellCheck={false}
              aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${ids.to}-problem` : undefined} className={`num ${FIELD} ${problem ? 'border-warn' : 'border-line'}`} />
            {problem && <p id={`${ids.to}-problem`} role="alert" className="text-sm text-warn">{sentence(problem)}.</p>}
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor={ids.words} className="font-semibold">Your main key's 24 words</label>
            <textarea id={ids.words} ref={words} rows={3} onChange={() => setWordsWrong(null)} autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} data-1p-ignore data-lpignore="true"
              aria-invalid={wordsWrong ? true : undefined} aria-describedby={`${ids.words}-note`} className={`num w-full rounded-btn border bg-card px-3.5 py-3 text-[15px] ${wordsWrong ? 'border-warn' : 'border-line'}`} />
            <small id={`${ids.words}-note`} className={`text-sm ${wordsWrong ? 'text-warn' : 'text-muted'}`} role={wordsWrong ? 'alert' : undefined}>
              {wordsWrong ? `${sentence(wordsWrong)}.` : 'They approve this one send, then are cleared from the page. Nothing is stored.'}
            </small>
          </div>
        </div>
      )}

      <span className="flex-1" />
      <div className="flex flex-col gap-2.5">
        {!sending && balances && <Button primary icon={faPaperPlane} disabled={!fee || loading} onClick={() => setMode('send')}>Send</Button>}
        {!sending && (error || balances) && <Button icon={faArrowsRotate} busy={loading} busyText="Reading…" onClick={onRefresh}>Read the safe again</Button>}
        {sending && status === 'SUCCESS' && <Button primary icon={faArrowRight} onClick={() => { onSendMore(); setMode('home'); setAmount(''); setTo(''); }}>Back to your safe</Button>}
        {sending && status === 'UNKNOWN' && <Button icon={faArrowsRotate} busy={tx.checking} busyText="Asking testnet…" onClick={onCheckAgain}>Check again</Button>}
        {sending && ['FAILED', 'EXPIRED', 'NOT_ACCEPTED', 'DECLINED', 'NOT_BUILT', 'RESTORE', 'REFUSED'].includes(status) && (
          <Button primary icon={faRotateRight} onClick={onSendMore}>Try again</Button>
        )}
        {sending && !inFlight && balances && (
          <AlertDialog.Root open={confirming} onOpenChange={setConfirming}>
            <Button primary icon={faPaperPlane} disabled={!amount || !to} onClick={review}>Review the send</Button>
            <AlertDialog.Portal>
              <AlertDialog.Overlay className="fixed inset-0 bg-ink/40" />
              <AlertDialog.Content className="fixed inset-x-0 bottom-0 mx-auto flex max-h-[90dvh] w-full max-w-[560px] flex-col gap-4 overflow-y-auto rounded-t-card bg-card p-5 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-lg md:inset-y-0 md:my-auto md:h-fit md:rounded-card">
                <AlertDialog.Title className="text-[20px] font-semibold leading-tight">Send {pending ? `${amountText(pending.amount, pending.asset.decimals)} ${pending.asset.code}` : ''}?</AlertDialog.Title>
                <AlertDialog.Description asChild>
                  <div className="flex flex-col gap-2 text-[15px]">
                    <p>Your main key approves sending it from the safe to <span className="num break-all">{pending?.to}</span>. {sentence(signer)} then signs to pay the network fee, and only that.</p>
                    <p className="text-sm text-muted">Check the address: what's sent to the wrong one can't be called back.</p>
                  </div>
                </AlertDialog.Description>
                <div className="flex flex-col gap-2.5">
                  <AlertDialog.Action asChild>
                    <Button primary icon={faPaperPlane} onClick={send}>{feeKind === 'test' ? 'Send it' : 'Send it, my wallet pays the fee'}</Button>
                  </AlertDialog.Action>
                  <AlertDialog.Cancel asChild>
                    <Button icon={faXmark}>Not yet</Button>
                  </AlertDialog.Cancel>
                </div>
              </AlertDialog.Content>
            </AlertDialog.Portal>
          </AlertDialog.Root>
        )}
        {!sending && <small className="text-center text-sm text-muted">Testnet only. Not audited.</small>}
      </div>
    </Screen>
  );
}
