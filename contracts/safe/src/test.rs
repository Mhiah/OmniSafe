//! Tests for the safe with real ML-DSA-87 keys and signatures (RustCrypto
//! `ml-dsa`, test-only). The contract only verifies, through the Protocol 30
//! host function.

extern crate std;

use crate::{setup_msg, Error, Safe, SafeClient, SafeSignature, CONTEXT, KEY_LEN, SIG_LEN};
use ml_dsa::{ExpandedSigningKey, MlDsa87};
use soroban_sdk::{
    auth::Context, testutils::Ledger, Address, Bytes, BytesN, Env, IntoVal, String, Vec,
};
use std::{println, vec::Vec as StdVec};

const DELAY: u64 = 60;
const START: u64 = 1_000_000;

pub struct Key(ExpandedSigningKey<MlDsa87>);

impl Key {
    pub fn new(seed: u8) -> Self {
        Key(ExpandedSigningKey::from_seed(&[seed; 32].into()))
    }
    pub fn public(&self, env: &Env) -> BytesN<KEY_LEN> {
        BytesN::from_array(env, &self.0.verifying_key().encode().into())
    }
    pub fn sign(&self, env: &Env, msg: &Bytes) -> BytesN<SIG_LEN> {
        let m: StdVec<u8> = msg.iter().collect();
        let s = self.0.sign_deterministic(&m, CONTEXT).unwrap();
        BytesN::from_array(env, &s.encode().into())
    }
    fn fp(&self, env: &Env) -> BytesN<32> {
        crate::fingerprint(env, &self.public(env))
    }
    /// A signature as `__check_auth` receives it.
    fn auth(&self, env: &Env, payload: &BytesN<32>) -> SafeSignature {
        SafeSignature {
            public_key: self.public(env),
            signature: self.sign(env, &payload.clone().into()),
        }
    }
}

fn env() -> Env {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().set_timestamp(START);
    env
}

fn create(env: &Env, main: &Key, backup: &Key) -> (Address, SafeClient<'static>) {
    let msg = setup_msg(env, &main.fp(env), &backup.fp(env), DELAY);
    let id = env.register(
        Safe,
        (
            main.public(env),
            main.sign(env, &msg),
            backup.public(env),
            backup.sign(env, &msg),
            DELAY,
        ),
    );
    (id.clone(), SafeClient::new(env, &id))
}

fn check(env: &Env, safe: &Address, payload: &BytesN<32>, sig: SafeSignature) -> Result<(), ()> {
    env.try_invoke_contract_check_auth::<Error>(
        safe,
        payload,
        sig.into_val(env),
        &Vec::<Context>::new(env),
    )
    .map_err(|_| ())
}

fn payload(env: &Env, b: u8) -> BytesN<32> {
    BytesN::from_array(env, &[b; 32])
}

// ------------------------------------------------------------------ creation

#[test]
fn created_with_both_keys_proven() {
    let env = env();
    let (main, backup) = (Key::new(1), Key::new(2));
    let (_, safe) = create(&env, &main, &backup);
    let st = safe.state();
    assert_eq!(st.main_key, main.fp(&env));
    assert_eq!(st.backup_key, backup.fp(&env));
    assert_eq!(
        (
            st.recovery_delay,
            st.nonce,
            st.recovery_key,
            st.recovery_ready_at,
            st.pending_backup,
            st.backup_ready_at
        ),
        (DELAY, 0, None, 0, None, 0)
    );
}

