//! OmniSafe safe: a Stellar contract account that can only be spent from with
//! an ML-DSA-87 post-quantum signature (Protocol 30, CAP-87).
//!
//! A normal Stellar account (`G...`) is its Ed25519 public key, so the key that
//! guards it is public from the start. A large enough quantum computer could
//! derive the private key from it. Stellar plans quantum-safe signers for `G...`
//! accounts in 2027; until then the way to put existing funds behind a
//! quantum-safe key is to move them into a contract account like this one.
//!
//! - Spending: every `require_auth` on this account (a token transfer, any
//!   contract call) runs `__check_auth`, which accepts only an ML-DSA-87
//!   signature by the owner's main key over Soroban's authorization payload.
//! - Keys: a main key for everyday use and a backup key kept offline. Both are
//!   stored as SHA-256 fingerprints; the full key travels with each signature.
//!   Both prove they can sign when the safe is created, so a mistyped key can't
//!   lock the funds away.
//! - Rotation: the main key can replace itself at once. The new key must sign too.
//! - Backup change: the main key can replace the backup key, but only after
//!   the same waiting period as recovery, and the current backup key can
//!   cancel it during the wait. So whoever holds the main key can't quietly
//!   take the backup key away from the owner who keeps it offline.
//! - Recovery: a lost main key is replaced through the backup key, but only
//!   after a waiting period. The main key can cancel during the wait, which
//!   protects against a stolen backup key. A finished recovery also drops any
//!   pending backup change, since that was started by the old main key.
//!
//! Only this account's own authorization is post-quantum. The Stellar
//! transaction that carries it is still signed by its source account with
//! Ed25519, as on every Stellar transaction today.

#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::Hash,
    panic_with_error,
    xdr::ToXdr,
    Bytes, BytesN, Env, IntoVal, Symbol, TryFromVal, Val, Vec,
};

// Where this code comes from, inside the Wasm itself (SEP-55): explorers and
// `stellar contract info build` read it to find the build that made it.
soroban_sdk::contractmeta!(key = "source_repo", val = "github:Mhiah/OmniSafe");

#[cfg(test)]
mod test;
#[cfg(test)]
mod fuzz;

/// Size of an encoded ML-DSA-87 public key (FIPS 204).
pub const KEY_LEN: usize = 2592;
/// Size of an encoded ML-DSA-87 signature (FIPS 204).
pub const SIG_LEN: usize = 4627;
/// FIPS 204 context string every OmniSafe signature is made with.
pub const CONTEXT: &[u8] = b"omnisafe/v1";
/// First item of every key-proof message.
pub const MESSAGE_TAG: &str = "omnisafe_v1";

const LEDGERS_PER_DAY: u32 = 17_280;
const BUMP_THRESHOLD: u32 = 30 * LEDGERS_PER_DAY;
const BUMP_TO: u32 = 150 * LEDGERS_PER_DAY;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    MainKey,
    BackupKey,
    RecoveryDelay,
    Nonce,
    RecoveryKey,
    RecoveryReadyAt,
    PendingBackup,
    BackupReadyAt,
}

/// The signature this account accepts: the full ML-DSA-87 public key (which
/// must match the stored fingerprint) and the signature itself.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SafeSignature {
    pub public_key: BytesN<KEY_LEN>,
    pub signature: BytesN<SIG_LEN>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SafeState {
    /// SHA-256 fingerprint of the main ML-DSA-87 public key.
    pub main_key: BytesN<32>,
    /// SHA-256 fingerprint of the backup ML-DSA-87 public key.
    pub backup_key: BytesN<32>,
    /// Seconds a recovery must wait before it can be finished.
    pub recovery_delay: u64,
    /// Number the next key-proof message must carry.
    pub nonce: u64,
    /// Fingerprint the pending recovery will switch the main key to.
    pub recovery_key: Option<BytesN<32>>,
    /// Ledger time (seconds) from which the pending recovery can be finished. 0 if none.
    pub recovery_ready_at: u64,
    /// Fingerprint the pending backup change will switch the backup key to.
    pub pending_backup: Option<BytesN<32>>,
    /// Ledger time (seconds) from which the pending backup change can be finished. 0 if none.
    pub backup_ready_at: u64,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The public key does not match the key this action needs.
    WrongKey = 1,
    /// The new key is the same as a key the safe already uses.
    KeyInUse = 2,
    /// No recovery is pending.
    NoRecovery = 3,
    /// The recovery waiting period is not over.
    RecoveryNotReady = 4,
    /// A recovery is already pending.
    RecoveryPending = 5,
    /// No backup change is pending.
    NoBackupChange = 6,
    /// The backup change waiting period is not over.
    BackupChangeNotReady = 7,
    /// A backup change is already pending.
    BackupChangePending = 8,
    /// The safe's record is missing a value its constructor writes. Can't
    /// happen on a safe created normally; named so it never fails silently.
    NotSetUp = 9,
    /// The nonce can't go past 2^64 - 1.
    NonceOverflow = 10,
}

