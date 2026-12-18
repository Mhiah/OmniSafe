//! Rechecks a published migration record from the chain, without using any of
//! the code that wrote it.
//!
//! What is proven, and by what:
//!
//! - The move and the close are the transactions with the recorded hashes, and
//!   the old account's own Ed25519 signature is on both. (The hash and the
//!   signature are checked here, so a server can't swap them.)
//! - Both post-quantum keys signed the safe's setup message.
//! - The signature allowed exactly the recorded amounts into exactly this safe.
//!   The mover fails unless each listed token ends at zero, so a successful
//!   move means those amounts left in full.
//! - The old account's XLM before the move, both fees and the final amount,
//!   from Horizon's transaction data, add up with nothing missing.
//! - Right now: the old account is gone, Soroban-only tokens read zero at its
//!   address, and the safe and the mover run the published code.
//!
//! What is taken on trust: Horizon and RPC report results honestly, and a
//! Soroban-only token's own contract does what `transfer` and `balance` say.

use crate::{
    amount::{format_units, parse_units, CLASSIC_DECIMALS},
    chain::ChainTx,
    client::{account_key, instance_key},
    record::{AssetKind, RECORDS_URL},
    safe, AccountAddress, ClassicAsset, Client, ContractAddress, Deployment, Error, Hash32, Holdings, MigrationRecord, MoveCall,
    MoveProblem, Report, Result, Transport,
};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use stellar_xdr::{Transaction, TransactionEnvelope};

/// The highest fee a move may offer before [`review_move`] refuses it: 5 XLM.
/// Real moves on testnet have paid under 1. A transaction can offer up to 429
/// XLM, and a fee is lost for good, so a page could waste the owner's XLM with
/// a move that is otherwise right.
pub const MAX_MOVE_FEE: u32 = 50_000_000;

fn xlm(stroops: i128) -> String {
    format!("{} XLM", format_units(stroops, CLASSIC_DECIMALS))
}

/// Compares two amounts and says what was found.
fn same(r: &mut Report, id: &'static str, claim: &str, recorded: i128, found: Option<i128>) {
    let detail = match found {
        Some(f) if f == recorded => xlm(f),
        Some(f) => format!("the record says {}, the chain says {}", xlm(recorded), xlm(f)),
        None => "testnet's answer does not include it".into(),
    };
    r.check(id, claim, found == Some(recorded), detail);
}

/// The transaction, if it is there, succeeded and carries `by`'s signature.
fn signed<T: Transport>(client: &Client<T>, r: &mut Report, id: &'static str, what: &str, hash: Hash32, by: AccountAddress) -> Result<Option<ChainTx>> {
    let claim = format!("the {what} transaction succeeded, and the old account itself signed it");
    let Some(tx) = client.transaction(hash)? else {
        r.check(id, claim, false, format!("testnet has no transaction {hash}"));
        return Ok(None);
    };
    let problem = if !tx.successful {
        Some("it failed")
    } else if tx.sender() != Some(by) {
        Some("another account sent it")
    } else if !tx.signed_by_sender() {
        Some("the old account's signature is not on it")
    } else {
        None
    };
    r.check(id, claim, problem.is_none(), problem.map_or(format!("{hash} in ledger {}", tx.ledger), String::from));
    Ok(problem.is_none().then_some(tx))
}

/// The transaction as a move, or a failed check that says why it isn't one.
fn decode(r: &mut Report, tx: Option<&Transaction>) -> Option<MoveCall> {
    let call = tx.ok_or_else(|| MoveProblem::NotAMove("it is not a plain transaction".into())).and_then(MoveCall::decode);
    match call {
        Ok(c) => Some(c),
        Err(p) => {
            r.check("move.call", "it is a move through OmniSafe's mover", false, p.to_string());
            None
        }
    }
}

