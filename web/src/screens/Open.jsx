// Open a safe you already have: its address (or the old account's) finds it
// on testnet. No key is asked for here; the 24 words are typed only to
// approve something, on the safe's own screens.
import { useId, useState } from 'react';
import { faFolderOpen } from '@fortawesome/free-solid-svg-icons';
import { Button, Card, CardTitle, Header, Screen } from '../ui.jsx';
import { sentence } from './safe-parts.jsx';

const USE = [
  ["Your safe's address", 'It starts with C. The safe\'s own screen shows it, to write down beside your 24 words.'],
  ["Or your old account's address", 'It starts with G. OmniSafe works out which safe was made from it, even after the account is closed.'],
];

/** onOpen(typed) opens the safe. busy: while testnet is read. problem: why it couldn't be opened, or null. */
export function Open({ busy, problem, onOpen, onBack, onTyping }) {
  const [address, setAddress] = useState('');
  const id = useId();
  return (
    <Screen label="Open your safe">
      <Header onBack={busy ? null : onBack} backLabel="Back to the start" />

      <div className="s-intro flex flex-col gap-1">
        <h2 className="text-h2 font-semibold">Open your safe</h2>
        <p className="text-muted">Pick up a safe you made earlier, after a reload or on another computer.</p>
      </div>

      <form className="s-act flex flex-col gap-2.5" noValidate onSubmit={(e) => { e.preventDefault(); if (!busy && address.trim()) onOpen(address); }}>
        <label htmlFor={id} className="font-semibold">Safe or old account address</label>
        <input
          id={id} value={address} onChange={(e) => { setAddress(e.target.value); onTyping(); }} readOnly={busy}
          placeholder="C… or G…" autoComplete="off" autoCapitalize="characters" spellCheck="false"
          aria-invalid={problem ? 'true' : undefined} aria-describedby={problem ? `${id}-problem` : undefined}
          className={`num min-h-[52px] w-full rounded-btn border bg-card px-3.5 text-[15px] ${problem ? 'border-warn' : 'border-line'}`}
        />
        {problem && <p id={`${id}-problem`} role="alert" className="text-sm text-warn">{sentence(problem)}.</p>}
        <Button type="submit" primary icon={faFolderOpen} busy={busy} busyText="Finding it on testnet…" disabled={!address.trim()}>Open the safe</Button>
      </form>

      <div className="s-body">
        <Card>
          <CardTitle>What to type</CardTitle>
          {USE.map(([title, detail]) => (
            <div key={title}>
              <strong className="block font-semibold">{title}</strong>
              <small className="block text-sm text-muted">{detail}</small>
            </div>
          ))}
        </Card>
        <Card>
          <CardTitle>Keep your 24 words for later</CardTitle>
          <p className="text-sm text-muted">Anyone can look at a safe, so opening one needs no words. Words are asked for only when you send, change a key or recover.</p>
        </Card>
      </div>
    </Screen>
  );
}