#[contractevent]
pub struct SafeCreated {
    pub main_key: BytesN<32>,
    pub backup_key: BytesN<32>,
    pub recovery_delay: u64,
}

#[contractevent]
pub struct MainKeyRotated {
    pub main_key: BytesN<32>,
}

#[contractevent]
pub struct BackupChangeStarted {
    pub new_key: BytesN<32>,
    pub ready_at: u64,
}

#[contractevent]
pub struct BackupChangeCancelled {}

#[contractevent]
pub struct BackupKeyChanged {
    pub backup_key: BytesN<32>,
}

#[contractevent]
pub struct RecoveryStarted {
    pub new_key: BytesN<32>,
    pub ready_at: u64,
}

#[contractevent]
pub struct RecoveryCancelled {}

#[contractevent]
pub struct RecoveryFinished {
    pub main_key: BytesN<32>,
}

#[contract]
pub struct Safe;

#[contractimpl]
impl Safe {
    /// Creates the safe. Both keys must sign `setup_message`, which proves the
    /// owner holds them before any funds arrive.
    pub fn __constructor(
        env: Env,
        main_key: BytesN<KEY_LEN>,
        main_sig: BytesN<SIG_LEN>,
        backup_key: BytesN<KEY_LEN>,
        backup_sig: BytesN<SIG_LEN>,
        recovery_delay: u64,
    ) {
        let main = fingerprint(&env, &main_key);
        let backup = fingerprint(&env, &backup_key);
        if main == backup {
            panic_with_error!(&env, Error::KeyInUse);
        }
        let msg = setup_msg(&env, &main, &backup, recovery_delay);
        verify(&env, &main_key, &msg, &main_sig);
        verify(&env, &backup_key, &msg, &backup_sig);

        let s = env.storage().instance();
        s.set(&DataKey::MainKey, &main);
        s.set(&DataKey::BackupKey, &backup);
        s.set(&DataKey::RecoveryDelay, &recovery_delay);
        s.set(&DataKey::Nonce, &0u64);
        s.set(&DataKey::RecoveryReadyAt, &0u64);
        s.set(&DataKey::BackupReadyAt, &0u64);
        bump(&env);
        SafeCreated {
            main_key: main,
            backup_key: backup,
            recovery_delay,
        }
        .publish(&env);
    }

    /// Replaces the main key. Needs the safe's own authorization (so the
    /// current main key, through `__check_auth`) and the new key's signature
    /// over `rotate_message`. Cancels any pending recovery.
    pub fn rotate(
        env: Env,
        new_key: BytesN<KEY_LEN>,
        new_sig: BytesN<SIG_LEN>,
    ) -> Result<(), Error> {
        env.current_contract_address().require_auth();
        let st = state(&env);
        let new_fp = fingerprint(&env, &new_key);
        if new_fp == st.main_key || new_fp == st.backup_key {
            return Err(Error::KeyInUse);
        }
        verify(
            &env,
            &new_key,
            &key_msg(&env, "rotate", st.nonce, &new_fp),
            &new_sig,
        );
        let s = env.storage().instance();
        s.set(&DataKey::MainKey, &new_fp);
        s.remove(&DataKey::RecoveryKey);
        s.set(&DataKey::RecoveryReadyAt, &0u64);
        next_nonce(&env, st.nonce);
        MainKeyRotated { main_key: new_fp }.publish(&env);
        Ok(())
    }

