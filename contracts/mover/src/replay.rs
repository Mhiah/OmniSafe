//! Replays a migration against a real testnet account, offline. The ledger
//! state comes from Stellar's history archive (`stellar snapshot create`, run
//! by `npm run snapshot-account`): the account itself, its 6 trustlines, the
//! token contracts, a token that lives only on Soroban, the deployed mover and
//! the safe code, all exactly as they were at one ledger.
//!
//! Two runs on that same state: one with the mover as deployed on testnet,
//! one with the mover built from this repo. Each must leave nothing behind.
//! Only the owner's signature is mocked; the ML-DSA-87 key proofs are real.

extern crate std;

use crate::{Error, Mover, MoverClient, KEY_LEN, SIG_LEN};
use ml_dsa::{ExpandedSigningKey, MlDsa87};
use omnisafe_safe::{fingerprint, setup_msg, SafeClient, CONTEXT};
use serde_json::Value;
use soroban_sdk::{token::TokenClient, Address, Bytes, BytesN, Env, Vec};
use std::{format, println, string::String as StdString, vec::Vec as StdVec};

const SAFE_WASM: &[u8] = include_bytes!("../../../target/wasm32v1-none/release/omnisafe_safe.wasm");
const DIR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/test_fixtures/real-account");
const DELAY: u64 = 86_400;
const XLM_RESERVE: i128 = 5_000_000; // 0.5 XLM per base reserve on testnet

fn key(seed: u8) -> ExpandedSigningKey<MlDsa87> {
    ExpandedSigningKey::from_seed(&[seed; 32].into())
}
fn public(env: &Env, k: &ExpandedSigningKey<MlDsa87>) -> BytesN<KEY_LEN> {
    BytesN::from_array(env, &k.verifying_key().encode().into())
}
fn sign(env: &Env, k: &ExpandedSigningKey<MlDsa87>, msg: &Bytes) -> BytesN<SIG_LEN> {
    let m: StdVec<u8> = msg.iter().collect();
    BytesN::from_array(env, &k.sign_deterministic(&m, CONTEXT).unwrap().encode().into())
}

struct Real {
    env: Env,
    info: Value,
    owner: Address,
    xlm: Address,
    /// (name, token contract) for everything the account holds besides XLM.
    tokens: StdVec<(StdString, Address)>,
}

fn load() -> Real {
    let info: Value = serde_json::from_str(
        &std::fs::read_to_string(format!("{DIR}/account.json")).expect("run `npm run snapshot-account` first"),
    )
    .unwrap();
    let env = Env::from_ledger_snapshot_file(format!("{DIR}/snapshot.json"));
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    let addr = |v: &Value| Address::from_str(&env, v.as_str().unwrap());
    let mut tokens: StdVec<(StdString, Address)> = info["classicTokens"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| (StdString::from(t["code"].as_str().unwrap()), addr(&t["contract"])))
        .collect();
    tokens.push((StdString::from("RSOR (Soroban only)"), addr(&info["sorobanToken"]["contract"])));
    Real { owner: addr(&info["owner"]), xlm: addr(&info["xlmToken"]), tokens, info, env }
}