#[test]
#[should_panic(expected = "Error(Crypto, InvalidInput)")]
fn creation_fails_if_the_backup_key_did_not_sign() {
    let env = env();
    let (main, backup, other) = (Key::new(1), Key::new(2), Key::new(3));
    let msg = setup_msg(&env, &main.fp(&env), &backup.fp(&env), DELAY);
    env.register(
        Safe,
        (
            main.public(&env),
            main.sign(&env, &msg),
            backup.public(&env),
            other.sign(&env, &msg),
            DELAY,
        ),
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #2)")] // KeyInUse
fn creation_fails_if_main_and_backup_are_the_same_key() {
    let env = env();
    let k = Key::new(1);
    create(&env, &k, &k);
}

// ------------------------------------------------------------------ spending

#[test]
fn main_key_authorizes() {
    let env = env();
    let main = Key::new(1);
    let (id, _) = create(&env, &main, &Key::new(2));
    let p = payload(&env, 7);
    assert!(check(&env, &id, &p, main.auth(&env, &p)).is_ok());
}

#[test]
fn backup_key_and_other_keys_cannot_authorize() {
    let env = env();
    let (main, backup, other) = (Key::new(1), Key::new(2), Key::new(3));
    let (id, _) = create(&env, &main, &backup);
    let p = payload(&env, 7);
    let ctx = Vec::<Context>::new(&env);
    let r = env.try_invoke_contract_check_auth::<Error>(
        &id,
        &p,
        backup.auth(&env, &p).into_val(&env),
        &ctx,
    );
    assert_eq!(r, Err(Ok(Error::WrongKey)));
    let r = env.try_invoke_contract_check_auth::<Error>(
        &id,
        &p,
        other.auth(&env, &p).into_val(&env),
        &ctx,
    );
    assert_eq!(r, Err(Ok(Error::WrongKey)));
    // The main public key presented with another key's signature: ML-DSA fails.
    let forged = SafeSignature {
        public_key: main.public(&env),
        signature: other.sign(&env, &p.clone().into()),
    };
    assert!(check(&env, &id, &p, forged).is_err());
}

#[test]
fn one_flipped_bit_is_rejected() {
    let env = env();
    let main = Key::new(1);
    let (id, _) = create(&env, &main, &Key::new(2));
    let p = payload(&env, 7);
    let mut s = main.auth(&env, &p);
    let mut raw = s.signature.to_array();
    raw[100] ^= 0x01;
    s.signature = BytesN::from_array(&env, &raw);
    assert!(check(&env, &id, &p, s).is_err());
}

#[test]
fn a_signature_only_covers_its_own_payload() {
    let env = env();
    let main = Key::new(1);
    let (id, _) = create(&env, &main, &Key::new(2));
    let signed_for_7 = main.auth(&env, &payload(&env, 7));
    assert!(check(&env, &id, &payload(&env, 8), signed_for_7).is_err());
}

// -------------------------------------------------------------- key changes

#[test]
fn key_changes_need_the_safes_own_authorization() {
    let env = env();
    let (main, new) = (Key::new(1), Key::new(5));
    let (_, safe) = create(&env, &main, &Key::new(2));
    let msg = safe.rotate_message(&new.fp(&env));
    // No authorization given: refused.
    assert!(safe
        .try_rotate(&new.public(&env), &new.sign(&env, &msg))
        .is_err());
    assert!(safe
        .try_start_backup_change(
            &new.public(&env),
            &new.sign(&env, &safe.backup_message(&new.fp(&env)))
        )
        .is_err());
    assert!(safe.try_cancel_recovery().is_err());
    assert_eq!(safe.state().main_key, main.fp(&env));
}

#[test]
fn rotate_moves_authorization_to_the_new_key() {
    let env = env();
    let (main, new) = (Key::new(1), Key::new(5));
    let (id, safe) = create(&env, &main, &Key::new(2));
    env.mock_all_auths(); // stands in for the main key's approval of the call
    let msg = safe.rotate_message(&new.fp(&env));
    safe.rotate(&new.public(&env), &new.sign(&env, &msg));
    let p = payload(&env, 9);
    assert!(
        check(&env, &id, &p, main.auth(&env, &p)).is_err(),
        "old key must stop working"
    );
    assert!(check(&env, &id, &p, new.auth(&env, &p)).is_ok());
    assert_eq!(safe.state().nonce, 1);
}

#[test]
fn rotate_needs_the_new_key_to_sign() {
    let env = env();
    let (main, new) = (Key::new(1), Key::new(5));
    let (_, safe) = create(&env, &main, &Key::new(2));
    env.mock_all_auths();
    let msg = safe.rotate_message(&new.fp(&env));
    assert!(safe
        .try_rotate(&new.public(&env), &Key::new(6).sign(&env, &msg))
        .is_err());
    assert_eq!(
        safe.try_rotate(&main.public(&env), &main.sign(&env, &msg)),
        Err(Ok(Error::KeyInUse))
    );
}

// ------------------------------------------------------------ backup change

fn start_backup_change(env: &Env, safe: &SafeClient, new_backup: &Key) -> u64 {
    let msg = safe.backup_message(&new_backup.fp(env));
    safe.start_backup_change(&new_backup.public(env), &new_backup.sign(env, &msg))
}

fn try_recovery_with(env: &Env, safe: &SafeClient, backup: &Key, new: &Key) -> Result<u64, Error> {
    let m = safe.recovery_message(&new.fp(env));
    match safe.try_start_recovery(
        &new.public(env),
        &new.sign(env, &m),
        &backup.public(env),
        &backup.sign(env, &m),
    ) {
        Ok(Ok(v)) => Ok(v),
        Err(Ok(e)) => Err(e),
        other => panic!("unexpected result: {:?}", other.is_ok()),
    }
}

#[test]
fn backup_change_waits_out_the_delay_then_replaces_the_backup_key() {
    let env = env();
    let (main, old_backup, new_backup) = (Key::new(1), Key::new(2), Key::new(7));
    let (_, safe) = create(&env, &main, &old_backup);
    env.mock_all_auths(); // stands in for the main key's approval of the call
    let ready = start_backup_change(&env, &safe, &new_backup);
    assert_eq!(ready, START + DELAY);
    let st = safe.state();
    assert_eq!((st.pending_backup, st.backup_ready_at), (Some(new_backup.fp(&env)), START + DELAY));
    assert_eq!(st.backup_key, old_backup.fp(&env), "nothing changes before the wait is over");

    env.ledger().set_timestamp(START + DELAY - 1);
    assert_eq!(safe.try_finish_backup_change(), Err(Ok(Error::BackupChangeNotReady)));

    env.ledger().set_timestamp(START + DELAY);
    safe.finish_backup_change();
    let st = safe.state();
    assert_eq!((st.backup_key, st.pending_backup, st.backup_ready_at), (new_backup.fp(&env), None, 0));
    // The old backup can no longer start a recovery; the new one can.
    assert_eq!(try_recovery_with(&env, &safe, &old_backup, &Key::new(9)), Err(Error::WrongKey));
    assert!(try_recovery_with(&env, &safe, &new_backup, &Key::new(9)).is_ok());
}

#[test]
fn the_backup_key_can_cancel_a_backup_change_it_did_not_start() {
    let env = env();
    let (stolen_main, owners_backup, thiefs_key) = (Key::new(1), Key::new(2), Key::new(66));
    let (_, safe) = create(&env, &stolen_main, &owners_backup);
    env.mock_all_auths(); // the thief has the main key
    start_backup_change(&env, &safe, &thiefs_key);

    // Neither the main key nor any other key can sign the cancel.
    let msg = safe.cancel_backup_message(&thiefs_key.fp(&env));
    for k in [&stolen_main, &thiefs_key, &Key::new(8)] {
        assert_eq!(
            safe.try_cancel_backup_change(&k.public(&env), &k.sign(&env, &msg)),
            Err(Ok(Error::WrongKey))
        );
    }
    // The backup key's public key with someone else's signature traps.
    assert!(safe
        .try_cancel_backup_change(&owners_backup.public(&env), &stolen_main.sign(&env, &msg))
        .is_err());

    let sig = owners_backup.sign(&env, &msg);
    safe.cancel_backup_change(&owners_backup.public(&env), &sig);
    env.ledger().set_timestamp(START + DELAY + 1);
    assert_eq!(safe.try_finish_backup_change(), Err(Ok(Error::NoBackupChange)));
    assert_eq!(safe.state().backup_key, owners_backup.fp(&env));

    // The same signed cancel can't be used again: the nonce moved on, and a
    // new change by the thief needs a new cancel.
    start_backup_change(&env, &safe, &thiefs_key);
    assert!(safe.try_cancel_backup_change(&owners_backup.public(&env), &sig).is_err());
    assert_eq!(safe.state().pending_backup, Some(thiefs_key.fp(&env)));
}

#[test]
fn backup_change_refuses_a_second_change_a_key_in_use_or_a_missing_new_key_signature() {
    let env = env();
    let (main, backup, new) = (Key::new(1), Key::new(2), Key::new(7));
    let (_, safe) = create(&env, &main, &backup);
    env.mock_all_auths();
    let msg = safe.backup_message(&new.fp(&env));
    assert!(safe
        .try_start_backup_change(&new.public(&env), &Key::new(8).sign(&env, &msg))
        .is_err());
    for k in [&main, &backup] {
        let m = safe.backup_message(&k.fp(&env));
        assert_eq!(
            safe.try_start_backup_change(&k.public(&env), &k.sign(&env, &m)),
            Err(Ok(Error::KeyInUse))
        );
    }
    start_backup_change(&env, &safe, &new);
    let other = Key::new(9);
    let m = safe.backup_message(&other.fp(&env));
    assert_eq!(
        safe.try_start_backup_change(&other.public(&env), &other.sign(&env, &m)),
        Err(Ok(Error::BackupChangePending))
    );
    assert_eq!(safe.try_cancel_backup_change(&backup.public(&env), &backup.sign(&env, &safe.cancel_backup_message(&new.fp(&env)))), Ok(Ok(())));
    assert_eq!(
        safe.try_cancel_backup_change(&backup.public(&env), &backup.sign(&env, &safe.cancel_backup_message(&new.fp(&env)))),
        Err(Ok(Error::NoBackupChange))
    );
}

#[test]
fn a_finished_recovery_drops_the_old_main_keys_backup_change() {
    let env = env();
    let (stolen_main, owners_backup, thiefs_key, owners_new_main) =
        (Key::new(1), Key::new(2), Key::new(66), Key::new(5));
    let (_, safe) = create(&env, &stolen_main, &owners_backup);
    env.mock_all_auths();
    start_backup_change(&env, &safe, &thiefs_key);
    // A pending backup change does not stop the backup key from recovering.
    assert!(try_recovery_with(&env, &safe, &owners_backup, &owners_new_main).is_ok());
    env.ledger().set_timestamp(START + DELAY);
    safe.finish_recovery();
    let st = safe.state();
    assert_eq!((st.main_key, st.pending_backup, st.backup_ready_at), (owners_new_main.fp(&env), None, 0));
    assert_eq!(safe.try_finish_backup_change(), Err(Ok(Error::NoBackupChange)));
    assert_eq!(safe.state().backup_key, owners_backup.fp(&env));
}

#[test]
fn a_backup_change_cannot_finish_if_its_key_became_the_main_key() {
    let env = env();
    let (main, backup, new) = (Key::new(1), Key::new(2), Key::new(7));
    let (_, safe) = create(&env, &main, &backup);
    env.mock_all_auths();
    start_backup_change(&env, &safe, &new);
    let m = safe.rotate_message(&new.fp(&env));
    safe.rotate(&new.public(&env), &new.sign(&env, &m));
    env.ledger().set_timestamp(START + DELAY);
    assert_eq!(safe.try_finish_backup_change(), Err(Ok(Error::KeyInUse)));
    let st = safe.state();
    assert_eq!((st.main_key, st.backup_key), (new.fp(&env), backup.fp(&env)));
}

// ----------------------------------------------------------------- recovery

#[test]
fn recovery_refuses_a_key_the_safe_already_uses() {
    let env = env();
    let (main, backup) = (Key::new(1), Key::new(2));
    let (_, safe) = create(&env, &main, &backup);
    for k in [&main, &backup] {
        assert_eq!(try_recovery_with(&env, &safe, &backup, k), Err(Error::KeyInUse));
    }
    assert_eq!(safe.state().recovery_key, None);
}

#[test]
fn cancelling_a_recovery_that_was_never_started_is_refused() {
    let env = env();
    let (_, safe) = create(&env, &Key::new(1), &Key::new(2));
    env.mock_all_auths();
    assert_eq!(safe.try_cancel_recovery(), Err(Ok(Error::NoRecovery)));
    assert_eq!(safe.state().nonce, 0);
}

/// A known limit, kept here so it can't change unnoticed
/// (docs/SECURITY-REVIEW.md): if the owner names one new key for both a
/// recovery and a backup change, both can finish and that key is then main
/// and backup. It takes signatures by the main key, the backup key and the
/// new key, and a rotation separates them again.
#[test]
fn known_limit_one_new_key_named_twice_can_end_up_as_both_keys() {
    let env = env();
    let (main, backup, new) = (Key::new(1), Key::new(2), Key::new(7));
    let (_, safe) = create(&env, &main, &backup);
    env.mock_all_auths();
    assert!(try_recovery_with(&env, &safe, &backup, &new).is_ok());
    start_backup_change(&env, &safe, &new);
    env.ledger().set_timestamp(START + DELAY);
    safe.finish_backup_change();
    safe.finish_recovery();
    let st = safe.state();
    assert_eq!((st.main_key, st.backup_key), (new.fp(&env), new.fp(&env)));

    let next = Key::new(9);
    let m = safe.rotate_message(&next.fp(&env));
    safe.rotate(&next.public(&env), &next.sign(&env, &m));
    let st = safe.state();
    assert_eq!((st.main_key, st.backup_key), (next.fp(&env), new.fp(&env)));
}

#[test]
fn recovery_waits_out_the_delay_then_moves_authorization() {
    let env = env();
    let (lost, backup, new) = (Key::new(1), Key::new(2), Key::new(5));
    let (id, safe) = create(&env, &lost, &backup);
    let msg = safe.recovery_message(&new.fp(&env));
    let ready = safe.start_recovery(
        &new.public(&env),
        &new.sign(&env, &msg),
        &backup.public(&env),
        &backup.sign(&env, &msg),
    );
    assert_eq!(ready, START + DELAY);

    let p = payload(&env, 3);
    assert!(
        check(&env, &id, &p, new.auth(&env, &p)).is_err(),
        "new key can't spend before the switch"
    );
    env.ledger().set_timestamp(START + DELAY - 1);
    assert_eq!(safe.try_finish_recovery(), Err(Ok(Error::RecoveryNotReady)));

    env.ledger().set_timestamp(START + DELAY);
    safe.finish_recovery();
    assert!(
        check(&env, &id, &p, lost.auth(&env, &p)).is_err(),
        "lost key must stop working"
    );
    assert!(check(&env, &id, &p, new.auth(&env, &p)).is_ok());
}

#[test]
fn main_key_can_cancel_a_recovery_and_old_signatures_stop_working() {
    let env = env();
    let (main, stolen_backup, attacker) = (Key::new(1), Key::new(2), Key::new(66));
    let (_, safe) = create(&env, &main, &stolen_backup);
    let msg = safe.recovery_message(&attacker.fp(&env));
    let (a_sig, b_sig) = (attacker.sign(&env, &msg), stolen_backup.sign(&env, &msg));
    safe.start_recovery(
        &attacker.public(&env),
        &a_sig,
        &stolen_backup.public(&env),
        &b_sig,
    );

    // No second recovery on top of a pending one.
    let r = safe.try_start_recovery(
        &attacker.public(&env),
        &a_sig,
        &stolen_backup.public(&env),
        &b_sig,
    );
    assert_eq!(r, Err(Ok(Error::RecoveryPending)));

    env.mock_all_auths();
    safe.cancel_recovery();
    env.ledger().set_timestamp(START + DELAY + 1);
    assert_eq!(safe.try_finish_recovery(), Err(Ok(Error::NoRecovery)));

    // Replaying the same signed recovery fails: the nonce moved on.
    assert!(safe
        .try_start_recovery(
            &attacker.public(&env),
            &a_sig,
            &stolen_backup.public(&env),
            &b_sig
        )
        .is_err());
    assert_eq!(safe.state().main_key, main.fp(&env));
}

#[test]
fn recovery_refuses_a_wrong_backup_key() {
    let env = env();
    let (main, backup, new, fake) = (Key::new(1), Key::new(2), Key::new(5), Key::new(8));
    let (_, safe) = create(&env, &main, &backup);
    let msg = safe.recovery_message(&new.fp(&env));
    let r = safe.try_start_recovery(
        &new.public(&env),
        &new.sign(&env, &msg),
        &fake.public(&env),
        &fake.sign(&env, &msg),
    );
    assert_eq!(r, Err(Ok(Error::WrongKey)));
}

// ----------------------------------------------------------------- cost check

#[test]
fn authorization_cost_fits_network_limits() {
    let env = env();
    let main = Key::new(1);
    let (id, _) = create(&env, &main, &Key::new(2));
    let p = payload(&env, 1);
    let sig = main.auth(&env, &p);
    let mut budget = env.cost_estimate().budget();
    budget.reset_default();
    assert!(check(&env, &id, &p, sig).is_ok());
    let cpu = budget.cpu_instruction_cost();
    println!(
        "one ML-DSA-87 authorization: {} CPU instructions, {} bytes memory",
        cpu,
        budget.memory_bytes_cost()
    );
    assert!(cpu < 400_000_000);
}

// ------------------------------------------------- shared message vectors

/// The JavaScript client's tests check the same vectors
/// (scripts/test/vectors.json), so the contract and the client provably build
/// the same bytes for each signed message.
#[test]
fn message_bytes_match_the_shared_vectors() {
    const NETWORK_ID: &str = "cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472";
    const SETUP: &str = "0000001000000001000000060000000f0000000b6f6d6e69736166655f7631000000000d00000020cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd4720000000f0000000573657475700000000000000d0000002001010101010101010101010101010101010101010101010101010101010101010000000d00000020020202020202020202020202020202020202020202020202020202020202020200000005000000000000003c";
    const ROTATE: &str = "0000001000000001000000060000000f0000000b6f6d6e69736166655f7631000000000d00000020cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472000000120000000103a04295c631bef1ba615aee8646ba4468229af60544c3968cfb89d1283a0f2e0000000f00000006726f7461746500000000000500000000000000000000000d000000200202020202020202020202020202020202020202020202020202020202020202";
    const START_BACKUP: &str = "0000001000000001000000060000000f0000000b6f6d6e69736166655f7631000000000d00000020cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472000000120000000103a04295c631bef1ba615aee8646ba4468229af60544c3968cfb89d1283a0f2e0000000f0000001373746172745f6261636b75705f6368616e6765000000000500000000000000000000000d000000200202020202020202020202020202020202020202020202020202020202020202";
    const CANCEL_BACKUP: &str = "0000001000000001000000060000000f0000000b6f6d6e69736166655f7631000000000d00000020cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472000000120000000103a04295c631bef1ba615aee8646ba4468229af60544c3968cfb89d1283a0f2e0000000f0000001463616e63656c5f6261636b75705f6368616e67650000000500000000000000000000000d000000200202020202020202020202020202020202020202020202020202020202020202";
    let hex = |b: &Bytes| -> std::string::String {
        b.iter().map(|x| std::format!("{:02x}", x)).collect()
    };
    let unhex = |h: &str| -> [u8; 32] {
        let mut out = [0u8; 32];
        for i in 0..32 {
            out[i] = u8::from_str_radix(&h[2 * i..2 * i + 2], 16).unwrap();
        }
        out
    };

    let env = env();
    env.ledger().set_network_id(unhex(NETWORK_ID));
    let (one, two) = (
        BytesN::from_array(&env, &[1; 32]),
        BytesN::from_array(&env, &[2; 32]),
    );
    assert_eq!(hex(&setup_msg(&env, &one, &two, 60)), SETUP);

    // A safe at the vector's fixed address, at nonce 0.
    let (main, backup) = (Key::new(1), Key::new(2));
    let msg = setup_msg(&env, &main.fp(&env), &backup.fp(&env), DELAY);
    let at = Address::from_string(&String::from_str(
        &env,
        "CAB2AQUVYYY354N2MFNO5BSGXJCGQIU26YCUJQ4WRT5YTUJIHIHS4D5M",
    ));
    env.register_at(
        &at,
        Safe,
        (
            main.public(&env),
            main.sign(&env, &msg),
            backup.public(&env),
            backup.sign(&env, &msg),
            DELAY,
        ),
    );
    let at_safe = SafeClient::new(&env, &at);
    assert_eq!(hex(&at_safe.rotate_message(&two)), ROTATE);
    assert_eq!(hex(&at_safe.backup_message(&two)), START_BACKUP);
    assert_eq!(hex(&at_safe.cancel_backup_message(&two)), CANCEL_BACKUP);
}
