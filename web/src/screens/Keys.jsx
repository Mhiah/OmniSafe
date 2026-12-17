// Screen 3, Make and save your keys. Each key's 24 words stay hidden until
// asked for, are shown only while the user writes them down, and are then
// checked by typing three of them back at random positions. Review stays
// closed until both keys are checked. The keys themselves live only in the
// key store (keys.js); this screen holds the words only while they are shown.
import { useState } from 'react';
import {
  faArrowLeft, faArrowRight, faCheck, faCircleCheck, faEye, faKey, faPenToSquare, faShieldHalved, faTriangleExclamation,
} from '@fortawesome/free-solid-svg-icons';
import { Button, Card, Icon, Pill, Screen, TestnetPill } from '../ui.jsx';

const ABOUT = {
  main: { title: 'Main key', role: 'Spends from the safe and can replace either key.', icon: faKey },
  backup: { title: 'Backup key', role: 'Takes over if the main key is lost, after the recovery delay.', icon: faShieldHalved },
};

const groups = (hex) => hex.slice(0, 12).match(/.{4}/g).join(' ');

/** One key: make it, show its words, check three of them. */
function KeyCard({ which, store, fingerprint, checked, onMade, onChecked }) {
  const [stage, setStage] = useState(fingerprint ? (checked ? 'saved' : 'hidden') : 'none');
  const [words, setWords] = useState(null); // only while shown
  const [positions, setPositions] = useState(null);
  const [answers, setAnswers] = useState({});
  const [wrong, setWrong] = useState(false);
  const about = ABOUT[which];

  const make = () => {
    onMade(which, store.make(which));
    setStage('hidden');
  };
  const show = () => {
    setWords(store.words(which));
    setStage('shown');
  };
  const startCheck = () => {
    setWords(null);
    setPositions(store.challenge(which));
    setAnswers({});
    setWrong(false);
    setStage('checking');
  };
  const check = (e) => {
    e.preventDefault();
    if (store.check(which, answers)) {
      setPositions(null);
      setAnswers({});
      setStage('saved');
      onChecked(which);
    } else {
      setWrong(true);
    }
  };

  return (
    <Card aria-labelledby={`${which}-title`}>
      <div className="flex items-center gap-3">
        <span className="grid size-10 flex-none place-items-center rounded-[10px] bg-accent-soft text-accent-ink"><Icon icon={about.icon} /></span>
        <h3 id={`${which}-title`} className="min-w-0 flex-1 text-[17px] font-semibold">{about.title}</h3>
        {stage === 'saved'
          ? <span className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-accent-soft px-2.5 text-[13px] font-semibold text-accent-ink"><Icon icon={faCircleCheck} />Saved</span>
          : stage !== 'none' && <Pill>Not saved yet</Pill>}
      </div>
      <small className="-mt-1 block text-sm text-muted">{about.role}</small>

      {fingerprint && <small className="block text-sm text-muted">Fingerprint <span className="num text-ink">{groups(fingerprint)}</span></small>}

      {stage === 'none' && <Button icon={faKey} onClick={make}>Make the {which} key</Button>}

      {stage === 'hidden' && (
        <>
          <p className="text-sm">Next, write its 24 words on paper. Anyone with these words can take what is in the safe, so keep the paper somewhere only you can reach{which === 'backup' ? ', away from the main key\'s words' : ''}.</p>
          <Button icon={faEye} onClick={show}>Show the 24 words</Button>
        </>
      )}

      {stage === 'shown' && words && (
        <>
          <div role="note" className="flex gap-2 rounded-btn bg-warn-soft p-3 text-sm text-warn">
            <Icon icon={faTriangleExclamation} className="pt-0.5" />
            <span>Write these on paper, in order. No photo, no screenshot, no copy and paste: anything on a device can leak.</span>
          </div>
          <ol aria-label={`${about.title}: 24 words`} className="m-0 grid list-none grid-cols-2 gap-x-2 gap-y-1.5 p-0 min-[460px]:grid-cols-3">
            {words.map((w, i) => (
              <li key={i} className="flex items-baseline gap-1.5 rounded-md border border-line px-2 py-1.5">
                <span className="num w-5 shrink-0 text-right text-[12px] text-muted">{i + 1}</span>
                <span className="font-semibold select-none">{w}</span>
              </li>
            ))}
          </ol>
          <Button primary icon={faPenToSquare} onClick={startCheck}>I've written them down</Button>
        </>
      )}

      {stage === 'checking' && positions && (
        <form onSubmit={check} className="flex flex-col gap-3" noValidate>
          <p className="text-sm">From your paper, type these three words.</p>
          {positions.map((p) => (
            <label key={p} className="flex items-center gap-3">
              <span className="w-[72px] shrink-0 font-semibold">Word <span className="num">{p}</span></span>
              <input
                value={answers[p] ?? ''} onChange={(e) => { setAnswers({ ...answers, [p]: e.target.value }); setWrong(false); }}
                autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck="false" inputMode="text"
                aria-invalid={wrong ? 'true' : undefined}
                className="min-h-11 min-w-0 flex-1 rounded-btn border border-line bg-card px-3"
              />
            </label>
          ))}
          {wrong && (
            <p role="alert" className="text-sm text-warn">
              <Icon icon={faTriangleExclamation} className="mr-1.5" />At least one word doesn't match. Check your paper, or show the words again.
            </p>
          )}
          <div className="flex flex-col gap-2.5">
            <Button type="submit" primary icon={faCheck} disabled={positions.some((p) => !(answers[p] ?? '').trim())}>Check the words</Button>
            {wrong && <Button icon={faEye} onClick={show}>Show the words again</Button>}
          </div>
        </form>
      )}
    </Card>
  );
}

export function Keys({ store, keys, accountKind, blockedReason, onMade, onChecked, onBack, onNext }) {
  const unsaved = ['main', 'backup'].filter((k) => !keys[k].checked);
  const why = !blockedReason ? null : unsaved.length === 2 ? 'Save both keys first' : unsaved.length === 1 ? `Save the ${unsaved[0]} key first` : blockedReason.charAt(0).toUpperCase() + blockedReason.slice(1);
  return (
    <Screen label="Make and save your keys">
      <header className="flex min-h-11 items-center gap-2">
        <button type="button" onClick={onBack} aria-label="Back: what your account holds" className="-ml-2.5 grid size-11 place-items-center rounded-btn text-lg">
          <Icon icon={faArrowLeft} />
        </button>
        <span className="flex-1" />
        {accountKind === 'test' && <Pill>Test account</Pill>}
        <TestnetPill />
      </header>

      <div className="flex flex-col gap-1">
        <small className="text-sm text-muted">Step 3 of 7</small>
        <h2 className="text-h2 font-semibold">Make and save your keys</h2>
        <p className="pt-1 text-muted">Your safe answers only to these two quantum-safe keys. They are made in this page and never leave it: the 24 words on your paper are the only copy.</p>
      </div>

      {['main', 'backup'].map((k) => (
        <KeyCard key={k} which={k} store={store} fingerprint={keys[k].fingerprint} checked={keys[k].checked} onMade={onMade} onChecked={onChecked} />
      ))}

      <span className="flex-1" />
      <div className="flex flex-col gap-2.5">
        <Button primary icon={faArrowRight} disabled={Boolean(blockedReason)} onClick={onNext} aria-describedby={blockedReason ? 'review-why' : undefined}>
          Next: review the move
        </Button>
        {why && <small id="review-why" className="text-center text-sm text-muted">{why}.</small>}
      </div>
    </Screen>
  );
}
