//! Tests for every rule OmniSafe promises. Real ML-DSA-87 keys and signatures
//! are made with the RustCrypto `ml-dsa` crate (a test-only dependency); the
//! contract only verifies them, through the Protocol 30 host function.

extern crate std;

use crate::{Error, OmniSafe, OmniSafeClient, CONTEXT, KEY_LEN, SIG_LEN};
use ml_dsa::{ExpandedSigningKey, MlDsa87};
use soroban_sdk::{
    testutils::{Address as _, Ledger, MuxedAddress as _},
    token::{StellarAssetClient, TokenClient},
    Address, Bytes, BytesN, Env, MuxedAddress,
};
use std::{println, vec::Vec as StdVec};

const DELAY: u64 = 60;
const START: u64 = 1_000_000;
const LATER: u64 = START + 3_600;

/// A customer key. Deterministic from a one-byte seed, so runs are repeatable.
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
        let s = self.0.sign_deterministic(&m, CONTEXT).unwrap();
        BytesN::from_array(env, &s.encode().into())
    }
}

struct Setup<'a> {
    env: Env,
    vault: Address,
    client: OmniSafeClient<'a>,
    token: TokenClient<'a>,
    sac: StellarAssetClient<'a>,
    operator: Address,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().set_timestamp(START);
    let issuer = Address::generate(&env);
    let asset = env.register_stellar_asset_contract_v2(issuer);
    let operator = Address::generate(&env);
    let vault = env.register(OmniSafe, (operator.clone(), asset.address(), DELAY));
    Setup {
        client: OmniSafeClient::new(&env, &vault),
        token: TokenClient::new(&env, &asset.address()),
        sac: StellarAssetClient::new(&env, &asset.address()),
        env,
        vault,
        operator,
    }
}

impl<'a> Setup<'a> {
    fn register(&self, main: &Key, backup: &Key) -> u64 {
        let (mk, bk) = (main.public(&self.env), backup.public(&self.env));
        let msg = self
            .client
            .register_message(&self.client.fingerprint(&mk), &self.client.fingerprint(&bk));
        self.client.register(
            &mk,
            &main.sign(&self.env, &msg),
            &bk,
            &backup.sign(&self.env, &msg),
        )
    }

    /// The customer's W address: this vault + the customer id.
    fn w(&self, id: u64) -> MuxedAddress {
        MuxedAddress::new(&self.vault, id)
    }

    /// A payment to the customer's W address through the token contract,
    /// then the operator's credit, as the deposit watcher does it.
    fn pay_w_and_credit(&self, id: u64, amount: i128, reference: u8) {
        let payer = Address::generate(&self.env);
        self.sac.mint(&payer, &amount);
        self.token.transfer(&payer, &self.w(id), &amount);
        self.client.credit(
            &id,
            &amount,
            &BytesN::from_array(&self.env, &[reference; 32]),
        );
    }

    fn nonce(&self, id: u64) -> u64 {
        self.client.customer(&id).nonce
    }

    fn balance(&self, id: u64) -> i128 {
        self.client.customer(&id).balance
    }

    fn signed_withdraw(
        &self,
        id: u64,
        to: &MuxedAddress,
        amount: i128,
        key: &Key,
    ) -> (u64, BytesN<KEY_LEN>, BytesN<SIG_LEN>) {
        let nonce = self.nonce(id);
        let msg = self
            .client
            .withdraw_message(&id, to, &amount, &nonce, &LATER);
        (nonce, key.public(&self.env), key.sign(&self.env, &msg))
    }

    fn withdraw(&self, id: u64, to: &MuxedAddress, amount: i128, key: &Key) -> Result<(), ()> {
        let (nonce, pk, sig) = self.signed_withdraw(id, to, amount, key);
        self.client
            .try_withdraw(&id, to, &amount, &nonce, &LATER, &pk, &sig)
            .map(|_| ())
            .map_err(|_| ())
    }

