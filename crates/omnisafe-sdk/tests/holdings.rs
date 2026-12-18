//! What an account holds and what stops a move: a real account's saved
//! answers, and those answers changed to show each blocker.

mod common;

use common::{deployment, Replay, ACCOUNT, HORIZON, SOROBAN_ONLY};
use omnisafe_sdk::{
    amount::parse_units,
    holdings::{Preflight, Token},
    AccountAddress, Blocker, ContractAddress, Error, Holdings,
};
use serde_json::{json, Value};

fn account() -> AccountAddress {
    ACCOUNT.parse().unwrap()
}
fn plan(t: &Replay) -> Preflight {
    Preflight::read(&t.client(), deployment().mover, account(), &[SOROBAN_ONLY.parse().unwrap()]).unwrap()
}
/// The saved account with a change made to Horizon's answer.
fn with(f: impl Fn(&mut Value)) -> Replay {
    let mut t = Replay::testnet();
    let body = &mut t.0.get_mut(&format!("{HORIZON}/accounts/{ACCOUNT}")).unwrap().1;
    let mut v: Value = serde_json::from_str(body).unwrap();
    f(&mut v);
    *body = v.to_string();
    t
}
fn blockers(t: &Replay) -> Vec<Blocker> {
    Holdings::read(&t.client(), account(), &[]).unwrap().blockers
}

/// Horizon's answer and the saved ledger state were read by different tools
/// at different times; the account did not change, so they must agree.
#[test]
fn a_real_account_is_read_in_full() {
    let p = plan(&Replay::testnet());
    let info: Value = serde_json::from_str(include_str!("../../../contracts/mover/test_fixtures/real-account/account.json")).unwrap();
    let h = &p.holdings;
    assert_eq!(h.tokens.len(), 7);
    for t in info["classicTokens"].as_array().unwrap() {
        let found = h.tokens.iter().find(|x| x.code() == t["code"]).unwrap();
        assert!(matches!(found, Token::Classic { authorized: true, clawback: false, .. }));
        assert_eq!(found.contract().to_string(), t["contract"].as_str().unwrap());
        assert_eq!((found.balance(), found.decimals()), (parse_units(t["amount"].as_str().unwrap(), 7).unwrap(), 7));
    }
    let s = h.tokens.last().unwrap();
    assert!(matches!(s, Token::Soroban { .. }));
    assert_eq!((s.code(), s.contract().to_string(), s.balance()), ("RSOR", SOROBAN_ONLY.into(), 7_770_000_000));
    // 2 + 6 trustlines, half an XLM each.
    assert_eq!((h.exists, h.xlm, h.min_balance), (true, 99_999_999_400, 40_000_000));
    assert_eq!((p.xlm_above_minimum, p.blockers.len(), p.warnings.len()), (99_959_999_400, 0, 0));
    assert_eq!(p.safe, ContractAddress::safe_of(deployment().mover, account()).unwrap());
    // Amounts are text in JSON: numbers would lose digits.
    let v = serde_json::to_value(&p).unwrap();
    assert!(v["holdings"]["tokens"].as_array().unwrap().iter().any(|t| t["balance"] == "9223372036854775807" && t["kind"] == "classic"));
}

#[test]
fn each_thing_that_would_be_left_behind_is_a_blocker() {
    assert_eq!(blockers(&Replay::testnet()), []);
    let add = |b: Value| with(move |v| v["balances"].as_array_mut().unwrap().push(b.clone()));
    assert_eq!(blockers(&add(json!({ "asset_type": "liquidity_pool_shares", "balance": "1.0000000" }))), [Blocker::LiquidityPools { count: 1 }]);
    assert_eq!(blockers(&with(|v| v["data"] = json!({ "name": "eA==" }))), [Blocker::DataEntries { count: 1 }]);
    assert_eq!(blockers(&with(|v| v["signers"] = json!([{}, {}, {}]))), [Blocker::ExtraSigners { count: 2 }]);
    assert_eq!(blockers(&with(|v| v["num_sponsoring"] = json!(1))), [Blocker::Sponsoring]);
    let list = r#"{"_embedded":{"records":[{},{}]}}"#;
    assert_eq!(blockers(&Replay::testnet().answer("/offers?", 200, list)), [Blocker::OpenOffers { count: 2 }]);
    assert_eq!(blockers(&Replay::testnet().answer("/claimable_balances?", 200, list)), [Blocker::UnclaimedBalances { count: 2 }]);
    let owes = with(|v| v["balances"][0]["selling_liabilities"] = json!("1.0000000"));
    assert!(matches!(&blockers(&owes)[..], [Blocker::Liabilities { asset }] if asset == "REUR"));
    for b in blockers(&with(|v| { v["data"] = json!({ "a": "" }); v["num_sponsoring"] = json!(1) })) {
        assert!(!b.to_string().is_empty());
    }
}