/// What Horizon saw leave `from` in the move, by token contract.
fn balance_changes(op: &Value, from: AccountAddress, safe: ContractAddress) -> Result<BTreeMap<ContractAddress, i128>> {
    let bad = |what: &str| Error::answer("Horizon balance changes", what);
    let mut out = BTreeMap::new();
    for c in op["asset_balance_changes"].as_array().ok_or_else(|| bad("missing"))? {
        let text = |k: &str| c[k].as_str().ok_or_else(|| bad(&format!("no {k}")));
        if text("type")? != "transfer" || text("from")? != from.to_string() || text("to")? != safe.to_string() {
            return Err(bad("something other than a transfer from the old account to the safe"));
        }
        let contract = match text("asset_type")? {
            "native" => ContractAddress::xlm()?,
            _ => ContractAddress::of_asset(&ClassicAsset { code: text("asset_code")?.into(), issuer: text("asset_issuer")?.parse()? })?,
        };
        *out.entry(contract).or_insert(0) += parse_units(text("amount")?, CLASSIC_DECIMALS)?;
    }
    Ok(out)
}

fn check_move<T: Transport>(client: &Client<T>, r: &mut Report, m: &MigrationRecord, d: &Deployment, tx: &ChainTx) -> Result<()> {
    let Some(call) = decode(r, tx.tx()) else { return Ok(()) };
    let derived = call.safe()?;
    r.check("move.safe", "the safe is the only one the mover can make for this account", derived == m.safe && call.owner == m.old_account, derived.to_string());
    let key = |k: &crate::crypto::PublicKey| k.fingerprint().to_string()[..16].to_string();
    r.no_problems(
        "move.keys",
        "both post-quantum keys signed for this safe (ML-DSA-87)",
        &call.key_problems()?,
        format!("main {}…, backup {}…", key(&call.main_key), key(&call.backup_key)),
    );
    let recorded: BTreeMap<_, _> = m.assets.iter().map(|a| (a.contract, a.before.0)).filter(|(_, n)| *n != 0).collect();
    let mut problems: Vec<String> = call.problems(d.mover, Some(&recorded))?.iter().map(ToString::to_string).collect();
    problems.extend(m.assets.iter().filter(|a| !call.tokens.contains(&a.contract)).map(|a| format!("{} is not in the move", a.code)));
    problems.extend(call.tokens.iter().filter(|t| !m.assets.iter().any(|a| a.contract == **t)).map(|t| format!("the move also lists {t}, which the record leaves out")));
    r.no_problems(
        "move.assets",
        "the signature moved every recorded asset in full into the safe, and allowed nothing else",
        &problems,
        format!("{} assets and {}", recorded.len(), xlm(call.xlm_amount)),
    );
    same(r, "move.xlm", "the XLM moved is as recorded", m.xlm.moved_to_safe.0, Some(call.xlm_amount));
    same(r, "move.fee", "the move's fee is as recorded", m.xlm.move_fee.0, Some(tx.fee()));
    same(r, "xlm.before", "the old account's XLM before the move is as recorded", m.xlm.before.0, tx.balance_before);

    let claim = "testnet's own account of the move shows the same classic assets and XLM arriving in the safe";
    let mut seen: BTreeMap<_, _> = m.assets.iter().filter(|a| a.kind == AssetKind::Classic && a.in_safe.0 != 0).map(|a| (a.contract, a.in_safe.0)).collect();
    if m.xlm.in_safe_after_move.0 != 0 {
        seen.insert(ContractAddress::xlm()?, m.xlm.in_safe_after_move.0);
    }
    let ops = client.horizon_list(&format!("/transactions/{}/operations", tx.hash))?;
    match ops.first().map(|op| balance_changes(op, m.old_account, m.safe)) {
        Some(Ok(found)) => r.check("move.arrived", claim, found == seen, format!("{} transfers", found.len())),
        Some(Err(e)) => r.check("move.arrived", claim, false, e.to_string()),
        None => r.check("move.arrived", claim, false, "no operations reported"),
    };
    Ok(())
}