    /// Starts replacing the backup key, for example if it may have been seen.
    /// Needs the safe's own authorization (the main key) and the new backup
    /// key's signature over `backup_message`. The new key takes over only
    /// after the recovery delay, and the current backup key can cancel until
    /// then (`cancel_backup_change`). Returns the time it can be finished.
    pub fn start_backup_change(
        env: Env,
        new_key: BytesN<KEY_LEN>,
        new_sig: BytesN<SIG_LEN>,
    ) -> Result<u64, Error> {
        env.current_contract_address().require_auth();
        let st = state(&env);
        if st.pending_backup.is_some() {
            return Err(Error::BackupChangePending);
        }
        let new_fp = fingerprint(&env, &new_key);
        if new_fp == st.main_key || new_fp == st.backup_key {
            return Err(Error::KeyInUse);
        }
        verify(
            &env,
            &new_key,
            &key_msg(&env, "start_backup_change", st.nonce, &new_fp),
            &new_sig,
        );
        let ready_at = env.ledger().timestamp().saturating_add(st.recovery_delay);
        let s = env.storage().instance();
        s.set(&DataKey::PendingBackup, &new_fp);
        s.set(&DataKey::BackupReadyAt, &ready_at);
        next_nonce(&env, st.nonce);
        BackupChangeStarted {
            new_key: new_fp,
            ready_at,
        }
        .publish(&env);
        Ok(ready_at)
    }

    /// Stops a pending backup change. Signed by the current backup key over
    /// `cancel_backup_message`, so the owner who keeps the backup offline can
    /// stop a change they didn't start, even if the main key was stolen.
    pub fn cancel_backup_change(
        env: Env,
        backup_key: BytesN<KEY_LEN>,
        backup_sig: BytesN<SIG_LEN>,
    ) -> Result<(), Error> {
        let st = state(&env);
        let pending = st.pending_backup.ok_or(Error::NoBackupChange)?;
        if fingerprint(&env, &backup_key) != st.backup_key {
            return Err(Error::WrongKey);
        }
        verify(
            &env,
            &backup_key,
            &key_msg(&env, "cancel_backup_change", st.nonce, &pending),
            &backup_sig,
        );
        clear_backup_change(&env);
        next_nonce(&env, st.nonce);
        BackupChangeCancelled {}.publish(&env);
        Ok(())
    }

    /// Makes the pending backup key the backup key once the delay is over.
    /// Anyone can call it: the main key and the new backup key already signed.
    pub fn finish_backup_change(env: Env) -> Result<(), Error> {
        let st = state(&env);
        let new_fp = st.pending_backup.ok_or(Error::NoBackupChange)?;
        if env.ledger().timestamp() < st.backup_ready_at {
            return Err(Error::BackupChangeNotReady);
        }
        if new_fp == st.main_key {
            return Err(Error::KeyInUse);
        }
        env.storage().instance().set(&DataKey::BackupKey, &new_fp);
        clear_backup_change(&env);
        next_nonce(&env, st.nonce);
        BackupKeyChanged { backup_key: new_fp }.publish(&env);
        Ok(())
    }

    /// For an owner who lost the main key: the backup key and a new key both
    /// sign `recovery_message`. The new key becomes the main key only after
    /// the recovery delay, and the main key can cancel until then.
    pub fn start_recovery(
        env: Env,
        new_key: BytesN<KEY_LEN>,
        new_sig: BytesN<SIG_LEN>,
        backup_key: BytesN<KEY_LEN>,
        backup_sig: BytesN<SIG_LEN>,
    ) -> Result<u64, Error> {
        let st = state(&env);
        if fingerprint(&env, &backup_key) != st.backup_key {
            return Err(Error::WrongKey);
        }
        if st.recovery_key.is_some() {
            return Err(Error::RecoveryPending);
        }
        let new_fp = fingerprint(&env, &new_key);
        if new_fp == st.main_key || new_fp == st.backup_key {
            return Err(Error::KeyInUse);
        }
        let msg = key_msg(&env, "start_recovery", st.nonce, &new_fp);
        verify(&env, &backup_key, &msg, &backup_sig);
        verify(&env, &new_key, &msg, &new_sig);

        let ready_at = env.ledger().timestamp().saturating_add(st.recovery_delay);
        let s = env.storage().instance();
        s.set(&DataKey::RecoveryKey, &new_fp);
        s.set(&DataKey::RecoveryReadyAt, &ready_at);
        next_nonce(&env, st.nonce);
        RecoveryStarted {
            new_key: new_fp,
            ready_at,
        }
        .publish(&env);
        Ok(ready_at)
    }

