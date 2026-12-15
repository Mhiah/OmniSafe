//! OmniSafe: one Stellar contract that holds many customers' funds, where each
//! customer's balance can only be moved with that customer's own ML-DSA-87
//! post-quantum signature.
//!
//! Built for Protocol 30 ("Bell"):
//! - CAP-87 (ML-DSA verification) protects every withdrawal, key rotation and
//!   recovery. The contract checks ML-DSA-87 signatures itself, per customer.
//! - CAP-84 (muxed contract addresses) gives every customer a `W...` deposit
//!   address on this one contract: `W...` = this contract + the customer id.
//!
//! Roles:
//! - Customer: holds a main ML-DSA-87 key (everyday) and a backup key (kept
//!   offline). Only these keys can spend, rotate or recover the customer's balance.
//! - Operator: the business running the vault. It can only credit deposits that
//!   arrived at a `W...` address. It has no function that spends, rotates or
//!   recovers anything, and it can never credit more than the contract holds.
//! - Anyone: may submit a customer-signed action and pay the fee, and may finish
//!   a recovery whose waiting period is over.
//!
//! Keys are stored as SHA-256 fingerprints to keep storage rent low. The full
//! public key travels with each signed action and must match the fingerprint.
//!
//! Only the account-level authorization here is post-quantum. The Stellar
//! transaction that carries it is still signed by its source account with
//! Ed25519, as on every Stellar transaction today.

#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, xdr::ToXdr, Address,
    Bytes, BytesN, Env, IntoVal, MuxedAddress, Symbol, Val, Vec,
};

#[cfg(test)]
mod test;

/// Size of an encoded ML-DSA-87 public key (FIPS 204).
pub const KEY_LEN: usize = 2592;
/// Size of an encoded ML-DSA-87 signature (FIPS 204).
pub const SIG_LEN: usize = 4627;
/// FIPS 204 context string every OmniSafe signature is made with.
pub const CONTEXT: &[u8] = b"omnisafe/v1";
/// First item of every signed message, so an OmniSafe signature can't be
/// mistaken for a signature over anything else.
pub const MESSAGE_TAG: &str = "omnisafe_v1";

const LEDGERS_PER_DAY: u32 = 17_280;
const BUMP_THRESHOLD: u32 = 7 * LEDGERS_PER_DAY;
const BUMP_TO: u32 = 30 * LEDGERS_PER_DAY;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Operator,
    Token,
    RecoveryDelay,
    NextId,
    TotalCredited,
    Customer(u64),
    /// A key fingerprint that has ever been registered. Keys are never reused.
    KeyUsed(BytesN<32>),
    /// A deposit reference the operator has already credited.
    Credited(BytesN<32>),
}

/// One customer's record.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Customer {
    /// SHA-256 fingerprint of the main ML-DSA-87 public key.
    pub main_key: BytesN<32>,
    /// SHA-256 fingerprint of the backup ML-DSA-87 public key.
    pub backup_key: BytesN<32>,
    /// Amount of the vault's token this customer owns, in stroops.
    pub balance: i128,
    /// Number the next signed action must carry. Rises by one per action.
    pub nonce: u64,
    /// Fingerprint of the new main key a pending recovery will switch to.
    pub recovery_key: Option<BytesN<32>>,
    /// Ledger time (seconds) from which anyone may finish the pending
    /// recovery. 0 when no recovery is pending.
    pub recovery_ready_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub operator: Address,
    pub token: Address,
    /// Seconds a recovery must wait before it can be finished.
    pub recovery_delay: u64,
    /// Id the next registered customer will get.
    pub next_id: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Totals {
    /// Sum of every customer balance.
    pub credited: i128,
    /// Token balance the contract actually holds.
    pub held: i128,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// No customer has this id.
    UnknownCustomer = 1,
    /// The public key given does not match the customer's registered key.
    WrongKey = 2,
    /// The signed nonce is not the customer's current nonce (replay or out of order).
    BadNonce = 3,
    /// The signed action's expiry time has passed.
    Expired = 4,
    /// Amount must be greater than zero.
    BadAmount = 5,
    /// The customer's balance is lower than the amount.
    InsufficientBalance = 6,
    /// The credit would make credited balances exceed what the contract holds.
    ExceedsUnassigned = 7,
    /// This deposit reference was already credited.
    AlreadyCredited = 8,
    /// This key is already registered, or main and backup are the same key.
    KeyInUse = 9,
    /// The customer has no pending recovery.
    NoRecovery = 10,
    /// The recovery delay has not passed yet.
    RecoveryNotReady = 11,
    /// A `W...` address for a different contract was given.
    WrongContract = 12,
    /// A deposit address without a customer id was given.
    NotMuxed = 13,
    /// A recovery is already pending. Cancel it with the main key first.
    RecoveryPending = 14,
}

