//! The invariant "nothing left behind", checked across many generated
//! accounts: different numbers of classic tokens (trustlines) and Soroban-only
//! tokens, balances from zero to the largest a classic asset allows, and
//! different amounts of XLM kept for fees. After any migration:
//! - the old account holds no token at all, and exactly the XLM it kept;
//! - the safe holds every token in full, and all the XLM that was sent;
//! - nothing was created or lost.
//! Some accounts also get a token that keeps 1 unit back on transfer; then the
//! whole migration must fail and nothing may move at all.
//!
//! Generated with proptest; a failing case is shrunk to the smallest account
//! that breaks the rule. Build the safe first: `stellar contract build`.

extern crate std;

use crate::test::StickyTokenClient;
use crate::{Error, Mover, MoverClient, KEY_LEN, SIG_LEN};
use ml_dsa::{ExpandedSigningKey, MlDsa87};
use omnisafe_demo_token::{DemoToken, DemoTokenClient};
use omnisafe_safe::{setup_msg, CONTEXT};
use proptest::prelude::*;
use proptest::test_runner::{Config, TestRunner};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, Bytes, BytesN, Env, String, Vec,
};
use std::{cell::RefCell, println, vec::Vec as StdVec};

const SAFE_WASM: &[u8] = include_bytes!("../../../target/wasm32v1-none/release/omnisafe_safe.wasm");
const DELAY: u64 = 60;
const CASES: u32 = 96;

#[derive(Debug, Clone)]
struct Account {
    classic: StdVec<i128>,
    soroban: StdVec<i128>,
    xlm: i128,
    keep: i128,
    sticky_at: Option<prop::sample::Index>,
    order: u64,
}

fn balance() -> impl Strategy<Value = i128> {
    prop_oneof![
        Just(0i128),                     // a trustline with nothing in it
        Just(1i128),                     // the smallest unit
        1i128..1_000_000_000_000_000i128,
        Just(i64::MAX as i128),          // the largest classic balance
    ]
}

fn account() -> impl Strategy<Value = Account> {
    (
        prop::collection::vec(balance(), 0..=12),
        prop::collection::vec(balance(), 0..=4),
        1_0000000i128..1_000_000_0000000i128,
        1_0000000i128..=5_0000000i128,
        prop::option::weighted(0.2, any::<prop::sample::Index>()),
        any::<u64>(),
    )
        .prop_map(|(classic, soroban, xlm, keep, sticky_at, order)| Account {
            classic,
            soroban,
            keep: keep.min(xlm),
            xlm,
            sticky_at,
            order,
        })
}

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

/// Shuffles the token list so the order the owner lists tokens in is varied too.
fn shuffle<T>(v: &mut StdVec<T>, mut seed: u64) {
    for i in (1..v.len()).rev() {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        v.swap(i, (seed >> 33) as usize % (i + 1));
    }
}