    fn assert_books_balance(&self, ids: &[u64]) {
        let totals = self.client.totals();
        let sum: i128 = ids.iter().map(|id| self.balance(*id)).sum();
        assert_eq!(
            sum, totals.credited,
            "customer balances must add up to the credited total"
        );
        assert!(
            totals.credited <= totals.held,
            "credited must never exceed what the vault holds"
        );
    }
}

fn to_plain(env: &Env) -> MuxedAddress {
    MuxedAddress::from(Address::generate(env))
}

// ------------------------------------------------------------------ register

#[test]
fn register_gives_sequential_ids_and_stores_fingerprints() {
    let t = setup();
    let (a, a2, b, b2) = (Key::new(1), Key::new(2), Key::new(3), Key::new(4));
    assert_eq!(t.register(&a, &a2), 1);
    assert_eq!(t.register(&b, &b2), 2);
    let c = t.client.customer(&1);
    assert_eq!(c.main_key, t.client.fingerprint(&a.public(&t.env)));
    assert_eq!(c.backup_key, t.client.fingerprint(&a2.public(&t.env)));
    assert_eq!(
        (c.balance, c.nonce, c.recovery_key, c.recovery_ready_at),
        (0, 0, None, 0)
    );
    assert_eq!(t.client.config().next_id, 3);
}

#[test]
fn register_refuses_a_key_already_in_use_or_main_equal_to_backup() {
    let t = setup();
    let (a, a2) = (Key::new(1), Key::new(2));
    t.register(&a, &a2);
    let env = &t.env;
    let fp = |k: &Key| t.client.fingerprint(&k.public(env));

    let msg = t.client.register_message(&fp(&a), &fp(&Key::new(9)));
    let r = t.client.try_register(
        &a.public(env),
        &a.sign(env, &msg),
        &Key::new(9).public(env),
        &Key::new(9).sign(env, &msg),
    );
    assert_eq!(r, Err(Ok(Error::KeyInUse)));

    let k = Key::new(7);
    let msg = t.client.register_message(&fp(&k), &fp(&k));
    let r = t.client.try_register(
        &k.public(env),
        &k.sign(env, &msg),
        &k.public(env),
        &k.sign(env, &msg),
    );
    assert_eq!(r, Err(Ok(Error::KeyInUse)));
}

#[test]
fn register_needs_both_keys_to_sign() {
    let t = setup();
    let env = &t.env;
    let (a, a2, other) = (Key::new(1), Key::new(2), Key::new(3));
    let msg = t.client.register_message(
        &t.client.fingerprint(&a.public(env)),
        &t.client.fingerprint(&a2.public(env)),
    );
    // The backup "signature" is made by a different key.
    let r = t.client.try_register(
        &a.public(env),
        &a.sign(env, &msg),
        &a2.public(env),
        &other.sign(env, &msg),
    );
    assert!(
        matches!(r, Err(Err(_))),
        "a bad ML-DSA signature must abort the call"
    );
}

// ------------------------------------------------- deposits, both paths

#[test]
fn w_address_payment_is_credited_to_the_right_customer() {
    let t = setup();
    let a = t.register(&Key::new(1), &Key::new(2));
    let b = t.register(&Key::new(3), &Key::new(4));
    t.pay_w_and_credit(a, 500, 1);
    t.pay_w_and_credit(b, 300, 2);
    assert_eq!((t.balance(a), t.balance(b)), (500, 300));
    assert_eq!(t.token.balance(&t.vault), 800);
    t.assert_books_balance(&[a, b]);
}