#[test]
fn sponsorships_change_the_minimum_balance() {
    let min = |t: &Replay| Holdings::read(&t.client(), account(), &[]).unwrap().min_balance;
    assert_eq!(min(&with(|v| v["num_sponsoring"] = json!(3))), 55_000_000);
    assert_eq!(min(&with(|v| v["num_sponsored"] = json!(2))), 30_000_000);
}

#[test]
fn the_issuers_say_is_reported() {
    let frozen = plan(&with(|v| v["balances"][0]["is_authorized"] = json!(false)));
    assert!(matches!(&frozen.blockers[..], [Blocker::Frozen { code, .. }] if code == "REUR"));
    let clawback = plan(&with(|v| v["balances"][0]["is_clawback_enabled"] = json!(true)));
    assert!(clawback.blockers.is_empty() && clawback.warnings[0].contains("REUR: its issuer can take it back"));

    // The first token's contract says the safe is not approved yet.
    let mut t = Replay::testnet();
    let yes = "\"AAAAAAAAAAE=\"";
    let key = t.0.iter().find(|(k, v)| k.contains("simulateTransaction") && v.1.contains(yes)).map(|(k, _)| k.clone()).unwrap();
    let body = &mut t.0.get_mut(&key).unwrap().1;
    *body = body.replace(yes, "\"AAAAAAAAAAA=\"");
    let p = plan(&t);
    assert!(matches!(&p.blockers[..], [Blocker::NeedsApproval { safe, .. }] if *safe == p.safe), "{:?}", p.blockers);
}

#[test]
fn a_closed_account_still_shows_its_soroban_only_tokens() {
    let mut t = Replay::testnet();
    t.0.insert(format!("{HORIZON}/accounts/{ACCOUNT}"), (404, "{}".into()));
    let h = Holdings::read(&t.client(), account(), &[SOROBAN_ONLY.parse().unwrap()]).unwrap();
    assert_eq!((h.exists, h.xlm, h.tokens.len(), h.tokens[0].balance()), (false, 0, 1, 7_770_000_000));
    assert_eq!(plan(&t).blockers, [Blocker::NoAccount]);
}

#[test]
fn odd_answers_are_errors_never_an_empty_account() {
    let read = |t: &Replay, extra: &[ContractAddress]| Holdings::read(&t.client(), account(), extra);
    for (what, t) in [
        ("no balances", with(|v| drop(v.as_object_mut().unwrap().remove("balances")))),
        ("no signers", with(|v| drop(v.as_object_mut().unwrap().remove("signers")))),
        ("no subentry_count", with(|v| drop(v.as_object_mut().unwrap().remove("subentry_count")))),
        ("no XLM balance", with(|v| v["balances"].as_array_mut().unwrap().retain(|b| b["asset_type"] != "native"))),
        ("unknown kind of balance", with(|v| v["balances"][0]["asset_type"] = json!("something_new"))),
        ("without an amount", with(|v| v["balances"][0]["balance"] = json!(5))),
        ("without a code", with(|v| v["balances"][0]["asset_code"] = json!(null))),
        ("not a list", Replay::testnet().answer("/offers?", 200, "{}")),
        ("not a list", Replay::testnet().answer("/claimable_balances?", 404, "{}")),
        ("HTTP 400", Replay::testnet().answer("/offers?", 400, "{}")),
    ] {
        let e = read(&t, &[]).expect_err(what);
        assert!(e.to_string().contains(what), "{what}: {e}");
    }
    assert!(matches!(read(&Replay::testnet().answer("/offers?", 200, "<html>"), &[]), Err(Error::Json(_))));
    let e = read(&Replay::testnet(), &[ContractAddress::xlm().unwrap()]).unwrap_err();
    assert!(e.to_string().contains("XLM is read from the account itself"));
}

#[test]
fn a_classic_tokens_own_contract_is_not_counted_twice() {
    let reur = "CDWEGY7IAFWHBWZOS3C7GXVAI52PKNZFBTVEH74WZRUTB6UAN4HVAIDA".parse().unwrap();
    assert_eq!(Holdings::read(&Replay::testnet().client(), account(), &[reur, reur]).unwrap().tokens.len(), 6);
}