fn check_close(r: &mut Report, m: &MigrationRecord, tx: &ChainTx) -> Result<()> {
    let claim = "the close removed every classic token's trustline (Stellar allows that only at zero) and closed the account";
    let close = match tx.close() {
        Ok(c) => c,
        Err(why) => {
            r.check("close.empty", claim, false, why);
            return Ok(());
        }
    };
    let mut removed = close.removed.iter().map(|a| Ok((ContractAddress::of_asset(a)?, a.code.clone()))).collect::<Result<Vec<_>>>()?;
    let mut recorded: Vec<_> = m.assets.iter().filter(|a| a.kind == AssetKind::Classic).map(|a| (a.contract, a.code.clone())).collect();
    removed.sort();
    recorded.sort();
    let list = |v: &[(ContractAddress, String)]| if v.is_empty() { "none".into() } else { v.iter().map(|(_, c)| c.as_str()).collect::<Vec<_>>().join(", ") };
    let detail = if removed == recorded { format!("trustlines removed: {}", list(&removed)) } else { format!("the record lists {}, the close removed {}", list(&recorded), list(&removed)) };
    r.check("close.empty", claim, removed == recorded, detail);
    r.check("close.to", "the last XLM went to the recorded address", close.destination == m.xlm.sent_at_close_to, close.destination.to_string());
    same(r, "close.xlm", "the last XLM sent is as recorded", m.xlm.sent_at_close.0, Some(close.sent));
    same(r, "close.fee", "the close's fee is as recorded", m.xlm.close_fee.0, Some(tx.fee()));
    Ok(())
}

