// Screen 2, Assets: everything the account holds, what stays until the
// close, and anything that blocks the move, each with what to do about it.
import {
  faArrowRight, faArrowsRotate, faCircleExclamation, faCircleInfo, faDoorClosed, faFaucetDrip, faFileContract, faFolderOpen, faTriangleExclamation,
} from '@fortawesome/free-solid-svg-icons';
import { Button, Card, CardTitle, Header, Icon, Notice, Screen } from '../ui.jsx';
import { AddToken } from './AddToken.jsx';

const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * view: holdingsView() or null while loading. error: a sentence or null.
 * onAddToken(id) returns a problem sentence, or null once added.
 * testTokens: 'made' or 'failed' for a test account, else null. An account
 * that has already moved (view.movedTo) can only be closed (onResume) or
 * left for its safe (onOpenSafe). resuming and creating: { busy, problem }.
 */
export function Assets({ address, accountKind, testTokens = null, view, loading, error, blockedReason, onBack, onRefresh, onFund, funding, onAddToken, onNext, resuming, onResume, onOpenSafe, creating, onCreateContracts }) {
  const moved = view?.movedTo;
  return (
    <Screen label="What your account holds">
      <Header onBack={onBack} backLabel="Back: use another account" accountKind={accountKind} address={address} />

      <div className="s-intro flex flex-col gap-1">
        <small className="font-mono text-[12px] font-medium uppercase tracking-[.12em] text-muted">Step 2 of 7</small>
        <h2 className="text-h2 font-semibold">{moved ? 'This account has already moved' : 'What your account holds'}</h2>
        {moved && <p className="pt-1 text-muted">{view.closed ? 'It is closed, and everything went into its safe.' : 'Its safe is made, but the old account is still open. Close it to finish.'}</p>}
      </div>

      <div className="s-body">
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

        {moved && (
          <Card className="gap-1.5">
            <CardTitle>Its safe</CardTitle>
            <p className="num break-all text-[15px] leading-relaxed">{moved}</p>
          </Card>
        )}

        {resuming.problem && <Notice icon={faCircleExclamation} title="Couldn't read the move">{sentence(resuming.problem)}.</Notice>}

        {view && !view.missing && !view.closed && (
          <>
            {moved && <h3 className="-mb-1 font-semibold">Still in the old account</h3>}
            <Card flush>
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
            {testTokens === 'made' && !moved && <p className="text-sm text-muted">TUSD and TEUR are ordinary Stellar tokens. DSOR lives only on Soroban, where no account listing shows it, so this page added it by its contract ID, as you would below with your own account.</p>}
            {testTokens === 'failed' && <p className="text-sm text-muted">The three test tokens couldn't be made just now, so this account holds only XLM. The move works the same way.</p>}
            {view.onlyXlm && !testTokens && !moved && <p className="text-sm text-muted">Only XLM so far. If you hold a token that lives only on Soroban, add it below so it moves too.</p>}

            {!moved && (
              <Card className="gap-1">
                <div className="flex items-baseline gap-3">
                  <strong className="flex-1 font-semibold">Stays until the close</strong>
                  <span className="num whitespace-nowrap">{view.reserve} XLM</span>
                </div>
                <small className="block text-sm text-muted">Stellar keeps this in every open account. In step 6 it goes to an address you choose.</small>
              </Card>
            )}

            {view.blockers.length > 0 && (
              <div role="alert" className="flex flex-col gap-2 rounded-card bg-warn-soft p-4 text-warn">
                <strong className="font-semibold"><Icon icon={faTriangleExclamation} className="mr-2" />{view.blockers.length === 1 ? '1 thing to fix first' : `${view.blockers.length} things to fix first`}</strong>
                <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm">
                  {view.blockers.map((b) => <li key={b}>{sentence(b)}.</li>)}
                </ul>
                {view.noContract.length > 0 && (
                  <>
                    <Button fit icon={faFileContract} busy={creating.busy} busyText="Creating it on testnet…" onClick={onCreateContracts} className="self-start">
                      {view.noContract.length === 1 ? `Create ${view.noContract[0]}'s contract` : 'Create their contracts'}
                    </Button>
                    <p className="text-sm">A new Friendbot account makes and pays for it. Your account isn't asked to sign.</p>
                    {creating.problem && <p className="text-sm font-semibold">{sentence(creating.problem)}.</p>}
                  </>
                )}
                <p className="text-sm">{view.blockers.length > view.noContract.length ? `Fix ${view.noContract.length ? 'the rest' : 'it'} in your wallet, then check again. ` : ''}Nothing has been moved.</p>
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

            {!moved && <AddToken label="Add a Soroban token by contract ID" onAdd={onAddToken} />}
          </>
        )}
      </div>

      <span className="flex-1" />
      <div className="s-act flex flex-col gap-2.5">
        {moved && (
          <>
            {!view.closed && <Button primary icon={faDoorClosed} busy={resuming.busy} busyText="Reading the move from testnet…" onClick={onResume}>Close the old account</Button>}
            <Button primary={Boolean(view.closed)} icon={faFolderOpen} disabled={resuming.busy} onClick={onOpenSafe}>Open its safe</Button>
          </>
        )}
        {view && !view.missing && !moved && (
          <>
            {!view.canContinue && <Button icon={faArrowsRotate} busy={loading} busyText="Checking…" onClick={onRefresh}>Check again</Button>}
            <Button primary icon={faArrowRight} disabled={Boolean(blockedReason)} onClick={onNext} aria-describedby={blockedReason ? 'next-why' : undefined}>
              Next: make your keys
            </Button>
            {blockedReason && <small id="next-why" className="text-center text-sm text-muted">{sentence(blockedReason)}.</small>}
          </>
        )}
        {error && !view && <Button icon={faArrowsRotate} busy={loading} busyText="Checking…" onClick={onRefresh}>Try again</Button>}
      </div>
    </Screen>
  );
}
