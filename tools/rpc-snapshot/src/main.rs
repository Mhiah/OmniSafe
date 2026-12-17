//! rpc-snapshot: saves a Soroban ledger snapshot of chosen accounts,
//! trustlines and contracts, read from a Stellar RPC server with
//! `getLedgerEntries`. The file is the format `Env::from_ledger_snapshot_file`
//! reads, so a contract test can run against real network state offline.
//!
//! Built because `stellar snapshot create` (CLI 30.0.1) leaves out accounts,
//! trustlines and contract code: see docs/upstream/stellar-cli-snapshot-create.md.
//!
//! What goes in, for the addresses you give:
//! - `--account G...`: the account entry.
//! - `--asset CODE:G...`: the issuer's account, and each account's trustline
//!   for that asset (if it has one).
//! - `--contract C...`: the contract instance, its Wasm code, and each
//!   account's `Balance(address)` entry in that contract (the key SEP-41 tokens
//!   built from the Soroban examples use), if there is one.
//! - `--wasm-hash HEX`: that contract code.
//! Plus the network's ledger settings (protocol, sequence, close time, entry
//! lifetimes). Anything else a contract keeps is not discovered.

use sha2::{Digest, Sha256};
use soroban_ledger_snapshot::LedgerSnapshot;
use std::{collections::BTreeMap, process::exit};
use stellar_strkey::Strkey;
use stellar_xdr::{
    AccountId, AlphaNum12, AlphaNum4, AssetCode12, AssetCode4, ConfigSettingEntry, ConfigSettingId, ContractDataDurability,
    ContractExecutable, ContractId, Hash, LedgerEntry, LedgerEntryData, LedgerEntryExt, LedgerKey, LedgerKeyAccount,
    LedgerKeyConfigSetting, LedgerKeyContractCode, LedgerKeyContractData, LedgerKeyTrustLine, Limits, PublicKey, ReadXdr,
    ScAddress, ScSymbol, ScVal, ScVec, TrustLineAsset, Uint256, WriteXdr,
};

const TESTNET_RPC: &str = "https://soroban-testnet.stellar.org";
const TESTNET_PASSPHRASE: &str = "Test SDF Network ; September 2015";
const BASE_RESERVE: u32 = 5_000_000; // 0.5 XLM, on testnet and mainnet

fn fail(msg: impl std::fmt::Display) -> ! {
    eprintln!("rpc-snapshot: {msg}");
    exit(1)
}

fn usage() -> ! {
    eprintln!(
        "usage: rpc-snapshot --out FILE [--rpc URL] [--passphrase TEXT] \\
         [--account G...]... [--asset CODE:ISSUER]... [--contract C...]... [--wasm-hash HEX]..."
    );
    exit(2)
}

fn account_id(g: &str) -> AccountId {
    match Strkey::from_string(g) {
        Ok(Strkey::PublicKeyEd25519(k)) => AccountId(PublicKey::PublicKeyTypeEd25519(Uint256(k.0))),
        _ => fail(format!("not an account address: {g}")),
    }
}

fn contract(c: &str) -> ScAddress {
    match Strkey::from_string(c) {
        Ok(Strkey::Contract(k)) => ScAddress::Contract(ContractId(Hash(k.0))),
        _ => fail(format!("not a contract address: {c}")),
    }
}

fn trustline_asset(spec: &str) -> (TrustLineAsset, AccountId) {
    let (code, issuer) = spec.split_once(':').unwrap_or_else(|| fail(format!("asset must be CODE:ISSUER: {spec}")));
    let issuer = account_id(issuer);
    let b = code.as_bytes();
    let asset = match b.len() {
        1..=4 => {
            let mut c = [0u8; 4];
            c[..b.len()].copy_from_slice(b);
            TrustLineAsset::CreditAlphanum4(AlphaNum4 { asset_code: AssetCode4(c), issuer: issuer.clone() })
        }
        5..=12 => {
            let mut c = [0u8; 12];
            c[..b.len()].copy_from_slice(b);
            TrustLineAsset::CreditAlphanum12(AlphaNum12 { asset_code: AssetCode12(c), issuer: issuer.clone() })
        }
        _ => fail(format!("asset code must be 1 to 12 characters: {code}")),
    };
    (asset, issuer)
}

fn data_key(contract: &ScAddress, key: ScVal, durability: ContractDataDurability) -> LedgerKey {
    LedgerKey::ContractData(LedgerKeyContractData { contract: contract.clone(), key, durability })
}

fn balance_key(contract: &ScAddress, holder: &AccountId) -> LedgerKey {
    let key = ScVal::Vec(Some(
        ScVec::try_from(vec![
            ScVal::Symbol(ScSymbol::try_from("Balance").unwrap()),
            ScVal::Address(ScAddress::Account(holder.clone())),
        ])
        .unwrap(),
    ));
    data_key(contract, key, ContractDataDurability::Persistent)
}

