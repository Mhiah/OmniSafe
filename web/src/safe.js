// Screen 8's checks: what the safe holds, who pays its fees, whether a send
// can go, and whether typed words are the safe's main key. Pure: no network
// and no key material (keys are compared by their public fingerprints).
import { StrKey } from '@stellar/stellar-sdk';
import { parseUnits } from '../../scripts/lib/omnisafe.mjs';
import { amountText } from './holdings.js';

/** Each asset the safe holds, read now: [{ code, contract, decimals, balance, text }], XLM first. */
export function safeView(balances) {
  return balances.map((b) => ({ ...b, text: amountText(b.balance, b.decimals) }));
}

/**
 * Why `address` can't pay the safe's fees, or null if it can. The safe is a
 * contract and can't pay its own; the old account is closed.
 */
export function feeAccountProblem(address, { oldAccount, safe }) {
  if (!StrKey.isValidEd25519PublicKey(address ?? '')) return 'fees are paid by a G... account';
  if (address === oldAccount) return 'that is the old account, which is closed now. Switch your wallet to another account';
  if (address === safe) return 'the safe can\'t pay its own fees';
  return null;
}

/**
 * A send from the safe, checked before any key is asked for: { amount,
 * problem }. `contract` picks the asset from `balances`; `amountText` is as
 * typed; `to` must be a G... or C... address other than the safe.
 */
export function spendCheck({ contract, amountText: typed, to, safe, balances }) {
  const asset = balances.find((b) => b.contract === contract);
  if (!asset) return { amount: 0n, problem: 'pick what to send' };
  let amount;
  try {
    amount = parseUnits(String(typed ?? '').replaceAll(',', ''), asset.decimals);
  } catch (e) {
    return { amount: 0n, problem: e instanceof RangeError ? `${asset.code} has at most ${asset.decimals} decimal places` : 'type an amount, like 25 or 0.5' };
  }
  if (amount <= 0n) return { amount, problem: 'the amount must be more than 0' };
  if (amount > asset.balance) return { amount, problem: `the safe holds ${amountText(asset.balance, asset.decimals)} ${asset.code}` };
  const d = String(to ?? '').trim();
  if (StrKey.isValidMed25519PublicKey(d)) return { amount, problem: 'this page can\'t send to an M... address yet: use a G... or C... address' };
  if (!StrKey.isValidEd25519PublicKey(d) && !StrKey.isValidContract(d)) return { amount, problem: 'not a Stellar address: use a G... or C... address' };
  if (d === safe) return { amount, problem: 'that is the safe itself' };
  return { amount, problem: null };
}

/**
 * Which of the safe's keys a fingerprint (hex) is: 'main', 'backup' or
 * null. `state` is safeState(): its fingerprints are bytes.
 */
export function whichKey(fp, state) {
  const hex = (b) => (b ? [...b].map((x) => x.toString(16).padStart(2, '0')).join('') : null);
  if (fp === hex(state.mainKey)) return 'main';
  if (fp === hex(state.backupKey)) return 'backup';
  return null;
}

/** Why typed words can't approve a send, or null: only the main key spends. */
export function spendKeyProblem(which) {
  if (which === 'main') return null;
  if (which === 'backup') return 'these are your backup key\'s words. Sending needs the main key. Nothing was signed';
  return 'these words are not a key of this safe. Check them against your main key\'s backup. Nothing was signed';
}

/**
 * Why a main key replacement can't go ahead, or null. `typed` is whichKey()
 * for the words typed (only the current main key approves a replacement);
 * `incoming` is whichKey() for the new key, which must be neither of the
 * safe's keys.
 */
export function rotateKeyProblem(typed, incoming) {
  if (typed === 'backup') return 'these are your backup key\'s words. Replacing the main key needs the current main key\'s words. Nothing was signed';
  if (typed !== 'main') return 'these words are not a key of this safe. Type the current main key\'s words. Nothing was signed';
  if (incoming === 'main') return 'the new key is already the main key. Nothing was signed';
  if (incoming === 'backup') return 'the new key is the backup key. Make a different one. Nothing was signed';
  return null;
}
