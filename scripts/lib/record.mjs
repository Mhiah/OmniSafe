// Migration records: one JSON file per move, published to the data-only repo
// github.com/Mhiah/omnisafe-records. A record says what the old account held,
// where each asset is after the move, the transactions, and whether nothing
// was left behind. It holds public data only: addresses, amounts and hashes.
// Never a seed, secret key or backup code.

export const RECORD_SCHEMA = 'omnisafe-migration-record/1';
export const RECORDS_REPO = 'Mhiah/omnisafe-records';
const EXPLORER = 'https://stellar.expert/explorer/testnet';

const STROOP = /^-?\d+$/;
const amount = (v) => {
  const s = String(v);
  if (!STROOP.test(s)) throw new Error(`not an integer amount: ${s}`);
  return s;
};
const isPublic = (s) => typeof s === 'string' && /^[GC][A-Z2-7]{55}$/.test(s);

/**
 * Builds the record for one migration.
 *
 * `m` is what the demo saw:
 *   network, startedAt, finishedAt, source { tool, repo, commit, dirty },
 *   deployment { mover, safeWasmHash, moverWasmHash, release },
 *   oldAccount, safe,
 *   before { xlm, tokens: [{ code, kind, contract, balance }] },
 *   inSafe { xlm, tokens: { [contract]: balance } }         read right after the move
 *   leftInOld { exists, tokens: { [contract]: balance } }  read after the old account was closed
 *   xlm { moved, moveFee, lastXlm, closeFee, closedTo },
 *   tx { move, close }, checks: [{ check, pass, detail }]
 * Amounts are integers in the token's smallest unit (stroops), as strings or bigints.
 */
export function buildRecord(m) {
  for (const [name, v] of [['oldAccount', m.oldAccount], ['safe', m.safe], ['mover', m.deployment?.mover]]) {
    if (!isPublic(v)) throw new Error(`${name} must be a G... or C... address`);
  }
  for (const [name, v] of [['move', m.tx?.move], ['close', m.tx?.close]]) {
    if (!/^[0-9a-f]{64}$/.test(v ?? '')) throw new Error(`tx.${name} must be a transaction hash`);
  }

  const assets = m.before.tokens.map((t) => {
    const before = BigInt(amount(t.balance));
    const inSafe = BigInt(amount(m.inSafe.tokens[t.contract] ?? 0));
    // A closed account holds no classic tokens; Soroban balances are read on-chain.
    const left = t.kind === 'classic' && m.leftInOld.exists === false
      ? 0n
      : BigInt(amount(m.leftInOld.tokens[t.contract] ?? 0));
    return {
      code: t.code,
      kind: t.kind,
      contract: t.contract,
      before: before.toString(),
      inSafe: inSafe.toString(),
      leftInOldAccount: left.toString(),
      allMoved: inSafe === before && left === 0n,
    };
  });

  const xb = BigInt(amount(m.before.xlm));
  const moved = BigInt(amount(m.xlm.moved));
  const moveFee = BigInt(amount(m.xlm.moveFee));
  const lastXlm = BigInt(amount(m.xlm.lastXlm));
  const closeFee = BigInt(amount(m.xlm.closeFee));
  const xlmInSafe = BigInt(amount(m.inSafe.xlm));
  const accounted = moved + moveFee + lastXlm + closeFee;

  const nothingLeftBehind = {
    oldAccountClosed: m.leftInOld.exists === false,
    everyAssetMoved: assets.every((a) => a.allMoved),
    xlmInSafe: xlmInSafe === moved,
    everyXlmAccountedFor: accounted === xb,
  };
  const pass = Object.values(nothingLeftBehind).every(Boolean);
  const checks = (m.checks ?? []).map((c) => ({ check: c.check, pass: c.pass === true, detail: c.detail ?? '' }));

  return {
    schema: RECORD_SCHEMA,
    network: m.network,
    startedAt: m.startedAt,
    finishedAt: m.finishedAt,
    source: m.source,
    deployment: m.deployment,
    oldAccount: m.oldAccount,
    safe: m.safe,
    assets,
    xlm: {
      before: xb.toString(),
      movedToSafe: moved.toString(),
      inSafeAfterMove: xlmInSafe.toString(),
      moveFee: moveFee.toString(),
      sentAtClose: lastXlm.toString(),
      sentAtCloseTo: m.xlm.closedTo,
      closeFee: closeFee.toString(),
      accountedFor: accounted.toString(),
    },
    transactions: {
      move: { hash: m.tx.move, url: `${EXPLORER}/tx/${m.tx.move}` },
      close: { hash: m.tx.close, url: `${EXPLORER}/tx/${m.tx.close}` },
    },
    nothingLeftBehind: { pass, ...nothingLeftBehind },
    checks,
    allChecksPassed: pass && checks.length > 0 && checks.every((c) => c.pass),
  };
}

/** File name for a record: start time, then the safe's first 8 characters. */
export function recordPath(r) {
  const t = r.startedAt.slice(0, 19).replaceAll(':', '-');
  return `records/${r.startedAt.slice(0, 7)}/${t}Z-${r.safe.slice(0, 8)}.json`;
}

/** One line of the records repo's index table. */
export function indexRow(r, path) {
  const fmt = (s) => {
    const v = BigInt(s);
    const whole = v / 10_000_000n;
    const frac = (v % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '');
    return frac ? `${whole}.${frac}` : `${whole}`;
  };
  const assets = [...r.assets.map((a) => a.code), 'XLM'].join(', ');
  return `| ${r.startedAt.slice(0, 16).replace('T', ' ')} | [\`${r.safe.slice(0, 8)}…\`](${EXPLORER}/contract/${r.safe}) | ${assets} | ${fmt(r.xlm.movedToSafe)} | ${r.nothingLeftBehind.pass ? 'yes' : '**no**'} | [${r.transactions.move.hash.slice(0, 6)}…](${r.transactions.move.url}) | [record](${path}) |`;
}

export const INDEX_HEAD = [
  '| Started (UTC) | Safe | Assets moved | XLM moved | Nothing left behind | Move | Record |',
  '| --- | --- | --- | --- | --- | --- | --- |',
];