fn rpc(url: &str, method: &str, params: serde_json::Value) -> serde_json::Value {
    let body = serde_json::json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
    let mut last = String::new();
    for attempt in 1..=5 {
        match ureq::post(url).send_json(body.clone()) {
            Ok(r) => {
                let v: serde_json::Value = r.into_json().unwrap_or_else(|e| fail(format!("{method}: bad reply: {e}")));
                if let Some(e) = v.get("error") {
                    fail(format!("{method}: {e}"));
                }
                return v["result"].clone();
            }
            // Only a dropped connection is asked again; an answer is final.
            Err(ureq::Error::Transport(e)) => {
                last = e.to_string();
                eprintln!("  {method}: connection dropped ({last}), trying again ({attempt}/4)");
                std::thread::sleep(std::time::Duration::from_secs(3 * attempt));
            }
            Err(e) => fail(format!("{method}: {e}")),
        }
    }
    fail(format!("{method}: gave up: {last}"))
}

/// Fetches entries; returns (latest ledger, found entries by key).
fn fetch(url: &str, keys: &[LedgerKey]) -> (u32, BTreeMap<String, (LedgerEntry, Option<u32>)>) {
    let mut found = BTreeMap::new();
    let mut latest = 0;
    for chunk in keys.chunks(200) {
        let b64: Vec<String> = chunk.iter().map(|k| k.to_xdr_base64(Limits::none()).unwrap()).collect();
        let r = rpc(url, "getLedgerEntries", serde_json::json!({ "keys": b64 }));
        latest = r["latestLedger"].as_u64().unwrap_or(0) as u32;
        for e in r["entries"].as_array().cloned().unwrap_or_default() {
            let data = LedgerEntryData::from_xdr_base64(e["xdr"].as_str().unwrap(), Limits::none())
                .unwrap_or_else(|err| fail(format!("can't read an entry: {err}")));
            let entry = LedgerEntry {
                last_modified_ledger_seq: e["lastModifiedLedgerSeq"].as_u64().unwrap_or(0) as u32,
                data,
                ext: LedgerEntryExt::V0,
            };
            let live_until = e.get("liveUntilLedgerSeq").and_then(|x| x.as_u64()).map(|x| x as u32);
            found.insert(e["key"].as_str().unwrap().to_string(), (entry, live_until));
        }
    }
    (latest, found)
}

