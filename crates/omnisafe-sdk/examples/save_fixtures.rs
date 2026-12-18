//! Saves testnet's answers for the offline tests, and shows the SDK in use.
//!
//!   cargo run -p omnisafe-sdk --example save_fixtures
//!
//! Runs the deployment check, a pre-move check of the real account in
//! contracts/mover/test_fixtures, and every published record's check on
//! testnet, and writes each HTTP answer exactly as it came to
//! tests/fixtures/testnet.json. Public data only.

use omnisafe_sdk::{
    holdings::Preflight,
    verify::{published_records, verify_record},
    Client, Deployment, HttpTransport, Reply, Result, Transport,
};
use std::{cell::RefCell, collections::BTreeMap};

#[derive(Default)]
struct Recorder {
    http: HttpTransport,
    /// "GET url" or "POST url body" to [status, body].
    seen: RefCell<BTreeMap<String, (u16, String)>>,
}
impl Recorder {
    fn keep(&self, key: String, r: Reply) -> Reply {
        self.seen.borrow_mut().insert(key, (r.status, r.body.clone()));
        r
    }
}
impl Transport for Recorder {
    fn get(&self, url: &str) -> Result<Reply> {
        Ok(self.keep(format!("GET {url}"), self.http.get(url)?))
    }
    fn post(&self, url: &str, json: &str) -> Result<Reply> {
        Ok(self.keep(format!("POST {url} {json}"), self.http.post(url, json)?))
    }
}

fn main() -> std::result::Result<(), Box<dyn std::error::Error>> {
    let recorder = Recorder::default();
    let client = Client::new(&recorder);
    let deployment = Deployment::testnet()?;
    println!("deployment: {}", deployment.check(&client)?.pass);

    let account = "GBLV2RZKBPXHRARM5L2BR2DFKQC3N7GMDWPHFAV6EF4GNNQOCSFTKLW5".parse()?;
    let soroban_only = "CCQB57Q2XROV5K6WXUEQCIOAFDBGVLGGINB5W5LIGUEQUXV6OAR63QLU".parse()?;
    let plan = Preflight::read(&client, deployment.mover, account, &[soroban_only])?;
    println!("plan: {} tokens, {} blockers", plan.holdings.tokens.len(), plan.blockers.len());

    for (path, record) in published_records(&client)? {
        println!("{path}: {}", verify_record(&client, &record, &deployment)?.pass);
    }

    let file = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/testnet.json");
    std::fs::create_dir_all(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures"))?;
    std::fs::write(file, serde_json::to_string_pretty(&*recorder.seen.borrow())? + "\n")?;
    println!("{} answers saved to {file}", recorder.seen.borrow().len());
    Ok(())
}
