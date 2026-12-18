//! Replays testnet's saved answers (tests/fixtures/testnet.json, written by
//! examples/save_fixtures.rs), with changes a test makes to them.
#![allow(dead_code)] // each test file uses a part of this

use omnisafe_sdk::{record::paths_in_index, Client, Deployment, Error, MigrationRecord, Reply, Result, Transport};
use serde_json::{json, Value};
use std::{collections::BTreeMap, sync::OnceLock};
use stellar_xdr::{Limits, ReadXdr, TransactionEnvelope};

pub const ACCOUNT: &str = "GBLV2RZKBPXHRARM5L2BR2DFKQC3N7GMDWPHFAV6EF4GNNQOCSFTKLW5";
pub const SOROBAN_ONLY: &str = "CCQB57Q2XROV5K6WXUEQCIOAFDBGVLGGINB5W5LIGUEQUXV6OAR63QLU";
pub const RECORDS: &str = "GET https://raw.githubusercontent.com/Mhiah/omnisafe-records/main/";
pub const HORIZON: &str = "GET https://horizon-testnet.stellar.org";

#[derive(Clone)]
pub struct Replay(pub BTreeMap<String, (u16, String)>);

impl Replay {
    pub fn testnet() -> Self {
        static SAVED: OnceLock<Replay> = OnceLock::new();
        SAVED.get_or_init(|| Self(serde_json::from_str(include_str!("../fixtures/testnet.json")).unwrap())).clone()
    }
    pub fn client(&self) -> Client<&Self> {
        Client::new(self)
    }
    /// Changes `from` to `to` in the one answer whose request contains `request`.
    pub fn change(mut self, request: &str, from: &str, to: &str) -> Self {
        let hits: Vec<_> = self.0.iter_mut().filter(|(k, _)| k.contains(request)).collect();
        assert_eq!(hits.len(), 1, "{request}");
        for (_, (_, body)) in hits {
            assert!(body.contains(from), "{request} has no {from}");
            *body = body.replace(from, to);
        }
        self
    }
    pub fn answer(mut self, request: &str, status: u16, body: &str) -> Self {
        let keys: Vec<_> = self.0.keys().filter(|k| k.contains(request)).cloned().collect();
        assert_eq!(keys.len(), 1, "{request}");
        self.0.insert(keys[0].clone(), (status, body.into()));
        self
    }
    fn find(&self, key: String) -> Result<Reply> {
        match self.0.get(&key) {
            Some((status, body)) => Ok(Reply { status: *status, body: body.clone() }),
            None => Err(Error::Network { url: key, reason: "not in the saved answers".into() }),
        }
    }
}
impl Transport for Replay {
    fn get(&self, url: &str) -> Result<Reply> {
        self.find(format!("GET {url}"))
    }
    /// A saved answer if there is one. Questions only an altered record asks
    /// are answered as testnet would: ledger entries from all the saved ones,
    /// and a classic token refusing an account with no trustline (#13).
    fn post(&self, url: &str, json: &str) -> Result<Reply> {
        let saved = self.find(format!("POST {url} {json}"));
        if saved.is_ok() {
            return saved;
        }
        let q: Value = serde_json::from_str(json).unwrap();
        let result = if q["method"] == "getLedgerEntries" {
            let all: Vec<Value> = self.0.iter().filter(|(k, _)| k.contains("getLedgerEntries")).map(|(_, v)| serde_json::from_str(&v.1).unwrap()).collect();
            let known = |key: &Value| all.iter().flat_map(|a| a["result"]["entries"].as_array().into_iter().flatten()).find(|e| e["key"] == *key).cloned();
            let found: Vec<Value> = q["params"]["keys"].as_array().unwrap().iter().filter_map(known).collect();
            json!({ "latestLedger": all[0]["result"]["latestLedger"], "entries": found })
        } else {
            json!({ "error": "HostError: Error(Contract, #13)" })
        };
        Ok(Reply { status: 200, body: json!({ "jsonrpc": "2.0", "id": 1, "result": result }).to_string() })
    }
}

pub fn deployment() -> Deployment {
    Deployment::testnet().unwrap()
}

/// The published records as text, newest first.
pub fn record_files() -> Vec<String> {
    let r = Replay::testnet();
    let body = |p: &str| r.0[&format!("{RECORDS}{p}")].1.clone();
    paths_in_index(&body("README.md")).iter().map(|p| body(p)).collect()
}

/// The demo's record: two classic tokens, one Soroban-only token and XLM.
pub fn demo_record() -> MigrationRecord {
    let all = record_files();
    MigrationRecord::parse(all.iter().find(|r| r.contains("CBIM75RR")).unwrap()).unwrap()
}

/// The real, signed move transaction behind [`demo_record`].
pub fn demo_move() -> TransactionEnvelope {
    let hash = demo_record().transactions.r#move.hash;
    let body = &Replay::testnet().0[&format!("{HORIZON}/transactions/{hash}")].1;
    let v: serde_json::Value = serde_json::from_str(body).unwrap();
    TransactionEnvelope::from_xdr_base64(v["envelope_xdr"].as_str().unwrap(), Limits::none()).unwrap()
}
