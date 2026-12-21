// Screen 8, Use the safe: what it holds, the account that pays its fees, its
// keys, and sending from it. A send is approved by the main key, loaded from
// its 24 words for that one send and wiped after; the fee account only signs
// to pay. Each key change is its own screen (ReplaceMain.jsx, KeyChange.jsx).
import { useId, useRef, useState } from 'react';
import {
  faArrowRight, faArrowsRotate, faChevronRight, faCircleCheck, faCircleExclamation, faClock, faCopy, faFlask, faPaperPlane, faRotateRight, faTriangleExclamation, faWallet,
} from '@fortawesome/free-solid-svg-icons';
import { amountText } from '../holdings.js';
import { leftText, spendCheck } from '../safe.js';
import { Button, Card, CardTitle, Header, Icon, Notice, Screen, short } from '../ui.jsx';
import { AddToken } from './AddToken.jsx';
import { TxLink } from './tx.jsx';
import { Confirm, Outcome, RETRY, WordsField, groups, sentence, wordsProblem } from './safe-parts.jsx';

const FIELD = 'min-h-[52px] w-full rounded-btn border bg-card px-3.5';

const NOT_SENT = {
  FAILED: 'Testnet included the send but it had no effect, so nothing left the safe.',
  EXPIRED: 'The send was never included and its time limit has passed, so it can never land. Nothing left the safe.',
  NOT_ACCEPTED: 'Testnet turned the send away when it was sent. Nothing happened.',
};