#[test]
fn credit_cannot_exceed_what_arrived_or_repeat_a_reference() {
    let t = setup();
    let a = t.register(&Key::new(1), &Key::new(2));
    let b = t.register(&Key::new(3), &Key::new(4));
    let payer = Address::generate(&t.env);
    t.sac.mint(&payer, &100);
    t.token.transfer(&payer, &t.w(a), &100);
    let r1 = BytesN::from_array(&t.env, &[1; 32]);

    // More than arrived.
    assert_eq!(
        t.client.try_credit(&a, &101, &r1),
        Err(Ok(Error::ExceedsUnassigned))
    );
    // The right amount, once.
    t.client.credit(&a, &100, &r1);
    assert_eq!(
        t.client.try_credit(&a, &1, &r1),
        Err(Ok(Error::AlreadyCredited))
    );
    // Nothing left to hand out, even under a fresh reference or another customer.
    let r2 = BytesN::from_array(&t.env, &[2; 32]);
    assert_eq!(
        t.client.try_credit(&b, &1, &r2),
        Err(Ok(Error::ExceedsUnassigned))
    );
    // Unknown customer and bad amounts.
    assert_eq!(
        t.client.try_credit(&99, &1, &r2),
        Err(Ok(Error::UnknownCustomer))
    );
    assert_eq!(t.client.try_credit(&a, &0, &r2), Err(Ok(Error::BadAmount)));
    t.assert_books_balance(&[a, b]);
}

#[test]
fn only_the_operator_can_credit() {
    let t = setup();
    let a = t.register(&Key::new(1), &Key::new(2));
    let payer = Address::generate(&t.env);
    t.sac.mint(&payer, &100);
    t.token.transfer(&payer, &t.w(a), &100);
    t.env.set_auths(&[]);
    let r = t
        .client
        .try_credit(&a, &100, &BytesN::from_array(&t.env, &[1; 32]));
    assert!(
        r.is_err(),
        "credit without the operator's authorization must fail"
    );
}

#[test]
fn direct_deposit_credits_in_the_same_call() {
    let t = setup();
    let a = t.register(&Key::new(1), &Key::new(2));
    let payer = Address::generate(&t.env);
    t.sac.mint(&payer, &250);
    t.client.deposit(&payer, &t.w(a), &250);
    assert_eq!(t.balance(a), 250);
    assert_eq!(t.token.balance(&t.vault), 250);
    assert_eq!(t.token.balance(&payer), 0);
    t.assert_books_balance(&[a]);
}

#[test]
fn direct_deposit_refuses_wrong_vault_plain_address_or_unknown_id() {
    let t = setup();
    let a = t.register(&Key::new(1), &Key::new(2));
    let payer = Address::generate(&t.env);
    t.sac.mint(&payer, &10);
    let other_vault = Address::generate(&t.env);
    assert_eq!(
        t.client
            .try_deposit(&payer, &MuxedAddress::new(&other_vault, a), &10),
        Err(Ok(Error::WrongContract))
    );
    assert_eq!(
        t.client
            .try_deposit(&payer, &MuxedAddress::from(t.vault.clone()), &10),
        Err(Ok(Error::NotMuxed))
    );
    assert_eq!(
        t.client.try_deposit(&payer, &t.w(42), &10),
        Err(Ok(Error::UnknownCustomer))
    );
    assert_eq!(
        t.client.try_deposit(&payer, &t.w(a), &0),
        Err(Ok(Error::BadAmount))
    );
}

// ----------------------------------------------------------------- withdraw

#[test]
fn customer_withdraws_with_own_key() {
    let t = setup();
    let (ka, ka2) = (Key::new(1), Key::new(2));
    let a = t.register(&ka, &ka2);
    t.pay_w_and_credit(a, 500, 1);
    let dest = Address::generate(&t.env);
    assert!(t
        .withdraw(a, &MuxedAddress::from(dest.clone()), 200, &ka)
        .is_ok());
    assert_eq!(t.token.balance(&dest), 200);
    assert_eq!((t.balance(a), t.nonce(a)), (300, 1));
    t.assert_books_balance(&[a]);
}

#[test]
fn withdraw_can_pay_a_muxed_destination() {
    let t = setup();
    let ka = Key::new(1);
    let a = t.register(&ka, &Key::new(2));
    t.pay_w_and_credit(a, 100, 1);
    let exchange = Address::generate(&t.env);
    let to = MuxedAddress::new(&exchange, 4_815_162_342);
    assert!(t.withdraw(a, &to, 100, &ka).is_ok());
    assert_eq!(t.token.balance(&exchange), 100);
}

