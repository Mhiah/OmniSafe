// Screen 2, Assets: everything the account holds, what stays until the
// close, and anything that blocks the move, each with what to do about it.
import { useState } from 'react';
import {
  faArrowLeft, faArrowRight, faArrowsRotate, faCircleExclamation, faCircleInfo, faFaucetDrip, faPlus, faTriangleExclamation,
} from '@fortawesome/free-solid-svg-icons';
import { Button, Card, CardTitle, Icon, Notice, Pill, Screen, TestnetPill, short } from '../ui.jsx';

const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * view: holdingsView() or null while loading. error: a sentence or null.
 * onAddToken(id) returns a problem sentence, or null once added.
 */
export function Assets({ address, accountKind, view, loading, error, blockedReason, onBack, onRefresh, onFund, funding, onAddToken, onNext }) {
  const [tokenId, setTokenId] = useState('');
  const [tokenProblem, setTokenProblem] = useState(null);
  const [adding, setAdding] = useState(false);

  async function add(e) {
    e.preventDefault();
    setAdding(true);
    const problem = await onAddToken(tokenId.trim());
    setAdding(false);
    setTokenProblem(problem);
    if (!problem) setTokenId('');
  }

  return (
    <Screen label="What your account holds">
      <header className="flex min-h-11 items-center gap-2">
        <button type="button" onClick={onBack} aria-label="Back: use another account" className="-ml-2.5 grid size-11 place-items-center rounded-btn text-lg">
          <Icon icon={faArrowLeft} />
        </button>
        <span className="flex-1" />
        {accountKind === 'test' && <Pill>Test account</Pill>}
        <Pill className="hidden min-[360px]:inline-flex"><span className="num">{short(address, 4, 4)}</span></Pill>
        <TestnetPill />
      </header>

      <div className="flex flex-col gap-1">
        <small className="text-sm text-muted">Step 2 of 7</small>
        <h2 className="text-h2 font-semibold">What your account holds</h2>
      </div>

      {error && (
        <Notice icon={faCircleExclamation} title="Couldn't read your account">
          {error}
        </Notice>
      )}

      {loading && !view && (
        <Card aria-busy="true">
          <p className="text-muted"><Icon icon={faArrowsRotate} spin className="mr-2" />Reading your account from testnet…</p>
        </Card>
      )}

      {view?.missing && (
        <div className="flex flex-col gap-3">
          <Notice icon={faCircleInfo} title="This account isn't on testnet yet">
            A new testnet account needs some XLM before it exists. Friendbot gives 10,000 test XLM for free.
          </Notice>
          <Button icon={faFaucetDrip} busy={funding} busyText="Asking Friendbot…" onClick={onFund}>Fund it with Friendbot</Button>
        </div>
      )}

      {view && !view.missing && (
        <>
          <Card className="gap-0 p-0">
            <ul className="m-0 list-none p-0">
              {view.rows.map((r) => (
                <li key={r.contract ?? r.code} className="flex items-baseline gap-3 border-b border-line px-4 py-3 last:border-b-0">
                  <span className="min-w-0 flex-1">
                    <strong className="font-semibold">{r.code}</strong>
                    {r.kind !== 'native' && <small className="ml-2 text-sm text-muted">{r.kind}</small>}
                  </span>
                  <span className="num text-right">{r.amount}</span>
                </li>
              ))}
            </ul>
          </Card>
          {view.onlyXlm && <p className="text-sm text-muted">Only XLM so far. If you hold a token that lives only on Soroban, add it below so it moves too.</p>}

          <Card className="gap-1">
            <div className="flex items-baseline gap-3">
              <strong className="flex-1 font-semibold">Stays until the close</strong>
              <span className="num whitespace-nowrap">{view.reserve} XLM</span>
            </div>
            <small className="block text-sm text-muted">Stellar keeps this in every open account. In step 6 it goes to an address you choose.</small>
          </Card>

          {view.blockers.length > 0 && (
            <div role="alert" className="flex flex-col gap-2 rounded-card bg-warn-soft p-4 text-warn">
              <strong className="font-semibold"><Icon icon={faTriangleExclamation} className="mr-2" />{view.blockers.length === 1 ? '1 thing to fix first' : `${view.blockers.length} things to fix first`}</strong>
              <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm">
                {view.blockers.map((b) => <li key={b}>{sentence(b)}.</li>)}
              </ul>
              <p className="text-sm">Fix it in your wallet, then check again. Nothing has been moved.</p>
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

          <form onSubmit={add} className="flex flex-col gap-2" noValidate>
            <label htmlFor="token-id" className="font-semibold">Add a Soroban token by contract ID</label>
            <div className="flex gap-2">
              <input
                id="token-id" value={tokenId} onChange={(e) => { setTokenId(e.target.value); setTokenProblem(null); }}
                placeholder="C…" autoComplete="off" autoCapitalize="characters" spellCheck="false" inputMode="text"
                aria-invalid={tokenProblem ? 'true' : undefined} aria-describedby={tokenProblem ? 'token-problem' : undefined}
                className="num min-h-11 min-w-0 flex-1 rounded-btn border border-line bg-card px-3"
              />
              <Button type="submit" fit icon={faPlus} busy={adding} disabled={!tokenId.trim()}>Add</Button>
            </div>
            {tokenProblem && <p id="token-problem" className="text-sm text-warn">{sentence(tokenProblem)}.</p>}
          </form>
        </>
      )}

      <span className="flex-1" />
      {view && !view.missing && (
        <div className="flex flex-col gap-2.5">
          {!view.canContinue && <Button icon={faArrowsRotate} busy={loading} busyText="Checking…" onClick={onRefresh}>Check again</Button>}
          <Button primary icon={faArrowRight} disabled={Boolean(blockedReason)} onClick={onNext} aria-describedby={blockedReason ? 'next-why' : undefined}>
            Next: make your keys
          </Button>
          {blockedReason && <small id="next-why" className="text-center text-sm text-muted">{sentence(blockedReason)}.</small>}
        </div>
      )}
      {error && !view && <Button icon={faArrowsRotate} busy={loading} busyText="Checking…" onClick={onRefresh}>Try again</Button>}
    </Screen>
  );
}
