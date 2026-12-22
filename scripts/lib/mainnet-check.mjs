// Compares the published record of the one mainnet proof run
// (deployments/mainnet.json, deployments/mainnet-proof.json) with what mainnet
// says now. `npm run verify` uses it. It only compares: `chain` does the
// reading, so the tests can hand it a chain that disagrees. No keys, nothing
// signed, nothing sent.

const STEP = {
  move: 'move',
  refused: 'try to spend with the backup key',
  close: 'close the old account into the deployer',
  made: 'create the old account and the issuer',
};

/** "3.3075968" (Horizon, the records) to stroops. */
export function toStroops(text) {
  if (!/^\d+(\.\d{1,7})?$/.test(String(text))) throw new Error(`not an XLM amount: ${text}`);
  const [w, f = ''] = String(text).split('.');
  return BigInt(w) * 10_000_000n + BigInt(f.padEnd(7, '0'));
}

/**
 * `dep` and `proof` are the two published files, `testnet` is
 * deployments/testnet.json and `linked` the mainnet transactions the pages link.
 * `chain` answers from mainnet:
 *   wasmHash(contract)            hex, or null
 *   daysLeft(dep)                 one number per entry, null when archived
 *   tx(hash)                      Horizon's record, or null
 *   effects(hash)                 Horizon's effects of it
 *   exists(account)               true or false
 *   balance(token, holder)        bigint
 *   decodeMove(tx, { mover, owner, safe })   moveFromRecord
 * Returns [{ claim, ok, detail }].
 */
export async function checkMainnetRun({ dep, proof, testnet, linked = [], chain }) {
  const out = [];
  const claim = (text, problems, detail) => out.push({ claim: text, ok: problems.length === 0, detail: problems.join('; ') || detail });
  const step = (name) => {
    const s = proof.steps.find((x) => x.step === name);
    if (!s) throw new Error(`mainnet-proof.json has no step "${name}"`);
    return s;
  };
  const [move, refused, close, made] = [step(STEP.move), step(STEP.refused), step(STEP.close), step(STEP.made)];
  const { safe } = move;
  const { oldAccount: owner, issuer } = made;
  const token = proof.steps.find((s) => s.contract)?.contract;
  const TOKENS = 100n * 10_000_000n; // the 100 PROOF the old account was given

  // 1. The code.
  const [moverHash, safeHash, days] = await Promise.all([chain.wasmHash(dep.mover), chain.wasmHash(safe), chain.daysLeft(dep)]);
  const code = [];
  if (proof.mover !== dep.mover) code.push('the two mainnet files name different movers');
  if (moverHash !== testnet.moverWasmHash) code.push(`the mover runs ${moverHash ?? 'nothing'}`);
  if (safeHash !== testnet.safeWasmHash) code.push(`the safe runs ${safeHash ?? 'nothing'}`);
  claim('the mainnet mover and the safe it made run the same code as testnet', code, dep.mover);
  claim('the mover and the safe code are live on mainnet (not archived)', days.some((d) => d === null) ? ['archived'] : [],
    days.map((d) => `${Math.floor(d)} days left`).join(', '));

  // 2. Every transaction, its outcome and its fee.
  const want = new Map(); // hash -> { ok, fee in stroops, if the files say }
  for (const [name, hash] of Object.entries(dep.transactions)) want.set(hash, { ok: true, fee: toStroops(dep.feesXlm[name]) });
  for (const s of proof.steps) want.set(s.hash, { ok: s !== refused, fee: s.fee === undefined ? null : BigInt(s.fee) });
  if (proof.returned) want.set(proof.returned.hash, { ok: true, fee: toStroops(proof.returned.fee) });
  const recorded = want.size;
  for (const h of linked) if (!want.has(h)) want.set(h, null);
  const seen = new Map(await Promise.all([...want.keys()].map(async (h) => [h, await chain.tx(h)])));
  const txs = [];
  for (const [h, w] of want) {
    const t = seen.get(h);
    if (!t) txs.push(`${h.slice(0, 6)} not found`);
    else if (!w) txs.push(`${h.slice(0, 6)} is linked in the pages but not in the record`);
    else {
      if (t.successful !== w.ok) txs.push(`${h.slice(0, 6)} ${t.successful ? 'succeeded' : 'failed'}`);
      if (w.fee !== null && BigInt(t.fee_charged) !== w.fee) txs.push(`${h.slice(0, 6)} was charged ${t.fee_charged} stroops, not ${w.fee}`);
    }
  }
  claim(`all ${recorded} mainnet transactions happened as recorded: the backup key's spend failed, the rest succeeded and every recorded fee matches`, txs, `${seen.size} found on Horizon`);

  // 3. What the one signature allowed, decoded from the signed transaction.
  const t = seen.get(move.hash);
  const m = t ? chain.decodeMove(t, { mover: dep.mover, owner, safe }) : null;
  const sig = [];
  if (!m) sig.push('the move was not found');
  else {
    sig.push(...m.problems);
    if (t.signatures.length !== 1) sig.push(`${t.signatures.length} signatures`);
    if (m.amounts.size !== 1 || m.amounts.get(token) !== TOKENS) sig.push('the PROOF amount differs from the record');
    if (m.xlmAmount !== BigInt(move.xlmMoved)) sig.push('the XLM amount differs from the record');
  }
  claim('the move carries one signature and it allowed only the move: all 100 PROOF and the recorded XLM, into the safe', sig, `${move.hash.slice(0, 6)}…`);

  // 4. Nothing left behind.
  const [ownerThere, issuerThere, inSafe, effects] = await Promise.all([
    chain.exists(owner), chain.exists(issuer), chain.balance(token, safe), chain.effects(close.hash),
  ]);
  const left = [];
  if (ownerThere) left.push('the old account still exists');
  if (issuerThere) left.push("the token's issuer still exists");
  if (!effects.some((e) => e.type === 'account_removed' && e.account === owner)) left.push('the closing transaction did not remove the old account');
  if (inSafe < TOKENS) left.push(`the safe holds ${inSafe} of ${TOKENS} units of PROOF`);
  const last = effects.filter((e) => e.type === 'account_debited' && e.account === owner && e.asset_type === 'native').reduce((a, e) => a + toStroops(e.amount), 0n);
  const closing = seen.get(close.hash);
  const spent = m && closing ? m.xlmAmount + BigInt(t.fee_charged) + last + BigInt(closing.fee_charged) : null;
  if (spent === null) left.push('the XLM could not be added up');
  else if (spent !== m.xlmBefore) left.push(`${spent} of ${m.xlmBefore} stroops accounted for`);
  claim('nothing was left behind on mainnet: the old account is gone, the safe holds the 100 PROOF and every XLM is accounted for', left,
    m ? `${spent} of ${m.xlmBefore} stroops` : '');
  return out;
}
