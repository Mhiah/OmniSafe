//! Machine-readable results: one line per claim, with what was found.

use crate::network;
use serde::Serialize;

pub const REPORT_SCHEMA: &str = "omnisafe-verification-report/1";

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Check {
    /// Stable name for scripts, such as `move.fee`.
    pub id: &'static str,
    /// What was claimed, in a sentence.
    pub claim: String,
    pub pass: bool,
    /// What was found.
    pub detail: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Report {
    pub schema: &'static str,
    pub network: &'static str,
    /// What was checked: a record, a transaction or the deployment.
    pub subject: String,
    /// The testnet ledger the live answers come from, if any were needed.
    pub ledger: Option<u32>,
    pub pass: bool,
    pub checks: Vec<Check>,
}

impl Report {
    pub fn new(subject: impl Into<String>) -> Self {
        // No checks is not a pass: a report earns it by its first check.
        Self { schema: REPORT_SCHEMA, network: network::NAME, subject: subject.into(), ledger: None, pass: false, checks: vec![] }
    }

    pub fn check(&mut self, id: &'static str, claim: impl Into<String>, pass: bool, detail: impl Into<String>) {
        self.checks.push(Check { id, claim: claim.into(), pass, detail: detail.into() });
        self.pass = self.checks.iter().all(|c| c.pass);
    }

    /// A claim that holds when `problems` is empty; otherwise they are the detail.
    pub fn no_problems<P: ToString>(&mut self, id: &'static str, claim: impl Into<String>, problems: &[P], good: impl Into<String>) {
        let detail = if problems.is_empty() { good.into() } else { problems.iter().map(P::to_string).collect::<Vec<_>>().join("; ") };
        self.check(id, claim, problems.is_empty(), detail);
    }

    pub fn failed(&self) -> impl Iterator<Item = &Check> {
        self.checks.iter().filter(|c| !c.pass)
    }
}
