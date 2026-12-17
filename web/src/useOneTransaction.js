// The page's hold on one transaction at a time (the move, then the close):
// its stage, its outcome, how long the network has been asked, and, with no
// answer yet, asking about that same transaction every 10 seconds. While a
// signed transaction may still land, run() refuses to sign another.
import { useCallback, useEffect, useRef, useState } from 'react';
import { followUp, signAndSend } from './sign.js';

const IDLE = { stage: null, result: null, info: null, startedAt: null, checking: false };
/** Outcomes after which nothing happened on testnet, so signing again is safe. */
export const NOTHING_HAPPENED = ['FAILED', 'EXPIRED', 'NOT_ACCEPTED'];

export function useOneTransaction(lookUp) {
  const [t, setT] = useState(IDLE);
  const [seconds, setSeconds] = useState(0);
  const out = useRef(null); // { hash, maxTime } of a signed transaction that may still land
  const running = useRef(false);
  const checking = useRef(false);
  const onOutcome = useRef(() => {});

  /**
   * prepare, sign, send as for signAndSend. onSigned(info) runs before
   * sending; onOutcome(status, hash) runs for every answer about a signed
   * transaction, including later ones. Returns the result, or null if refused.
   */
  const run = useCallback(async ({ prepare, sign, send, onSigned = () => {}, onOutcome: done = () => {} }) => {
    if (running.current || out.current) return null;
    running.current = true;
    onOutcome.current = done;
    setT({ ...IDLE, stage: 'check' });
    try {
      const result = await signAndSend({
        prepare,
        sign,
        send,
        onStage: (stage) => {
          setT((s) => ({ ...s, stage, startedAt: stage === 'send' ? Date.now() : s.startedAt }));
          if (stage === 'send') setSeconds(0);
        },
        onSigned: (info) => {
          out.current = { hash: info.hash, maxTime: info.maxTime };
          setT((s) => ({ ...s, info }));
          onSigned(info);
        },
      });
      if (NOTHING_HAPPENED.includes(result.status)) out.current = null;
      setT((s) => ({ ...s, stage: null, result }));
      if (result.hash) done(result.status, result.hash);
      return result;
    } finally {
      running.current = false;
    }
  }, []);

  const checkAgain = useCallback(async () => {
    const o = out.current;
    if (!o || checking.current) return;
    checking.current = true;
    setT((s) => ({ ...s, checking: true }));
    const status = await followUp({ hash: o.hash, maxTime: o.maxTime, lookUp });
    checking.current = false;
    if (out.current !== o) return; // let go of meanwhile
    if (NOTHING_HAPPENED.includes(status)) out.current = null;
    setT((s) => ({ ...s, checking: false, result: { ...s.result, status } }));
    if (status !== 'UNKNOWN') onOutcome.current(status, o.hash);
  }, [lookUp]);

  /** Back to idle. Refused while a signed transaction may still land, unless the whole page starts again. */
  const reset = useCallback(({ startAgain = false } = {}) => {
    if (out.current && !startAgain) return false;
    out.current = null;
    setT(IDLE);
    return true;
  }, []);

  const status = t.result?.status;
  useEffect(() => {
    if (status !== 'UNKNOWN') return undefined;
    const i = setInterval(() => { checkAgain(); }, 10_000);
    return () => clearInterval(i);
  }, [status, checkAgain]);

  useEffect(() => {
    if (t.stage !== 'send' && status !== 'UNKNOWN') return undefined;
    const i = setInterval(() => setSeconds(Math.round((Date.now() - (t.startedAt ?? Date.now())) / 1000)), 1000);
    return () => clearInterval(i);
  }, [t.stage, t.startedAt, status]);

  return { ...t, seconds, outstanding: () => out.current !== null, busy: () => running.current, run, checkAgain, reset };
}
