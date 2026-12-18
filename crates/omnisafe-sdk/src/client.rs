//! Read-only access to testnet: Stellar RPC for what is on the ledger now,
//! Horizon for an account's classic side and for past transactions.

use crate::{chain::ChainTx, network, AccountAddress, ContractAddress, Error, Hash32, Result};
use serde_json::{json, Value};
use std::time::Duration;
use stellar_xdr::{
    ContractDataDurability, Hash, HostFunction, InvokeContractArgs, InvokeHostFunctionOp, LedgerEntryData, LedgerKey,
    LedgerKeyAccount, LedgerKeyContractCode, LedgerKeyContractData, Limits, Memo, MuxedAccount, Operation, OperationBody,
    Preconditions, ReadXdr, ScSymbol, ScVal, SequenceNumber, Transaction, TransactionEnvelope, TransactionExt,
    TransactionV1Envelope, Uint256, VecM, WriteXdr,
};

/// An HTTP answer, whatever its status.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Reply {
    pub status: u16,
    pub body: String,
}

/// How requests are made. [`HttpTransport`] is the real one; the tests replay
/// saved testnet answers through the same trait.
pub trait Transport {
    fn get(&self, url: &str) -> Result<Reply>;
    fn post(&self, url: &str, json: &str) -> Result<Reply>;
}
impl<T: Transport + ?Sized> Transport for &T {
    fn get(&self, url: &str) -> Result<Reply> {
        (**self).get(url)
    }
    fn post(&self, url: &str, json: &str) -> Result<Reply> {
        (**self).post(url, json)
    }
}

/// HTTP with a time limit. A dropped connection, "too many requests" or a
/// server error is asked again, 4 times at most; every request here only
/// reads, so asking twice can't do anything twice.
pub struct HttpTransport {
    agent: ureq::Agent,
    pause: Duration,
}
impl Default for HttpTransport {
    fn default() -> Self {
        Self::with_pause(Duration::from_millis(1500))
    }
}
impl HttpTransport {
    /// `pause` is the wait before the second try; later waits grow with it.
    pub fn with_pause(pause: Duration) -> Self {
        let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(30)).user_agent("omnisafe-sdk").build();
        Self { agent, pause }
    }

    fn ask(&self, url: &str, send: impl Fn() -> core::result::Result<ureq::Response, ureq::Error>) -> Result<Reply> {
        const TRIES: u32 = 4;
        let mut reason = String::new();
        for attempt in 1..=TRIES {
            let answer = match send() {
                Ok(r) | Err(ureq::Error::Status(_, r)) => {
                    let status = r.status();
                    r.into_string().map(|body| Reply { status, body }).map_err(|e| e.to_string())
                }
                Err(ureq::Error::Transport(e)) => Err(e.to_string()),
            };
            match answer {
                Ok(r) if r.status != 429 && r.status < 500 => return Ok(r),
                Ok(r) => reason = format!("HTTP {}", r.status),
                Err(e) => reason = e,
            }
            if attempt < TRIES {
                std::thread::sleep(self.pause * attempt);
            }
        }
        Err(Error::Network { url: url.into(), reason })
    }
}
impl Transport for HttpTransport {
    fn get(&self, url: &str) -> Result<Reply> {
        self.ask(url, || self.agent.get(url).call())
    }
    fn post(&self, url: &str, json: &str) -> Result<Reply> {
        self.ask(url, || self.agent.post(url).set("content-type", "application/json").send_string(json))
    }
}

/// A ledger entry and the last ledger it is live in (contract entries only).
#[derive(Clone, Debug)]
pub struct LiveEntry {
    pub data: LedgerEntryData,
    pub live_until: Option<u32>,
}

/// Entries read together, all as of one ledger.
#[derive(Clone, Debug)]
pub struct Entries {
    pub ledger: u32,
    /// In the order asked. `None`: not on the ledger, or archived.
    pub found: Vec<Option<LiveEntry>>,
}
impl Entries {
    /// Ledgers the entry at `i` has left, if it is live.
    pub fn ledgers_left(&self, i: usize) -> Option<u32> {
        self.found.get(i)?.as_ref()?.live_until.map(|u| u.saturating_sub(self.ledger))
    }
}

pub fn account_key(a: AccountAddress) -> LedgerKey {
    LedgerKey::Account(LedgerKeyAccount { account_id: a.into() })
}
pub fn code_key(wasm: Hash32) -> LedgerKey {
    LedgerKey::ContractCode(LedgerKeyContractCode { hash: Hash(wasm.0) })
}
pub fn instance_key(c: ContractAddress) -> LedgerKey {
    LedgerKey::ContractData(LedgerKeyContractData {
        contract: c.into(),
        key: ScVal::LedgerKeyContractInstance,
        durability: ContractDataDurability::Persistent,
    })
}

#[derive(Default)]
pub struct Client<T: Transport = HttpTransport> {
    transport: T,
}

impl Client {
    pub fn testnet() -> Self {
        Self::default()
    }
}

impl<T: Transport> Client<T> {
    pub fn new(transport: T) -> Self {
        Self { transport }
    }

    /// A text file at `url`, such as a published record.
    pub fn file(&self, url: &str) -> Result<String> {
        match self.transport.get(url)? {
            Reply { status: 200, body } => Ok(body),
            r => Err(Error::answer(url, format!("HTTP {}", r.status))),
        }
    }

