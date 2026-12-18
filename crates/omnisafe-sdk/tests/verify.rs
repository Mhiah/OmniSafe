//! Record checks against testnet's saved answers: the published records hold,
//! and every way of altering a record, or the server's answers, is caught by
//! the check that should catch it.

mod common;

use common::{demo_move, demo_record, deployment, record_files, Replay, HORIZON};
use omnisafe_sdk::{
    amount::Units,
    record::{AssetKind, RECORD_SCHEMA},
    verify::{published_records, review_move, verify_record, MAX_MOVE_FEE},
    Error, MigrationRecord, Report,
};
use proptest::prelude::*;
use serde_json::{json, Value};

fn failures(r: &Report) -> Vec<&'static str> {
    r.failed().map(|c| c.id).collect()
}
fn check(record: &MigrationRecord, testnet: &Replay) -> Report {
    verify_record(&testnet.client(), record, &deployment()).unwrap()
}

#[test]
fn every_published_record_holds() {
    let testnet = Replay::testnet();
    let records = published_records(&testnet.client()).unwrap();
    assert_eq!(records.len(), 3);
    for (path, record) in &records {
        let r = check(record, &testnet);
        assert!(r.pass, "{path}: {:?}", r.failed().collect::<Vec<_>>());
        assert_eq!(r.checks.len(), 20 + record.assets.iter().filter(|a| a.kind == AssetKind::Soroban).count());
    }
}

#[test]
fn published_records_survive_reading_and_writing_unchanged() {
    for text in record_files() {
        let record = MigrationRecord::parse(&text).unwrap();
        assert_eq!(record.schema, RECORD_SCHEMA);
        assert_eq!(serde_json::to_value(&record).unwrap(), serde_json::from_str::<Value>(&text).unwrap());
    }
}

#[test]
fn a_report_is_stable_json() {
    let v = serde_json::to_value(check(&demo_record(), &Replay::testnet())).unwrap();
    assert_eq!(v["schema"], "omnisafe-verification-report/1");
    assert_eq!((&v["network"], &v["pass"]), (&json!("testnet"), &json!(true)));
    assert!(v["ledger"].as_u64().unwrap() > 6_300_000);
    for c in v["checks"].as_array().unwrap() {
        assert!(c["id"].is_string() && c["claim"].is_string() && c["pass"].is_boolean() && c["detail"].is_string());
    }
}

