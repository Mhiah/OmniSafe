// Opening a safe made earlier: from its own address, or from the address of
// the old account it was made for. Everything here is public and read from
// testnet; no key is asked for, and nothing is signed, sent or stored.
import { StrKey, scValToNative, xdr } from '@stellar/stellar-sdk';
import { xlmToken } from '../../scripts/lib/omnisafe.mjs';

/** What was typed: { kind: 'safe' | 'account', address }, or { problem }. */
export function openTarget(input) {
  const address = String(input ?? '').trim();
  if (StrKey.isValidContract(address)) return { kind: 'safe', address };
  if (StrKey.isValidEd25519PublicKey(address)) return { kind: 'account', address };
  if (StrKey.isValidEd25519SecretSeed(address)) return { problem: 'that is a secret key, not an address. Never type it into a website. Use an address that starts with C or G' };
  return { problem: 'not a Stellar address: use your safe\'s C... address, or the old account\'s G... address' };
}

/** Token contracts from a list of addresses, once each, without XLM (always read). */
const tokensOf = (list) => [...new Set(list.map(String))].filter((t) => StrKey.isValidContract(t) && t !== xlmToken());

/** `owner`'s own successful move through `mover` among Horizon's records of its operations: { op, tokens }, or null. */
function findMove(operations, { mover, owner }) {
  for (const op of operations) {
    if (op.type !== 'invoke_host_function' || op.transaction_successful === false || op.source_account !== owner) continue;
    try {
      const args = (op.parameters ?? []).map((p) => p.value);
      const at = (i) => scValToNative(xdr.ScVal.fromXDR(args[i], 'base64'));
      if (args.length !== 10 || at(0) !== mover || String(at(1)) !== 'migrate' || at(2) !== owner) continue;
      return { op, tokens: tokensOf(at(8)) };
    } catch { /* not a call this page can read: not the move */ }
  }
  return null;
}

/**
 * The tokens `owner` moved with `mover`, from Horizon's record of its
 * operations (newest first), or null if no such move is among them. The
 * move's arguments name every token, including those only on Soroban.
 */
export const movedByOwner = (operations, at) => findMove(operations, at)?.tokens ?? null;

/** The hash of that move's transaction, or null. */
export const moveOf = (operations, at) => findMove(operations, at)?.op.transaction_hash ?? null;

/** { owner, tokens } from the mover's `migrated` events ([{ topic, value }], decoded) about `safe`, or null. */
export function movedIntoSafe(events, safe) {
  const e = events.find(({ topic }) => topic[0] === 'migrated' && topic[2] === safe);
  return e ? { owner: topicAddress(e.topic[1]), tokens: tokensOf(e.value.moved.map((m) => m.token)) } : null;
}
const topicAddress = (a) => (StrKey.isValidEd25519PublicKey(a) ? a : null);

export class OpenError extends Error {}

/**
 * Finds the safe `input` names: { safe, owner, tokens, oldOpen }. `owner` and
 * `tokens` are null when testnet no longer says who made it; `oldOpen` is
 * whether the old account still exists. Refuses (OpenError) an address that
 * is not a safe running exactly the code this page was built for.
 *
 * net: { mover, safeWasmHash, safeAddressFor(owner), wasmHashOf(contract),
 * operations(owner), migratedEvents(safe), accountExists(account) }.
 */
export async function findSafe(input, net) {
  const target = openTarget(input);
  if (target.problem) throw new OpenError(target.problem);
  const fromAccount = target.kind === 'account';
  const safe = fromAccount ? await net.safeAddressFor(target.address) : target.address;
  const hash = await net.wasmHashOf(safe);
  if (hash === null) {
    throw new OpenError(fromAccount
      ? 'no safe was made from that account with this version of OmniSafe. Check the address'
      : 'there is no contract at that address on testnet. Check the address');
  }
  if (hash !== net.safeWasmHash) throw new OpenError('that is not a safe made with this version of OmniSafe, so this page won\'t open it');

  // The safe is real. Listing what moved in, and the old account, is extra:
  // if testnet can't say, the safe still opens.
  let owner = fromAccount ? target.address : null;
  let tokens = null;
  if (fromAccount) {
    tokens = await net.operations(owner).then((ops) => movedByOwner(ops, { mover: net.mover, owner })).catch(() => null);
  } else {
    const moved = await net.migratedEvents(safe).then((ev) => movedIntoSafe(ev, safe)).catch(() => null);
    if (moved) ({ owner, tokens } = moved);
  }
  const oldOpen = owner ? await net.accountExists(owner).catch(() => null) : null;
  return { safe, owner, tokens, oldOpen };
}
