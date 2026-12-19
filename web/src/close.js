// Screen 6's numbers and checks: what closing the old account sends, what it
// removes, what stops it, and whether an address can receive the last XLM.
import { BASE_FEE, StrKey } from '@stellar/stellar-sdk';
import { closeDestinationProblem } from './flow.js';
import { amountText } from './holdings.js';

/**
 * From a fresh inventory of the old account: { exists, amount (what the
 * close sends: all its XLM less the fee), fee, trustlines (codes removed in
 * the same transaction), blockers, canClose }. A close is one transaction:
 * one changeTrust per classic token, then the account merge, each paying
 * the base fee.
 */
export function closeView(inv) {
  if (!inv?.exists) {
    return { exists: false, amount: 0n, fee: 0n, trustlines: [], blockers: ['this account is already closed, or is no longer on testnet'], canClose: false };
  }
  const trustlines = inv.tokens.filter((t) => t.kind === 'classic');
  const fee = BigInt(BASE_FEE) * BigInt(trustlines.length + 1);
  const blockers = [...inv.blockers];
  for (const t of inv.tokens) {
    if (t.balance > 0n) blockers.push(`${amountText(t.balance, t.decimals)} ${t.code} has arrived at the old account since the move: closing now would leave it behind. Send it to your safe first`);
  }
  const amount = inv.xlm - fee;
  if (amount <= 0n) blockers.push('the old account has too little XLM to pay the closing fee');
  return { exists: true, amount, fee, trustlines: trustlines.map((t) => t.code), blockers, canClose: blockers.length === 0 };
}

/** The G... account behind a G... or M... address. */
export const baseAccount = (d) => (d.startsWith('M') ? StrKey.encodeEd25519PublicKey(StrKey.decodeMed25519PublicKey(d).subarray(0, 32)) : d);

/**
 * Why the last XLM can't go to `destination`, or null if it can: the flow's
 * address rules, then whether that account exists on testnet (a close into
 * an account that doesn't exist fails), then whether it asks for a memo,
 * which the close doesn't carry. An M... address needs none (SEP-29).
 * `exists(G)` is accountExists and `needsMemo(G)` is memoRequired.
 */
export async function destinationCheck(destination, oldAccount, exists, needsMemo) {
  const d = String(destination ?? '').trim();
  const problem = closeDestinationProblem(d, oldAccount);
  if (problem) return problem;
  let found, memo;
  try {
    found = await exists(baseAccount(d));
    memo = found && !d.startsWith('M') && await needsMemo(d);
  } catch {
    return 'testnet did not answer, so the address could not be checked. Try again';
  }
  if (!found) return 'that account does not exist on testnet, so it can\'t receive the XLM. Check the address, or fund that account first';
  return memo ? 'that address asks for a memo, which OmniSafe doesn\'t add, so the XLM could be lost. Use an address from your own wallet' : null;
}
