//! OmniSafe's published testnet deployment, and whether testnet really runs it.

use crate::{
    client::{code_key, instance_key},
    network, safe, Client, ContractAddress, Hash32, Report, Result, Transport,
};
use serde::Deserialize;

/// `deployments/testnet.json`, written by `scripts/deploy-release.mjs`.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Deployment {
    pub network: String,
    pub release: String,
    pub mover: ContractAddress,
    pub safe_wasm_hash: Hash32,
    pub mover_wasm_hash: Hash32,
    pub xlm_token: ContractAddress,
}

impl Deployment {
    /// The deployment this version of the SDK was built with.
    pub fn testnet() -> Result<Self> {
        Ok(serde_json::from_str(include_str!("../../../deployments/testnet.json"))?)
    }

    /// Asks testnet whether the mover runs the published code, was set up with
    /// the published safe code and the real XLM token, and how long it all
    /// stays live before someone must extend it.
    pub fn check<T: Transport>(&self, client: &Client<T>) -> Result<Report> {
        let e = client.entries(&[instance_key(self.mover), code_key(self.mover_wasm_hash), code_key(self.safe_wasm_hash)])?;
        let mut r = Report::new(format!("deployment {} ({})", self.release, self.mover));
        r.ledger = Some(e.ledger);
        let found = e.found[0].as_ref().and_then(safe::instance);
        let wasm = found.and_then(|(_, w)| w);
        r.check("mover.code", "the mover runs the published mover code", wasm == Some(self.mover_wasm_hash), show(wasm));
        let set = |name| found.and_then(|(i, _)| safe::stored(i, name));
        let safe_code = set("SafeWasm").and_then(safe::hash_of);
        r.check("mover.safeCode", "every safe it creates runs the published safe code", safe_code == Some(self.safe_wasm_hash), show(safe_code));
        let xlm = ContractAddress::xlm()?;
        let token = set("XlmToken").map(|v| *v == stellar_xdr::ScVal::Address(xlm.into()));
        r.check("mover.xlm", "it treats the network's own XLM as XLM", token == Some(true) && self.xlm_token == xlm, xlm.to_string());
        for (i, id, what) in [(0, "live.mover", "mover's record"), (1, "live.moverCode", "mover's code"), (2, "live.safeCode", "safe's code")] {
            let left = e.ledgers_left(i);
            let detail = left.map_or("archived or missing".into(), |l| format!("{} days left", l / network::LEDGERS_PER_DAY));
            r.check(id, format!("the {what} is live on testnet"), left.is_some(), detail);
        }
        Ok(r)
    }
}

fn show(h: Option<Hash32>) -> String {
    h.map_or("not found on testnet".into(), |h| h.to_string())
}
