// The web app's step flow: the eight screens, what each needs before it can
// open, and what each event may change. Pure: no network, no browser, and no
// key material. The state holds only public fingerprints; the keys themselves
// live in keys.js.
import { StrKey } from '@stellar/stellar-sdk';

export const STEPS = ['connect', 'assets', 'keys', 'review', 'sign', 'close', 'verify', 'safe'];
const KEY_NAMES = ['main', 'backup'];

export const DEMO_DELAY = 60; // seconds; for demos only
export const SHORT_DELAY = 86_400; // under one day gets a plain warning
export const DEFAULT_DELAY = 7 * 86_400;
const MAX_DELAY = 10 * 365 * 86_400;

export class FlowError extends Error {}

const HEX32 = /^[0-9a-f]{64}$/;
const isAccount = (a) => typeof a === 'string' && StrKey.isValidEd25519PublicKey(a);

export function initialState() {
  return {
    step: 'connect',
    opened: null, // the address of a safe made earlier, when the page was opened on one
    address: null,
    holdings: null,
    blockers: [],
    keys: { main: { fingerprint: null, checked: false }, backup: { fingerprint: null, checked: false } },
    recoveryDelay: DEFAULT_DELAY,
    reviewed: false,
    resumed: false, // the move was made before this page was loaded: only its close is left
    move: { hash: null, status: null, last: null },
    close: { destination: null, hash: null, status: null },
    nothingLeftBehind: null,
  };
}

/** What `seconds` of recovery delay deserves: null, 'short' (under a day) or 'demo' (the 60-second demo value). */
export function delayWarning(seconds) {
  if (seconds === DEMO_DELAY) return 'demo';
  return seconds < SHORT_DELAY ? 'short' : null;
}

// What each screen needs, beyond everything the screens before it need.
const NEEDS = {
  connect: () => null,
  assets: (s) => (s.address ? null : 'connect a wallet first'),
  keys: (s) => {
    if (!s.holdings) return 'the account\'s holdings have not been read yet';
    return s.blockers.length ? `fix this first: ${s.blockers.join('; ')}` : null;
  },
  review: (s) => {
    const missing = KEY_NAMES.filter((k) => !s.keys[k].checked);
    return missing.length ? `check the ${missing.join(' and ')} key backup first` : null;
  },
  sign: (s) => (s.reviewed ? null : 'confirm the review first'),
  close: (s) => (s.move.status === 'SUCCESS' ? null : 'the move has not succeeded yet'),
  verify: (s) => (s.close.status === 'SUCCESS' ? null : 'the old account has not been closed yet'),
  safe: (s) => (s.nothingLeftBehind === true ? null : 'the "nothing left behind" check has not passed'),
};

const moveStarted = (s) => s.move.hash !== null || s.move.status === 'SUCCESS';

/** Why `step` can't open now, or null if it can. */
export function blockedBy(state, step) {
  const i = STEPS.indexOf(step);
  if (i < 0) return `no such step: ${step}`;
  if (state.opened) return step === 'safe' ? null : 'a safe made earlier is open: go back to the start first';
  if (state.resumed && i < STEPS.indexOf('close')) return 'this account has already moved: go back to the start first';
  if (moveStarted(state) && i < STEPS.indexOf('sign')) return 'the move has been sent, so the earlier steps are closed';
  for (const s of STEPS.slice(state.resumed ? STEPS.indexOf('close') : 0, i + 1)) {
    const why = NEEDS[s](state);
    if (why) return why;
  }
  return null;
}

/**
 * Why `destination` can't receive the old account's last XLM when it closes,
 * or null if it can. OmniSafe adds no memo to the close, so an address that
 * needs one is refused later (destinationCheck), unless it is an M... address.
 */
export function closeDestinationProblem(destination, oldAccount) {
  const d = String(destination ?? '').trim();
  if (StrKey.isValidContract(d)) return 'a contract (C...) address can\'t receive a closing account; use a G... or M... address';
  const ok = StrKey.isValidEd25519PublicKey(d) || StrKey.isValidMed25519PublicKey(d);
  if (!ok) return 'not a Stellar address: use a G... or M... address';
  const base = d.startsWith('M') ? StrKey.encodeEd25519PublicKey(StrKey.decodeMed25519PublicKey(d).subarray(0, 32)) : d;
  if (base === oldAccount) return 'that is the old account itself; choose another address';
  return null;
}

const refuse = (why) => {
  throw new FlowError(why);
};
const lockedAfterMove = (s, what) => {
  if (moveStarted(s)) refuse(`the move has been sent, so ${what} can't change now`);
};
const keyName = (which) => (KEY_NAMES.includes(which) ? which : refuse(`no such key: ${which}`));

