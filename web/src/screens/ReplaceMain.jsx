// Screen 8, Replace the main key: make a new main key and save its 24 words
// (as on screen 3), then approve the change with the current main key's
// words. The current key is loaded from its words for this one change and
// wiped after; the new key stays in this page's memory only until the safe
// has it. The backup key is not touched.
import { useId, useRef, useState } from 'react';
import { faArrowRight, faArrowsRotate, faCircleCheck, faCircleExclamation, faKey, faRotateRight } from '@fortawesome/free-solid-svg-icons';
import { Button, Card, Header, Icon, Screen } from '../ui.jsx';
import { Problem, TxLink } from './tx.jsx';
import { KeyCard } from './Keys.jsx';
import { Confirm, Outcome, RETRY, WordsField, groups, sentence, wordsProblem } from './safe-parts.jsx';

const NOT_MADE = {
  FAILED: 'Testnet included the change but it had no effect, so the current main key is still in charge.',
  EXPIRED: 'The change was never included and its time limit has passed, so it can never land. The current main key is still in charge.',
  NOT_ACCEPTED: 'Testnet turned the change away when it was sent. Nothing happened.',
};

const NEW_MAIN = {
  title: 'New main key',
  role: 'Takes over from the current main key: it spends from the safe and can replace either key.',
  make: 'Make the new main key',
};

/**
 * store: a key store holding only the new key (as 'main'). newKey:
 * { fingerprint, checked } for it. tx: the page's hold on the one change.
 * replaced: { fingerprint, onChain } once it landed, read back from testnet.
 * onReplace({ words }) starts the change; the words go no further than preparing it.
 */
export function ReplaceMain({ safe, accountKind, feeKind, store, newKey, onMade, onChecked, tx, replaced, onReplace, onAgain, onCheckAgain, onBack, onDone }) {
  const [wordsWrong, setWordsWrong] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const words = useRef(null); // the current key's words stay in the field, never in React state
  const id = useId();
  const status = tx.result?.status;
  const inFlight = Boolean(tx.stage) || Boolean(status);
  const signer = feeKind === 'test' ? 'the test fee account' : 'your wallet';
  const confirmed = replaced && replaced.onChain === replaced.fingerprint;

  function review() {
    const w = wordsProblem(words.current?.value ?? '');
    setWordsWrong(w);
    if (!w) setConfirming(true);
  }

  function replace() {
    const typed = words.current.value;
    words.current.value = ''; // gone from the page; the key lives only while the change is prepared
    onReplace({ words: typed });
  }

  return (
    <Screen label="Replace the main key">
      <Header onBack={!inFlight ? onBack : null} backLabel="Back to your safe" accountKind={accountKind} address={safe} />

      <div className="s-intro flex flex-col gap-1">
        <h2 className="text-h2 font-semibold">Replace the main key</h2>
        {!inFlight && <p className="text-muted">Make a new main key and save its words. Your current main key then approves the change, and its words stop working.</p>}
      </div>

      <div className="s-body">
        {!inFlight && <KeyCard which="main" store={store} fingerprint={newKey.fingerprint} checked={newKey.checked} onMade={onMade} onChecked={onChecked} about={NEW_MAIN} />}

        {!inFlight && newKey.checked && (
          <WordsField id={id} inputRef={words} label="Your current main key's 24 words" problem={wordsWrong} onChange={() => setWordsWrong(null)}
            note="They approve this one change, then are cleared from the page. Nothing is stored." />
        )}

        <Outcome
          tx={tx} feeKind={feeKind} checked="Current main key checked against the safe" what="change" notSent={NOT_MADE}
          notBuilt="Testnet turned it down in a dry run, or did not answer. Nothing was signed or sent, and the current main key is still in charge."
          success={confirmed ? (
            <Card className="gap-2 border-accent bg-accent-soft">
              <strong className="flex items-center gap-2 font-semibold text-accent-ink"><Icon icon={faCircleCheck} />Main key replaced</strong>
              <p className="text-sm">Testnet now has the new main key, fingerprint <span className="num">{groups(replaced.fingerprint)}</span>. The old main key's words no longer approve anything: mark that paper as replaced. Both keys have been wiped from this page.</p>
              <TxLink hash={tx.result?.hash} />
            </Card>
          ) : replaced ? (
            <Problem icon={faCircleExclamation} title="Landed, but the safe shows another main key">
              <p className="text-sm">The change was included, yet testnet reports main key <span className="num">{replaced.onChain ? groups(replaced.onChain) : 'none'}</span>, not the new one. Keep both papers and read the safe again.</p>
              <TxLink hash={tx.result?.hash} />
            </Problem>
          ) : <Card><p role="status" className="text-muted">Reading the safe's keys back from testnet…</p></Card>}
        />
      </div>

      <span className="flex-1" />
      <div className="s-act flex flex-col gap-2.5">
        {status === 'SUCCESS' && <Button primary icon={faArrowRight} disabled={!replaced} onClick={onDone}>Back to your safe</Button>}
        {status === 'UNKNOWN' && <Button icon={faArrowsRotate} busy={tx.checking} busyText="Asking testnet…" onClick={onCheckAgain}>Check again</Button>}
        {RETRY.includes(status) && <Button primary icon={faRotateRight} onClick={onAgain}>Try again</Button>}
        {!inFlight && (
          <Confirm
            open={confirming} onOpenChange={setConfirming}
            trigger={<Button primary icon={faKey} disabled={!newKey.checked} onClick={review}>Review the change</Button>}
            title="Replace the main key?"
            action={feeKind === 'test' ? 'Replace it' : 'Replace it, my wallet pays the fee'} actionIcon={faKey} onAction={replace}
          >
            <p>Your current main key approves handing the safe to the new main key, fingerprint <span className="num">{newKey.fingerprint ? groups(newKey.fingerprint) : ''}</span>. {sentence(signer)} then signs to pay the network fee, and only that.</p>
            <p className="text-sm text-muted">Once it lands, only the new key's words approve a send or a key change. The backup key stays as it is.</p>
          </Confirm>
        )}
        {!inFlight && !newKey.checked && <small className="text-center text-sm text-muted">Save the new main key first.</small>}
      </div>
    </Screen>
  );
}
