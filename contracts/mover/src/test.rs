//! Tests for the mover. They deploy the real safe Wasm, so build it first:
//! `stellar contract build`, then `cargo test`.

extern crate std;

use crate::{Error, Mover, MoverClient, KEY_LEN, SIG_LEN};
use ml_dsa::{ExpandedSigningKey, MlDsa87};
use omnisafe_safe::{setup_msg, SafeClient, SafeSignature, CONTEXT};
use omnisafe_demo_token::{DemoToken, DemoTokenClient};
use soroban_sdk::{
    auth::Context,
    contract, contractimpl,
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec, Address, Bytes, BytesN, Env, IntoVal, String, Vec,
};
use std::{println, vec::Vec as StdVec};

const SAFE_WASM: &[u8] = include_bytes!("../../../target/wasm32v1-none/release/omnisafe_safe.wasm");
const DELAY: u64 = 60;

struct Key(ExpandedSigningKey<MlDsa87>);

impl Key {
    fn new(seed: u8) -> Self {
        Key(ExpandedSigningKey::from_seed(&[seed; 32].into()))
    }
    fn public(&self, env: &Env) -> BytesN<KEY_LEN> {
        BytesN::from_array(env, &self.0.verifying_key().encode().into())
    }
    fn sign(&self, env: &Env, msg: &Bytes) -> BytesN<SIG_LEN> {
        let m: StdVec<u8> = msg.iter().collect();
        BytesN::from_array(
            env,
            &self
                .0
                .sign_deterministic(&m, CONTEXT)
                .unwrap()
                .encode()
                .into(),
        )
    }
    fn fp(&self, env: &Env) -> BytesN<32> {
        omnisafe_safe::fingerprint(env, &self.public(env))
    }
}

struct Setup<'a> {
    env: Env,
    mover: MoverClient<'a>,
    xlm: Address,
    usdc: Address,
    eurc: Address,
    owner: Address,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().set_timestamp(1_000_000);
    let issuer = Address::generate(&env);
    let xlm = env
        .register_stellar_asset_contract_v2(issuer.clone())
        .address();
    let usdc = env
        .register_stellar_asset_contract_v2(issuer.clone())
        .address();
    let eurc = env.register_stellar_asset_contract_v2(issuer).address();
    let wasm = env.deployer().upload_contract_wasm(SAFE_WASM);
    let mover_id = env.register(Mover, (wasm, xlm.clone()));
    let owner = Address::generate(&env);
    StellarAssetClient::new(&env, &xlm).mint(&owner, &1_000_0000000);
    StellarAssetClient::new(&env, &usdc).mint(&owner, &250_0000000);
    StellarAssetClient::new(&env, &eurc).mint(&owner, &90_0000000);
    Setup {
        mover: MoverClient::new(&env, &mover_id),
        env,
        xlm,
        usdc,
        eurc,
        owner,
    }
}

impl<'a> Setup<'a> {
    fn bal(&self, token: &Address, who: &Address) -> i128 {
        TokenClient::new(&self.env, token).balance(who)
    }
    fn proofs(
        &self,
        main: &Key,
        backup: &Key,
    ) -> (
        BytesN<KEY_LEN>,
        BytesN<SIG_LEN>,
        BytesN<KEY_LEN>,
        BytesN<SIG_LEN>,
    ) {
        let msg = setup_msg(&self.env, &main.fp(&self.env), &backup.fp(&self.env), DELAY);
        (
            main.public(&self.env),
            main.sign(&self.env, &msg),
            backup.public(&self.env),
            backup.sign(&self.env, &msg),
        )
    }
    fn migrate(&self, main: &Key, backup: &Key, tokens: Vec<Address>, xlm_amount: i128) -> Address {
        let (mk, ms, bk, bs) = self.proofs(main, backup);
        self.mover.migrate(
            &self.owner,
            &mk,
            &ms,
            &bk,
            &bs,
            &DELAY,
            &tokens,
            &xlm_amount,
        )
    }
}

#[test]
fn one_call_creates_the_safe_and_moves_everything() {
    let t = setup();
    let env = &t.env;
    let (main, backup) = (Key::new(1), Key::new(2));
    let predicted = t.mover.safe_address(&t.owner);
    let keep = 1_5000000; // what a real account keeps as its minimum balance
    let safe = t.migrate(
        &main,
        &backup,
        vec![env, t.usdc.clone(), t.eurc.clone()],
        1_000_0000000 - keep,
    );

    assert_eq!(
        safe, predicted,
        "the client can show the address before the move"
    );
    assert_eq!((t.bal(&t.usdc, &t.owner), t.bal(&t.eurc, &t.owner)), (0, 0));
    assert_eq!(t.bal(&t.xlm, &t.owner), keep);
    assert_eq!(
        (
            t.bal(&t.usdc, &safe),
            t.bal(&t.eurc, &safe),
            t.bal(&t.xlm, &safe)
        ),
        (250_0000000, 90_0000000, 1_000_0000000 - keep)
    );
    let st = SafeClient::new(env, &safe).state();
    assert_eq!((st.main_key, st.backup_key), (main.fp(env), backup.fp(env)));
}

