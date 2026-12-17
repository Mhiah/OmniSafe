//! DEMO ONLY. A minimal SEP-41 token that exists purely on Soroban: no classic
//! asset behind it, so no trustline and nothing in Horizon's account balances.
//!
//! Real accounts can hold tokens like this (any token contract written in Rust
//! rather than wrapped from a classic asset). Horizon doesn't list them, and
//! closing the `G...` account does not remove them: the balance is contract
//! data keyed by the address, so it outlives the account. OmniSafe's demo uses
//! this token to prove the move takes such tokens too, and that the
//! completeness check reads them on-chain instead of trusting "account closed".
//!
//! Not audited, not for real value. The admin can mint freely.

#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenInterface, Address, Env, MuxedAddress, String,
};

#[cfg(test)]
mod test;

const DAY: u32 = 17_280;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Decimals,
    Name,
    Symbol,
    Balance(Address),
    Allowance(Address, Address),
}

#[contracttype]
#[derive(Clone)]
struct Allowance {
    amount: i128,
    live_until_ledger: u32,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NegativeAmount = 1,
    InsufficientBalance = 2,
    InsufficientAllowance = 3,
    BadExpiry = 4,
    Overflow = 5,
}

#[contractevent]
pub struct Transfer {
    #[topic]
    pub from: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Mint {
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Burn {
    #[topic]
    pub from: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Approve {
    #[topic]
    pub from: Address,
    #[topic]
    pub spender: Address,
    pub amount: i128,
    pub live_until_ledger: u32,
}

#[contract]
pub struct DemoToken;

#[contractimpl]
impl DemoToken {
    pub fn __constructor(env: Env, admin: Address, decimals: u32, name: String, symbol: String) {
        let s = env.storage().instance();
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::Decimals, &decimals);
        s.set(&DataKey::Name, &name);
        s.set(&DataKey::Symbol, &symbol);
        s.extend_ttl(30 * DAY, 90 * DAY);
    }

    /// The admin creates `amount` new tokens for `to`.
    pub fn mint(env: Env, to: Address, amount: i128) {
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        positive(&env, amount);
        set_balance(&env, &to, add(&env, balance(&env, &to), amount));
        Mint { to, amount }.publish(&env);
    }
}

#[contractimpl]
impl TokenInterface for DemoToken {
    fn allowance(env: Env, from: Address, spender: Address) -> i128 {
        allowance(&env, &from, &spender)
    }

    fn approve(env: Env, from: Address, spender: Address, amount: i128, live_until_ledger: u32) {
        from.require_auth();
        positive(&env, amount);
        if amount > 0 && live_until_ledger < env.ledger().sequence() {
            panic_with_error!(&env, Error::BadExpiry);
        }
        let key = DataKey::Allowance(from.clone(), spender.clone());
        let t = env.storage().temporary();
        t.set(&key, &Allowance { amount, live_until_ledger });
        if amount > 0 {
            let live_for = live_until_ledger - env.ledger().sequence();
            t.extend_ttl(&key, live_for, live_for);
        }
        Approve { from, spender, amount, live_until_ledger }.publish(&env);
    }

    fn balance(env: Env, id: Address) -> i128 {
        balance(&env, &id)
    }

    fn transfer(env: Env, from: Address, to: MuxedAddress, amount: i128) {
        from.require_auth();
        move_tokens(&env, &from, &to.address(), amount);
    }

    fn transfer_from(env: Env, spender: Address, from: Address, to: Address, amount: i128) {
        spender.require_auth();
        spend_allowance(&env, &from, &spender, amount);
        move_tokens(&env, &from, &to, amount);
    }

    fn burn(env: Env, from: Address, amount: i128) {
        from.require_auth();
        take(&env, &from, amount);
        Burn { from, amount }.publish(&env);
    }

    fn burn_from(env: Env, spender: Address, from: Address, amount: i128) {
        spender.require_auth();
        spend_allowance(&env, &from, &spender, amount);
        take(&env, &from, amount);
        Burn { from, amount }.publish(&env);
    }

    fn decimals(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::Decimals).unwrap()
    }

    fn name(env: Env) -> String {
        env.storage().instance().get(&DataKey::Name).unwrap()
    }

    fn symbol(env: Env) -> String {
        env.storage().instance().get(&DataKey::Symbol).unwrap()
    }
}

fn positive(env: &Env, amount: i128) {
    if amount < 0 {
        panic_with_error!(env, Error::NegativeAmount);
    }
}

/// Adds to a balance; a total past i128::MAX fails with `Overflow` (found by Scout).
fn add(env: &Env, have: i128, amount: i128) -> i128 {
    have.checked_add(amount)
        .unwrap_or_else(|| panic_with_error!(env, Error::Overflow))
}

fn balance(env: &Env, id: &Address) -> i128 {
    env.storage()
        .persistent()
        .get(&DataKey::Balance(id.clone()))
        .unwrap_or(0)
}

fn set_balance(env: &Env, id: &Address, amount: i128) {
    let key = DataKey::Balance(id.clone());
    let p = env.storage().persistent();
    p.set(&key, &amount);
    p.extend_ttl(&key, 30 * DAY, 90 * DAY);
}

fn take(env: &Env, from: &Address, amount: i128) {
    positive(env, amount);
    let have = balance(env, from);
    if have < amount {
        panic_with_error!(env, Error::InsufficientBalance);
    }
    set_balance(env, from, have - amount);
}

fn move_tokens(env: &Env, from: &Address, to: &Address, amount: i128) {
    take(env, from, amount);
    set_balance(env, to, add(env, balance(env, to), amount));
    Transfer { from: from.clone(), to: to.clone(), amount }.publish(env);
}

fn allowance(env: &Env, from: &Address, spender: &Address) -> i128 {
    let a: Option<Allowance> = env
        .storage()
        .temporary()
        .get(&DataKey::Allowance(from.clone(), spender.clone()));
    match a {
        Some(a) if a.live_until_ledger >= env.ledger().sequence() => a.amount,
        _ => 0,
    }
}

fn spend_allowance(env: &Env, from: &Address, spender: &Address, amount: i128) {
    positive(env, amount);
    let have = allowance(env, from, spender);
    if have < amount {
        panic_with_error!(env, Error::InsufficientAllowance);
    }
    // Spending 0 needs no allowance entry (found by Scout: this used to
    // unwrap a missing entry and fail).
    let key = DataKey::Allowance(from.clone(), spender.clone());
    if let Some(mut a) = env.storage().temporary().get::<_, Allowance>(&key) {
        a.amount = have - amount;
        env.storage().temporary().set(&key, &a);
    }
}
