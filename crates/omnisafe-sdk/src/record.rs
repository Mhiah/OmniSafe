//! Migration records (`omnisafe-migration-record/1`), the JSON files in
//! github.com/Mhiah/omnisafe-records, as `scripts/lib/record.mjs` writes them.
//!
//! Reading is strict: an unknown field is an error, so a record can't carry a
//! claim that nothing here checks.

use crate::{amount::Units, network, AccountAddress, ContractAddress, Hash32, Result};
use serde::{Deserialize, Serialize};

pub const RECORD_SCHEMA: &str = "omnisafe-migration-record/1";
/// Where published records live.
pub const RECORDS_URL: &str = "https://raw.githubusercontent.com/Mhiah/omnisafe-records/main/";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MigrationRecord {
    pub schema: String,
    pub network: String,
    pub started_at: String,
    pub finished_at: String,
    pub source: Source,
    pub deployment: RecordDeployment,
    pub old_account: AccountAddress,
    pub safe: ContractAddress,
    pub assets: Vec<RecordAsset>,
    pub xlm: RecordXlm,
    pub transactions: Transactions,
    pub nothing_left_behind: NothingLeftBehind,
    pub checks: Vec<RecordedCheck>,
    pub all_checks_passed: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Source {
    pub tool: String,
    pub repo: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub commit: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dirty: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecordDeployment {
    pub mover: ContractAddress,
    pub safe_wasm_hash: Hash32,
    pub mover_wasm_hash: Hash32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub release: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AssetKind {
    /// Issued by a classic account and held through a trustline.
    Classic,
    /// Lives only in a token contract; closing the account doesn't touch it.
    Soroban,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecordAsset {
    pub code: String,
    pub kind: AssetKind,
    pub contract: ContractAddress,
    pub before: Units,
    pub in_safe: Units,
    pub left_in_old_account: Units,
    pub all_moved: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecordXlm {
    pub before: Units,
    pub moved_to_safe: Units,
    pub in_safe_after_move: Units,
    pub move_fee: Units,
    pub sent_at_close: Units,
    pub sent_at_close_to: AccountAddress,
    pub close_fee: Units,
    pub accounted_for: Units,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Transactions {
    pub r#move: TxLink,
    pub close: TxLink,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TxLink {
    pub hash: Hash32,
    pub url: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NothingLeftBehind {
    pub pass: bool,
    pub old_account_closed: bool,
    pub every_asset_moved: bool,
    pub xlm_in_safe: bool,
    pub every_xlm_accounted_for: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RecordedCheck {
    pub check: String,
    pub pass: bool,
    pub detail: String,
}

impl MigrationRecord {
    pub fn parse(json: &str) -> Result<Self> {
        Ok(serde_json::from_str(json)?)
    }

    /// Where the record contradicts itself: every total and yes/no in it is
    /// worked out again from its own amounts. Needs no network.
    pub fn contradictions(&self) -> Vec<String> {
        let mut out = vec![];
        let mut must = |ok: bool, what: String| {
            if !ok {
                out.push(what);
            }
        };
        must(self.schema == RECORD_SCHEMA, format!("unknown schema {}", self.schema));
        must(self.network == network::NAME, format!("not a testnet record: {}", self.network));
        let mut contracts: Vec<_> = self.assets.iter().map(|a| a.contract).collect();
        contracts.sort();
        contracts.dedup();
        must(contracts.len() == self.assets.len(), "a token is listed twice".into());
        for a in &self.assets {
            must(a.before.0 >= 0, format!("{}: negative balance", a.code));
            let moved = a.in_safe == a.before && a.left_in_old_account.0 == 0;
            must(moved == a.all_moved, format!("{}: allMoved says {}, its amounts say {moved}", a.code, a.all_moved));
        }
        let x = &self.xlm;
        let parts = [x.moved_to_safe, x.move_fee, x.sent_at_close, x.close_fee];
        must(parts.iter().all(|p| p.0 >= 0), "negative XLM amount".into());
        // A sum too large for an i128 can't equal any real balance.
        let sum = parts.iter().try_fold(0i128, |t, p| t.checked_add(p.0));
        must(sum == Some(x.accounted_for.0), format!("accountedFor is {}, its parts add up to {}", x.accounted_for, sum.map_or("too much".into(), |s| s.to_string())));
        let n = &self.nothing_left_behind;
        let assets = self.assets.iter().all(|a| a.all_moved);
        must(n.every_asset_moved == assets, format!("everyAssetMoved says {}, the assets say {assets}", n.every_asset_moved));
        let in_safe = x.in_safe_after_move == x.moved_to_safe;
        must(n.xlm_in_safe == in_safe, format!("xlmInSafe says {}, the amounts say {in_safe}", n.xlm_in_safe));
        let accounted = x.accounted_for == x.before;
        must(n.every_xlm_accounted_for == accounted, format!("everyXlmAccountedFor says {}, the amounts say {accounted}", n.every_xlm_accounted_for));
        let pass = n.old_account_closed && n.every_asset_moved && n.xlm_in_safe && n.every_xlm_accounted_for;
        must(n.pass == pass, format!("nothingLeftBehind says {}, its parts say {pass}", n.pass));
        let all = pass && !self.checks.is_empty() && self.checks.iter().all(|c| c.pass);
        must(self.all_checks_passed == all, format!("allChecksPassed says {}, the checks say {all}", self.all_checks_passed));
        for t in [&self.transactions.r#move, &self.transactions.close] {
            must(t.url == format!("https://stellar.expert/explorer/testnet/tx/{}", t.hash), format!("the link for {} goes elsewhere: {}", t.hash, t.url));
        }
        out
    }
}

/// The record files listed in the records repo's README table, in order.
pub fn paths_in_index(readme: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for part in readme.split("](").skip(1) {
        let Some((link, _)) = part.split_once(')') else { continue };
        let plain = link.bytes().all(|b| b.is_ascii_alphanumeric() || b"/-_.".contains(&b)) && !link.contains("..");
        if link.starts_with("records/") && link.ends_with(".json") && plain && !out.iter().any(|p| p == link) {
            out.push(link.into());
        }
    }
    out
}
