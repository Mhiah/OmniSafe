// Screen 7, Nothing left behind: the old address and the safe read back from
// testnet after the close, every asset before and after, how every XLM is
// accounted for (folded away until asked for), both transactions, and the
// migration record to download.
import { useMemo } from 'react';
import {
  faArrowRight, faArrowsRotate, faChevronRight, faCircleCheck, faCircleExclamation, faCircleXmark, faDownload, faFolderOpen, faTriangleExclamation,
} from '@fortawesome/free-solid-svg-icons';
import { recordFileName, recordJson } from '../verify.js';
import { Button, Card, Header, Icon, Notice, Pill, Screen, short } from '../ui.jsx';
import { Problem, TxLink } from './tx.jsx';

const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const BTN = 'flex min-h-[52px] w-full items-center justify-center gap-2.5 glass rounded-btn border border-line px-[18px] font-semibold text-ink';

function AssetRow({ row }) {
  return (
    <li className="flex flex-col gap-1 border-b border-line px-4 py-2 last:border-b-0">
      <div className="flex items-center gap-2">
        <span className={row.ok ? 'text-accent' : 'text-warn'}><Icon icon={row.ok ? faCircleCheck : faCircleXmark} label={row.ok ? 'All moved' : 'Not all moved'} /></span>
        <strong className="flex-1 font-semibold">{row.code}</strong>
        <span className="text-sm text-muted">Old address:</span>
        <span className={`num text-sm whitespace-nowrap ${row.ok ? '' : 'font-semibold text-warn'}`}>{row.left}</span>
      </div>
      <dl className="m-0 flex flex-wrap gap-x-4 text-sm text-muted">
        <div className="flex gap-1.5"><dt>Before</dt><dd className="num m-0 whitespace-nowrap text-ink">{row.before}</dd></div>
        <div className="flex gap-1.5"><dt>In the safe</dt><dd className="num m-0 whitespace-nowrap text-ink">{row.inSafe}</dd></div>
      </dl>
    </li>
  );
}

function Line({ label, value, strong = false }) {
  return (
    <div className={`flex items-baseline gap-3 ${strong ? 'border-t border-line pt-2 font-semibold' : ''}`}>
      <span className="min-w-0 flex-1">{label}</span>
      <span className="num whitespace-nowrap">{value}</span>
    </div>
  );
}

/** view: verifyView(), or null while testnet is read. hashes: { move, close }. */
export function Verify({ address, accountKind, view, loading, error, hashes, onRefresh, onOpenSafe, onNext }) {
  // The record is a few KB of public data, so the link carries it whole: no
  // object URL to create, revoke or lose.
  const file = useMemo(() => (view
    ? { url: `data:application/json;charset=utf-8,${encodeURIComponent(recordJson(view.record))}`, name: recordFileName(view.record) }
    : null), [view]);

  return (
    <Screen label="Nothing left behind">
      <Header onBack={null} accountKind={accountKind} address={address} />

      <div className="s-intro flex flex-col gap-1">
        <small className="text-[12px] font-medium uppercase tracking-[.12em] text-muted">Step 7 of 7</small>
        <h2 className="text-h2 font-bold">Nothing left behind?</h2>
        <p className="text-muted">Read back from testnet just now.</p>
      </div>

      <div className="s-body">
        {error && <Notice icon={faCircleExclamation} title="Couldn't read testnet">{error}</Notice>}
        {loading && !view && <Card><p role="status" className="text-muted">Reading the old address and your safe on testnet…</p></Card>}

        {view && (
          <div aria-busy={loading || undefined} className={`flex flex-col gap-4 md:gap-6 ${loading ? 'opacity-50' : ''}`}>
            {view.pass ? (
              <Card className="flex-row items-center gap-3 border-accent bg-accent-soft">
                <span className="text-accent"><Icon icon={faCircleCheck} /></span>
                <strong className="flex-1 font-semibold text-accent-ink">Nothing left behind</strong>
                <Pill className="border-accent text-accent-ink">Pass</Pill>
              </Card>
            ) : (
              <Problem icon={faTriangleExclamation} title={view.onlyMore ? 'More XLM came in after the move' : view.onlyUnsure ? 'One amount can\'t be confirmed' : 'Something was left behind'}>
                <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm break-words">
                  {view.problems.map((p) => <li key={p}>{sentence(p)}.</li>)}
                </ul>
              </Problem>
            )}

            {view.fromMove && <p className="text-sm text-muted">Your safe doesn't hold exactly what moved in, so it may have been used since. "In the safe" shows what the move itself transferred.</p>}

            <Card flush>
              <ul className="m-0 list-none p-0" aria-label="Each asset, before and after">
                {view.rows.map((r) => <AssetRow key={r.code} row={r} />)}
              </ul>
            </Card>

            <details className="glass group rounded-card border border-line">
              <summary className="flex min-h-[52px] cursor-pointer list-none items-center gap-2 px-4 font-semibold [&::-webkit-details-marker]:hidden">
                <span className="flex-1">How every XLM is accounted for</span>
                <span className="text-muted transition-transform group-open:rotate-90"><Icon icon={faChevronRight} /></span>
              </summary>
              <div className="flex flex-col gap-2 px-4 pb-4">
                <Line label="Moved into the safe" value={view.sum.moved} />
                <Line label="Fee for the move" value={view.sum.moveFee} />
                <Line label={<>Sent at the close to <span className="num">{short(view.sum.to, 4, 4)}</span></>} value={view.sum.sentAtClose} />
                <Line label="Fee for the close" value={view.sum.closeFee} />
                <Line strong label="Together" value={view.sum.accounted} />
                <small className="text-sm text-muted">The old account held <span className="num">{view.sum.before}</span> XLM.</small>
              </div>
            </details>

            <div className="flex flex-col">
              <div className="flex flex-wrap items-center gap-x-2"><span className="w-12 text-sm text-muted">Move</span><TxLink hash={hashes.move} /></div>
              <div className="flex flex-wrap items-center gap-x-2"><span className="w-12 text-sm text-muted">Close</span><TxLink hash={hashes.close} /></div>
            </div>
          </div>
        )}
      </div>

      <span className="flex-1" />
      <div className="s-act flex flex-col gap-2.5">
        {file && (
          <a href={file.url} download={file.name} className={BTN}>
            <Icon icon={faDownload} /><span>Download the record</span>
          </a>
        )}
        {(error || (view && !view.pass)) && <Button icon={faArrowsRotate} busy={loading} busyText="Reading…" onClick={onRefresh}>Check again</Button>}
        {view && !view.pass && <Button icon={faFolderOpen} disabled={loading} onClick={onOpenSafe}>Open your safe</Button>}
        {view?.pass && <Button primary icon={faArrowRight} onClick={onNext}>Next: open your safe</Button>}
      </div>
    </Screen>
  );
}