    /// Stops a pending recovery. Needs the safe's own authorization (the main key).
    pub fn cancel_recovery(env: Env) -> Result<(), Error> {
        env.current_contract_address().require_auth();
        let st = state(&env);
        if st.recovery_key.is_none() {
            return Err(Error::NoRecovery);
        }
        let s = env.storage().instance();
        s.remove(&DataKey::RecoveryKey);
        s.set(&DataKey::RecoveryReadyAt, &0u64);
        next_nonce(&env, st.nonce);
        RecoveryCancelled {}.publish(&env);
        Ok(())
    }

    /// Makes the recovered key the main key once the delay is over. Anyone can
    /// call it: the new key and the backup key already signed.
    pub fn finish_recovery(env: Env) -> Result<(), Error> {
        let st = state(&env);
        let new_fp = st.recovery_key.ok_or(Error::NoRecovery)?;
        if env.ledger().timestamp() < st.recovery_ready_at {
            return Err(Error::RecoveryNotReady);
        }
        let s = env.storage().instance();
        s.set(&DataKey::MainKey, &new_fp);
        s.remove(&DataKey::RecoveryKey);
        s.set(&DataKey::RecoveryReadyAt, &0u64);
        // A backup change still pending was started by the old main key, which
        // the owner has just replaced because it was lost (or stolen).
        if st.pending_backup.is_some() {
            clear_backup_change(&env);
            BackupChangeCancelled {}.publish(&env);
        }
        next_nonce(&env, st.nonce);
        RecoveryFinished { main_key: new_fp }.publish(&env);
        Ok(())
    }

    pub fn state(env: Env) -> SafeState {
        state(&env)
    }

    /// SHA-256 fingerprint of a public key, as the safe stores it.
    pub fn fingerprint(env: Env, key: BytesN<KEY_LEN>) -> BytesN<32> {
        fingerprint(&env, &key)
    }

    /// Bytes the new key signs for `rotate`, at the current nonce.
    pub fn rotate_message(env: Env, new_key: BytesN<32>) -> Bytes {
        key_msg(&env, "rotate", state(&env).nonce, &new_key)
    }

    /// Bytes the new backup key signs for `start_backup_change`, at the current nonce.
    pub fn backup_message(env: Env, new_key: BytesN<32>) -> Bytes {
        key_msg(&env, "start_backup_change", state(&env).nonce, &new_key)
    }

    /// Bytes the current backup key signs for `cancel_backup_change`: they
    /// name the pending key being cancelled, at the current nonce.
    pub fn cancel_backup_message(env: Env, pending_key: BytesN<32>) -> Bytes {
        key_msg(&env, "cancel_backup_change", state(&env).nonce, &pending_key)
    }

    /// Bytes the backup key and the new key sign for `start_recovery`, at the current nonce.
    pub fn recovery_message(env: Env, new_key: BytesN<32>) -> Bytes {
        key_msg(&env, "start_recovery", state(&env).nonce, &new_key)
    }

    /// Lets the safe's record and the shared safe code live longer. Anyone can
    /// pay for it.
    pub fn extend(env: Env) {
        env.deployer()
            .extend_ttl(env.current_contract_address(), BUMP_THRESHOLD, BUMP_TO);
    }
}

#[contractimpl]
impl CustomAccountInterface for Safe {
    type Signature = SafeSignature;
    type Error = Error;

    /// Runs for every authorization this account gives. Accepts only an
    /// ML-DSA-87 signature by the current main key over Soroban's payload,
    /// which already binds the network, a nonce, an expiry ledger and the
    /// exact calls being authorized. A bad signature traps the transaction.
    #[allow(non_snake_case)]
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: SafeSignature,
        _auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        let main: BytesN<32> = env.storage().instance().get(&DataKey::MainKey).ok_or(Error::NotSetUp)?;
        if fingerprint(&env, &signature.public_key) != main {
            return Err(Error::WrongKey);
        }
        let payload: Bytes = signature_payload.to_bytes().into();
        verify(&env, &signature.public_key, &payload, &signature.signature);
        bump(&env);
        Ok(())
    }
}

