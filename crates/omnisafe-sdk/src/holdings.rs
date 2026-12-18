//! Everything an account holds, and everything that would stop a full move.
//! The rules are the JavaScript client's (`inventory` and `approvalMessages`
//! in `scripts/lib/omnisafe.mjs`), so both tools give the same answer.

use crate::{
    amount::{parse_units, CLASSIC_DECIMALS},
    client::instance_key,
    network, AccountAddress, ClassicAsset, Client, ContractAddress, Error, Result, Transport,
};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeSet;
use stellar_xdr::ScVal;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Token {
    /// Held through a trustline. Horizon lists these.
    Classic {
        code: String,
        issuer: AccountAddress,
        contract: ContractAddress,
        #[serde(serialize_with = "as_text")]
        balance: i128,
        /// `false`: the issuer has frozen it, so it can't be sent.
        authorized: bool,
        /// The issuer can take it back, from the safe too.
        clawback: bool,
    },
    /// Lives only in its contract. Nothing on the account points to it, so it
    /// is only found if the caller names the contract.
    Soroban {
        code: String,
        contract: ContractAddress,
        decimals: u32,
        #[serde(serialize_with = "as_text")]
        balance: i128,
    },
}
fn as_text<S: serde::Serializer>(v: &i128, s: S) -> core::result::Result<S::Ok, S::Error> {
    s.collect_str(v)
}
impl Token {
    pub fn code(&self) -> &str {
        match self {
            Self::Classic { code, .. } | Self::Soroban { code, .. } => code,
        }
    }
    pub fn contract(&self) -> ContractAddress {
        match self {
            Self::Classic { contract, .. } | Self::Soroban { contract, .. } => *contract,
        }
    }
    pub fn balance(&self) -> i128 {
        match self {
            Self::Classic { balance, .. } | Self::Soroban { balance, .. } => *balance,
        }
    }
    pub fn decimals(&self) -> u32 {
        match self {
            Self::Classic { .. } => CLASSIC_DECIMALS,
            Self::Soroban { decimals, .. } => *decimals,
        }
    }
}

/// Something the move can't take along, or that would make it fail.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, thiserror::Error)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[non_exhaustive]
pub enum Blocker {
    #[error("the account does not exist on testnet")]
    NoAccount,
    #[error("{count} liquidity pool position(s): withdraw them first")]
    LiquidityPools { count: usize },
    #[error("{count} open trade offer(s): they lock funds, cancel them first")]
    OpenOffers { count: usize },
    #[error("{count} unclaimed balance(s) waiting for this account: claim them first")]
    UnclaimedBalances { count: usize },
    #[error("{count} data entr(ies): remove them before closing")]
    DataEntries { count: usize },
    #[error("{count} extra signer(s): remove them before closing")]
    ExtraSigners { count: usize },
    #[error("this account sponsors reserves for others: end the sponsorships before closing")]
    Sponsoring,
    #[error("liabilities on {asset}: cancel open offers first")]
    Liabilities { asset: String },
    #[error("{code}: the issuer ({issuer}) has frozen this account's {code}, so it can't be sent. Ask the issuer to unfreeze it first.")]
    Frozen { code: String, issuer: AccountAddress },
    #[error("{code} needs its issuer ({issuer}) to approve your safe address {safe} before the move. Nothing is sent until then.")]
    NeedsApproval { code: String, issuer: AccountAddress, safe: ContractAddress },
    #[error("this account already has a safe, {safe}: the mover makes one per account")]
    SafeExists { safe: ContractAddress },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Holdings {
    pub account: AccountAddress,
    /// A closed account can still have balances in Soroban-only tokens.
    pub exists: bool,
    /// In stroops.
    #[serde(serialize_with = "as_text")]
    pub xlm: i128,
    /// XLM the account must keep while it is open, in stroops.
    #[serde(serialize_with = "as_text")]
    pub min_balance: i128,
    pub tokens: Vec<Token>,
    pub blockers: Vec<Blocker>,
}

/// [`Holdings`] plus what only matters for a move with this deployment.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preflight {
    pub holdings: Holdings,
    /// Where the assets would go.
    pub safe: ContractAddress,
    /// Every reason not to move yet, the holdings' own included.
    pub blockers: Vec<Blocker>,
    pub warnings: Vec<String>,
    /// The most XLM that could move, before the fees, in stroops.
    #[serde(serialize_with = "as_text")]
    pub xlm_above_minimum: i128,
}

