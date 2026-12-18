//! Every command that asks testnet, run on its saved answers.

#[path = "../../omnisafe-sdk/tests/common/mod.rs"]
mod common;

use clap::Parser;
use common::{Replay, ACCOUNT, HORIZON, SOROBAN_ONLY};
use omnisafe_cli::{run, Answer, Cli};

fn ask(t: &Replay, args: &[&str]) -> Answer {
    let cli = Cli::try_parse_from([&["omnisafe"], args].concat()).unwrap();
    run(&cli, &t.client()).unwrap_or_else(|e| panic!("{args:?}: {e}"))
}

#[test]
fn status_says_what_testnet_runs() {
    let a = ask(&Replay::testnet(), &["status"]);
    assert!(a.good && a.text.contains("6 of 6 checks hold"), "{}", a.text);
    assert_eq!(a.json["checks"][0]["id"], "mover.code");
}

#[test]
fn plan_lists_everything_and_what_blocks_it() {
    let args = ["plan", ACCOUNT, "--token", SOROBAN_ONLY];
    let a = ask(&Replay::testnet(), &args);
    assert!(a.good);
    for part in ["922337203685.4775807", "RSOR", "Up to 9995.9999400 XLM can move", "The other 4.0000000 XLM", "Nothing blocks a full move", "name each one with --token"] {
        assert!(a.text.contains(part), "{part} missing from:\n{}", a.text);
    }
    let a = ask(&Replay::testnet().answer("/offers?", 200, r#"{"_embedded":{"records":[{}]}}"#), &args);
    assert!(!a.good && a.text.contains("Before the move:\n  - 1 open trade offer(s)"), "{}", a.text);
    assert_eq!(a.json["blockers"][0]["kind"], "openOffers");
}

#[test]
fn inspect_tells_an_open_account_a_closed_one_and_a_safe_apart() {
    let a = ask(&Replay::testnet(), &["inspect", ACCOUNT]);
    assert!(a.good && a.text.starts_with(&format!("Account {ACCOUNT}\n")) && a.text.contains("9999.9999400"));
    let mut closed = Replay::testnet();
    closed.0.insert(format!("{HORIZON}/accounts/{ACCOUNT}"), (404, "{}".into()));
    assert!(ask(&closed, &["inspect", ACCOUNT]).text.contains("does not exist on testnet"));
    // Nothing is saved for this address, so nothing is there.
    let nowhere = omnisafe_sdk::ContractAddress([8; 32]).to_string();
    let a = ask(&Replay::testnet(), &["inspect", &nowhere]);
    assert!(!a.good && a.json["exists"] == false);
}

#[test]
fn every_published_record_is_verified_in_one_command() {
    let a = ask(&Replay::testnet(), &["verify-record", "--all"]);
    assert!(a.good, "{}", a.text);
    assert_eq!(a.json["reports"].as_array().unwrap().len(), 3);
    assert_eq!(a.text.matches("21 of 21 checks hold").count(), 2);
    assert_eq!(a.text.matches("20 of 20 checks hold").count(), 1);
    // One bad record among good ones fails the command.
    let mut t = Replay::testnet();
    let fee = t.0.iter_mut().find(|(k, _)| k.contains("CBIM75RR")).unwrap();
    fee.1 .1 = fee.1 .1.replace("\"moveFee\": \"7802614\"", "\"moveFee\": \"7802613\"");
    let a = ask(&t, &["verify-record", "--all"]);
    assert!(!a.good && a.text.contains("FAIL  the move's fee is as recorded"), "{}", a.text);
}

#[test]
fn a_record_can_be_a_link() {
    let link = "https://raw.githubusercontent.com/Mhiah/omnisafe-records/main/records/2026-12/2026-12-17T17-11-48Z-CBIM75RR.json";
    let a = ask(&Replay::testnet(), &["verify-record", link]);
    assert!(a.good && a.json["subject"].as_str().unwrap().contains("CBIM75RR"));
    assert_eq!(a.json["checks"].as_array().unwrap().len(), 21);
}

#[test]
fn an_empty_list_of_records_is_not_a_pass() {
    let t = Replay::testnet().answer("omnisafe-records/main/README.md", 200, "# Nothing here");
    assert!(!ask(&t, &["verify-record", "--all"]).good);
}