fn describe(k: &LedgerKey) -> String {
    match k {
        LedgerKey::Account(a) => format!("account {}", strkey_account(&a.account_id)),
        LedgerKey::Trustline(t) => format!("trustline {} {}", strkey_account(&t.account_id), asset_code(&t.asset)),
        LedgerKey::ContractData(d) => match &d.key {
            ScVal::LedgerKeyContractInstance => format!("contract {}", strkey_contract(&d.contract)),
            _ => format!("balance in {}", strkey_contract(&d.contract)),
        },
        LedgerKey::ContractCode(c) => format!("wasm {}", hex(&c.hash.0)),
        LedgerKey::ConfigSetting(_) => "network settings".into(),
        _ => "other".into(),
    }
}
fn strkey_account(a: &AccountId) -> String {
    let AccountId(PublicKey::PublicKeyTypeEd25519(Uint256(k))) = a;
    format!("{}", Strkey::PublicKeyEd25519(stellar_strkey::ed25519::PublicKey(*k)))
}
fn strkey_contract(c: &ScAddress) -> String {
    match c {
        ScAddress::Contract(ContractId(Hash(k))) => format!("{}", Strkey::Contract(stellar_strkey::Contract(*k))),
        _ => "?".into(),
    }
}
fn asset_code(a: &TrustLineAsset) -> String {
    let raw: Vec<u8> = match a {
        TrustLineAsset::CreditAlphanum4(x) => x.asset_code.0.to_vec(),
        TrustLineAsset::CreditAlphanum12(x) => x.asset_code.0.to_vec(),
        _ => vec![],
    };
    String::from_utf8_lossy(&raw).trim_end_matches('\0').to_string()
}
fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn main() {
    let (mut rpc_url, mut passphrase, mut out) = (TESTNET_RPC.to_string(), TESTNET_PASSPHRASE.to_string(), None);
    let (mut accounts, mut assets, mut contracts, mut wasms) = (vec![], vec![], vec![], vec![]);
    let mut args = std::env::args().skip(1);
    while let Some(flag) = args.next() {
        let mut val = || args.next().unwrap_or_else(|| usage());
        match flag.as_str() {
            "--rpc" => rpc_url = val(),
            "--passphrase" => passphrase = val(),
            "--out" => out = Some(val()),
            "--account" => accounts.push(account_id(&val())),
            "--asset" => assets.push(trustline_asset(&val())),
            "--contract" => contracts.push(contract(&val())),
            "--wasm-hash" => {
                let h = val();
                let bytes: Vec<u8> = (0..h.len())
                    .step_by(2)
                    .map(|i| u8::from_str_radix(h.get(i..i + 2).unwrap_or("x"), 16).unwrap_or_else(|_| fail(format!("bad wasm hash: {h}"))))
                    .collect();
                wasms.push(Hash(bytes.try_into().unwrap_or_else(|_| fail(format!("wasm hash must be 32 bytes: {h}")))));
            }
            _ => usage(),
        }
    }
    let out = out.unwrap_or_else(|| usage());

    // Round 1: everything whose key we can name from the arguments.
    let mut keys: Vec<LedgerKey> = vec![LedgerKey::ConfigSetting(LedgerKeyConfigSetting {
        config_setting_id: ConfigSettingId::StateArchival,
    })];
    let mut want_accounts = accounts.clone();
    for (_, issuer) in &assets {
        if !want_accounts.contains(issuer) {
            want_accounts.push(issuer.clone());
        }
    }
    keys.extend(want_accounts.iter().map(|a| LedgerKey::Account(LedgerKeyAccount { account_id: a.clone() })));
    for (asset, _) in &assets {
        for a in &accounts {
            keys.push(LedgerKey::Trustline(LedgerKeyTrustLine { account_id: a.clone(), asset: asset.clone() }));
        }
    }
    for c in &contracts {
        keys.push(data_key(c, ScVal::LedgerKeyContractInstance, ContractDataDurability::Persistent));
        keys.extend(accounts.iter().map(|a| balance_key(c, a)));
    }
    keys.extend(wasms.iter().map(|h| LedgerKey::ContractCode(LedgerKeyContractCode { hash: h.clone() })));
    let (mut latest, mut found) = fetch(&rpc_url, &keys);

    // Round 2: the Wasm code each contract instance runs.
    let mut code: Vec<LedgerKey> = vec![];
    for (entry, _) in found.values() {
        if let LedgerEntryData::ContractData(d) = &entry.data {
            if let ScVal::ContractInstance(i) = &d.val {
                if let ContractExecutable::Wasm(h) = &i.executable {
                    let k = LedgerKey::ContractCode(LedgerKeyContractCode { hash: h.clone() });
                    if !keys.contains(&k) && !code.contains(&k) {
                        code.push(k);
                    }
                }
            }
        }
    }
    if !code.is_empty() {
        let (l, more) = fetch(&rpc_url, &code);
        latest = latest.max(l);
        found.extend(more);
        keys.extend(code);
    }

    // The network's settings at that ledger.
    let settings = found
        .remove(&keys[0].to_xdr_base64(Limits::none()).unwrap())
        .unwrap_or_else(|| fail("the RPC server did not return the network's state archival settings"));
    let LedgerEntryData::ConfigSetting(ConfigSettingEntry::StateArchival(arch)) = settings.0.data else {
        fail("unexpected network settings entry")
    };
    let head = rpc(&rpc_url, "getLatestLedger", serde_json::json!({}));
    let ledgers = rpc(&rpc_url, "getLedgers", serde_json::json!({ "startLedger": latest, "pagination": { "limit": 1 } }));
    let close_time: u64 = ledgers["ledgers"][0]["ledgerCloseTime"]
        .as_str()
        .and_then(|s| s.parse().ok())
        .or_else(|| ledgers["ledgers"][0]["ledgerCloseTime"].as_u64())
        .unwrap_or_else(|| fail(format!("no close time for ledger {latest}")));

    let mut missing = 0;
    for k in &keys[1..] {
        let b64 = k.to_xdr_base64(Limits::none()).unwrap();
        let required = matches!(k, LedgerKey::Account(_) | LedgerKey::ContractCode(_))
            || matches!(k, LedgerKey::ContractData(d) if d.key == ScVal::LedgerKeyContractInstance);
        match found.get(&b64) {
            Some(_) => println!("  found     {}", describe(k)),
            None if required => {
                println!("  MISSING   {}", describe(k));
                missing += 1;
            }
            None => println!("  none      {}", describe(k)),
        }
    }
    if missing > 0 {
        fail(format!("{missing} required entries not found on the network"));
    }

    let snapshot = LedgerSnapshot {
        protocol_version: head["protocolVersion"].as_u64().unwrap() as u32,
        sequence_number: latest,
        timestamp: close_time,
        network_id: Sha256::digest(passphrase.as_bytes()).into(),
        base_reserve: BASE_RESERVE,
        min_persistent_entry_ttl: arch.min_persistent_ttl,
        min_temp_entry_ttl: arch.min_temporary_ttl,
        max_entry_ttl: arch.max_entry_ttl,
        ledger_entries: found
            .into_values()
            .map(|(e, live)| (Box::new(e.to_key()), (Box::new(e), live)))
            .collect(),
    };
    let n = snapshot.ledger_entries.len();
    snapshot.write_file(&out).unwrap_or_else(|e| fail(format!("can't write {out}: {e}")));
    println!("saved {n} entries at ledger {latest} to {out}");
}
