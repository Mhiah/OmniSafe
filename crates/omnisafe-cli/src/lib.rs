//! The commands behind `omnisafe`, a read-only command line over omnisafe-sdk
//! for Stellar testnet. `main.rs` only prints what they return.
//!
//! No command signs, sends or changes anything, and none takes a secret key.
//! Exit status: 0 everything holds, 1 a check failed or something blocks the
//! move, 2 the question could not be answered (bad input, testnet down).

#![forbid(unsafe_code)]

use clap::{Parser, Subcommand};
use omnisafe_sdk::{
    amount::format_units,
    holdings::{Preflight, Token},
    safe::SafeState,
    verify::{published_records, review_move, verify_record},
    AccountAddress, Client, ContractAddress, Deployment, Error, Holdings, MigrationRecord, Report, Result, Transport,
};
use serde_json::json;
use std::io::Read;
use stellar_xdr::{Limits, ReadXdr, TransactionEnvelope};

#[derive(Parser)]
#[command(name = "omnisafe", version, about = "Read-only checks for OmniSafe on Stellar testnet. Nothing is signed, sent or changed.")]
#[command(after_help = "Exit status: 0 everything holds, 1 a check failed or something blocks the move, 2 could not be answered.")]
pub struct Cli {
    /// Print one JSON document instead of text
    #[arg(long, global = true)]
    pub json: bool,
    #[command(subcommand)]
    pub command: Command,
}

#[derive(Subcommand)]
pub enum Command {
    /// Show what an account (G...) holds, or the state of a safe (C...)
    Inspect {
        address: String,
        /// A token that lives only on Soroban, by contract ID (can be repeated)
        #[arg(long = "token", value_name = "C...")]
        tokens: Vec<ContractAddress>,
    },
    /// Show what a move of this account would take, where to, and what blocks it
    Plan {
        account: AccountAddress,
        /// A token that lives only on Soroban, by contract ID (can be repeated)
        #[arg(long = "token", value_name = "C...")]
        tokens: Vec<ContractAddress>,
    },
    /// Check that a move transaction does only what it should, before signing it
    CheckTx {
        /// The transaction envelope in base64 XDR, or - to read it from standard input
        envelope: String,
        /// Don't compare the amounts with what the account holds now
        #[arg(long)]
        offline: bool,
    },
    /// Check that testnet runs OmniSafe's published contracts, and for how long
    Status,
    /// Recheck migration records from the chain, without trusting who wrote them
    VerifyRecord {
        /// Record files or https links
        #[arg(required_unless_present = "all", conflicts_with = "all")]
        records: Vec<String>,
        /// Every record in github.com/Mhiah/omnisafe-records
        #[arg(long)]
        all: bool,
    },
}

/// What a command found: text and JSON of the same thing, and whether it is good.
pub struct Answer {
    pub text: String,
    pub json: serde_json::Value,
    pub good: bool,
}

fn token_lines(h: &Holdings) -> String {
    let mut out = format!("  {:<12} {:>24}\n", "XLM", format_units(h.xlm, 7));
    for t in &h.tokens {
        let kind = match t {
            Token::Classic { issuer, .. } => format!("issued by {issuer}"),
            Token::Soroban { contract, .. } => format!("Soroban only, {contract}"),
        };
        out += &format!("  {:<12} {:>24}  {kind}\n", t.code(), format_units(t.balance(), t.decimals()));
    }
    out
}

fn bullets<T: ToString>(title: &str, items: &[T]) -> String {
    if items.is_empty() {
        return String::new();
    }
    format!("{title}\n{}", items.iter().map(|i| format!("  - {}\n", i.to_string())).collect::<String>())
}

fn report_text(r: &Report) -> String {
    let mut out = format!("{}\n", r.subject);
    for c in &r.checks {
        out += &format!("  {}  {}{}\n", if c.pass { "PASS" } else { "FAIL" }, c.claim, if c.detail.is_empty() { String::new() } else { format!(" ({})", c.detail) });
    }
    out + &format!("{} of {} checks hold.\n", r.checks.len() - r.failed().count(), r.checks.len())
}

fn reports(list: Vec<Report>, one: bool) -> Result<Answer> {
    let good = !list.is_empty() && list.iter().all(|r| r.pass);
    let text = list.iter().map(report_text).collect::<Vec<_>>().join("\n");
    let json = if one { serde_json::to_value(&list[0])? } else { json!({ "pass": good, "reports": list }) };
    Ok(Answer { text, json, good })
}

