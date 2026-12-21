// Screen 4's view of the move, from a fresh inventory, the XLM plan (which
// needs the keys) and the issuer checks: what goes into the safe, the most
// the move can charge, what stays for the close, and what still blocks
// signing. Pure: no network, so it is tested offline.
import { DEFAULT_DELAY, DEMO_DELAY, delayWarning } from './flow.js';
import { amountText } from './holdings.js';

const UNITS = [['day', 86_400], ['hour', 3_600], ['minute', 60], ['second', 1]];

/** A recovery delay in words: "7 days", "1 day, 1 hour", "60 seconds". */
export function delayText(seconds) {
  if (seconds === DEMO_DELAY) return '60 seconds';
  const parts = [];
  let left = seconds;
  for (const [unit, size] of UNITS) {
    const n = Math.floor(left / size);
    if (n) parts.push(`${n} ${unit}${n === 1 ? '' : 's'}`);
    left -= n * size;
  }
  return parts.slice(0, 2).join(', ') || '0 seconds';
}

/** The delays offered, longest first. */
export const DELAY_CHOICES = [
  { seconds: 30 * 86_400 },
  { seconds: DEFAULT_DELAY, recommended: true },
  { seconds: 86_400 },
  { seconds: 3_600 },
  { seconds: DEMO_DELAY },
].map((c) => ({ ...c, label: delayText(c.seconds), warning: delayWarning(c.seconds) }));

const sameHoldings = (seen, inv) => {
  if (!seen || String(inv.xlm) !== seen.xlm || inv.tokens.length !== seen.tokens.length) return false;
  return inv.tokens.every((t, i) => seen.tokens[i].contract === t.contract && seen.tokens[i].balance === String(t.balance));
};

/**
 * `inv` is a fresh inventory(), `plan` is planXlm()'s { amount, declaredFee,
 * closeBuffer }, `approvals` checkApprovals()'s { blockers, warnings }, and
 * `seen` the holdings screen 2 showed (the flow's plain copy).
 */
export function reviewView({ inv, plan, safe, approvals = { blockers: [], warnings: [] }, seen }) {
  if (!inv.exists) {
    return { safe, rows: [], feeMax: amountText(0n), staysForClose: amountText(0n), changed: true, warnings: [], canSign: false,
      blockers: ['this account is no longer on testnet; start again with another account'], move: null };
  }
  const blockers = [...inv.blockers, ...approvals.blockers];
  const needed = inv.minBalance + plan.declaredFee + plan.closeBuffer;
  if (inv.xlm < needed) {
    blockers.push(`this account needs ${amountText(needed - inv.xlm)} XLM more to pay the move's fee and keep the reserve; fund it, then check again`);
  } else if (plan.amount <= 0n && inv.tokens.every((t) => t.balance === 0n)) {
    blockers.push('there is nothing to move: no XLM above the reserve and fee, and no tokens with a balance');
  }
  return {
    safe,
    rows: [
      { code: 'XLM', amount: amountText(plan.amount, 7) },
      ...inv.tokens.map((t) => ({ code: t.code, amount: amountText(t.balance, t.decimals) })),
    ],
    feeMax: amountText(plan.declaredFee, 7),
    staysForClose: amountText(inv.minBalance + plan.closeBuffer, 7),
    changed: !sameHoldings(seen, inv),
    warnings: [...approvals.warnings],
    blockers,
    canSign: blockers.length === 0,
    // What the one signature must authorize, and nothing else (checked
    // against the simulation at signing, migrateAuthProblems).
    move: {
      tokens: inv.tokens.map((t) => t.contract),
      amounts: new Map(inv.tokens.map((t) => [t.contract, t.balance])),
      xlmAmount: plan.amount,
      maxFee: plan.declaredFee, // the most shown above: signing stops if it could cost more
    },
  };
}