// ------------------------------------------------------------------- messages

/// The bytes both keys sign when the safe is created: the XDR of the ScVal
/// vector [tag, network id, "setup", main fingerprint, backup fingerprint,
/// recovery delay]. It names no contract address, so a client can sign it
/// before the safe exists; it only proves the owner holds both keys.
pub fn setup_msg(env: &Env, main: &BytesN<32>, backup: &BytesN<32>, recovery_delay: u64) -> Bytes {
    let mut v: Vec<Val> = Vec::new(env);
    v.push_back(Symbol::new(env, MESSAGE_TAG).into_val(env));
    v.push_back(env.ledger().network_id().into_val(env));
    v.push_back(Symbol::new(env, "setup").into_val(env));
    v.push_back(main.into_val(env));
    v.push_back(backup.into_val(env));
    v.push_back(recovery_delay.into_val(env));
    v.to_xdr(env)
}

/// The bytes a key signs to prove itself for a key change on this safe: the
/// XDR of [tag, network id, this safe, action, nonce, new key fingerprint].
fn key_msg(env: &Env, action: &str, nonce: u64, new_key: &BytesN<32>) -> Bytes {
    let mut v: Vec<Val> = Vec::new(env);
    v.push_back(Symbol::new(env, MESSAGE_TAG).into_val(env));
    v.push_back(env.ledger().network_id().into_val(env));
    v.push_back(env.current_contract_address().into_val(env));
    v.push_back(Symbol::new(env, action).into_val(env));
    v.push_back(nonce.into_val(env));
    v.push_back(new_key.into_val(env));
    v.to_xdr(env)
}

// -------------------------------------------------------------------- helpers

/// Traps the whole transaction if the signature does not verify.
fn verify(env: &Env, key: &BytesN<KEY_LEN>, msg: &Bytes, sig: &BytesN<SIG_LEN>) {
    env.crypto()
        .ml_dsa_87_verify(key, msg, sig, &Bytes::from_slice(env, CONTEXT));
}

pub fn fingerprint(env: &Env, key: &BytesN<KEY_LEN>) -> BytesN<32> {
    env.crypto().sha256(&Bytes::from(key.clone())).to_bytes()
}

/// Reads a value the constructor always writes; fails with `NotSetUp` if not.
fn required<V: TryFromVal<Env, Val>>(env: &Env, key: &DataKey) -> V {
    env.storage()
        .instance()
        .get(key)
        .unwrap_or_else(|| panic_with_error!(env, Error::NotSetUp))
}

fn state(env: &Env) -> SafeState {
    let s = env.storage().instance();
    SafeState {
        main_key: required(env, &DataKey::MainKey),
        backup_key: required(env, &DataKey::BackupKey),
        recovery_delay: required(env, &DataKey::RecoveryDelay),
        nonce: required(env, &DataKey::Nonce),
        recovery_key: s.get(&DataKey::RecoveryKey),
        recovery_ready_at: required(env, &DataKey::RecoveryReadyAt),
        pending_backup: s.get(&DataKey::PendingBackup),
        backup_ready_at: required(env, &DataKey::BackupReadyAt),
    }
}

fn clear_backup_change(env: &Env) {
    let s = env.storage().instance();
    s.remove(&DataKey::PendingBackup);
    s.set(&DataKey::BackupReadyAt, &0u64);
}

fn next_nonce(env: &Env, nonce: u64) {
    let next = nonce
        .checked_add(1)
        .unwrap_or_else(|| panic_with_error!(env, Error::NonceOverflow));
    env.storage().instance().set(&DataKey::Nonce, &next);
    bump(env);
}

/// Extends this safe's own record only. The safe code is shared by every safe
/// and Stellar charges rent on code by its in-memory size, so extending it on
/// every call would make each safe pay for all of them. The code is extended
/// separately (see `extend`).
fn bump(env: &Env) {
    env.deployer().extend_ttl_for_contract_instance(
        env.current_contract_address(),
        BUMP_THRESHOLD,
        BUMP_TO,
    );
}
