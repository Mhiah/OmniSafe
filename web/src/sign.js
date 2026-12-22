// One transaction, start to finish, for screens 5 (the move) and 6 (the
// close): check it, have the wallet sign, note its hash before it is sent
// (so a second one is never signed while the first may still land), send
// it, and say plainly what happened. The network calls are passed in, so
// every outcome is tested offline.
import { TxError, toHex } from '../../scripts/lib/omnisafe.mjs';

/**
 * prepare() builds and checks the transaction ({ tx }); sign(tx) returns it
 * signed; send(signed) is sendAndWait. onStage(name) reports 'check', 'sign'
 * and 'send'; onSigned({ hash, maxTime, bytes }) runs before anything is sent.
 *
 * Returns { status, hash?, problems?, message?, out? } where status is
 * SUCCESS; FAILED, EXPIRED or NOT_ACCEPTED (nothing moved, safe to sign
 * again); UNKNOWN (no definite answer: wait for this same transaction);
 * REFUSED (the check found the signature would allow something else),
 * RESTORE or NOT_BUILT (nothing was signed); or DECLINED (the wallet said no
 * or failed; nothing was sent).
 */
export async function signAndSend({ prepare, sign, send, onStage = () => {}, onSigned = () => {} }) {
  onStage('check');
  let tx;
  try {
    ({ tx } = await prepare());
  } catch (e) {
    if (e instanceof TxError && e.detail?.problems) return { status: 'REFUSED', problems: [...e.detail.problems] };
    if (e instanceof TxError && e.detail?.restoreNeeded) return { status: 'RESTORE' };
    return { status: 'NOT_BUILT' };
  }

  onStage('sign');
  let signed;
  try {
    signed = await sign(tx);
  } catch (e) {
    return { status: 'DECLINED', message: e?.message ?? null };
  }

  const hash = toHex(signed.hash());
  onSigned({ hash, maxTime: Number((signed.innerTransaction ?? signed).timeBounds?.maxTime ?? 0), bytes: signed.toEnvelope().toXDR().length });

  onStage('send');
  try {
    const out = await send(signed);
    return { status: out.status, hash, out };
  } catch (e) {
    if (e instanceof TxError && e.detail?.notApplied) return { status: 'NOT_ACCEPTED', hash };
    return { status: 'UNKNOWN', hash };
  }
}

/**
 * One more look at a transaction with no definite answer: SUCCESS, FAILED,
 * EXPIRED (testnet says it can never land) or UNKNOWN (ask again later).
 * `lookUp` is lookUpTransaction, which decides by testnet's ledgers: this
 * device's clock has no say, since a fast one would call a live transaction
 * expired and let a second be signed.
 */
export async function followUp({ hash, maxTime, lookUp }) {
  let status;
  try {
    status = await lookUp(hash, maxTime);
  } catch {
    return 'UNKNOWN';
  }
  return ['SUCCESS', 'FAILED', 'EXPIRED'].includes(status) ? status : 'UNKNOWN';
}