#[contractevent]
pub struct Registered {
    #[topic]
    pub id: u64,
}

#[contractevent]
pub struct Credited {
    #[topic]
    pub id: u64,
    pub amount: i128,
    pub deposit_ref: BytesN<32>,
}

#[contractevent]
pub struct Deposited {
    #[topic]
    pub id: u64,
    pub from: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Withdrawn {
    #[topic]
    pub id: u64,
    pub to: Address,
    pub to_muxed_id: Option<u64>,
    pub amount: i128,
}

#[contractevent]
pub struct KeyRotated {
    #[topic]
    pub id: u64,
}

#[contractevent]
pub struct RecoveryStarted {
    #[topic]
    pub id: u64,
    pub ready_at: u64,
}

#[contractevent]
pub struct RecoveryCancelled {
    #[topic]
    pub id: u64,
}

#[contractevent]
pub struct RecoveryFinished {
    #[topic]
    pub id: u64,
}

#[contract]
pub struct OmniSafe;

#[contractimpl]
impl OmniSafe {
    /// Sets up the vault for one token. `recovery_delay` is in seconds.
    pub fn __constructor(env: Env, operator: Address, token: Address, recovery_delay: u64) {
        let s = env.storage().instance();
        s.set(&DataKey::Operator, &operator);
        s.set(&DataKey::Token, &token);
        s.set(&DataKey::RecoveryDelay, &recovery_delay);
        s.set(&DataKey::NextId, &1u64);
        s.set(&DataKey::TotalCredited, &0i128);
    }

    // ---------------------------------------------------------------- customers

    /// Opens a customer account and returns its id. Both keys must sign
    /// `register_message`, which proves the customer holds them. Ids start at 1.
    pub fn register(
        env: Env,
        main_key: BytesN<KEY_LEN>,
        main_sig: BytesN<SIG_LEN>,
        backup_key: BytesN<KEY_LEN>,
        backup_sig: BytesN<SIG_LEN>,
    ) -> Result<u64, Error> {
        let main = fingerprint(&env, &main_key);
        let backup = fingerprint(&env, &backup_key);
        if main == backup || key_used(&env, &main) || key_used(&env, &backup) {
            return Err(Error::KeyInUse);
        }
        let msg = register_msg(&env, &main, &backup);
        verify(&env, &main_key, &msg, &main_sig);
        verify(&env, &backup_key, &msg, &backup_sig);

        let id: u64 = env.storage().instance().get(&DataKey::NextId).unwrap();
        env.storage().instance().set(&DataKey::NextId, &(id + 1));
        mark_key_used(&env, &main, id);
        mark_key_used(&env, &backup, id);
        save(
            &env,
            id,
            &Customer {
                main_key: main,
                backup_key: backup,
                balance: 0,
                nonce: 0,
                recovery_key: None,
                recovery_ready_at: 0,
            },
        );
        bump_instance(&env);
        Registered { id }.publish(&env);
        Ok(id)
    }

