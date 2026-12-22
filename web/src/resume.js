// A move that was signed and landed, but whose old account was never closed:
// the page was reloaded, or closed, in between. Nothing about it is stored
// here. What it was signed for is read back from testnet's own record of the
// transaction (moveFromRecord), so the account can be closed and checked as
// if the page had never been left. Reads only.
import { TxError, moveFromRecord } from '../../scripts/lib/omnisafe.mjs';
import { moveOf } from './open.js';

export class ResumeError extends Error {}

/**
 * The past move of `owner` into `safe`: { hash, moved, sorobanTokens }, where
 * `moved` is what screens 6 and 7 need ({ startedAt, before, xlmAmount, safe,
 * resumed, problems }) and `sorobanTokens` the contracts no account listing
 * shows. `problems` is what the one signature allowed beyond the move, found
 * the same way as before signing: none, unless another page signed it.
 *
 * net: { mover, operations(owner), transaction(hash), tokenInfo(contract, holder), wasmHashOf(contract) }.
 */
export async function pastMove(owner, safe, net) {
  const hash = moveOf(await net.operations(owner), { mover: net.mover, owner });
  const unknown = () => new ResumeError('testnet\'s records don\'t show the move that made this safe in a way this page can read, so it can\'t check that nothing was left behind. You can still open the safe');
  if (!hash) throw unknown();
  const record = await net.transaction(hash);
  let m;
  try {
    m = moveFromRecord(record, { mover: net.mover, owner, safe });
  } catch (e) {
    throw e instanceof TxError ? unknown() : e;
  }
  const tokens = await Promise.all([...m.amounts].map(async ([contract, balance]) => {
    const [{ code, decimals }, wasm] = await Promise.all([net.tokenInfo(contract, safe), net.wasmHashOf(contract)]);
    // A contract that runs no uploaded code is a classic asset's own.
    return { code, decimals, contract, balance, kind: wasm === '' ? 'classic' : 'soroban' };
  }));
  return {
    hash,
    moved: { startedAt: m.at, before: { xlm: m.xlmBefore, tokens }, xlmAmount: m.xlmAmount, safe, resumed: true, problems: m.problems },
    sorobanTokens: tokens.filter((t) => t.kind === 'soroban').map((t) => t.contract),
  };
}

/**
 * What a check after a reload can say about the safe. `inSafe` is what it
 * holds now ({ xlm, tokens }). If that is what moved in, it is used as it is.
 * If not, the safe may have been used since, so the amounts the move itself
 * transferred are used, and `same` is false for the page to say so. XLM and
 * classic assets always arrive in full. A Soroban token's own code decides
 * what arrives, so if the safe holds less of one, that is what is used, and
 * its contract is in `unsure`: nothing here can tell a later send from a cut
 * the token kept.
 */
export function safeAfterMove(moved, inSafe) {
  const sent = { xlm: moved.xlmAmount, tokens: Object.fromEntries(moved.before.tokens.map((t) => [t.contract, t.balance])) };
  const same = inSafe.xlm === sent.xlm && moved.before.tokens.every((t) => inSafe.tokens[t.contract] === t.balance);
  if (same) return { same, inSafe, unsure: [] };
  const unsure = moved.before.tokens.filter((t) => t.kind === 'soroban' && inSafe.tokens[t.contract] < t.balance).map((t) => t.contract);
  for (const c of unsure) sent.tokens[c] = inSafe.tokens[c];
  return { same, inSafe: sent, unsure };
}
