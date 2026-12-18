//! The `omnisafe` program itself, offline: what it prints, its exit status,
//! and that it offers nothing that signs, sends or takes a key.

use serde_json::Value;
use std::{
    io::Write,
    process::{Command, Output, Stdio},
};

fn run(args: &[&str], input: &str) -> Output {
    let mut c = Command::new(env!("CARGO_BIN_EXE_omnisafe")).args(args).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap();
    c.stdin.take().unwrap().write_all(input.as_bytes()).unwrap();
    c.wait_with_output().unwrap()
}
fn out(o: &Output) -> String {
    String::from_utf8_lossy(&o.stdout).into_owned()
}
fn err(o: &Output) -> String {
    String::from_utf8_lossy(&o.stderr).into_owned()
}

/// A real move and a real close, from testnet's saved answers.
fn envelope(hash: &str) -> String {
    let saved: Value = serde_json::from_str(include_str!("../../omnisafe-sdk/tests/fixtures/testnet.json")).unwrap();
    let body = saved[format!("GET https://horizon-testnet.stellar.org/transactions/{hash}")][1].as_str().unwrap();
    serde_json::from_str::<Value>(body).unwrap()["envelope_xdr"].as_str().unwrap().into()
}
const MOVE: &str = "87606f4f1dd43d406aa592dd897040ed205097930fc66c05736235de2b76c635";
const CLOSE: &str = "17f02aecb69f346d55f21023306d293caa8c16a2acaf88fcdd8030ea8733870f";

#[test]
fn a_real_move_passes_and_a_close_is_not_a_move() {
    let o = run(&["check-tx", "--offline", "-"], &(envelope(MOVE) + "\n"));
    assert_eq!(o.status.code(), Some(0), "{}", err(&o));
    assert!(out(&o).contains("PASS") && out(&o).contains("1 of 1 checks hold"), "{}", out(&o));
    let o = run(&["check-tx", "--offline", "--json", "-"], &envelope(CLOSE));
    assert_eq!(o.status.code(), Some(1));
    let v: Value = serde_json::from_str(&out(&o)).unwrap();
    assert_eq!((v["pass"].as_bool(), v["checks"][0]["id"].as_str()), (Some(false), Some("move.call")));
}

#[test]
fn what_can_not_be_answered_exits_2() {
    let bad_file = concat!(env!("CARGO_MANIFEST_DIR"), "/Cargo.toml");
    for args in [
        &["inspect", "nonsense"][..], &["plan", "CBIM75RRPRLRTK2A3QTWA2NY3GZNYXR33PMRQDBE63OMFJQZ6EETVQGC"], &["check-tx", "AAAA"], &["check-tx", "--offline", "-"],
        &["verify-record", "no-such-file.json"], &["verify-record", bad_file], &["verify-record"], &["verify-record", "--all", "a.json"], &["send"], &[],
    ] {
        let o = run(args, "");
        assert_eq!(o.status.code(), Some(2), "{args:?}: {}", out(&o));
        assert!(!err(&o).is_empty(), "{args:?} says why");
    }
    let o = run(&["inspect", "nonsense", "--json"], "");
    assert!(serde_json::from_str::<Value>(&out(&o)).unwrap()["error"].as_str().unwrap().contains("nonsense"));
}

#[test]
fn a_secret_key_pasted_by_mistake_is_not_repeated() {
    let secret = format!("S{}", "AB2".repeat(19))[..56].to_string();
    let flag = format!("--token={secret}");
    for args in [&["inspect", &secret][..], &["plan", &secret], &["plan", &flag], &["check-tx", &secret], &["verify-record", &secret], &["status", &secret], &[&secret]] {
        let o = run(args, "");
        assert_eq!(o.status.code(), Some(2));
        assert!(!(out(&o) + &err(&o)).contains(&secret[1..20]), "a secret key was repeated");
        assert!(err(&o).contains("looks like a secret key"));
    }
    let o = run(&["check-tx", "--offline", "-"], &secret);
    assert!(o.status.code() == Some(2) && !(out(&o) + &err(&o)).contains(&secret[1..20]));
}

#[test]
fn there_is_no_way_to_sign_send_or_give_a_key() {
    let help = out(&run(&["--help"], ""));
    let commands: Vec<_> = help.lines().skip_while(|l| !l.starts_with("Commands:")).skip(1).take_while(|l| !l.is_empty()).filter_map(|l| l.split_whitespace().next()).collect();
    assert_eq!(commands, ["inspect", "plan", "check-tx", "status", "verify-record", "help"]);
    for c in &commands[..5] {
        let h = out(&run(&[c, "--help"], "")).to_lowercase();
        for word in ["secret", "seed", "--key", "--sign", "--send", "mainnet"] {
            assert!(!h.contains(word), "{c} mentions {word}");
        }
    }
}
