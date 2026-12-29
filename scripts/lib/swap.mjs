// Swapping a token the safe holds for another, on Soroswap. Not in the web app.
//
// The safe signs once. That signature covers the swap, with its least amount
// out and its deadline, and the one transfer inside it that pays the pool. The
// network refuses anything else done with it, and the client refuses to sign if
// the exchange asks for anything else (safeAuthProblems, `within`). So a bad
// exchange could take the amount being sold and nothing more.
import { Address, Contract, nativeToScVal } from '@stellar/stellar-sdk';
import { TxError, callAsSafe, read, safeTransferOp } from './omnisafe.mjs';

/** Soroswap's router on testnet: github.com/soroswap/core, public/testnet.contracts.json, read on 2026-12-29. */
export const SOROSWAP_TESTNET = 'CCJUD55AG6W5HAI5LRVNKAE5WDP5XGZBUDS5WNTIVDU7O264UZZE7BRD';

const addr = (a) => new Address(a).toScVal();
const i128 = (n) => nativeToScVal(n, { type: 'i128' });
const route = (sell, buy) => nativeToScVal([new Address(sell), new Address(buy)]);

/** The least to accept for a quote, allowing it to slip by `slip` hundredths of a percent (100 is 1%). */
export function leastOut(quoted, slip) {
  if (!Number.isInteger(slip) || slip < 0 || slip >= 10_000) throw new TxError('the slip must be a whole number from 0 to 9,999');
  if (quoted <= 0n) throw new TxError('the quote must be more than 0');
  return (quoted * BigInt(10_000 - slip) + 9_999n) / 10_000n;
}

/** What the exchange would give for `amount` now, and the pool it would come from. */
export async function swapQuote({ router, sell, buy, amount, reader }) {
  const [amounts, pool] = await Promise.all([
    read(router, 'router_get_amounts_out', [i128(amount), route(sell, buy)], reader),
    read(router, 'router_pair_for', [addr(sell), addr(buy)], reader),
  ]);
  return { out: BigInt(amounts.at(-1)), pool: String(pool) };
}

/** The swap itself: exactly `amount` of `sell` out of the safe, at least `least` of `buy` into it, before `deadline`. */
export const swapOp = ({ router, sell, buy, amount, least, safe, deadline }) => new Contract(router).call(
  'swap_exact_tokens_for_tokens', i128(amount), i128(least), route(sell, buy), addr(safe), nativeToScVal(deadline, { type: 'u64' }),
);

/** Swaps from the safe with one ML-DSA-87 signature. `feePayer` sends it and pays the fee. */
export async function swapFromSafe({ router, sell, buy, amount, least, safe, deadline, pool, key, feePayer }) {
  if (amount <= 0n) throw new TxError('the amount to swap must be more than 0');
  if (least <= 0n) throw new TxError('the least to accept must be more than 0');
  if (sell === buy) throw new TxError('a token can\'t be swapped for itself');
  return callAsSafe({
    safe, key, feePayer,
    op: swapOp({ router, sell, buy, amount, least, safe, deadline }),
    within: [safeTransferOp({ safe, token: sell, to: pool, amount })],
  });
}