/// Runs one generated account through a migration and checks the invariant.
/// Returns the number of tokens it held.
fn check(a: &Account) -> Result<usize, TestCaseError> {
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().set_timestamp(1_000_000);
    let issuer = Address::generate(&env);
    let xlm = env.register_stellar_asset_contract_v2(issuer.clone()).address();
    let mover = MoverClient::new(&env, &env.register(Mover, (env.deployer().upload_contract_wasm(SAFE_WASM), xlm.clone())));
    let owner = Address::generate(&env);
    StellarAssetClient::new(&env, &xlm).mint(&owner, &a.xlm);

    // (token, balance the owner holds before the move)
    let mut held: StdVec<(Address, i128)> = StdVec::new();
    for &b in &a.classic {
        let t = env.register_stellar_asset_contract_v2(issuer.clone()).address();
        if b > 0 {
            StellarAssetClient::new(&env, &t).mint(&owner, &b);
        }
        held.push((t, b));
    }
    for (i, &b) in a.soroban.iter().enumerate() {
        let t = env.register(
            DemoToken,
            (Address::generate(&env), 7u32, String::from_str(&env, "Demo"), String::from_str(&env, if i % 2 == 0 { "DSOR" } else { "DEMO" })),
        );
        if b > 0 {
            DemoTokenClient::new(&env, &t).mint(&owner, &b);
        }
        held.push((t, b));
    }
    shuffle(&mut held, a.order);
    let sticky = a.sticky_at.map(|ix| {
        let t = env.register(crate::test::StickyToken, ());
        StickyTokenClient::new(&env, &t).set(&owner, &500);
        let at = ix.index(held.len() + 1);
        held.insert(at, (t.clone(), 500));
        t
    });

    let bal = |t: &Address, who: &Address| TokenClient::new(&env, t).balance(who);
    let (main, backup) = (key(1), key(2));
    let msg = setup_msg(&env, &omnisafe_safe::fingerprint(&env, &public(&env, &main)), &omnisafe_safe::fingerprint(&env, &public(&env, &backup)), DELAY);
    let mut tokens: Vec<Address> = Vec::new(&env);
    for (t, _) in &held {
        tokens.push_back(t.clone());
    }
    let send_xlm = a.xlm - a.keep;
    let safe_addr = mover.safe_address(&owner);
    let result = mover.try_migrate(
        &owner,
        &public(&env, &main),
        &sign(&env, &main, &msg),
        &public(&env, &backup),
        &sign(&env, &backup, &msg),
        &DELAY,
        &tokens,
        &send_xlm,
    );

    if sticky.is_some() {
        // All or nothing: one token that doesn't fully leave stops the whole move.
        prop_assert_eq!(result, Err(Ok(Error::LeftBehind)));
        for (t, before) in &held {
            prop_assert_eq!(bal(t, &owner), *before, "a failed move must move nothing");
        }
        prop_assert_eq!(bal(&xlm, &owner), a.xlm);
        prop_assert_eq!(bal(&xlm, &safe_addr), 0);
        return Ok(held.len());
    }

    let safe = match result {
        Ok(Ok(s)) => s,
        other => return Err(TestCaseError::fail(std::format!("migration failed: {other:?}"))),
    };
    prop_assert_eq!(&safe, &safe_addr, "the safe is at the address shown before the move");
    for (t, before) in &held {
        prop_assert_eq!(bal(t, &owner), 0, "a token was left behind in the old account");
        prop_assert_eq!(bal(t, &safe), *before, "the safe must hold the token in full");
    }
    // The only thing the old account still holds is the XLM it kept for fees.
    prop_assert_eq!(bal(&xlm, &owner), a.keep);
    prop_assert_eq!(bal(&xlm, &safe), send_xlm);
    prop_assert_eq!(bal(&xlm, &owner) + bal(&xlm, &safe), a.xlm, "no XLM created or lost");
    Ok(held.len())
}

#[test]
fn nothing_is_left_behind_in_the_edge_cases() {
    let max = i64::MAX as i128;
    let fixed = [
        ("XLM only, no tokens", Account { classic: StdVec::new(), soroban: StdVec::new(), xlm: 10_0000000, keep: 1_0000000, sticky_at: None, order: 0 }),
        ("every token at zero", Account { classic: std::vec![0; 6], soroban: std::vec![0; 2], xlm: 10_0000000, keep: 5_0000000, sticky_at: None, order: 1 }),
        ("all XLM kept for fees", Account { classic: std::vec![1], soroban: std::vec![1], xlm: 2_0000000, keep: 2_0000000, sticky_at: None, order: 2 }),
        ("largest balances", Account { classic: std::vec![max; 8], soroban: std::vec![max; 4], xlm: max, keep: 1_0000000, sticky_at: None, order: 3 }),
    ];
    for (name, a) in fixed {
        if let Err(e) = check(&a) {
            panic!("{name}: {e}");
        }
        println!("edge case passed: {name}");
    }
}

#[test]
fn nothing_is_left_behind_across_generated_accounts() {
    let mut runner = TestRunner::new(Config { cases: CASES, failure_persistence: None, ..Config::default() });
    let stats = RefCell::new((0u32, 0usize, 0usize, 0u32, 0u32)); // accounts, tokens, most tokens, sticky, empty
    runner
        .run(&account(), |a| {
            let n = check(&a)?;
            let mut s = stats.borrow_mut();
            s.0 += 1;
            s.1 += n;
            s.2 = s.2.max(n);
            s.3 += a.sticky_at.is_some() as u32;
            s.4 += (n == 0) as u32;
            Ok(())
        })
        .unwrap();
    let (accounts, tokens, most, sticky, empty) = *stats.borrow();
    println!(
        "{accounts} generated accounts, {tokens} tokens in all (up to {most} in one account, {empty} with none); \
         {sticky} had a token that holds 1 unit back and moved nothing; every other one left nothing behind"
    );
}