/// Runs the migration with `mover` and checks that nothing was left behind.
fn migrate_and_check(r: &Real, mover: &MoverClient, label: &str) {
    let env = &r.env;
    let bal = |t: &Address, who: &Address| TokenClient::new(env, t).balance(who);

    // What the account holds, read from the real ledger state. It must be
    // exactly what scripts/snapshot-account.mjs sent on testnet.
    let before: StdVec<i128> = r.tokens.iter().map(|(_, t)| bal(t, &r.owner)).collect();
    let sent: StdVec<i128> = r.info["classicTokens"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| stroops(t["amount"].as_str().unwrap()))
        .chain([r.info["sorobanToken"]["amount"].as_str().unwrap().parse().unwrap()])
        .collect();
    for (((name, _), b), s) in r.tokens.iter().zip(&before).zip(&sent) {
        println!("  {name:<20} {b:>22}");
        assert_eq!(b, s, "{label}: the snapshot's {name} balance is what was sent on testnet");
    }
    let xlm_before = bal(&r.xlm, &r.owner);
    // The account keeps its minimum balance (2 base reserves plus one per
    // trustline) and 1 XLM, as the client leaves for the fee of closing it.
    let trustlines = r.info["classicTokens"].as_array().unwrap().len() as i128;
    let keep = (2 + trustlines) * XLM_RESERVE + 10_000_000;
    let send = xlm_before - keep;
    println!("  {:<20} {xlm_before:>22} (moving {send}, keeping {keep})", "XLM");

    let (main, backup) = (key(1), key(2));
    let msg = setup_msg(env, &fingerprint(env, &public(env, &main)), &fingerprint(env, &public(env, &backup)), DELAY);
    let mut list: Vec<Address> = Vec::new(env);
    for (_, t) in &r.tokens {
        list.push_back(t.clone());
    }
    let expected = mover.safe_address(&r.owner);
    let safe = mover.migrate(
        &r.owner,
        &public(env, &main),
        &sign(env, &main, &msg),
        &public(env, &backup),
        &sign(env, &backup, &msg),
        &DELAY,
        &list,
        &send,
    );
    assert_eq!(safe, expected, "{label}: the safe is where the mover said it would be");

    for ((name, t), b) in r.tokens.iter().zip(&before) {
        assert_eq!(bal(t, &r.owner), 0, "{label}: {name} left behind in the old account");
        assert_eq!(bal(t, &safe), *b, "{label}: the safe must hold all the {name}");
    }
    assert_eq!(bal(&r.xlm, &r.owner), keep, "{label}: the old account keeps only its reserve and the closing fee");
    assert_eq!(bal(&r.xlm, &safe), send, "{label}: the safe holds the XLM sent");
    assert_eq!(SafeClient::new(env, &safe).state().main_key, fingerprint(env, &public(env, &main)));
    println!("{label}: {} tokens and {send} stroops of XLM moved; nothing left behind", r.tokens.len());
}

#[test]
fn a_real_testnet_account_with_the_deployed_mover() {
    let r = load();
    println!("real account {} at ledger {}", r.info["owner"], r.env.ledger().sequence());
    assert_eq!(r.env.ledger().sequence() as u64, r.info["snapshotLedger"].as_u64().unwrap());
    let mover = MoverClient::new(&r.env, &Address::from_str(&r.env, r.info["mover"].as_str().unwrap()));
    migrate_and_check(&r, &mover, "deployed mover");
}

#[test]
fn a_real_testnet_account_with_this_repos_mover() {
    let r = load();
    let wasm = r.env.deployer().upload_contract_wasm(SAFE_WASM);
    let mover = MoverClient::new(&r.env, &r.env.register(Mover, (wasm, r.xlm.clone())));
    migrate_and_check(&r, &mover, "mover from this repo");
}

#[test]
fn the_real_account_cannot_list_xlm_as_move_in_full() {
    let r = load();
    let mover = MoverClient::new(&r.env, &Address::from_str(&r.env, r.info["mover"].as_str().unwrap()));
    let (main, backup) = (key(1), key(2));
    let env = &r.env;
    let msg = setup_msg(env, &fingerprint(env, &public(env, &main)), &fingerprint(env, &public(env, &backup)), DELAY);
    let mut list: Vec<Address> = Vec::new(env);
    list.push_back(r.tokens[0].1.clone());
    list.push_back(r.xlm.clone());
    let res = mover.try_migrate(
        &r.owner, &public(env, &main), &sign(env, &main, &msg), &public(env, &backup), &sign(env, &backup, &msg),
        &DELAY, &list, &0,
    );
    assert_eq!(res, Err(Ok(Error::XlmNotAllowedInFull)));
}

/// "1250.5" -> 12505000000 (7 decimal places, as classic assets use).
fn stroops(amount: &str) -> i128 {
    let (whole, frac) = amount.split_once('.').unwrap_or((amount, ""));
    let frac = format!("{frac:0<7}");
    whole.parse::<i128>().unwrap() * 10_000_000 + frac.parse::<i128>().unwrap()
}