#[test]
fn the_new_safe_accepts_only_the_main_key() {
    let t = setup();
    let env = &t.env;
    let (main, backup) = (Key::new(1), Key::new(2));
    let safe = t.migrate(&main, &backup, vec![env, t.usdc.clone()], 0);
    let p = BytesN::from_array(env, &[4; 32]);
    let ctx = Vec::<Context>::new(env);
    let good = SafeSignature {
        public_key: main.public(env),
        signature: main.sign(env, &p.clone().into()),
    };
    assert!(env
        .try_invoke_contract_check_auth::<omnisafe_safe::Error>(&safe, &p, good.into_val(env), &ctx)
        .is_ok());
    let old_owner_style = SafeSignature {
        public_key: backup.public(env),
        signature: backup.sign(env, &p.clone().into()),
    };
    assert!(env
        .try_invoke_contract_check_auth::<omnisafe_safe::Error>(
            &safe,
            &p,
            old_owner_style.into_val(env),
            &ctx
        )
        .is_err());
}

#[test]
fn xlm_cannot_be_moved_in_full() {
    let t = setup();
    let env = &t.env;
    let (mk, ms, bk, bs) = t.proofs(&Key::new(1), &Key::new(2));
    let r = t.mover.try_migrate(
        &t.owner,
        &mk,
        &ms,
        &bk,
        &bs,
        &DELAY,
        &vec![env, t.xlm.clone()],
        &0,
    );
    assert_eq!(r, Err(Ok(Error::XlmNotAllowedInFull)));
    assert_eq!(t.bal(&t.xlm, &t.owner), 1_000_0000000);
}

#[test]
fn bad_key_proof_moves_nothing() {
    let t = setup();
    let env = &t.env;
    let (main, backup) = (Key::new(1), Key::new(2));
    let msg = setup_msg(env, &main.fp(env), &backup.fp(env), DELAY);
    let wrong = Key::new(3).sign(env, &msg);
    let r = t.mover.try_migrate(
        &t.owner,
        &main.public(env),
        &main.sign(env, &msg),
        &backup.public(env),
        &wrong,
        &DELAY,
        &vec![env, t.usdc.clone()],
        &10,
    );
    assert!(r.is_err());
    assert_eq!(t.bal(&t.usdc, &t.owner), 250_0000000);
}

#[test]
fn needs_the_owners_signature() {
    let t = setup();
    let env = &t.env;
    let (mk, ms, bk, bs) = t.proofs(&Key::new(1), &Key::new(2));
    env.set_auths(&[]);
    let r = t.mover.try_migrate(
        &t.owner,
        &mk,
        &ms,
        &bk,
        &bs,
        &DELAY,
        &vec![env, t.usdc.clone()],
        &0,
    );
    assert!(r.is_err());
    assert_eq!(t.bal(&t.usdc, &t.owner), 250_0000000);
}

#[test]
fn one_safe_per_owner() {
    let t = setup();
    let env = &t.env;
    t.migrate(&Key::new(1), &Key::new(2), vec![env, t.usdc.clone()], 0);
    let (mk, ms, bk, bs) = t.proofs(&Key::new(3), &Key::new(4));
    let r = t.mover.try_migrate(
        &t.owner,
        &mk,
        &ms,
        &bk,
        &bs,
        &DELAY,
        &vec![env, t.eurc.clone()],
        &0,
    );
    assert!(
        r.is_err(),
        "a second safe for the same owner must be refused"
    );
    assert_eq!(t.bal(&t.eurc, &t.owner), 90_0000000);
}

// ------------------------------------------------ tokens that live only on Soroban

/// Test only: a token whose `transfer` keeps 1 unit back, like a buggy or
/// hostile token. The mover must notice the remainder and move nothing.
#[contract]
pub struct StickyToken;

#[contractimpl]
impl StickyToken {
    pub fn set(env: Env, id: Address, amount: i128) {
        env.storage().persistent().set(&id, &amount);
    }
    pub fn balance(env: Env, id: Address) -> i128 {
        env.storage().persistent().get(&id).unwrap_or(0)
    }
    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        let s = env.storage().persistent();
        let have: i128 = s.get(&from).unwrap_or(0);
        let got: i128 = s.get(&to).unwrap_or(0);
        s.set(&from, &(have - amount + 1));
        s.set(&to, &(got + amount - 1));
    }
}