/// Each change also fixes up the record's own totals, as a careful forger
/// would, so only the chain can give it away.
#[test]
fn a_forged_record_that_agrees_with_itself_is_caught_by_the_chain() {
    let good = demo_record();
    let other = MigrationRecord::parse(&record_files()[0]).unwrap();
    assert_ne!(good.safe, other.safe);
    type Forge = fn(&mut MigrationRecord, &MigrationRecord);
    let forgeries: &[(&str, Forge, &[&str])] = &[
        ("a token amount", |r, _| { r.assets[0].before.0 += 1; r.assets[0].in_safe.0 += 1 }, &["move.assets", "move.arrived"]),
        ("the Soroban-only token's amount", |r, _| { r.assets[2].before.0 -= 1; r.assets[2].in_safe.0 -= 1 }, &["move.assets"]),
        ("a token left out", |r, _| drop(r.assets.remove(1)), &["move.assets", "move.arrived", "close.empty"]),
        ("the Soroban-only token left out", |r, _| drop(r.assets.remove(2)), &["move.assets"]),
        ("a token renamed", |r, _| r.assets[0].code = "USDC".into(), &["close.empty"]),
        ("a classic token called Soroban-only", |r, _| r.assets[0].kind = AssetKind::Soroban, &["move.arrived", "close.empty", "now.soroban"]),
        ("XLM moved from one line to another", |r, _| { r.xlm.sent_at_close.0 += 5; r.xlm.close_fee.0 -= 5 }, &["close.xlm", "close.fee"]),
        ("a bigger move and a smaller fee", |r, _| { r.xlm.moved_to_safe.0 += 5; r.xlm.in_safe_after_move.0 += 5; r.xlm.move_fee.0 -= 5 },
            &["move.xlm", "move.fee", "move.arrived"]),
        ("XLM that was never there", |r, _| { r.xlm.before.0 += 7; r.xlm.accounted_for.0 += 7; r.xlm.move_fee.0 += 7 }, &["move.fee", "xlm.before"]),
        ("another destination", |r, _| r.xlm.sent_at_close_to = r.old_account, &["close.to"]),
        ("another safe", |r, o| r.safe = o.safe, &["move.safe", "move.arrived"]),
        ("another old account", |r, o| r.old_account = o.old_account, &["move.signed", "close.signed", "now.soroban"]),
        ("another account's move", |r, o| r.transactions.r#move = o.transactions.r#move.clone(), &["move.signed"]),
        ("the close given as the move", |r, _| r.transactions.r#move = r.transactions.close.clone(), &["move.call"]),
        ("the move given as the close", |r, _| r.transactions.close = r.transactions.r#move.clone(), &["close.empty", "xlm.between"]),
        ("another mover", |r, _| r.deployment.mover = r.safe, &["record.deployment"]),
        ("other safe code", |r, _| r.deployment.safe_wasm_hash = r.deployment.mover_wasm_hash, &["record.deployment"]),
    ];
    for (what, forge, expected) in forgeries {
        let mut record = good.clone();
        forge(&mut record, &other);
        assert_eq!(record.contradictions(), Vec::<String>::new(), "{what}: the forgery should agree with itself");
        let r = check(&record, &Replay::testnet());
        assert!(!r.pass, "{what} was not noticed");
        assert_eq!(&failures(&r), expected, "{what}: {:?}", r.failed().collect::<Vec<_>>());
    }
}

#[test]
fn a_record_that_contradicts_itself_is_caught_without_the_network() {
    type Break = fn(&mut MigrationRecord);
    let cases: &[(&str, Break, &str)] = &[
        ("schema", |r| r.schema = "omnisafe-migration-record/2".into(), "unknown schema"),
        ("network", |r| r.network = "mainnet".into(), "not a testnet record"),
        ("left behind but passing", |r| r.assets[0].left_in_old_account.0 = 1, "TEUR: allMoved says true"),
        ("short in the safe but passing", |r| r.assets[1].in_safe.0 -= 1, "TUSD: allMoved says true"),
        ("failed asset hidden in the summary", |r| { r.assets[0].left_in_old_account.0 = 1; r.assets[0].all_moved = false }, "everyAssetMoved says true"),
        ("a token twice", |r| { let a = r.assets[0].clone(); r.assets.push(a) }, "listed twice"),
        ("sum", |r| r.xlm.move_fee.0 += 1, "accountedFor is"),
        ("lost XLM", |r| r.xlm.before.0 += 1, "everyXlmAccountedFor says true"),
        ("XLM missing in the safe", |r| r.xlm.in_safe_after_move.0 -= 1, "xlmInSafe says true"),
        ("account still open", |r| r.nothing_left_behind.old_account_closed = false, "nothingLeftBehind says true"),
        ("a failed check", |r| r.checks[0].pass = false, "allChecksPassed says true"),
        ("no checks", |r| r.checks.clear(), "allChecksPassed says true"),
        ("a link to somewhere else", |r| r.transactions.close.url = "https://example.com/".into(), "goes elsewhere"),
        ("negative amounts", |r| { r.xlm.close_fee.0 = -1; r.xlm.move_fee.0 += 301 }, "negative XLM amount"),
        ("amounts too large to add", |r| { r.xlm.move_fee.0 = i128::MAX; r.xlm.close_fee.0 = i128::MAX }, "too much"),
    ];
    assert!(demo_record().contradictions().is_empty());
    for (what, change, expected) in cases {
        let mut r = demo_record();
        change(&mut r);
        let found = r.contradictions();
        assert!(found.iter().any(|f| f.contains(expected)), "{what}: {found:?}");
    }
}

#[test]
fn an_honest_record_of_a_failed_move_does_not_pass() {
    let mut r = demo_record();
    r.assets[0].left_in_old_account.0 = 1;
    r.assets[0].all_moved = false;
    r.nothing_left_behind.every_asset_moved = false;
    r.nothing_left_behind.pass = false;
    r.all_checks_passed = false;
    assert!(r.contradictions().is_empty());
    assert_eq!(failures(&check(&r, &Replay::testnet())), ["record.complete"]);
}

#[test]
fn unreadable_records_are_errors_not_passes() {
    let text = &record_files()[0];
    let edit = |f: fn(&mut Value)| {
        let mut v: Value = serde_json::from_str(text).unwrap();
        f(&mut v);
        MigrationRecord::parse(&v.to_string())
    };
    assert!(edit(|_| ()).is_ok());
    for (what, bad) in [
        ("an unknown claim", edit(|v| v["audited"] = json!(true))),
        ("a missing field", edit(|v| drop(v.as_object_mut().unwrap().remove("safe")))),
        ("an amount as a number", edit(|v| v["xlm"]["before"] = json!(100000000000u64))),
        ("an amount with a sign", edit(|v| v["xlm"]["before"] = json!("+100000000000"))),
        ("a decimal amount", edit(|v| v["xlm"]["before"] = json!("1.5"))),
        ("a safe that is an account", edit(|v| v["safe"] = v["oldAccount"].clone())),
        ("an address with a typo", edit(|v| v["safe"] = json!("CD3IYV6A4GD2T4OS77WRSMYQ53GBJ7Q3CZGLG2CTJDI3X7GSEQZN7FV3"))),
        ("a short hash", edit(|v| v["transactions"]["move"]["hash"] = json!("ee4e7d1b"))),
        ("an uppercase hash", edit(|v| v["transactions"]["move"]["hash"] = json!("EE4E7D1BA7D6CE7CFB960A3B8817805B527106EAA9A969C56A9E185CAD75BBC2"))),
    ] {
        assert!(bad.is_err(), "{what}");
    }
    assert!(MigrationRecord::parse("").is_err());
}

// ------------------------------------------------ what the network answers

#[test]
fn a_server_cannot_swap_or_change_a_transaction() {
    let (m, c) = { let t = demo_record().transactions; (t.r#move.hash.to_string(), t.close.hash.to_string()) };
    let testnet = Replay::testnet();
    // Another real transaction in place of the one asked for.
    let close = testnet.0[&format!("{HORIZON}/transactions/{c}")].1.clone();
    let mut swapped = testnet.clone();
    swapped.0.insert(format!("{HORIZON}/transactions/{m}"), (200, close));
    let e = verify_record(&swapped.client(), &demo_record(), &deployment()).unwrap_err();
    assert!(e.to_string().contains("the envelope's hash is"), "{e}");
    let mut empty = testnet;
    empty.0.insert(format!("{HORIZON}/transactions/{m}"), (200, "{}".into()));
    assert!(matches!(verify_record(&empty.client(), &demo_record(), &deployment()), Err(Error::Answer { .. })));
}

#[test]
fn the_live_answers_are_checked_too() {
    let r = demo_record();
    let (m, c) = (r.transactions.r#move.hash, r.transactions.close.hash);
    let one = |t: Replay| failures(&check(&r, &t));
    let t = Replay::testnet;
    let ops = format!("/transactions/{m}/operations");

    let mut missing = t();
    missing.0.insert(format!("{HORIZON}/transactions/{m}"), (404, "{}".into()));
    assert_eq!(one(missing), ["move.signed"]);
    let mut failed = t();
    let close = failed.0.get_mut(&format!("{HORIZON}/transactions/{c}")).unwrap();
    close.1 = close.1.replace("\"successful\": true", "\"successful\": false");
    assert_eq!(one(failed), ["close.signed"]);

    // Horizon's own list of what arrived disagrees, is missing, or shows more.
    assert_eq!(one(t().change(&ops, "\"90.0000000\"", "\"89.0000000\"")), ["move.arrived"]);
    assert_eq!(one(t().change(&ops, "asset_balance_changes", "something_else")), ["move.arrived"]);
    assert_eq!(one(t().change(&ops, "\"type\": \"transfer\"", "\"type\": \"mint\"")), ["move.arrived"]);
    assert_eq!(one(t().answer(&ops, 200, r#"{"_embedded":{"records":[]}}"#)), ["move.arrived"]);
}

#[test]
fn an_answer_without_entries_is_an_error_not_an_empty_ledger() {
    // "The old account is gone" must never come from a broken answer.
    let mut t = Replay::testnet();
    for (k, v) in t.0.iter_mut().filter(|(k, _)| k.contains("getLedgerEntries")) {
        assert!(k.starts_with("POST"));
        v.1 = r#"{"jsonrpc":"2.0","id":1,"result":{"latestLedger":6320208}}"#.into();
    }
    let e = verify_record(&t.client(), &demo_record(), &deployment()).unwrap_err();
    assert!(e.to_string().contains("no entries"), "{e}");
    for (_, v) in t.0.iter_mut().filter(|(k, _)| k.contains("getLedgerEntries")) {
        v.1 = r#"{"jsonrpc":"2.0","id":1,"result":{"latestLedger":6320208,"entries":[]}}"#.into();
    }
    // Nothing on the ledger: the old account is gone, but so are the contracts.
    assert_eq!(failures(&check(&demo_record(), &t)), ["now.safe", "now.mover"]);
}

// ------------------------------------------------------- reviewing a move

#[test]
fn a_move_that_wastes_xlm_on_its_fee_is_refused() {
    let with_fee = |fee| {
        let mut tx = demo_move();
        let stellar_xdr::TransactionEnvelope::Tx(e) = &mut tx else { unreachable!() };
        e.tx.fee = fee;
        failures(&review_move::<Replay>(None, &tx, &deployment()).unwrap())
    };
    assert!(with_fee(MAX_MOVE_FEE).is_empty());
    assert_eq!(with_fee(MAX_MOVE_FEE + 1), ["move.maxFee"]);
    assert_eq!(with_fee(u32::MAX), ["move.maxFee"]);
}

#[test]
fn a_review_passes_offline_and_says_when_the_account_is_gone() {
    let tx = demo_move();
    let r = review_move::<Replay>(None, &tx, &deployment()).unwrap();
    assert!(r.pass && r.checks.len() == 2, "{r:?}");
    let mut t = Replay::testnet();
    t.0.insert(format!("{HORIZON}/accounts/{}", demo_record().old_account), (404, "{}".into()));
    assert_eq!(failures(&review_move(Some(&t.client()), &tx, &deployment()).unwrap()), ["owner.exists"]);
}

/// The account as it was before the demo's move, built from the record.
fn before_the_move(change: impl Fn(&mut Value)) -> Replay {
    let r = demo_record();
    let issuer = "GBSFAQLNYR7XVGRNXDGOYJH3SL55WYUHESV3FFSVM2GS4ASW4QGHHULV";
    let mut v = json!({
        "subentry_count": 2, "signers": [{}], "data": {},
        "balances": [
            { "asset_type": "credit_alphanum4", "asset_code": "TEUR", "asset_issuer": issuer, "balance": "90.0000000" },
            { "asset_type": "credit_alphanum4", "asset_code": "TUSD", "asset_issuer": issuer, "balance": "250.0000000" },
            { "asset_type": "native", "balance": "9999.9999800" },
        ],
    });
    change(&mut v);
    let mut t = Replay::testnet();
    let list = r#"{"_embedded":{"records":[]}}"#.to_string();
    t.0.insert(format!("{HORIZON}/accounts/{}", r.old_account), (200, v.to_string()));
    t.0.insert(format!("{HORIZON}/accounts/{}/offers?limit=200", r.old_account), (200, list.clone()));
    t.0.insert(format!("{HORIZON}/claimable_balances?claimant={}&limit=200", r.old_account), (200, list));
    t
}

#[test]
fn a_live_review_compares_every_balance() {
    // The only simulated balance saved for this account is the Soroban-only
    // token's, read after the move: 0. The move took 1234.5678901, so a review
    // now must say so, and say nothing about the two classic tokens.
    let review = |t: &Replay| review_move(Some(&t.client()), &demo_move(), &deployment()).unwrap();
    let r = review(&before_the_move(|_| ()));
    assert_eq!(failures(&r), ["move.full"]);
    let detail = &r.failed().next().unwrap().detail;
    assert!(detail.contains("holds 0 units, the move takes 12345678901") && !detail.contains("TEUR") && !detail.contains("TUSD"), "{detail}");

    // A classic balance that grew since the transaction was made.
    let r = review(&before_the_move(|v| v["balances"][0]["balance"] = json!("91.0000000")));
    assert!(r.failed().next().unwrap().detail.contains("TEUR: the account holds 91.0000000, the move takes 90.0000000"));
    // A token the transaction doesn't know about would be left behind.
    let r = review(&before_the_move(|v| {
        let mut extra = v["balances"][0].clone();
        extra["asset_code"] = json!("NEWT");
        v["balances"].as_array_mut().unwrap().push(extra);
    }));
    assert!(r.failed().next().unwrap().detail.contains("NEWT: the account holds 90.0000000, the move takes 0.0000000"));
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 256, ..ProptestConfig::default() })]

    /// Whatever the amounts, a record agrees with itself exactly when they
    /// add up, and one stroop off is always noticed.
    #[test]
    fn the_accounting_has_no_blind_spot(parts in proptest::array::uniform4(0i128..1_000_000_000_000_000_000), off in 1i128..1_000_000, which in 0usize..5) {
        let mut r = demo_record();
        let [moved, fee, last, close] = parts;
        let x = &mut r.xlm;
        (x.moved_to_safe, x.in_safe_after_move, x.move_fee, x.sent_at_close, x.close_fee) = (Units(moved), Units(moved), Units(fee), Units(last), Units(close));
        x.before = Units(parts.iter().sum());
        x.accounted_for = x.before;
        prop_assert_eq!(r.contradictions(), Vec::<String>::new());
        let x = &mut r.xlm;
        [&mut x.before, &mut x.in_safe_after_move, &mut x.move_fee, &mut x.sent_at_close, &mut x.close_fee][which].0 += off;
        prop_assert!(!r.contradictions().is_empty());
    }
}
