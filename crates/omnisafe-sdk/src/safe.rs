//! A safe as it is on the ledger now: the code it runs and the state it keeps
//! (`contracts/safe/src/lib.rs`, `DataKey` and `SafeState`).

use crate::{
    client::{instance_key, LiveEntry},
    Client, ContractAddress, Error, Hash32, Result, Transport,
};
use serde::Serialize;
use stellar_xdr::{ContractExecutable, LedgerEntryData, ScContractInstance, ScVal};

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SafeState {
    pub address: ContractAddress,
    /// The Wasm this contract runs. Compare it with the deployment's before
    /// believing anything else here: any contract can store these names.
    pub wasm_hash: Hash32,
    pub main_key: Hash32,
    pub backup_key: Hash32,
    /// Seconds a recovery or backup change must wait.
    pub recovery_delay: u64,
    pub nonce: u64,
    /// The key a pending recovery will switch to, and from when (Unix time).
    pub recovery: Option<(Hash32, u64)>,
    /// The key a pending backup change will switch to, and from when.
    pub backup_change: Option<(Hash32, u64)>,
}

/// The contract record in a ledger entry, and the Wasm it runs, if any.
pub(crate) fn instance(e: &LiveEntry) -> Option<(&ScContractInstance, Option<Hash32>)> {
    let LedgerEntryData::ContractData(d) = &e.data else { return None };
    let ScVal::ContractInstance(i) = &d.val else { return None };
    let wasm = match &i.executable {
        ContractExecutable::Wasm(h) => Some(Hash32(h.0)),
        _ => None,
    };
    Some((i, wasm))
}

/// A value kept under a `#[contracttype]` enum key with no fields.
pub(crate) fn stored<'a>(i: &'a ScContractInstance, name: &str) -> Option<&'a ScVal> {
    i.storage.as_ref()?.0.iter().find_map(|e| match &e.key {
        ScVal::Vec(Some(k)) if matches!(k.0.as_slice(), [ScVal::Symbol(s)] if s.0.as_slice() == name.as_bytes()) => Some(&e.val),
        _ => None,
    })
}

pub(crate) fn hash_of(v: &ScVal) -> Option<Hash32> {
    match v {
        ScVal::Bytes(b) => b.0.as_slice().try_into().ok().map(Hash32),
        _ => None,
    }
}

impl SafeState {
    /// Reads the safe at `address`; `None` if there is no live contract there.
    pub fn read<T: Transport>(client: &Client<T>, address: ContractAddress) -> Result<Option<Self>> {
        let e = client.entries(&[instance_key(address)])?;
        e.found.first().and_then(Option::as_ref).map(|e| Self::from_entry(address, e)).transpose()
    }

    pub fn from_entry(address: ContractAddress, e: &LiveEntry) -> Result<Self> {
        let not = |why: &str| Error::answer(address.to_string(), format!("not an OmniSafe safe: {why}"));
        let (i, wasm) = instance(e).ok_or_else(|| not("not a contract"))?;
        let key = |n| stored(i, n).and_then(hash_of);
        let number = |n| match stored(i, n) {
            Some(ScVal::U64(v)) => Some(*v),
            _ => None,
        };
        let need = |n: &str| not(&format!("no {n}"));
        let pending = |k, at| key(k).zip(number(at));
        Ok(Self {
            address,
            wasm_hash: wasm.ok_or_else(|| not("it runs no Wasm"))?,
            main_key: key("MainKey").ok_or_else(|| need("MainKey"))?,
            backup_key: key("BackupKey").ok_or_else(|| need("BackupKey"))?,
            recovery_delay: number("RecoveryDelay").ok_or_else(|| need("RecoveryDelay"))?,
            nonce: number("Nonce").ok_or_else(|| need("Nonce"))?,
            recovery: pending("RecoveryKey", "RecoveryReadyAt"),
            backup_change: pending("PendingBackup", "BackupReadyAt"),
        })
    }
}
