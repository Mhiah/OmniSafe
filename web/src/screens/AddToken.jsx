// Adds a token by contract ID, on screen 2 (what the account holds) and
// screen 8 (what the safe holds): tokens that live only on Soroban can't be
// discovered, so the user names them.
import { useId, useState } from 'react';
import { faPlus } from '@fortawesome/free-solid-svg-icons';
import { Button } from '../ui.jsx';
import { sentence } from './safe-parts.jsx';

/** onAdd(id) returns a problem sentence, or null once added. */
export function AddToken({ label, onAdd }) {
  const [tokenId, setTokenId] = useState('');
  const [problem, setProblem] = useState(null);
  const [adding, setAdding] = useState(false);
  const id = useId();

  async function add(e) {
    e.preventDefault();
    setAdding(true);
    const why = await onAdd(tokenId.trim());
    setAdding(false);
    setProblem(why);
    if (!why) setTokenId('');
  }

  return (
    <form onSubmit={add} className="flex flex-col gap-2" noValidate>
      <label htmlFor={id} className="font-semibold">{label}</label>
      <div className="flex gap-2">
        <input
          id={id} value={tokenId} onChange={(e) => { setTokenId(e.target.value); setProblem(null); }}
          placeholder="C…" autoComplete="off" autoCapitalize="characters" spellCheck="false" inputMode="text"
          aria-invalid={problem ? 'true' : undefined} aria-describedby={problem ? `${id}-problem` : undefined}
          className="num min-h-11 min-w-0 flex-1 rounded-btn border border-line bg-card px-3"
        />
        <Button type="submit" fit icon={faPlus} busy={adding} disabled={!tokenId.trim()}>Add</Button>
      </div>
      {problem && <p id={`${id}-problem`} role="alert" className="text-sm text-warn">{sentence(problem)}.</p>}
    </form>
  );
}