fn demo_token(t: &Setup) -> Address {
    let admin = Address::generate(&t.env);
    let id = t.env.register(
        DemoToken,
        (
            admin,
            7u32,
            String::from_str(&t.env, "Demo Soroban Token"),
            String::from_str(&t.env, "DSOR"),
        ),
    );
    DemoTokenClient::new(&t.env, &id).mint(&t.owner, &1_234_5678901);
    id
}

#[test]
fn moves_a_soroban_only_token_in_full_with_the_classic_ones() {
    let t = setup();
    let env = &t.env;
    let dsor = demo_token(&t);
    let safe = t.migrate(
        &Key::new(1),
        &Key::new(2),
        vec![env, t.usdc.clone(), dsor.clone(), t.eurc.clone()],
        0,
    );
    assert_eq!(t.bal(&dsor, &t.owner), 0, "nothing left in the old account");
    assert_eq!(t.bal(&dsor, &safe), 1_234_5678901);
    assert_eq!((t.bal(&t.usdc, &safe), t.bal(&t.eurc, &safe)), (250_0000000, 90_0000000));
}

/// Test only: a token that keeps 1% of every transfer. All of it leaves the
/// old account, but less arrives.
#[contract]
pub struct CutToken;

#[contractimpl]
impl CutToken {
    pub fn set(env: Env, id: Address, amount: i128) {
        env.storage().persistent().set(&id, &amount);
    }
    pub fn balance(env: Env, id: Address) -> i128 {
        env.storage().persistent().get(&id).unwrap_or(0)
    }
    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        let s = env.storage().persistent();
        let have: i128 = s.get(&from).unwrap_or(0);
        let got: i128 = s.get(&to).unwrap_or(0);
        s.set(&from, &(have - amount));
        s.set(&to, &(got + amount - amount / 100));
    }
}

/// A known limit, kept here so it can't change unnoticed
/// (docs/SECURITY-REVIEW.md): the mover checks that every token left the old
/// account, not how much arrived. A token whose own code keeps a cut of each
/// transfer still moves, with the cut gone. The client reads the safe back
/// and its record then says not everything moved.
#[test]
fn known_limit_a_token_that_keeps_a_cut_still_moves() {
    let t = setup();
    let env = &t.env;
    let cut = env.register(CutToken, ());
    CutTokenClient::new(env, &cut).set(&t.owner, &500);
    let safe = t.migrate(&Key::new(1), &Key::new(2), vec![env, t.usdc.clone(), cut.clone()], 0);
    assert_eq!((t.bal(&cut, &t.owner), t.bal(&cut, &safe)), (0, 495));
    assert_eq!(t.bal(&t.usdc, &safe), 250_0000000, "no other token is affected");
}

#[test]
fn a_negative_xlm_amount_is_refused() {
    let t = setup();
    let env = &t.env;
    let (mk, ms, bk, bs) = t.proofs(&Key::new(1), &Key::new(2));
    let r = t.mover.try_migrate(&t.owner, &mk, &ms, &bk, &bs, &DELAY, &vec![env, t.usdc.clone()], &-1);
    assert_eq!(r, Err(Ok(Error::BadAmount)));
    assert_eq!(t.bal(&t.usdc, &t.owner), 250_0000000);
}

#[test]
fn a_token_that_does_not_fully_leave_fails_the_whole_move() {
    let t = setup();
    let env = &t.env;
    let sticky = env.register(StickyToken, ());
    StickyTokenClient::new(env, &sticky).set(&t.owner, &500);
    let (mk, ms, bk, bs) = t.proofs(&Key::new(1), &Key::new(2));
    let r = t.mover.try_migrate(
        &t.owner,
        &mk,
        &ms,
        &bk,
        &bs,
        &DELAY,
        &vec![env, t.usdc.clone(), sticky.clone()],
        &0,
    );
    assert_eq!(r, Err(Ok(Error::LeftBehind)));
    // All or nothing: the token listed before it did not move either.
    assert_eq!(t.bal(&t.usdc, &t.owner), 250_0000000);
    assert_eq!(StickyTokenClient::new(env, &sticky).balance(&t.owner), 500);
}

#[test]
fn migrate_cost_fits_network_limits() {
    let t = setup();
    let env = &t.env;
    let (mk, ms, bk, bs) = t.proofs(&Key::new(1), &Key::new(2));
    let mut budget = env.cost_estimate().budget();
    budget.reset_default();
    t.mover.migrate(
        &t.owner,
        &mk,
        &ms,
        &bk,
        &bs,
        &DELAY,
        &vec![env, t.usdc.clone(), t.eurc.clone()],
        &(900_0000000),
    );
    let cpu = budget.cpu_instruction_cost();
    println!(
        "migrate (deploy + 2 ML-DSA-87 proofs + 3 transfers): {} CPU instructions, {} bytes memory",
        cpu,
        budget.memory_bytes_cost()
    );
    assert!(cpu < 400_000_000);
}