#[test]
fn another_customers_key_cannot_spend() {
    let t = setup();
    let (ka, kb) = (Key::new(1), Key::new(3));
    let a = t.register(&ka, &Key::new(2));
    let b = t.register(&kb, &Key::new(4));
    t.pay_w_and_credit(a, 500, 1);
    t.pay_w_and_credit(b, 500, 2);
    let thief = to_plain(&t.env);

    // B presents B's own key for A's balance: the key doesn't match A's record.
    let (nonce, pk, sig) = t.signed_withdraw(a, &thief, 500, &kb);
    assert_eq!(
        t.client
            .try_withdraw(&a, &thief, &500, &nonce, &LATER, &pk, &sig),
        Err(Ok(Error::WrongKey))
    );

    // B presents A's public key with B's signature: ML-DSA verification fails.
    let r = t
        .client
        .try_withdraw(&a, &thief, &500, &nonce, &LATER, &ka.public(&t.env), &sig);
    assert!(matches!(r, Err(Err(_))));
    assert_eq!(t.balance(a), 500);
}

#[test]
fn one_flipped_bit_is_rejected() {
    let t = setup();
    let ka = Key::new(1);
    let a = t.register(&ka, &Key::new(2));
    t.pay_w_and_credit(a, 500, 1);
    let to = to_plain(&t.env);
    let (nonce, pk, sig) = t.signed_withdraw(a, &to, 500, &ka);
    let mut raw = sig.to_array();
    raw[100] ^= 0x01;
    let forged = BytesN::from_array(&t.env, &raw);
    let r = t
        .client
        .try_withdraw(&a, &to, &500, &nonce, &LATER, &pk, &forged);
    assert!(matches!(r, Err(Err(_))));
    assert_eq!(t.balance(a), 500);
}

#[test]
fn signed_withdrawal_cannot_be_changed_replayed_or_used_late() {
    let t = setup();
    let ka = Key::new(1);
    let a = t.register(&ka, &Key::new(2));
    t.pay_w_and_credit(a, 500, 1);
    let to = to_plain(&t.env);
    let (nonce, pk, sig) = t.signed_withdraw(a, &to, 100, &ka);

    // Changed amount or destination: the signature no longer matches.
    assert!(matches!(
        t.client
            .try_withdraw(&a, &to, &400, &nonce, &LATER, &pk, &sig),
        Err(Err(_))
    ));
    assert!(matches!(
        t.client
            .try_withdraw(&a, &to_plain(&t.env), &100, &nonce, &LATER, &pk, &sig),
        Err(Err(_))
    ));

    // Used once, then replayed.
    t.client.withdraw(&a, &to, &100, &nonce, &LATER, &pk, &sig);
    assert_eq!(
        t.client
            .try_withdraw(&a, &to, &100, &nonce, &LATER, &pk, &sig),
        Err(Ok(Error::BadNonce))
    );

    // Signed in time, submitted after expiry.
    let (nonce, pk, sig) = t.signed_withdraw(a, &to, 100, &ka);
    t.env.ledger().set_timestamp(LATER + 1);
    assert_eq!(
        t.client
            .try_withdraw(&a, &to, &100, &nonce, &LATER, &pk, &sig),
        Err(Ok(Error::Expired))
    );
    assert_eq!(t.balance(a), 400);
}

#[test]
fn cannot_withdraw_more_than_own_balance() {
    let t = setup();
    let ka = Key::new(1);
    let a = t.register(&ka, &Key::new(2));
    let b = t.register(&Key::new(3), &Key::new(4));
    t.pay_w_and_credit(a, 100, 1);
    t.pay_w_and_credit(b, 900, 2);
    let to = to_plain(&t.env);
    let (nonce, pk, sig) = t.signed_withdraw(a, &to, 101, &ka);
    assert_eq!(
        t.client
            .try_withdraw(&a, &to, &101, &nonce, &LATER, &pk, &sig),
        Err(Ok(Error::InsufficientBalance))
    );
    let (nonce, pk, sig) = t.signed_withdraw(a, &to, 0, &ka);
    assert_eq!(
        t.client
            .try_withdraw(&a, &to, &0, &nonce, &LATER, &pk, &sig),
        Err(Ok(Error::BadAmount))
    );
}