fn inspect<T: Transport>(client: &Client<T>, address: &str, tokens: &[ContractAddress]) -> Result<Answer> {
    if let Ok(safe) = address.parse::<ContractAddress>() {
        let Some(s) = SafeState::read(client, safe)? else {
            return Ok(Answer { text: format!("No live contract at {safe} on testnet.\n"), json: json!({ "address": safe, "exists": false }), good: false });
        };
        let known = s.wasm_hash == Deployment::testnet()?.safe_wasm_hash;
        let xlm = client.balance(ContractAddress::xlm()?, safe)?;
        let pending = |p: &Option<(omnisafe_sdk::Hash32, u64)>| p.map_or("none".into(), |(k, at)| format!("to {k}, from Unix time {at}"));
        let text = format!(
            "Safe {safe}\n  code             {}\n  XLM              {}\n  main key         {}\n  backup key       {}\n  waiting period   {} seconds\n  key changes      {}\n  recovery         {}\n  backup change    {}\n",
            if known { "OmniSafe's published safe".into() } else { format!("NOT OmniSafe's published safe: {}", s.wasm_hash) },
            format_units(xlm, 7), s.main_key, s.backup_key, s.recovery_delay, s.nonce, pending(&s.recovery), pending(&s.backup_change),
        );
        let json = json!({ "exists": true, "publishedCode": known, "xlm": xlm.to_string(), "safe": s });
        return Ok(Answer { text, json, good: known });
    }
    let account: AccountAddress = address.parse().map_err(|_| Error::not_a("an account (G...) or a safe (C...)", address))?;
    let h = Holdings::read(client, account, tokens)?;
    let title = if h.exists { format!("Account {account}\n") } else { format!("Account {account} does not exist on testnet (never opened, or closed)\n") };
    let text = title + &token_lines(&h) + &bullets("Open on this account:", &h.blockers);
    Ok(Answer { text, json: serde_json::to_value(&h)?, good: true })
}

fn plan<T: Transport>(client: &Client<T>, account: AccountAddress, tokens: &[ContractAddress]) -> Result<Answer> {
    let d = Deployment::testnet()?;
    let p = Preflight::read(client, d.mover, account, tokens)?;
    let mut text = format!("Moving {account}\n    into {}\n\n{}", p.safe, token_lines(&p.holdings));
    text += &format!("\nUp to {} XLM can move, less the fees. The other {} XLM goes on when the old account is closed.\n", format_units(p.xlm_above_minimum, 7), format_units(p.holdings.xlm - p.xlm_above_minimum, 7));
    text += &bullets("\nWarnings:", &p.warnings);
    text += &if p.blockers.is_empty() { "\nNothing blocks a full move.\n".into() } else { bullets("\nBefore the move:", &p.blockers) };
    text += "Tokens that live only on Soroban can't be discovered from an account: name each one with --token.\n";
    Ok(Answer { text, good: p.blockers.is_empty(), json: serde_json::to_value(&p)? })
}

fn check_tx<T: Transport>(client: &Client<T>, envelope: &str, offline: bool) -> Result<Answer> {
    let mut b64 = envelope.to_string();
    if envelope == "-" {
        b64.clear();
        std::io::stdin().read_to_string(&mut b64).map_err(|e| Error::Answer { what: "standard input".into(), reason: e.to_string() })?;
    }
    let envelope = TransactionEnvelope::from_xdr_base64(b64.trim(), Limits { depth: 500, len: 1 << 20 })?;
    reports(vec![review_move((!offline).then_some(client), &envelope, &Deployment::testnet()?)?], true)
}

fn verify<T: Transport>(client: &Client<T>, files: &[String], all: bool) -> Result<Answer> {
    let d = Deployment::testnet()?;
    let records = if all {
        published_records(client)?
    } else {
        let read = |f: &String| {
            let json = if f.starts_with("https://") {
                client.file(f)?
            } else {
                std::fs::read_to_string(f).map_err(|e| Error::Answer { what: f.clone(), reason: e.to_string() })?
            };
            Ok((f.clone(), MigrationRecord::parse(&json)?))
        };
        files.iter().map(read).collect::<Result<Vec<_>>>()?
    };
    let one = !all && records.len() == 1;
    let list = records.iter().map(|(name, record)| {
        let mut r = verify_record(client, record, &d)?;
        r.subject = format!("{name}: {}", r.subject);
        Ok(r)
    });
    reports(list.collect::<Result<Vec<_>>>()?, one)
}

/// Runs one command. `Err` means the question could not be answered.
pub fn run<T: Transport>(cli: &Cli, client: &Client<T>) -> Result<Answer> {
    match &cli.command {
        Command::Inspect { address, tokens } => inspect(client, address, tokens),
        Command::Plan { account, tokens } => plan(client, *account, tokens),
        Command::CheckTx { envelope, offline } => check_tx(client, envelope, *offline),
        Command::Status => reports(vec![Deployment::testnet()?.check(client)?], true),
        Command::VerifyRecord { records, all } => verify(client, records, *all),
    }
}