/// The classic side of an account, from Horizon's `/accounts/{id}` answer.
fn classic(account: AccountAddress, v: &Value) -> Result<Holdings> {
    let bad = |what: &str| Error::answer(format!("Horizon account {account}"), what);
    let count = |k: &str| v[k].as_u64().map(i128::from);
    let balances = v["balances"].as_array().ok_or_else(|| bad("no balances"))?;
    let (mut xlm, mut tokens, mut blockers, mut pools) = (None, vec![], vec![], 0);
    let amount = |b: &Value, k: &str| b[k].as_str().ok_or_else(|| bad("a balance without an amount")).and_then(|t| parse_units(t, CLASSIC_DECIMALS));
    for b in balances {
        match b["asset_type"].as_str() {
            Some("native") => xlm = Some(amount(b, "balance")?),
            Some("liquidity_pool_shares") => pools += 1,
            Some("credit_alphanum4" | "credit_alphanum12") => {
                let code = b["asset_code"].as_str().ok_or_else(|| bad("an asset without a code"))?.to_string();
                let issuer = b["asset_issuer"].as_str().ok_or_else(|| bad("an asset without an issuer"))?.parse()?;
                let contract = ContractAddress::of_asset(&ClassicAsset { code: code.clone(), issuer })?;
                let (authorized, clawback) = (b["is_authorized"] != false, b["is_clawback_enabled"] == true);
                tokens.push(Token::Classic { code, issuer, contract, balance: amount(b, "balance")?, authorized, clawback });
            }
            // Never skip what isn't understood: that is how something gets left behind.
            other => return Err(bad(&format!("an unknown kind of balance: {}", other.unwrap_or("none")))),
        }
    }
    if pools > 0 {
        blockers.push(Blocker::LiquidityPools { count: pools });
    }
    let data = v["data"].as_object().map_or(0, |d| d.len());
    if data > 0 {
        blockers.push(Blocker::DataEntries { count: data });
    }
    let signers = v["signers"].as_array().ok_or_else(|| bad("no signers"))?.len();
    if signers > 1 {
        blockers.push(Blocker::ExtraSigners { count: signers - 1 });
    }
    let sponsoring = count("num_sponsoring").unwrap_or(0);
    if sponsoring > 0 {
        blockers.push(Blocker::Sponsoring);
    }
    let entries = count("subentry_count").ok_or_else(|| bad("no subentry_count"))?;
    Ok(Holdings {
        account,
        exists: true,
        xlm: xlm.ok_or_else(|| bad("no XLM balance"))?,
        min_balance: (2 + entries + sponsoring - count("num_sponsored").unwrap_or(0)) * network::BASE_RESERVE,
        tokens,
        blockers,
    })
}

impl Holdings {
    /// Reads `account`, plus the Soroban-only tokens at `soroban_tokens`.
    pub fn read<T: Transport>(client: &Client<T>, account: AccountAddress, soroban_tokens: &[ContractAddress]) -> Result<Self> {
        let wanted: BTreeSet<_> = soroban_tokens.iter().copied().collect();
        if wanted.contains(&ContractAddress::xlm()?) {
            return Err(Error::answer("Soroban tokens", "XLM is read from the account itself; do not list its token contract"));
        }
        let mut h = match client.horizon(&format!("/accounts/{account}"))? {
            Some(v) => {
                let mut h = classic(account, &v)?;
                let offers = client.horizon_list(&format!("/accounts/{account}/offers?limit=200"))?.len();
                if offers > 0 {
                    h.blockers.push(Blocker::OpenOffers { count: offers });
                }
                let waiting = client.horizon_list(&format!("/claimable_balances?claimant={account}&limit=200"))?.len();
                if waiting > 0 {
                    h.blockers.push(Blocker::UnclaimedBalances { count: waiting });
                }
                if offers == 0 {
                    for b in v["balances"].as_array().into_iter().flatten() {
                        let owes = |k: &str| b[k].as_str().and_then(|t| parse_units(t, CLASSIC_DECIMALS).ok()).unwrap_or(0) > 0;
                        if owes("selling_liabilities") || owes("buying_liabilities") {
                            h.blockers.push(Blocker::Liabilities { asset: b["asset_code"].as_str().unwrap_or("XLM").into() });
                        }
                    }
                }
                h
            }
            None => Holdings { account, exists: false, xlm: 0, min_balance: 0, tokens: vec![], blockers: vec![] },
        };
        // A named contract can be a classic token's own contract: the same
        // balance, already counted.
        let known: BTreeSet<_> = h.tokens.iter().map(Token::contract).collect();
        for contract in wanted.difference(&known).copied() {
            let wrong = |what: &str| Error::answer(format!("token {contract}"), what);
            let code = match client.read(contract, "symbol", vec![])? {
                ScVal::String(s) => s.0.to_string(),
                _ => return Err(wrong("its symbol is not text")),
            };
            let ScVal::U32(decimals) = client.read(contract, "decimals", vec![])? else { return Err(wrong("its decimals are not a number")) };
            h.tokens.push(Token::Soroban { code, contract, decimals, balance: client.balance(contract, account)? });
        }
        Ok(h)
    }
}

impl Preflight {
    /// Reads everything a move by `account` through `mover` depends on.
    pub fn read<T: Transport>(client: &Client<T>, mover: ContractAddress, account: AccountAddress, soroban_tokens: &[ContractAddress]) -> Result<Self> {
        let holdings = Holdings::read(client, account, soroban_tokens)?;
        let safe = ContractAddress::safe_of(mover, account)?;
        let (mut blockers, mut warnings) = (holdings.blockers.clone(), vec![]);
        if !holdings.exists {
            blockers.push(Blocker::NoAccount);
        }
        if client.entries(&[instance_key(safe)])?.found[0].is_some() {
            blockers.push(Blocker::SafeExists { safe });
        }
        for t in &holdings.tokens {
            let Token::Classic { code, issuer, contract, authorized, clawback, .. } = t else { continue };
            let (code, issuer) = (code.clone(), *issuer);
            if !authorized {
                blockers.push(Blocker::Frozen { code: code.clone(), issuer });
            }
            if client.read(*contract, "authorized", vec![ScVal::Address(safe.into())])? != ScVal::Bool(true) {
                blockers.push(Blocker::NeedsApproval { code: code.clone(), issuer, safe });
            }
            if *clawback {
                warnings.push(format!("{code}: its issuer can take it back (clawback), and keeps that power over the safe's {code} too."));
            }
        }
        let xlm_above_minimum = (holdings.xlm - holdings.min_balance).max(0);
        Ok(Self { holdings, safe, blockers, warnings, xlm_above_minimum })
    }
}