// -------------------------------------------------------- the operator's limits

#[test]
fn operator_cannot_spend_rotate_or_recover_a_customers_funds() {
    let t = setup();
    let a = t.register(&Key::new(1), &Key::new(2));
    t.pay_w_and_credit(a, 500, 1);
    let env = &t.env;
    // The operator has full Stellar authorization (mock_all_auths) and its own
    // ML-DSA key. Neither is enough.
    let op_key = Key::new(50);
    let op_new = Key::new(51);
    let to = MuxedAddress::from(t.operator.clone());

    let (nonce, pk, sig) = t.signed_withdraw(a, &to, 500, &op_key);
    assert_eq!(
        t.client
            .try_withdraw(&a, &to, &500, &nonce, &LATER, &pk, &sig),
        Err(Ok(Error::WrongKey))
    );

    let new_fp = t.client.fingerprint(&op_new.public(env));
    let msg = t.client.rotate_message(&a, &new_fp, &0, &LATER);
    let r = t.client.try_rotate(
        &a,
        &op_new.public(env),
        &op_new.sign(env, &msg),
        &0,
        &LATER,
        &op_key.public(env),
        &op_key.sign(env, &msg),
    );
    assert_eq!(r, Err(Ok(Error::WrongKey)));

    let msg = t.client.recovery_message(&a, &new_fp, &0, &LATER);
    let r = t.client.try_start_recovery(
        &a,
        &op_new.public(env),
        &op_new.sign(env, &msg),
        &0,
        &LATER,
        &op_key.public(env),
        &op_key.sign(env, &msg),
    );
    assert_eq!(r, Err(Ok(Error::WrongKey)));

    assert_eq!(t.balance(a), 500);
    assert_eq!(t.token.balance(&t.operator), 0);
}

// ------------------------------------------------------- rotation and recovery

#[test]
fn rotate_moves_spending_to_the_new_key() {
    let t = setup();
    let env = &t.env;
    let (old, new) = (Key::new(1), Key::new(5));
    let a = t.register(&old, &Key::new(2));
    t.pay_w_and_credit(a, 500, 1);
    let new_fp = t.client.fingerprint(&new.public(env));
    let msg = t.client.rotate_message(&a, &new_fp, &0, &LATER);
    t.client.rotate(
        &a,
        &new.public(env),
        &new.sign(env, &msg),
        &0,
        &LATER,
        &old.public(env),
        &old.sign(env, &msg),
    );

    let to = to_plain(env);
    assert!(
        t.withdraw(a, &to, 100, &old).is_err(),
        "old key must stop working"
    );
    assert!(t.withdraw(a, &to, 100, &new).is_ok());
    assert_eq!(t.balance(a), 400);
}

#[test]
fn rotate_needs_the_new_key_to_sign_too() {
    let t = setup();
    let env = &t.env;
    let (old, new) = (Key::new(1), Key::new(5));
    let a = t.register(&old, &Key::new(2));
    let new_fp = t.client.fingerprint(&new.public(env));
    let msg = t.client.rotate_message(&a, &new_fp, &0, &LATER);
    let wrong = Key::new(6).sign(env, &msg);
    let r = t.client.try_rotate(
        &a,
        &new.public(env),
        &wrong,
        &0,
        &LATER,
        &old.public(env),
        &old.sign(env, &msg),
    );
    assert!(matches!(r, Err(Err(_))));
}

