// Shared pieces for every screen: the page frame, buttons, pills and icons.
// One button pair, one card style, one radius scale.
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowLeft, faCircleNotch, faFlask } from '@fortawesome/free-solid-svg-icons';
import { LOGO_BACK_OPACITY, LOGO_PLANES } from './logo.js';

/** An icon beside text. Decorative unless given a label. */
export function Icon({ icon, label, className = '', spin = false }) {
  return label
    ? <FontAwesomeIcon icon={icon} spin={spin} className={className} role="img" aria-label={label} aria-hidden={false} />
    : <FontAwesomeIcon icon={icon} spin={spin} className={className} aria-hidden="true" />;
}

/**
 * The frame every screen sits in: full height, safe-area aware. On a phone
 * it is one column. From 1024 px it is two (app.css, Mia's layout A, split):
 * the title, sentence and buttons on the left, the details on the right.
 * Each screen marks its parts s-head, s-intro, s-body, s-act and s-foot.
 */
export function Screen({ children, label }) {
  return (
    <main
      aria-label={label}
      className="layout-split mx-auto flex min-h-dvh w-full max-w-[560px] flex-col gap-5 px-5 pt-[calc(12px+env(safe-area-inset-top))] pb-[calc(20px+env(safe-area-inset-bottom))] md:gap-6 md:pt-10 md:pb-12"
    >
      {children}
    </main>
  );
}

const BTN = 'flex items-center justify-center gap-2.5 rounded-btn border font-semibold tracking-[-0.01em] transition-[transform,opacity] duration-150 ease-out active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100';

/** fit: as wide as its label and 44 px tall (beside a field), instead of full width and 52 px. */
export function Button({ primary = false, fit = false, icon, busy = false, busyText, children, className = '', ...props }) {
  const look = primary ? 'border-accent bg-accent text-on-accent' : 'border-line bg-card text-ink';
  const size = fit ? 'min-h-11 shrink-0 px-3.5' : 'min-h-[52px] w-full px-[18px]';
  return (
    <button type="button" className={`${BTN} ${size} ${look} ${className}`} disabled={busy || props.disabled} aria-busy={busy || undefined} {...props}>
      {busy ? <Icon icon={faCircleNotch} spin /> : icon && <Icon icon={icon} />}
      <span>{busy && busyText ? busyText : children}</span>
    </button>
  );
}

export function Pill({ icon, children, className = '' }) {
  return (
    <span className={`inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-card px-[11px] text-[12px] font-medium uppercase tracking-[.12em] text-muted max-[359px]:tracking-[.06em] ${className}`}>
      {icon && <Icon icon={icon} />}{children}
    </span>
  );
}

export const TestnetPill = () => <Pill icon={faFlask}>Testnet</Pill>;

/** OmniSafe's logo, the Sliding O, on its green square (web/src/logo.js). Decorative: the name is beside it. */
export function Logo({ size = 28 }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" className="flex-none">
      <rect width="64" height="64" rx="14" fill="var(--color-accent)" />
      <svg x="14" y="14" width="36" height="36" viewBox="0 0 24 24">
        <path fill="var(--color-on-accent)" d={LOGO_PLANES.front} />
        <path fill="var(--color-on-accent)" fillOpacity={LOGO_BACK_OPACITY} d={LOGO_PLANES.back} />
      </svg>
    </svg>
  );
}

/**
 * The top row of every screen after Connect: back, then which account and
 * network. The address hides where the row has no room for it (below 360 px,
 * or 480 px beside Test account); Testnet and Test account always show.
 */
export function Header({ onBack, backLabel, accountKind, address }) {
  return (
    <header className="s-head flex min-h-11 items-center gap-2">
      {onBack && (
        <button type="button" onClick={onBack} aria-label={backLabel} className="-ml-2.5 grid size-11 shrink-0 place-items-center rounded-btn text-lg">
          <Icon icon={faArrowLeft} />
        </button>
      )}
      <span className="flex-1" />
      {accountKind === 'test' && <Pill>Test account</Pill>}
      {address && <span className={`hidden ${accountKind === 'test' ? 'min-[480px]:contents' : 'min-[360px]:contents'}`}><Pill><span className="num">{short(address, 4, 4)}</span></Pill></span>}
      <TestnetPill />
    </header>
  );
}

/** flush: no padding or gap, for a list whose rows carry their own. */
export function Card({ children, className = '', flush = false, ...props }) {
  const inner = flush ? '' : 'gap-3.5 p-4';
  return <section className={`flex flex-col rounded-card border border-line bg-card ${inner} ${className}`} {...props}>{children}</section>;
}

export const CardTitle = ({ children }) => <h3 className="text-[12px] font-medium uppercase tracking-[.12em] text-muted">{children}</h3>;

/** A warning or error box: colour plus a word, never colour alone. */
export function Notice({ icon, title, children }) {
  return (
    <div role="alert" className="flex gap-3 rounded-card bg-warn-soft p-4 text-warn">
      {icon && <span className="pt-0.5"><Icon icon={icon} /></span>}
      <div className="flex flex-col gap-1">
        <strong className="font-semibold">{title}</strong>
        <p className="text-sm">{children}</p>
      </div>
    </div>
  );
}

/** G…ABCD style shortening for addresses and hashes. */
export const short = (s, head = 4, tail = 4) => (s && s.length > head + tail + 1 ? `${s.slice(0, head)}…${s.slice(-tail)}` : s);
