// Screen 8's two time-locked key changes, one screen each: changing the
// backup key (the main key starts it, the current backup key can stop it)
// and recovery for a lost main key (the backup key starts it, the main key
// can stop it). Both wait out the safe's recovery delay; then anyone can
// finish them, and no key is needed. Keys are loaded from their 24 words for
// one action and wiped; a new key stays in memory only until the change starts.
import { useId, useRef, useState } from 'react';
import {
  faArrowRight, faArrowsRotate, faCircleCheck, faCircleExclamation, faClock, faFlagCheckered, faHand, faKey, faRotateRight, faShieldHalved,
} from '@fortawesome/free-solid-svg-icons';
import { delayText } from '../review.js';
import { leftText } from '../safe.js';
import { Button, Card, Header, Icon, Screen } from '../ui.jsx';
import { Problem, TxLink } from './tx.jsx';
import { KeyCard } from './Keys.jsx';
import { Confirm, Outcome, RETRY, WordsField, groups, sentence, wordsProblem } from './safe-parts.jsx';

const when = (at) => new Date(at * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export const KINDS = {
  backup: {
    title: 'Change the backup key',
    lede: (d) => `Make a new backup key and save its words. Your main key starts the change; the new key takes over after the recovery delay (${d}), and until then your current backup key can stop it.`,
    slot: 'backup',
    about: { title: 'New backup key', role: 'Takes over as the backup key once the recovery delay has passed.', icon: faShieldHalved, make: 'Make the new backup key' },
    startWords: "Your main key's 24 words",
    stopWords: "Your current backup key's 24 words",
    start: 'startBackupChange', stop: 'cancelBackupChange', finish: 'finishBackupChange',
    review: 'Review the change', stopLabel: 'Stop the backup change', finishLabel: 'Finish the backup change',
    dialog: 'Start changing the backup key?',
    dialogBody: (fp, d) => `Your main key approves making ${fp} the backup key once the recovery delay, ${d}, has passed. Until then your current backup key's words can stop it.`,
    stopDialog: 'Stop the backup change?',
    stopBody: 'Your current backup key approves stopping it. The backup key stays as it is, and the new key never takes over.',
    waiting: 'Backup change waiting',
    waitingNew: 'New backup key',
    warn: "If you didn't start this, someone has your main key's words: stop it with your current backup key, then replace the main key.",
    done: {
      startBackupChange: ['Backup change started', 'It can be finished once the recovery delay has passed. Your current backup key can stop it until then.'],
      cancelBackupChange: ['Backup change stopped', 'The backup key stays as it was.'],
      finishBackupChange: ['Backup key changed', 'Testnet now has the new backup key. The old backup key\'s words no longer work: mark that paper as replaced.'],
    },
  },
  recovery: {
    title: 'Recover the safe',
    lede: (d) => `Lost the main key? Make a new main key and save its words. Your backup key starts the recovery; the new key takes over after the recovery delay (${d}), and until then the main key can stop it.`,
    slot: 'main',
    about: { title: 'New main key', role: 'Takes over as the main key once the recovery delay has passed.', make: 'Make the new main key' },
    startWords: "Your backup key's 24 words",
    stopWords: "Your main key's 24 words",
    start: 'startRecovery', stop: 'cancelRecovery', finish: 'finishRecovery',
    review: 'Review the recovery', stopLabel: 'Stop the recovery', finishLabel: 'Finish the recovery',
    dialog: 'Start recovering the safe?',
    dialogBody: (fp, d) => `Your backup key approves making ${fp} the main key once the recovery delay, ${d}, has passed. Until then the current main key's words can stop it.`,
    stopDialog: 'Stop the recovery?',
    stopBody: 'Your main key approves stopping it. The main key stays as it is, and the new key never takes over.',
    waiting: 'Recovery waiting',
    waitingNew: 'New main key',
    warn: "If you didn't start this, someone has your backup key's words: stop it with your main key before it's ready, then send everything to another account you control. Changing the backup key isn't enough: they can block that.",
    done: {
      startRecovery: ['Recovery started', 'It can be finished once the recovery delay has passed. The main key can stop it until then.'],
      cancelRecovery: ['Recovery stopped', 'The main key stays as it was.'],
      finishRecovery: ['Safe recovered', 'Testnet now has the new main key. The old main key\'s words no longer work.'],
    },
  },
};

const NOT_MADE = {
  FAILED: 'Testnet included it but it had no effect, so nothing changed.',
  EXPIRED: 'It was never included and its time limit has passed, so it can never land. Nothing changed.',
  NOT_ACCEPTED: 'Testnet turned it away when it was sent. Nothing happened.',
};

/**
 * kind: 'backup' or 'recovery'. pending: pendingView()'s entry for it, or
 * null. delay: the recovery delay in seconds. store: a key store for the new
 * key (in KINDS[kind].slot), newKey: { fingerprint, checked }. action: the
 * action under way. landed: true or false once its result was read back.
 * onStart({ words }), onStop({ words }), onFinish(): the three actions.
 */
export function KeyChange({ kind, safe, accountKind, feeKind, pending, delay, store, newKey, onMade, onChecked, tx, action, landed, onStart, onStop, onFinish, onAgain, onCheckAgain, onBack, onDone }) {
  const k = KINDS[kind];
  const [stopping, setStopping] = useState(false);
  const [wordsWrong, setWordsWrong] = useState(null);
  const [confirming, setConfirming] = useState(null); // 'start' or 'stop'
  const words = useRef(null);
  const id = useId();
  const status = tx.result?.status;
  const inFlight = Boolean(tx.stage) || Boolean(status);
  const signer = feeKind === 'test' ? 'the test fee account' : 'your wallet';
  const d = delayText(delay);
  const fp = pending?.fingerprint ?? newKey.fingerprint;

  function review(which) {
    const w = wordsProblem(words.current?.value ?? '');
    setWordsWrong(w);
    if (!w) setConfirming(which);
  }
  function go(fn) {
    const typed = words.current.value;
    words.current.value = '';
    fn({ words: typed });
  }
  const [doneTitle, doneText] = k.done[action] ?? [];

  return (
    <Screen label={k.title}>
      <Header onBack={!inFlight ? (stopping ? () => { setStopping(false); setWordsWrong(null); } : onBack) : null} backLabel={stopping ? 'Back' : 'Back to your safe'} accountKind={accountKind} address={safe} />

      <div className="s-intro flex flex-col gap-1">
        <h2 className="text-h2 font-semibold">{stopping ? k.stopLabel : k.title}</h2>
        {!inFlight && !pending && <p className="text-muted">{k.lede(d)}</p>}
      </div>

      <div className="s-body">
        {!inFlight && pending && (
          <Card className="gap-2">
            <strong className="flex items-center gap-2 font-semibold"><Icon icon={faClock} />{k.waiting}</strong>
            <p className="text-sm">{k.waitingNew} <span className="num">{groups(pending.fingerprint)}</span>.{' '}
              {pending.ready ? 'The delay has passed: it can be finished now.' : <>It can be finished in {leftText(pending.left)}, from {when(pending.readyAt)}.</>}
            </p>
            {!stopping && <p className="text-sm text-muted">{k.warn}</p>}
          </Card>
        )}

        {!inFlight && !pending && <KeyCard which={k.slot} store={store} fingerprint={newKey.fingerprint} checked={newKey.checked} onMade={onMade} onChecked={onChecked} about={k.about} />}

        {!inFlight && ((!pending && newKey.checked) || (pending && stopping)) && (
          <WordsField id={id} inputRef={words} label={pending ? k.stopWords : k.startWords} problem={wordsWrong} onChange={() => setWordsWrong(null)}
            note="They approve this one action, then are cleared from the page. Nothing is stored." />
        )}

        <Outcome
          tx={tx} feeKind={feeKind} what="change" notSent={NOT_MADE}
          checked={action === k.finish ? 'Checked with testnet' : 'Key checked against the safe'}
          notBuilt={action === k.finish
            ? "Testnet turned it down in a dry run, or did not answer. Nothing was signed or sent. Testnet's clock can trail by a few seconds: wait a moment and try again."
            : 'Testnet turned it down in a dry run, or did not answer. Nothing was signed or sent, and nothing changed.'}
          success={landed === true ? (
            <Card className="gap-2 border-accent bg-accent-soft">
              <strong className="flex items-center gap-2 font-semibold text-accent-ink"><Icon icon={faCircleCheck} />{doneTitle}</strong>
              <p className="text-sm">{doneText} Read back from testnet. Every key used has been wiped from this page.</p>
              <TxLink hash={tx.result?.hash} />
            </Card>
          ) : landed === false ? (
            <Problem icon={faCircleExclamation} title="Landed, but the safe doesn't show it">
              <p className="text-sm">The transaction was included, yet testnet's state doesn't match. Keep every paper and read the safe again.</p>
              <TxLink hash={tx.result?.hash} />
            </Problem>
          ) : <Card><p role="status" className="text-muted">Reading the safe back from testnet…</p></Card>}
        />
      </div>

      <span className="flex-1" />
      <div className="s-act flex flex-col gap-2.5">
        {status === 'SUCCESS' && <Button primary icon={faArrowRight} disabled={landed === null || landed === undefined} onClick={() => { setStopping(false); onDone(); }}>Back to your safe</Button>}
        {status === 'UNKNOWN' && <Button icon={faArrowsRotate} busy={tx.checking} busyText="Asking testnet…" onClick={onCheckAgain}>Check again</Button>}
        {RETRY.includes(status) && <Button primary icon={faRotateRight} onClick={onAgain}>Try again</Button>}

        {!inFlight && pending && !stopping && (
          <>
            <Button primary icon={faFlagCheckered} disabled={!pending.ready} onClick={onFinish}>{k.finishLabel}</Button>
            <Button icon={faHand} onClick={() => setStopping(true)}>{k.stopLabel}</Button>
          </>
        )}
        {!inFlight && pending && stopping && (
          <Confirm open={confirming === 'stop'} onOpenChange={(o) => setConfirming(o ? 'stop' : null)}
            trigger={<Button primary icon={faHand} onClick={() => review('stop')}>{k.stopLabel}</Button>}
            title={k.stopDialog} action={feeKind === 'test' ? 'Stop it' : 'Stop it, my wallet pays the fee'} actionIcon={faHand} onAction={() => go(onStop)}>
            <p>{k.stopBody} {sentence(signer)} signs to pay the network fee, and only that.</p>
          </Confirm>
        )}
        {!inFlight && !pending && (
          <Confirm open={confirming === 'start'} onOpenChange={(o) => setConfirming(o ? 'start' : null)}
            trigger={<Button primary icon={faKey} disabled={!newKey.checked} onClick={() => review('start')}>{k.review}</Button>}
            title={k.dialog} action={feeKind === 'test' ? 'Start it' : 'Start it, my wallet pays the fee'} actionIcon={faKey} onAction={() => go(onStart)}>
            <p>{k.dialogBody(fp ? `the new key, fingerprint ${groups(fp)},` : 'the new key', d)}</p>
            <p className="text-sm text-muted">{sentence(signer)} signs to pay the network fee, and only that.</p>
          </Confirm>
        )}
        {!inFlight && !pending && !newKey.checked && <small className="text-center text-sm text-muted">Save the new key first.</small>}
      </div>
    </Screen>
  );
}