/** The state after `event`. Never changes `state`; refuses (FlowError) anything out of order. */
export function next(state, event) {
  const s = structuredClone(state);
  switch (event?.type) {
    case 'reset':
      return initialState();
    case 'open': {
      const why = blockedBy(s, event.step);
      if (why) refuse(why);
      s.step = event.step;
      return s;
    }
    case 'opened': // straight to screen 8, for a safe made earlier (open.js)
      if (s.step !== 'connect') refuse('go back to the start before opening another safe');
      if (!StrKey.isValidContract(event.safe ?? '')) refuse('not a C... safe address');
      return { ...initialState(), step: 'safe', opened: event.safe };
    case 'connected':
      if (s.opened) refuse('a safe made earlier is open: go back to the start first');
      lockedAfterMove(s, 'the account');
      if (!isAccount(event.address)) refuse('not a G... account address');
      return { ...initialState(), address: event.address };
    case 'holdings': {
      lockedAfterMove(s, 'the holdings');
      if (!s.address) refuse('connect a wallet first');
      const { xlm, tokens, blockers } = event.holdings ?? {};
      s.holdings = { xlm: String(xlm), tokens: (tokens ?? []).map((t) => ({ ...t })) };
      s.blockers = (blockers ?? []).map(String);
      return s;
    }
    case 'keyMade': {
      lockedAfterMove(s, 'the keys');
      const k = keyName(event.which);
      if (typeof event.fingerprint !== 'string' || !HEX32.test(event.fingerprint)) refuse('a key fingerprint is 64 hex characters');
      s.keys[k] = { fingerprint: event.fingerprint, checked: false };
      s.reviewed = false;
      return s;
    }
    case 'keyChecked': {
      lockedAfterMove(s, 'the keys');
      const k = keyName(event.which);
      if (!s.keys[k].fingerprint) refuse(`make the ${k} key first`);
      s.keys[k].checked = true;
      return s;
    }
    case 'delay': {
      lockedAfterMove(s, 'the recovery delay');
      const v = event.seconds;
      if (!Number.isInteger(v) || v < DEMO_DELAY || v > MAX_DELAY) refuse(`the recovery delay is a whole number of seconds from ${DEMO_DELAY} to ${MAX_DELAY}`);
      s.recoveryDelay = v;
      s.reviewed = false;
      return s;
    }
    case 'reviewed': {
      lockedAfterMove(s, 'the review');
      const why = blockedBy(s, 'review');
      if (why) refuse(why);
      s.reviewed = true;
      return s;
    }
    case 'resumed': // the move landed earlier (resume.js): straight to closing the old account
      lockedAfterMove(s, 'the account');
      if (s.step !== 'assets') refuse('connect the old account first');
      if (!HEX32.test(event.hash ?? '')) refuse('a transaction hash is 64 hex characters');
      return { ...initialState(), step: 'close', address: s.address, resumed: true, move: { hash: event.hash, status: 'SUCCESS', last: null } };
    case 'moveSent': {
      if (moveStarted(s)) refuse('a move transaction is already out: wait for its answer, never sign a second one');
      const why = blockedBy(s, 'sign');
      if (why) refuse(why);
      if (!HEX32.test(event.hash ?? '')) refuse('a transaction hash is 64 hex characters');
      s.move = { hash: event.hash, status: 'PENDING', last: s.move.last };
      return s;
    }
    case 'moveResult': {
      if (!s.move.hash) refuse('no move transaction is out');
      const st = event.status;
      if (st === 'SUCCESS' || st === 'UNKNOWN' || st === 'PENDING') {
        s.move.status = st;
      } else if (st === 'EXPIRED' || st === 'FAILED' || st === 'NOT_ACCEPTED') {
        // Nothing moved: the same review may be signed again.
        s.move = { hash: null, status: null, last: st };
      } else {
        refuse(`unknown transaction status: ${st}`);
      }
      return s;
    }
    case 'closeResult': {
      const why = blockedBy(s, 'close');
      if (why) refuse(why);
      const problem = closeDestinationProblem(event.destination, s.address);
      if (problem) refuse(problem);
      if (!HEX32.test(event.hash ?? '')) refuse('a transaction hash is 64 hex characters');
      s.close = { destination: event.destination, hash: event.hash, status: event.status };
      return s;
    }
    case 'verified': {
      const why = blockedBy(s, 'verify');
      if (why) refuse(why);
      s.nothingLeftBehind = event.pass === true;
      return s;
    }
    default:
      return refuse(`unknown event: ${event?.type}`);
  }
}
