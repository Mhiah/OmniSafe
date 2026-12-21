// Screen 2's view of an account, from the library's inventory and issuer
// checks: exact amounts, what stays until the close, and what blocks the
// move. Pure: no network, so it is tested offline.
import { StrKey } from '@stellar/stellar-sdk';
import { fmtUnits, xlmToken } from '../../scripts/lib/omnisafe.mjs';

/** An integer amount with `decimals` places, grouped in thousands. No floating point. */
export function amountText(units, decimals = 7) {
  const [whole, frac] = fmtUnits(BigInt(units), decimals).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac === undefined ? grouped : `${grouped}.${frac}`;
}

const KIND = { classic: 'trustline', soroban: 'Soroban token' };

/**
 * `inv` is inventory()'s result; `approvals` is checkApprovals()'s
 * { blockers, warnings } (empty when there are no classic tokens). `movedTo`
 * is the safe this account already moved into, if it has: it can't move
 * again, so nothing else is worked out about it.
 */
export function holdingsView(inv, approvals = { blockers: [], warnings: [] }, movedTo = null) {
  if (!inv.exists && movedTo) {
    const blockers = ['this account has already moved into a safe, and is closed'];
    return { missing: false, closed: true, movedTo, rows: [], reserve: amountText(0n), blockers: [], warnings: [], canContinue: false, onlyXlm: false, forFlow: { xlm: '0', tokens: [], blockers } };
  }
  if (!inv.exists) {
    const blockers = ['this account is not on testnet yet: fund it with Friendbot, then check again'];
    return { missing: true, movedTo: null, rows: [], reserve: amountText(0n), blockers, warnings: [], canContinue: false, onlyXlm: false, forFlow: { xlm: '0', tokens: [], blockers } };
  }
  const rows = [
    { code: 'XLM', kind: 'native', amount: amountText(inv.xlm, 7), contract: null },
    ...inv.tokens.map((t) => ({ code: t.code, kind: KIND[t.kind] ?? t.kind, amount: amountText(t.balance, t.decimals), contract: t.contract })),
  ];
  const blockers = movedTo ? [] : [...inv.blockers, ...approvals.blockers];
  return {
    missing: false,
    movedTo,
    rows,
    reserve: amountText(inv.minBalance ?? 0n, 7),
    blockers,
    warnings: movedTo ? [] : [...approvals.warnings],
    canContinue: !movedTo && blockers.length === 0,
    onlyXlm: inv.tokens.length === 0,
    noContract: movedTo ? [] : (approvals.noContract ?? []).map((t) => t.code),
    // Plain data for the step flow: strings, no BigInt, no Asset objects.
    forFlow: {
      xlm: String(inv.xlm),
      tokens: inv.tokens.map((t) => ({ kind: t.kind, code: t.code, contract: t.contract, decimals: t.decimals, balance: String(t.balance) })),
      blockers: movedTo ? ['this account has already moved into a safe'] : blockers,
    },
  };
}

/** Why tokens whose own contract nobody has created can't move yet, one sentence each. */
export const noContractBlockers = (tokens) => tokens.map((t) => `${t.code} has no contract on Soroban yet, and only a token with one can move into a safe. It has to be created once, by anyone`);

/** Why `input` can't be added as a Soroban token, or null if it can. */
export function contractIdProblem(input, listed) {
  const id = String(input ?? '').trim();
  if (!StrKey.isValidContract(id)) return 'a token contract ID starts with C and is 56 characters long';
  if (id === xlmToken()) return 'XLM is already counted from the account itself';
  if (listed.includes(id)) return 'that token is already listed';
  return null;
}