#[test]
fn recovery_waits_out_the_delay_then_moves_spending_to_the_new_key() {
    let t = setup();
    let env = &t.env;
    let (lost, backup, new) = (Key::new(1), Key::new(2), Key::new(5));
    let a = t.register(&lost, &backup);
    t.pay_w_and_credit(a, 500, 1);

    let new_fp = t.client.fingerprint(&new.public(env));
    let msg = t.client.recovery_message(&a, &new_fp, &0, &LATER);
    let ready_at = t.client.start_recovery(
        &a,
        &new.public(env),
        &new.sign(env, &msg),
        &0,
        &LATER,
        &backup.public(env),
        &backup.sign(env, &msg),
    );
    assert_eq!(ready_at, START + DELAY);

    // Too early.
    env.ledger().set_timestamp(START + DELAY - 1);
    assert_eq!(
        t.client.try_finish_recovery(&a),
        Err(Ok(Error::RecoveryNotReady))
    );
    // The new key can't spend before the switch.
    assert!(t.withdraw(a, &to_plain(env), 1, &new).is_err());

    env.ledger().set_timestamp(START + DELAY);
    t.client.finish_recovery(&a);
    assert_eq!(t.client.customer(&a).main_key, new_fp);
    assert!(
        t.withdraw(a, &to_plain(env), 1, &lost).is_err(),
        "the lost key must stop working"
    );
    assert!(t.withdraw(a, &to_plain(env), 500, &new).is_ok());
}

#[test]
fn main_key_can_cancel_a_recovery_during_the_wait() {
    let t = setup();
    let env = &t.env;
    let (main, stolen_backup, attacker) = (Key::new(1), Key::new(2), Key::new(66));
    let a = t.register(&main, &stolen_backup);
    let fp = t.client.fingerprint(&attacker.public(env));
    let msg = t.client.recovery_message(&a, &fp, &0, &LATER);
    t.client.start_recovery(
        &a,
        &attacker.public(env),
        &attacker.sign(env, &msg),
        &0,
        &LATER,
        &stolen_backup.public(env),
        &stolen_backup.sign(env, &msg),
    );

    // A second recovery can't pile on while one is pending.
    let other = Key::new(67);
    let ofp = t.client.fingerprint(&other.public(env));
    let msg2 = t.client.recovery_message(&a, &ofp, &1, &LATER);
    let r = t.client.try_start_recovery(
        &a,
        &other.public(env),
        &other.sign(env, &msg2),
        &1,
        &LATER,
        &stolen_backup.public(env),
        &stolen_backup.sign(env, &msg2),
    );
    assert_eq!(r, Err(Ok(Error::RecoveryPending)));

    let cmsg = t.client.cancel_message(&a, &1, &LATER);
    t.client
        .cancel_recovery(&a, &1, &LATER, &main.public(env), &main.sign(env, &cmsg));
    env.ledger().set_timestamp(START + DELAY + 1);
    assert_eq!(t.client.try_finish_recovery(&a), Err(Ok(Error::NoRecovery)));
    assert_eq!(
        t.client.customer(&a).main_key,
        t.client.fingerprint(&main.public(env))
    );
}

#[test]
fn backup_key_cannot_spend() {
    let t = setup();
    let backup = Key::new(2);
    let a = t.register(&Key::new(1), &backup);
    t.pay_w_and_credit(a, 500, 1);
    assert!(t.withdraw(a, &to_plain(&t.env), 1, &backup).is_err());
}

// ------------------------------------------------------------ invariant check

