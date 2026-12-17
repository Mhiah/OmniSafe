//! OmniSafe mover: creates an owner's ML-DSA-87 safe and moves the owner's
//! funds into it, all in one call that the owner's current wallet signs once.
//!
//! Stellar allows one contract call per transaction, so doing this as separate
//! steps would mean a deploy, then one transfer per token, each signed by the
//! old Ed25519 key. The mover does it all at once, and checks on-chain that
//! every listed token balance in the old account is zero afterwards.
//!
//! What the mover can't do, because Stellar doesn't allow it from a contract:
//! - Move the XLM the old account must keep as its minimum balance. The owner
//!   closes the old account afterwards and that last XLM goes to a `G...`
//!   address of their choice (an account can't be closed into a contract).
//! - Discover which tokens the old account holds. The client reads them from
//!   Horizon and passes them in; the mover checks each one ends at zero.

#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, xdr::ToXdr, Address,
    BytesN, ContractExecutable, Env, Vec,
};

// Where this code comes from, inside the Wasm itself (SEP-55).
soroban_sdk::contractmeta!(key = "source_repo", val = "github:Mhiah/OmniSafe");

#[cfg(test)]
mod test;
#[cfg(test)]
mod invariant;
#[cfg(test)]
mod replay;

pub const KEY_LEN: usize = 2592;
pub const SIG_LEN: usize = 4627;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    SafeWasm,
    XlmToken,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The XLM token can't be moved "in full": its minimum balance must stay.
    /// Pass the XLM amount separately.
    XlmNotAllowedInFull = 1,
    /// A token still has a balance in the old account after the move.
    LeftBehind = 2,
    /// The XLM amount must not be negative.
    BadAmount = 3,
    /// The mover's record is missing a value its constructor writes. Can't
    /// happen on a mover deployed normally; named so it never fails silently.
    NotSetUp = 4,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Moved {
    pub token: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Migrated {
    #[topic]
    pub owner: Address,
    #[topic]
    pub safe: Address,
    pub moved: Vec<Moved>,
}

#[contract]
pub struct Mover;

#[contractimpl]
impl Mover {
    /// `safe_wasm` is the uploaded safe contract's Wasm hash. `xlm_token` is
    /// the network's XLM token contract.
    pub fn __constructor(env: Env, safe_wasm: BytesN<32>, xlm_token: Address) {
        env.storage().instance().set(&DataKey::SafeWasm, &safe_wasm);
        env.storage().instance().set(&DataKey::XlmToken, &xlm_token);
    }

    /// The address `owner`'s safe gets (or already has). Each owner can have
    /// one safe from this mover, so a client can show it before the move.
    pub fn safe_address(env: Env, owner: Address) -> Address {
        env.deployer()
            .with_current_contract(salt(&env, &owner))
            .deployed_address()
    }

    /// Creates `owner`'s safe with the given keys (both must have signed the
    /// safe's setup message), moves the full balance of every token in
    /// `tokens` and `xlm_amount` of XLM into it, and checks each listed token
    /// now has zero balance in the old account. Returns the safe's address.
    pub fn migrate(
        env: Env,
        owner: Address,
        main_key: BytesN<KEY_LEN>,
        main_sig: BytesN<SIG_LEN>,
        backup_key: BytesN<KEY_LEN>,
        backup_sig: BytesN<SIG_LEN>,
        recovery_delay: u64,
        tokens: Vec<Address>,
        xlm_amount: i128,
    ) -> Result<Address, Error> {
        owner.require_auth();
        if xlm_amount < 0 {
            return Err(Error::BadAmount);
        }
        let xlm: Address = env.storage().instance().get(&DataKey::XlmToken).ok_or(Error::NotSetUp)?;
        let wasm: BytesN<32> = env.storage().instance().get(&DataKey::SafeWasm).ok_or(Error::NotSetUp)?;

        let safe = env
            .deployer()
            .with_current_contract(salt(&env, &owner))
            .deploy_contract(
                ContractExecutable::Wasm(wasm),
                (main_key, main_sig, backup_key, backup_sig, recovery_delay),
            );

        let mut moved: Vec<Moved> = Vec::new(&env);
        for t in tokens.iter() {
            if t == xlm {
                return Err(Error::XlmNotAllowedInFull);
            }
            let client = token::TokenClient::new(&env, &t);
            let amount = client.balance(&owner);
            if amount > 0 {
                client.transfer(&owner, &safe, &amount);
            }
            if client.balance(&owner) != 0 {
                return Err(Error::LeftBehind);
            }
            moved.push_back(Moved { token: t, amount });
        }
        if xlm_amount > 0 {
            token::TokenClient::new(&env, &xlm).transfer(&owner, &safe, &xlm_amount);
            moved.push_back(Moved {
                token: xlm,
                amount: xlm_amount,
            });
        }

        Migrated {
            owner,
            safe: safe.clone(),
            moved,
        }
        .publish(&env);
        Ok(safe)
    }
}

fn salt(env: &Env, owner: &Address) -> BytesN<32> {
    env.crypto().sha256(&owner.clone().to_xdr(env)).to_bytes()
}