function FeeAccount({ fee, feeKind, suggestion, busy, problem, onUseWallet, onUseTest }) {
  if (fee) {
    return (
      <Card className="gap-1">
        <small className="text-sm text-muted">Fees are paid by</small>
        <span><span className="num">{short(fee, 4, 4)}</span> {feeKind === 'test' ? 'a Friendbot test account' : 'in your wallet'}</span>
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
        {!feeKind ? ' Any funded testnet account works.' : null}
      </p>
      {problem && <p role="alert" className="text-sm text-warn">{sentence(problem)}.</p>}
      {feeKind !== 'test' && <Button icon={faWallet} busy={busy === 'wallet'} busyText="Asking your wallet…" disabled={Boolean(busy)} onClick={onUseWallet}>Use my wallet's account</Button>}
      {feeKind !== 'wallet' && <Button icon={faFlask} busy={busy === 'test'} busyText="Asking Friendbot…" disabled={Boolean(busy)} onClick={onUseTest}>Make a test fee account</Button>}
    </Card>
  );
}

/** The safe's own address, in full: with it (or the old account's) the page can open the safe again. */
function SafeAddress({ safe }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(safe).then(() => setCopied(true), () => setCopied(false));
  return (
    <Card className="gap-2">
      <CardTitle>Your safe's address</CardTitle>
      <span className="num break-all" aria-label="Safe address">{safe}</span>
      <p className="text-sm text-muted">Write it down beside your 24 words. It opens this safe again after a reload, or on another computer.</p>
      <Button fit icon={copied ? faCircleCheck : faCopy} className="self-start" onClick={copy}>{copied ? 'Copied' : 'Copy the address'}</Button>
    </Card>
  );
}

/** For a safe made earlier: what testnet couldn't say about it, and an old account that is still open. */
function OpenedNotes({ opened }) {
  return (
    <>
      {opened.oldOpen && (
        <Notice icon={faTriangleExclamation} title="The old account is still open">
          <span className="num">{short(opened.owner, 4, 4)}</span> still exists on testnet, so anything left in it is not in this safe. To close it, go back to the start and connect that account. A test account can't be: its key was only ever in the page, and is gone after a reload.
        </Notice>
      )}
      {(!opened.listed || opened.unread > 0) && (
        <p className="text-sm text-muted">
          {!opened.listed
            ? `Testnet couldn't say which tokens moved in, so only XLM is listed. Add the others by contract ID${opened.owner ? '' : ', or open this safe with the old account\'s address'}.`
            : `${opened.unread === 1 ? '1 token that moved in could' : `${opened.unread} tokens that moved in could`} not be read just now. Add it by contract ID, or open the safe again.`}
        </p>
      )}
    </>
  );
}

/**
 * The safe's two keys, by fingerprint, as testnet has them now, and what
 * can be done with them. A change that is waiting says so, and when.
 */
function SafeKeys({ keys, pending, disabled, onReplaceMain, onChangeBackup, onRecover }) {
  const wait = (p) => (p.ready ? 'ready to finish' : `${leftText(p.left)} left`);
  const actions = [
    ['Replace the main key', onReplaceMain, null],
    [pending?.backup ? `Backup change: ${wait(pending.backup)}` : 'Change the backup key', onChangeBackup, pending?.backup],
    [pending?.recovery ? `Recovery: ${wait(pending.recovery)}` : 'Lost the main key? Recover', onRecover, pending?.recovery],
  ];
  return (
    <Card flush>
      <ul className="m-0 list-none p-0" aria-label="The safe's keys">
        {[['main', 'Main key'], ['backup', 'Backup key']].map(([k, label]) => (
          <li key={k} className="flex items-baseline gap-3 border-b border-line px-4 py-2">
            <span className="flex-1 font-semibold">{label}</span>
            <span className="num whitespace-nowrap text-sm text-muted">{keys?.[k] ? groups(keys[k]) : '…'}</span>
          </li>
        ))}
        {actions.map(([label, onClick, waiting]) => (
          <li key={label} className="border-b border-line last:border-b-0">
            <button type="button" disabled={disabled} onClick={onClick}
              className={`flex min-h-11 w-full items-center gap-3 px-4 text-left disabled:opacity-50 ${waiting ? 'font-semibold text-warn' : ''}`}>
              {waiting && <Icon icon={faClock} />}
              <span className="flex-1">{label}</span>
              <Icon icon={faChevronRight} className="text-muted" />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * safe: its C... address. balances: safeView() rows, or null while read.
 * keys: the safe's key fingerprints as hex ({ main, backup }), or null.
 * fee: the fee account's address, or null; feeKind: 'test' or 'wallet'.
 * tx: the page's hold on one send. onSend({ contract, amount, to, words })
 * starts a send; the words go no further than preparing it. opened: null
 * after a move, or { owner, oldOpen, listed, unread } for a safe made
 * earlier (open.js); onBack then leaves it.
 */
export function Safe({ safe, accountKind, balances, keys, pending, loading, error, fee, feeKind, feeBusy, feeProblem, suggestion, tx, sent, opened = null, onBack, onAddToken, onUseWallet, onUseTest, onRefresh, onSend, onSendMore, onCheckAgain, onReplaceMain, onChangeBackup, onRecover }) {
  const [mode, setMode] = useState('home');
  const [contract, setContract] = useState('');
  const [amount, setAmount] = useState('');
  const [to, setTo] = useState('');
  const [problem, setProblem] = useState(null);
  const [wordsWrong, setWordsWrong] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [toSend, setToSend] = useState(null); // { asset, amount, to }: what the dialog shows
  const words = useRef(null); // the 24 words stay in the field, never in React state
  const ids = { what: useId(), amount: useId(), to: useId(), words: useId() };
  const status = tx.result?.status;
  const inFlight = Boolean(tx.stage) || Boolean(status);
  const asset = balances?.find((b) => b.contract === (contract || balances[0]?.contract));
  const signer = feeKind === 'test' ? 'the test fee account' : 'your wallet';

  function review() {
    const c = spendCheck({ contract: asset?.contract, amountText: amount, to, safe, balances: balances ?? [] });
    setProblem(c.problem);
    const w = wordsProblem(words.current?.value ?? '');
    setWordsWrong(w);
    if (c.problem || w) return;
    setToSend({ asset, amount: c.amount, to: to.trim() });
    setConfirming(true);
  }

  function send() {
    const typed = words.current.value;
    words.current.value = ''; // gone from the page; the key lives only while the send is prepared
    onSend({ contract: toSend.asset.contract, amount: toSend.amount, to: toSend.to, words: typed });
  }

  const back = () => { setMode('home'); setProblem(null); setWordsWrong(null); if (words.current) words.current.value = ''; };
  const sending = mode === 'send';

  return (
    <Screen label="Your safe">
      <Header onBack={sending ? (inFlight ? null : back) : opened ? onBack : null} backLabel={sending ? 'Back to your safe' : 'Back to the start'} accountKind={accountKind} address={safe} />

      <div className="s-intro flex flex-col gap-1">
        <h2 className="text-h2 font-bold">{sending ? 'Send from your safe' : 'Your safe'}</h2>
        {!sending && !pending?.recovery && <p className="text-muted">{opened ? 'Read from testnet just now. Only its ML-DSA-87 keys can spend what it holds.' : 'Everything from the old account is here, held by your ML-DSA-87 keys.'}</p>}
      </div>

      <div className="s-body">
        {error && <Notice icon={faCircleExclamation} title="Couldn't read your safe">{error}</Notice>}
        {loading && !balances && <Card><p role="status" className="text-muted">Reading your safe on testnet…</p></Card>}

        {!sending && balances && (
          <>
            {pending?.recovery && (
              <Notice icon={faTriangleExclamation} title="A recovery is waiting">
                Didn't start it? Stop it with your main key, below.
              </Notice>
            )}
            {opened && <OpenedNotes opened={opened} />}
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
            <SafeKeys keys={keys} pending={pending} disabled={!fee || loading || !keys} onReplaceMain={onReplaceMain} onChangeBackup={onChangeBackup} onRecover={onRecover} />
            <details className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-medium text-accent-ink [&::-webkit-details-marker]:hidden">
                <Icon icon={faChevronRight} className="text-sm transition-transform group-open:rotate-90" />A token is missing? Add it
              </summary>
              <div className="pt-1 pb-2"><AddToken label="Token contract ID" onAdd={onAddToken} /></div>
            </details>
          </>
        )}

        {sending && (
          <Outcome
            tx={tx} feeKind={feeKind} checked="Main key checked against the safe" what="send" notSent={NOT_SENT}
            notBuilt="Testnet turned it down in a dry run, or did not answer. Nothing was signed or sent. A G… address must already be on testnet, and for a token other than XLM it must hold a trustline for it."
            success={(
              <Card className="gap-2 border-accent bg-accent-soft">
                <strong className="flex items-center gap-2 font-semibold text-accent-ink"><Icon icon={faCircleCheck} />Sent</strong>
                {sent && <p className="text-sm"><span className="num">{amountText(sent.amount, sent.asset.decimals)}</span> {sent.asset.code} went to <span className="num">{short(sent.to, 6, 6)}</span>, approved by your main key. The key has been wiped from this page.</p>}
                <TxLink hash={tx.result?.hash} />
              </Card>
            )}
          />
        )}

        {sending && !inFlight && balances && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <label htmlFor={ids.what} className="font-semibold">What to send</label>
              <select id={ids.what} value={asset?.contract ?? ''} onChange={(e) => { setContract(e.target.value); setProblem(null); }} className={`text-[15px] ${FIELD} border-line`}>
                {balances.map((b) => <option key={b.contract} value={b.contract}>{b.code}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor={ids.amount} className="font-semibold">Amount</label>
              <div className="flex gap-2">
                <input id={ids.amount} value={amount} onChange={(e) => { setAmount(e.target.value); setProblem(null); }} inputMode="decimal" autoComplete="off" placeholder="0" className={`num min-w-0 flex-1 text-[15px] ${FIELD} border-line`} />
                <Button fit onClick={() => { setAmount(amountText(asset.balance, asset.decimals).replaceAll(',', '')); setProblem(null); }}>All</Button>
              </div>
              <small className="text-sm text-muted">The safe holds <span className="num">{asset?.text}</span> {asset?.code}.</small>
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor={ids.to} className="font-semibold">To</label>
              <input id={ids.to} value={to} onChange={(e) => { setTo(e.target.value); setProblem(null); }} placeholder="G… or C…" autoComplete="off" autoCapitalize="characters" spellCheck={false}
                aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${ids.to}-problem` : undefined} className={`num text-[14px] ${FIELD} ${problem ? 'border-warn' : 'border-line'}`} />
              {problem && <p id={`${ids.to}-problem`} role="alert" className="text-sm text-warn">{sentence(problem)}.</p>}
            </div>
            <WordsField id={ids.words} inputRef={words} label="Your main key's 24 words" problem={wordsWrong} onChange={() => setWordsWrong(null)}
              note="They approve this one send, then are cleared from the page. Nothing is stored." />
          </div>
        )}
      </div>

      <span className="flex-1" />
      <div className="s-act flex flex-col gap-2.5">
        {!sending && balances && <Button primary icon={faPaperPlane} disabled={!fee || loading || Boolean(error)} onClick={() => setMode('send')} aria-describedby={fee ? undefined : `${ids.what}-why`}>Send</Button>}
        {!sending && balances && !fee && <small id={`${ids.what}-why`} className="text-center text-sm text-muted">Choose who pays the fees first.</small>}
        {!sending && (error || balances) && <Button icon={faArrowsRotate} busy={loading} busyText="Reading…" onClick={onRefresh}>Read the safe again</Button>}
        {sending && status === 'SUCCESS' && <Button primary icon={faArrowRight} onClick={() => { onSendMore(); setMode('home'); setAmount(''); setTo(''); }}>Back to your safe</Button>}
        {sending && status === 'UNKNOWN' && <Button icon={faArrowsRotate} busy={tx.checking} busyText="Asking testnet…" onClick={onCheckAgain}>Check again</Button>}
        {sending && RETRY.includes(status) && <Button primary icon={faRotateRight} onClick={onSendMore}>Try again</Button>}
        {sending && !inFlight && balances && (
          <Confirm
            open={confirming} onOpenChange={setConfirming}
            trigger={<Button primary icon={faPaperPlane} disabled={!amount || !to} onClick={review}>Review the send</Button>}
            title={`Send ${toSend ? `${amountText(toSend.amount, toSend.asset.decimals)} ${toSend.asset.code}` : ''}?`}
            action={feeKind === 'test' ? 'Send it' : 'Send it, my wallet pays the fee'} actionIcon={faPaperPlane} onAction={send}
          >
            <p>Your main key approves sending it from the safe to <span className="num break-all">{toSend?.to}</span>. {sentence(signer)} then signs to pay the network fee, and only that.</p>
            <p className="text-sm text-muted">Check the address: what's sent to the wrong one can't be called back.</p>
          </Confirm>
        )}
        {!sending && balances && <SafeAddress safe={safe} />}
        {!sending && <small className="text-center text-sm text-muted">Testnet only. Not audited.</small>}
      </div>
    </Screen>
  );
}