/// Random sequences of deposits, credits and withdrawals (honest and forged)
/// across several customers. After every step: customer balances add up to
/// the credited total, and the credited total never exceeds what the vault holds.
#[test]
fn books_always_balance_under_random_actions() {
    let t = setup();
    let keys: StdVec<Key> = (0..3u8).map(|i| Key::new(10 + i)).collect();
    let ids: StdVec<u64> = (0..3u8)
        .map(|i| t.register(&keys[i as usize], &Key::new(100 + i)))
        .collect();
    let mut seed: u64 = 0x5eed_0f_0e;
    let mut next = || {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        seed >> 33
    };
    let payer = Address::generate(&t.env);
    let mut reference: u32 = 0;

    for _ in 0..120 {
        let who = (next() % 3) as usize;
        let amount = (next() % 1_000) as i128 + 1;
        match next() % 5 {
            0 => {
                t.sac.mint(&payer, &amount);
                t.client.deposit(&payer, &t.w(ids[who]), &amount);
            }
            1 => {
                reference += 1;
                let mut r = [0u8; 32];
                r[..4].copy_from_slice(&reference.to_be_bytes());
                t.sac.mint(&payer, &amount);
                t.token.transfer(&payer, &t.w(ids[who]), &amount);
                // Sometimes the operator tries to over-credit; it must be refused.
                let claim = if next() % 4 == 0 { amount + 1 } else { amount };
                let _ = t
                    .client
                    .try_credit(&ids[who], &claim, &BytesN::from_array(&t.env, &r));
            }
            2 => {
                let _ = t.withdraw(ids[who], &to_plain(&t.env), amount, &keys[who]);
            }
            3 => {
                // Someone else's key.
                let _ = t.withdraw(ids[who], &to_plain(&t.env), amount, &keys[(who + 1) % 3]);
            }
            _ => {
                // An honest withdrawal of exactly the balance, when there is one.
                let bal = t.balance(ids[who]);
                if bal > 0 {
                    assert!(t
                        .withdraw(ids[who], &to_plain(&t.env), bal, &keys[who])
                        .is_ok());
                }
            }
        }
        t.assert_books_balance(&ids);
    }
}

// ----------------------------------------------------------------- cost check

/// Measures CPU instructions and memory for the expensive calls and checks
/// they fit Stellar's per-transaction limit (400M instructions on testnet,
/// read from Stellar Lab on 2026-12-12). Run with `--nocapture` to print.
#[test]
fn costs_fit_network_limits() {
    let t = setup();
    let env = &t.env;
    let (ka, ka2, new) = (Key::new(1), Key::new(2), Key::new(5));
    let mut budget = env.cost_estimate().budget();

    let (mk, bk) = (ka.public(env), ka2.public(env));
    let msg = t
        .client
        .register_message(&t.client.fingerprint(&mk), &t.client.fingerprint(&bk));
    let (s1, s2) = (ka.sign(env, &msg), ka2.sign(env, &msg));
    budget.reset_default();
    let a = t.client.register(&mk, &s1, &bk, &s2);
    let register = (budget.cpu_instruction_cost(), budget.memory_bytes_cost());

    t.pay_w_and_credit(a, 500, 1);
    let to = to_plain(env);
    let (nonce, pk, sig) = t.signed_withdraw(a, &to, 100, &ka);
    budget.reset_default();
    t.client.withdraw(&a, &to, &100, &nonce, &LATER, &pk, &sig);
    let withdraw = (budget.cpu_instruction_cost(), budget.memory_bytes_cost());

    let fp = t.client.fingerprint(&new.public(env));
    let msg = t.client.rotate_message(&a, &fp, &1, &LATER);
    let (ns, os) = (new.sign(env, &msg), ka.sign(env, &msg));
    budget.reset_default();
    t.client
        .rotate(&a, &new.public(env), &ns, &1, &LATER, &ka.public(env), &os);
    let rotate = (budget.cpu_instruction_cost(), budget.memory_bytes_cost());

    println!(
        "register (2 ML-DSA-87 checks): {} CPU instructions, {} bytes memory",
        register.0, register.1
    );
    println!(
        "withdraw (1 ML-DSA-87 check):  {} CPU instructions, {} bytes memory",
        withdraw.0, withdraw.1
    );
    println!(
        "rotate   (2 ML-DSA-87 checks): {} CPU instructions, {} bytes memory",
        rotate.0, rotate.1
    );
    for (cpu, _) in [register, withdraw, rotate] {
        assert!(cpu < 400_000_000, "must fit the per-transaction CPU limit");
    }
}