    /// Horizon's answer at `path`; `None` if it says not found.
    pub fn horizon(&self, path: &str) -> Result<Option<Value>> {
        let url = format!("{}{path}", network::HORIZON_URL);
        match self.transport.get(&url)? {
            Reply { status: 200, body } => Ok(Some(serde_json::from_str(&body)?)),
            Reply { status: 404, .. } => Ok(None),
            r => Err(Error::answer(url, format!("HTTP {}", r.status))),
        }
    }

    /// The records in a Horizon list.
    pub fn horizon_list(&self, path: &str) -> Result<Vec<Value>> {
        let v = self.horizon(path)?.unwrap_or_default();
        v["_embedded"]["records"].as_array().cloned().ok_or_else(|| Error::answer(path, "not a list"))
    }

    /// A finished transaction, or `None` if testnet has none with this hash.
    /// The envelope must really have this hash.
    pub fn transaction(&self, hash: Hash32) -> Result<Option<ChainTx>> {
        let Some(v) = self.horizon(&format!("/transactions/{hash}"))? else { return Ok(None) };
        let tx = ChainTx::from_horizon(&v)?;
        if tx.hash != hash {
            return Err(Error::answer(format!("Horizon transaction {hash}"), format!("the envelope's hash is {}", tx.hash)));
        }
        Ok(Some(tx))
    }

    fn rpc(&self, method: &str, params: Value) -> Result<Value> {
        let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
        let r = self.transport.post(network::RPC_URL, &body.to_string())?;
        if r.status != 200 {
            return Err(Error::answer(method, format!("HTTP {}", r.status)));
        }
        let mut v: Value = serde_json::from_str(&r.body)?;
        if !v["error"].is_null() {
            return Err(Error::answer(method, &v["error"]));
        }
        Ok(v["result"].take())
    }

    /// Reads up to 200 ledger entries at once.
    pub fn entries(&self, keys: &[LedgerKey]) -> Result<Entries> {
        const WHAT: &str = "getLedgerEntries";
        let b64 = keys.iter().map(|k| k.to_xdr_base64(Limits::none())).collect::<core::result::Result<Vec<_>, _>>()?;
        let r = self.rpc(WHAT, json!({ "keys": b64 }))?;
        let number = |v: &Value| v.as_u64().and_then(|n| u32::try_from(n).ok());
        let ledger = number(&r["latestLedger"]).ok_or_else(|| Error::answer(WHAT, "no latestLedger"))?;
        // No `entries` at all must not read as "nothing is there".
        let entries = r["entries"].as_array().ok_or_else(|| Error::answer(WHAT, "no entries"))?;
        let found = b64
            .iter()
            .map(|key| {
                let Some(e) = entries.iter().find(|e| e["key"].as_str() == Some(key)) else { return Ok(None) };
                let xdr = e["xdr"].as_str().ok_or_else(|| Error::answer(WHAT, "an entry without xdr"))?;
                let live_until = number(&e["liveUntilLedgerSeq"]);
                let archived = live_until.is_some_and(|u| u != 0 && u < ledger);
                Ok((!archived).then_some(LiveEntry { data: LedgerEntryData::from_xdr_base64(xdr, Limits::none())?, live_until }))
            })
            .collect::<Result<_>>()?;
        Ok(Entries { ledger, found })
    }

    /// Runs a contract function without sending anything and returns its
    /// answer. The source is the all-zero account, as in Stellar's own SDK:
    /// a simulation needs no real account, signature or fee.
    pub fn read(&self, contract: ContractAddress, function: &str, args: Vec<ScVal>) -> Result<ScVal> {
        let call = InvokeContractArgs { contract_address: contract.into(), function_name: ScSymbol(function.try_into()?), args: args.try_into()? };
        let op = InvokeHostFunctionOp { host_function: HostFunction::InvokeContract(call), auth: VecM::default() };
        let tx = Transaction {
            source_account: MuxedAccount::Ed25519(Uint256([0; 32])),
            fee: 100,
            seq_num: SequenceNumber(1),
            cond: Preconditions::None,
            memo: Memo::None,
            operations: vec![Operation { source_account: None, body: OperationBody::InvokeHostFunction(op) }].try_into()?,
            ext: TransactionExt::V0,
        };
        let envelope = TransactionEnvelope::Tx(TransactionV1Envelope { tx, signatures: VecM::default() });
        let r = self.rpc("simulateTransaction", json!({ "transaction": envelope.to_xdr_base64(Limits::none())? }))?;
        let fail = |reason: String| Error::Simulation { contract: contract.to_string(), function: function.into(), reason };
        if let Some(e) = r["error"].as_str() {
            return Err(fail(e.lines().next().unwrap_or_default().into()));
        }
        let xdr = r["results"][0]["xdr"].as_str().ok_or_else(|| fail("no result".into()))?;
        Ok(ScVal::from_xdr_base64(xdr, Limits::none())?)
    }

    /// A token balance, asked from the token contract itself.
    pub fn balance(&self, token: ContractAddress, holder: impl Into<stellar_xdr::ScAddress>) -> Result<i128> {
        match self.read(token, "balance", vec![ScVal::Address(holder.into())])? {
            ScVal::I128(p) => Ok((i128::from(p.hi) << 64) | i128::from(p.lo)),
            _ => Err(Error::answer(format!("balance on {token}"), "not a token amount")),
        }
    }
}