/// Rechecks `record` against testnet. `Ok` with a failed report means the
/// record is wrong; `Err` means testnet could not be asked.
pub fn verify_record<T: Transport>(client: &Client<T>, record: &MigrationRecord, deployment: &Deployment) -> Result<Report> {
    let (m, d) = (record, deployment);
    let mut r = Report::new(format!("move of {} into {}", m.old_account, m.safe));
    r.no_problems("record.consistent", "the record agrees with itself", &m.contradictions(), "every total and yes/no worked out again");
    r.check("record.complete", "the record says nothing was left behind", m.nothing_left_behind.pass && m.all_checks_passed, format!("{} of its own checks", m.checks.len()));
    let ours = &m.deployment;
    let published = ours.mover == d.mover && ours.mover_wasm_hash == d.mover_wasm_hash && ours.safe_wasm_hash == d.safe_wasm_hash;
    r.check("record.deployment", "it used OmniSafe's published deployment", published, format!("{} ({})", d.release, d.mover));

    let moved = signed(client, &mut r, "move.signed", "move", m.transactions.r#move.hash, m.old_account)?;
    if let Some(tx) = &moved {
        check_move(client, &mut r, m, d, tx)?;
    }
    let closed = signed(client, &mut r, "close.signed", "close", m.transactions.close.hash, m.old_account)?;
    if let Some(tx) = &closed {
        check_close(&mut r, m, tx)?;
    }
    if let (Some(a), Some(b)) = (&moved, &closed) {
        // Nothing may have come in or gone out in between, or it is missing
        // from the record. The balance before the close says so directly.
        let expected = m.xlm.before.0.checked_sub(m.xlm.moved_to_safe.0).and_then(|v| v.checked_sub(m.xlm.move_fee.0));
        let ok = a.ledger <= b.ledger && expected.is_some() && b.balance_before == expected;
        let detail = b.balance_before.map_or("testnet's answer does not include it".into(), |n| format!("{} left when it was closed", xlm(n)));
        r.check("xlm.between", "no XLM came or went between the move and the close", ok, detail);
    }

    let now = client.entries(&[account_key(m.old_account), instance_key(m.safe), instance_key(d.mover)])?;
    r.ledger = Some(now.ledger);
    let gone = now.found[0].is_none();
    r.check("now.closed", "the old account no longer exists", gone, if gone { "not on the ledger" } else { "it is on the ledger" });
    for (i, id, what, want) in [(1, "now.safe", "safe", d.safe_wasm_hash), (2, "now.mover", "mover", d.mover_wasm_hash)] {
        let wasm = now.found[i].as_ref().and_then(safe::instance).and_then(|(_, w)| w);
        r.check(id, format!("the {what} runs the published {what} code"), wasm == Some(want), wasm.map_or("no live contract there".into(), |w| w.to_string()));
    }
    for a in m.assets.iter().filter(|a| a.kind == AssetKind::Soroban) {
        let (zero, detail) = match client.balance(a.contract, m.old_account) {
            Ok(n) => (n == 0, n.to_string()),
            // The contract's own refusal is an answer; a lost connection isn't.
            Err(Error::Simulation { reason, .. }) => (false, format!("its contract won't say: {reason}")),
            Err(e) => return Err(e),
        };
        r.check("now.soroban", format!("{}, which lives only on Soroban, reads zero at the old address", a.code), zero, detail);
    }
    Ok(r)
}

/// Reviews a move before it is signed, or after. With `client`, the amounts
/// are also compared with what the owner holds right now, so a token that
/// would be left behind is found too. Soroban-only tokens the transaction
/// doesn't list can't be discovered by anyone; see [`Holdings`].
pub fn review_move<T: Transport>(client: Option<&Client<T>>, envelope: &TransactionEnvelope, deployment: &Deployment) -> Result<Report> {
    let tx = match envelope {
        TransactionEnvelope::Tx(e) => Some(&e.tx),
        _ => None,
    };
    let mut r = Report::new(format!("transaction {}", Hash32(envelope.hash(crate::network::id().0)?)));
    let Some(call) = decode(&mut r, tx) else { return Ok(r) };
    r.subject = format!("{}, a move of {}", r.subject, call.owner);
    let detail = format!("{} tokens and {} into {}", call.tokens.len(), xlm(call.xlm_amount), call.safe()?);
    r.no_problems("move.only", "its one signature moves assets into the owner's own safe and does nothing else", &call.problems(deployment.mover, None)?, detail);
    let fee = tx.map_or(0, |t| t.fee);
    r.check("move.maxFee", format!("its fee can be no more than {}", xlm(MAX_MOVE_FEE.into())), fee <= MAX_MOVE_FEE, format!("at most {}", xlm(fee.into())));
    let Some(client) = client else { return Ok(r) };
    let h = Holdings::read(client, call.owner, &[])?;
    r.check("owner.exists", "the old account is open", h.exists, if h.exists { h.account.to_string() } else { format!("{} is not on testnet: never opened, or already closed", h.account) });
    if !h.exists {
        return Ok(r);
    }
    let (mut moved, _) = call.authorized()?;
    moved.remove(&ContractAddress::xlm()?); // checked above, against the call's own amount
    let mut problems: Vec<String> = vec![];
    for t in &h.tokens {
        let takes = moved.remove(&t.contract()).unwrap_or(0);
        if takes != t.balance() {
            let show = |n| format_units(n, t.decimals());
            problems.push(format!("{}: the account holds {}, the move takes {}", t.code(), show(t.balance()), show(takes)));
        }
    }
    let classic: BTreeSet<_> = h.tokens.iter().map(|t| t.contract()).collect();
    let others: BTreeSet<_> = call.tokens.iter().chain(moved.keys()).filter(|t| !classic.contains(t)).copied().collect();
    for t in &others {
        let takes = moved.get(t).copied().unwrap_or(0);
        match client.balance(*t, call.owner) {
            Ok(n) if n == takes => {}
            Ok(n) => problems.push(format!("token {t}: the account holds {n} units, the move takes {takes}")),
            Err(Error::Simulation { reason, .. }) => problems.push(format!("token {t} won't say what the account holds: {reason}")),
            Err(e) => return Err(e),
        }
    }
    r.no_problems("move.full", "it takes the full balance of every token the account is known to hold", &problems, format!("{} tokens checked", h.tokens.len() + others.len()));
    Ok(r)
}

/// Reads every record in the public records repo, with its path.
pub fn published_records<T: Transport>(client: &Client<T>) -> Result<Vec<(String, MigrationRecord)>> {
    crate::record::paths_in_index(&client.file(&format!("{RECORDS_URL}README.md"))?)
        .into_iter()
        .map(|p| MigrationRecord::parse(&client.file(&format!("{RECORDS_URL}{p}"))?).map(|r| (p, r)))
        .collect()
}