    /// Sends `amount` of the customer's balance to `to` (a `G...`, `C...`,
    /// `M...` or `W...` address). Signed with the customer's main key over
    /// `withdraw_message`.
    pub fn withdraw(
        env: Env,
        id: u64,
        to: MuxedAddress,
        amount: i128,
        nonce: u64,
        expires: u64,
        key: BytesN<KEY_LEN>,
        sig: BytesN<SIG_LEN>,
    ) -> Result<(), Error> {
        let mut c = load(&env, id)?;
        check_fresh(&env, &c, nonce, expires)?;
        if fingerprint(&env, &key) != c.main_key {
            return Err(Error::WrongKey);
        }
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        if amount > c.balance {
            return Err(Error::InsufficientBalance);
        }
        let msg = withdraw_msg(&env, id, &to, amount, nonce, expires);
        verify(&env, &key, &msg, &sig);

        c.balance -= amount;
        c.nonce += 1;
        save(&env, id, &c);
        set_total(&env, total(&env) - amount);
        token_client(&env).transfer(&env.current_contract_address(), &to, &amount);
        Withdrawn {
            id,
            to: to.address(),
            to_muxed_id: to.id(),
            amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Replaces the main key. Signed by the current main key and by the new
    /// key over `rotate_message`. Cancels any pending recovery.
    pub fn rotate(
        env: Env,
        id: u64,
        new_key: BytesN<KEY_LEN>,
        new_sig: BytesN<SIG_LEN>,
        nonce: u64,
        expires: u64,
        key: BytesN<KEY_LEN>,
        sig: BytesN<SIG_LEN>,
    ) -> Result<(), Error> {
        let mut c = load(&env, id)?;
        check_fresh(&env, &c, nonce, expires)?;
        if fingerprint(&env, &key) != c.main_key {
            return Err(Error::WrongKey);
        }
        let new_main = fingerprint(&env, &new_key);
        if key_used(&env, &new_main) {
            return Err(Error::KeyInUse);
        }
        let msg = rotate_msg(&env, id, &new_main, nonce, expires);
        verify(&env, &key, &msg, &sig);
        verify(&env, &new_key, &msg, &new_sig);

        mark_key_used(&env, &new_main, id);
        c.main_key = new_main;
        c.recovery_key = None;
        c.recovery_ready_at = 0;
        c.nonce += 1;
        save(&env, id, &c);
        KeyRotated { id }.publish(&env);
        Ok(())
    }

    /// For a customer who lost the main key: the backup key asks to switch to
    /// a new main key. The switch can be finished only after the recovery
    /// delay, and the main key can cancel it until then. Signed by the backup
    /// key and by the new key over `recovery_message`.
    pub fn start_recovery(
        env: Env,
        id: u64,
        new_key: BytesN<KEY_LEN>,
        new_sig: BytesN<SIG_LEN>,
        nonce: u64,
        expires: u64,
        backup_key: BytesN<KEY_LEN>,
        backup_sig: BytesN<SIG_LEN>,
    ) -> Result<u64, Error> {
        let mut c = load(&env, id)?;
        check_fresh(&env, &c, nonce, expires)?;
        if fingerprint(&env, &backup_key) != c.backup_key {
            return Err(Error::WrongKey);
        }
        if c.recovery_key.is_some() {
            return Err(Error::RecoveryPending);
        }
        let new_main = fingerprint(&env, &new_key);
        if key_used(&env, &new_main) {
            return Err(Error::KeyInUse);
        }
        let msg = recovery_msg(&env, id, &new_main, nonce, expires);
        verify(&env, &backup_key, &msg, &backup_sig);
        verify(&env, &new_key, &msg, &new_sig);

        let delay: u64 = env
            .storage()
            .instance()
            .get(&DataKey::RecoveryDelay)
            .unwrap();
        let ready_at = env.ledger().timestamp().saturating_add(delay);
        mark_key_used(&env, &new_main, id);
        c.recovery_key = Some(new_main);
        c.recovery_ready_at = ready_at;
        c.nonce += 1;
        save(&env, id, &c);
        RecoveryStarted { id, ready_at }.publish(&env);
        Ok(ready_at)
    }

    /// Stops a pending recovery. Signed with the main key over `cancel_message`.
    pub fn cancel_recovery(
        env: Env,
        id: u64,
        nonce: u64,
        expires: u64,
        key: BytesN<KEY_LEN>,
        sig: BytesN<SIG_LEN>,
    ) -> Result<(), Error> {
        let mut c = load(&env, id)?;
        check_fresh(&env, &c, nonce, expires)?;
        if fingerprint(&env, &key) != c.main_key {
            return Err(Error::WrongKey);
        }
        if c.recovery_key.is_none() {
            return Err(Error::NoRecovery);
        }
        let msg = cancel_msg(&env, id, nonce, expires);
        verify(&env, &key, &msg, &sig);

        c.recovery_key = None;
        c.recovery_ready_at = 0;
        c.nonce += 1;
        save(&env, id, &c);
        RecoveryCancelled { id }.publish(&env);
        Ok(())
    }

    /// Makes the recovered key the main key once the delay is over. Anyone can
    /// call it: the new key was already proven when the recovery started.
    pub fn finish_recovery(env: Env, id: u64) -> Result<(), Error> {
        let mut c = load(&env, id)?;
        let new_main = c.recovery_key.clone().ok_or(Error::NoRecovery)?;
        if env.ledger().timestamp() < c.recovery_ready_at {
            return Err(Error::RecoveryNotReady);
        }
        c.main_key = new_main;
        c.recovery_key = None;
        c.recovery_ready_at = 0;
        // Any action signed with the old main key is now void.
        c.nonce += 1;
        save(&env, id, &c);
        RecoveryFinished { id }.publish(&env);
        Ok(())
    }

    // ----------------------------------------------------------------- deposits

    /// Direct deposit, with no trust in the operator: moves `amount` from
    /// `from` into the vault and credits the customer in the same transaction.
    /// `to` is the customer's `W...` address (this contract + customer id).
    pub fn deposit(env: Env, from: Address, to: MuxedAddress, amount: i128) -> Result<(), Error> {
        from.require_auth();
        if to.address() != env.current_contract_address() {
            return Err(Error::WrongContract);
        }
        let id = to.id().ok_or(Error::NotMuxed)?;
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        let mut c = load(&env, id)?;
        token_client(&env).transfer(
            &from,
            &MuxedAddress::from(env.current_contract_address()),
            &amount,
        );
        c.balance = c.balance.checked_add(amount).ok_or(Error::BadAmount)?;
        save(&env, id, &c);
        set_total(
            &env,
            total(&env).checked_add(amount).ok_or(Error::BadAmount)?,
        );
        Deposited { id, from, amount }.publish(&env);
        Ok(())
    }

    /// Credits a payment that arrived at a customer's `W...` address. The
    /// token contract records the customer id only in its transfer event, so
    /// the operator's deposit watcher reads the event and calls this.
    /// `deposit_ref` identifies the payment (the watcher uses a hash of the
    /// transaction hash and event index) and can be credited only once. The
    /// total credited can never exceed what the contract holds.
    pub fn credit(env: Env, id: u64, amount: i128, deposit_ref: BytesN<32>) -> Result<(), Error> {
        operator(&env).require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        let mut c = load(&env, id)?;
        let ref_key = DataKey::Credited(deposit_ref.clone());
        if env.storage().persistent().has(&ref_key) {
            return Err(Error::AlreadyCredited);
        }
        let new_total = total(&env).checked_add(amount).ok_or(Error::BadAmount)?;
        let held = token_client(&env).balance(&env.current_contract_address());
        if new_total > held {
            return Err(Error::ExceedsUnassigned);
        }
        c.balance += amount;
        save(&env, id, &c);
        set_total(&env, new_total);
        env.storage().persistent().set(&ref_key, &id);
        bump_persistent(&env, &ref_key);
        Credited {
            id,
            amount,
            deposit_ref,
        }
        .publish(&env);
        Ok(())
    }

    /// Hands the operator role to a new address. Needs the current operator.
    pub fn set_operator(env: Env, new_operator: Address) {
        operator(&env).require_auth();
        env.storage()
            .instance()
            .set(&DataKey::Operator, &new_operator);
        bump_instance(&env);
    }

    // -------------------------------------------------------------------- views

    pub fn customer(env: Env, id: u64) -> Result<Customer, Error> {
        load(&env, id)
    }

    pub fn totals(env: Env) -> Totals {
        Totals {
            credited: total(&env),
            held: token_client(&env).balance(&env.current_contract_address()),
        }
    }

    pub fn config(env: Env) -> Config {
        let s = env.storage().instance();
        Config {
            operator: s.get(&DataKey::Operator).unwrap(),
            token: s.get(&DataKey::Token).unwrap(),
            recovery_delay: s.get(&DataKey::RecoveryDelay).unwrap(),
            next_id: s.get(&DataKey::NextId).unwrap(),
        }
    }

    /// SHA-256 fingerprint of a public key, as the contract stores it.
    pub fn fingerprint(env: Env, key: BytesN<KEY_LEN>) -> BytesN<32> {
        fingerprint(&env, &key)
    }

    // ------------------------------------------- the exact bytes each key signs
    // Clients may build these themselves (see docs/MESSAGES.md) or read them here.

    pub fn register_message(env: Env, main_key: BytesN<32>, backup_key: BytesN<32>) -> Bytes {
        register_msg(&env, &main_key, &backup_key)
    }

    pub fn withdraw_message(
        env: Env,
        id: u64,
        to: MuxedAddress,
        amount: i128,
        nonce: u64,
        expires: u64,
    ) -> Bytes {
        withdraw_msg(&env, id, &to, amount, nonce, expires)
    }

    pub fn rotate_message(
        env: Env,
        id: u64,
        new_key: BytesN<32>,
        nonce: u64,
        expires: u64,
    ) -> Bytes {
        rotate_msg(&env, id, &new_key, nonce, expires)
    }

    pub fn recovery_message(
        env: Env,
        id: u64,
        new_key: BytesN<32>,
        nonce: u64,
        expires: u64,
    ) -> Bytes {
        recovery_msg(&env, id, &new_key, nonce, expires)
    }

    pub fn cancel_message(env: Env, id: u64, nonce: u64, expires: u64) -> Bytes {
        cancel_msg(&env, id, nonce, expires)
    }
}

// ------------------------------------------------------------------- messages

/// Every signed message is the XDR of one ScVal vector:
/// [tag, network id, this contract, action, customer id, nonce, expires, ...payload].
fn message(env: &Env, action: &str, id: u64, nonce: u64, expires: u64, payload: Vec<Val>) -> Bytes {
    let mut v: Vec<Val> = Vec::new(env);
    v.push_back(Symbol::new(env, MESSAGE_TAG).into_val(env));
    v.push_back(env.ledger().network_id().into_val(env));
    v.push_back(env.current_contract_address().into_val(env));
    v.push_back(Symbol::new(env, action).into_val(env));
    v.push_back(id.into_val(env));
    v.push_back(nonce.into_val(env));
    v.push_back(expires.into_val(env));
    v.append(&payload);
    v.to_xdr(env)
}

fn register_msg(env: &Env, main: &BytesN<32>, backup: &BytesN<32>) -> Bytes {
    let mut p: Vec<Val> = Vec::new(env);
    p.push_back(main.into_val(env));
    p.push_back(backup.into_val(env));
    message(env, "register", 0, 0, 0, p)
}

fn withdraw_msg(
    env: &Env,
    id: u64,
    to: &MuxedAddress,
    amount: i128,
    nonce: u64,
    expires: u64,
) -> Bytes {
    let mut p: Vec<Val> = Vec::new(env);
    p.push_back(to.into_val(env));
    p.push_back(amount.into_val(env));
    message(env, "withdraw", id, nonce, expires, p)
}

fn rotate_msg(env: &Env, id: u64, new_key: &BytesN<32>, nonce: u64, expires: u64) -> Bytes {
    let mut p: Vec<Val> = Vec::new(env);
    p.push_back(new_key.into_val(env));
    message(env, "rotate", id, nonce, expires, p)
}

fn recovery_msg(env: &Env, id: u64, new_key: &BytesN<32>, nonce: u64, expires: u64) -> Bytes {
    let mut p: Vec<Val> = Vec::new(env);
    p.push_back(new_key.into_val(env));
    message(env, "start_recovery", id, nonce, expires, p)
}

fn cancel_msg(env: &Env, id: u64, nonce: u64, expires: u64) -> Bytes {
    message(env, "cancel_recovery", id, nonce, expires, Vec::new(env))
}

// -------------------------------------------------------------------- helpers

/// Traps the whole transaction if the signature does not verify.
fn verify(env: &Env, key: &BytesN<KEY_LEN>, msg: &Bytes, sig: &BytesN<SIG_LEN>) {
    env.crypto()
        .ml_dsa_87_verify(key, msg, sig, &Bytes::from_slice(env, CONTEXT));
}

fn fingerprint(env: &Env, key: &BytesN<KEY_LEN>) -> BytesN<32> {
    env.crypto().sha256(&Bytes::from(key.clone())).to_bytes()
}

fn check_fresh(env: &Env, c: &Customer, nonce: u64, expires: u64) -> Result<(), Error> {
    if nonce != c.nonce {
        return Err(Error::BadNonce);
    }
    if env.ledger().timestamp() > expires {
        return Err(Error::Expired);
    }
    Ok(())
}

fn load(env: &Env, id: u64) -> Result<Customer, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Customer(id))
        .ok_or(Error::UnknownCustomer)
}

fn save(env: &Env, id: u64, c: &Customer) {
    let key = DataKey::Customer(id);
    env.storage().persistent().set(&key, c);
    bump_persistent(env, &key);
}

fn key_used(env: &Env, fp: &BytesN<32>) -> bool {
    env.storage()
        .persistent()
        .has(&DataKey::KeyUsed(fp.clone()))
}

fn mark_key_used(env: &Env, fp: &BytesN<32>, id: u64) {
    let key = DataKey::KeyUsed(fp.clone());
    env.storage().persistent().set(&key, &id);
    bump_persistent(env, &key);
}

fn total(env: &Env) -> i128 {
    env.storage()
        .instance()
        .get(&DataKey::TotalCredited)
        .unwrap()
}

fn set_total(env: &Env, v: i128) {
    env.storage().instance().set(&DataKey::TotalCredited, &v);
    bump_instance(env);
}

fn operator(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Operator).unwrap()
}

fn token_client(env: &Env) -> token::TokenClient<'_> {
    let addr: Address = env.storage().instance().get(&DataKey::Token).unwrap();
    token::TokenClient::new(env, &addr)
}

fn bump_persistent(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, BUMP_THRESHOLD, BUMP_TO);
}

fn bump_instance(env: &Env) {
    env.storage().instance().extend_ttl(BUMP_THRESHOLD, BUMP_TO);
}
