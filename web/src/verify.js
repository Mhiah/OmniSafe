// Screen 7's result: the migration record (scripts/lib/record.mjs, the same
// one `npm run demo` writes), built from what testnet says after the close,
// and what the screen shows from it: each asset before, in the safe and left
// at the old address, how every XLM is accounted for, and a plain sentence
// for each thing that doesn't add up.
import { buildRecord } from '../../scripts/lib/record.mjs';
import { amountText } from './holdings.js';

/**
 * `m` is buildRecord's input. Its before.tokens may carry `decimals` (7 if
 * not). `unsure`: contracts of tokens the safe holds less of after a reload,
 * for a reason this page can't know (safeAfterMove). Returns { record, pass,
 * onlyMore, onlyUnsure, rows: [{ code, before, inSafe, left, ok }], sum (the
 * XLM accounting, as text), problems }.
 */
export function verifyView(m, { unsure = [] } = {}) {
  const record = buildRecord(m);
  const decimals = new Map(m.before.tokens.map((t) => [t.contract, t.decimals ?? 7]));
  const nlb = record.nothingLeftBehind;
  const closed = nlb.oldAccountClosed;
  const x = record.xlm;
  const text = (v, d = 7) => amountText(BigInt(v), d);
  // The table drops trailing zeros (10,000 rather than 10,000.0000000): the same exact amount, narrower.
  const brief = (v, d = 7) => text(v, d).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');

  const rows = [
    { code: 'XLM', before: brief(x.before), inSafe: brief(x.inSafeAfterMove), left: closed ? 'closed' : 'still open', ok: closed && nlb.xlmInSafe && nlb.everyXlmAccountedFor },
    ...record.assets.map((a) => {
      const d = decimals.get(a.contract);
      return { code: a.code, before: brief(a.before, d), inSafe: brief(a.inSafe, d), left: a.kind === 'classic' && closed ? 'closed' : brief(a.leftInOldAccount, d), ok: a.allMoved };
    }),
  ];

  const problems = [];
  if (!closed) problems.push('the old account is still open on testnet');
  for (const a of record.assets) {
    const d = decimals.get(a.contract);
    // What is still at the old address is also missing from the safe: say it once.
    if (BigInt(a.leftInOldAccount) > 0n) problems.push(`${text(a.leftInOldAccount, d)} ${a.code} is still at the old address`);
    else if (unsure.includes(a.contract)) problems.push(`${text(a.before, d)} ${a.code} moved and the safe holds ${text(a.inSafe, d)}. ${a.code} runs its own code, so after a reload this page can't tell whether you spent some or the token kept a cut`);
    else if (a.inSafe !== a.before) problems.push(`the safe holds ${text(a.inSafe, d)} ${a.code}, not the ${text(a.before, d)} the old account had`);
  }
  if (!nlb.xlmInSafe) problems.push(`the safe holds ${text(x.inSafeAfterMove)} XLM, not the ${text(x.movedToSafe)} that moved`);
  // More XLM than before can only have arrived after the move: it left with
  // the last XLM, so nothing was left behind, but the sums don't match.
  const surplus = BigInt(x.accountedFor) - BigInt(x.before);
  const onlyMore = surplus > 0n && closed && nlb.everyAssetMoved && nlb.xlmInSafe;
  if (onlyMore) problems.push(`${text(surplus)} XLM reached the old account after the move and went with its last XLM when it closed. Everything it held before is accounted for`);
  else if (!nlb.everyXlmAccountedFor) problems.push(`the XLM doesn't add up: ${text(x.accountedFor)} of ${text(x.before)} accounted for`);

  return {
    record,
    pass: nlb.pass,
    onlyMore,
    onlyUnsure: problems.length > 0 && problems.length === record.assets.filter((a) => unsure.includes(a.contract) && a.leftInOldAccount === '0').length,
    rows,
    sum: { before: text(x.before), moved: text(x.movedToSafe), moveFee: text(x.moveFee), sentAtClose: text(x.sentAtClose), closeFee: text(x.closeFee), to: x.sentAtCloseTo, accounted: text(x.accountedFor) },
    problems,
  };
}

/** The file name the record downloads as. */
export const recordFileName = (r) => `omnisafe-record-${r.startedAt.slice(0, 19).replaceAll(':', '-')}Z-${r.safe.slice(0, 8)}.json`;

/** The record as the downloaded file holds it. Public data only: addresses, amounts and hashes. */
export const recordJson = (r) => `${JSON.stringify(r, null, 2)}\n`;
