//! The move transaction: what it asks for, and whether the old account's one
//! signature allows the move and nothing else.
//!
//! Listing a Soroban token means running that token's code while the owner's
//! authorization is in effect, and a hostile token could ask for more (move
//! another token, approve a spender). So the only tree accepted is:
//!
//! ```text
//! mover.migrate(owner, ...)            exactly the call in the transaction
//!   token.transfer(owner, safe, n)     at most once for each listed token
//!   xlm.transfer(owner, safe, n)       if any XLM moves
//! ```
//!
//! with nothing under any transfer. The safe is never taken from the caller:
//! it is worked out from the mover and the owner.

use crate::{crypto::PublicKey, messages, AccountAddress, ContractAddress, Error};
use std::collections::{BTreeMap, BTreeSet};
use stellar_xdr::{
    HostFunction, Int128Parts, InvokeContractArgs, OperationBody, ScVal, SorobanAuthorizationEntry, SorobanAuthorizedFunction,
    SorobanAuthorizedInvocation, SorobanCredentials, Transaction,
};

/// One reason not to sign, or not to believe, a move.
#[derive(Clone, Debug, PartialEq, Eq, thiserror::Error)]
#[non_exhaustive]
pub enum MoveProblem {
    #[error("not a move: {0}")]
    NotAMove(String),
    #[error("calls {found}, not OmniSafe's mover {expected}")]
    WrongMover { found: ContractAddress, expected: ContractAddress },
    #[error("sent by {sender} but moves the assets of {owner}")]
    SenderIsNotOwner { sender: AccountAddress, owner: AccountAddress },
    #[error("the {0} key and its signature don't match: nobody has proved they hold that key")]
    KeyNotProven(&'static str),
    #[error("the main key and the backup key are the same key")]
    SameKeys,
    #[error("the XLM amount is negative: {0}")]
    NegativeXlm(i128),
    #[error("expected one authorization (the old account's), found {0}")]
    AuthorizationCount(usize),
    #[error("an authorization is not given by the transaction's own signature")]
    NotSourceAuthorized,
    #[error("authorizes {0} instead of this transaction's own migrate call")]
    WrongRoot(String),
    #[error("unexpected authorization: {0}")]
    Unexpected(String),
    #[error("token {0} is moved twice")]
    MovedTwice(ContractAddress),
    #[error("transfer of {token} is from {from}, not the old account")]
    WrongSender { token: ContractAddress, from: String },
    #[error("transfer of {token} goes to {to}, not the owner's safe {safe}")]
    WrongDestination { token: ContractAddress, to: String, safe: ContractAddress },
    #[error("token {token} asks for more authorization inside its transfer: {calls}")]
    Nested { token: ContractAddress, calls: String },
    #[error("moves {found} of {token}, expected {expected}")]
    WrongAmount { token: ContractAddress, found: i128, expected: i128 },
}

/// A decoded `mover.migrate(...)` transaction.
#[derive(Clone, Debug)]
pub struct MoveCall {
    pub mover: ContractAddress,
    /// The account that sends, pays for and signs the transaction.
    pub sender: AccountAddress,
    pub owner: AccountAddress,
    pub main_key: PublicKey,
    pub main_signature: Vec<u8>,
    pub backup_key: PublicKey,
    pub backup_signature: Vec<u8>,
    /// Seconds a recovery must wait.
    pub recovery_delay: u64,
    /// Tokens the mover empties in full. XLM is never among them.
    pub tokens: Vec<ContractAddress>,
    pub xlm_amount: i128,
    call: InvokeContractArgs,
    auth: Vec<SorobanAuthorizationEntry>,
}

fn i128_of(v: &ScVal) -> Option<i128> {
    match v {
        ScVal::I128(Int128Parts { hi, lo }) => Some((i128::from(*hi) << 64) | i128::from(*lo)),
        _ => None,
    }
}
fn account_of(v: &ScVal) -> Option<AccountAddress> {
    match v {
        ScVal::Address(a) => AccountAddress::from_sc(a),
        _ => None,
    }
}
fn contract_of(v: &ScVal) -> Option<ContractAddress> {
    match v {
        ScVal::Address(a) => ContractAddress::from_sc(a),
        _ => None,
    }
}
fn bytes_of(v: &ScVal) -> Option<&[u8]> {
    match v {
        ScVal::Bytes(b) => Some(b.0.as_slice()),
        _ => None,
    }
}
fn address_text(v: &ScVal) -> String {
    match v {
        ScVal::Address(a) => a.to_string(),
        _ => "something that is not an address".into(),
    }
}
fn describe(i: &SorobanAuthorizedInvocation) -> String {
    match &i.function {
        SorobanAuthorizedFunction::ContractFn(c) => format!("{} on {}", c.function_name.0, c.contract_address),
        _ => "a contract deployment".into(),
    }
}

impl MoveCall {
    /// Reads a transaction as a move. Anything else it holds is refused, so
    /// nothing in the transaction goes unseen.
    pub fn decode(tx: &Transaction) -> Result<Self, MoveProblem> {
        let no = |why: &str| MoveProblem::NotAMove(why.into());
        let sender = AccountAddress::from_source(&tx.source_account).ok_or_else(|| no("its sender is a muxed account"))?;
        let [op] = tx.operations.as_slice() else {
            return Err(no(&format!("it has {} operations, not one", tx.operations.len())));
        };
        if op.source_account.as_ref().is_some_and(|s| AccountAddress::from_source(s) != Some(sender)) {
            return Err(no("its operation runs as another account"));
        }
        let OperationBody::InvokeHostFunction(invoke) = &op.body else { return Err(no("it is not a contract call")) };
        let HostFunction::InvokeContract(call) = &invoke.host_function else { return Err(no("it deploys or uploads a contract")) };
        let mover = ContractAddress::from_sc(&call.contract_address).ok_or_else(|| no("it does not call a contract"))?;
        if call.function_name.0.as_slice() != b"migrate" {
            return Err(no(&format!("it calls {}", call.function_name.0)));
        }
        let [owner, main_key, main_sig, backup_key, backup_sig, ScVal::U64(recovery_delay), ScVal::Vec(Some(tokens)), xlm] = call.args.as_slice() else {
            return Err(no("migrate's arguments have the wrong shape"));
        };
        let key = |v: &ScVal, which: &str| {
            bytes_of(v).and_then(|b| PublicKey::try_from(b).ok()).ok_or_else(|| no(&format!("the {which} key is not an ML-DSA-87 public key")))
        };
        let sig = |v: &ScVal| bytes_of(v).map(<[u8]>::to_vec).ok_or_else(|| no("a key signature is not bytes"));
        Ok(Self {
            mover,
            sender,
            owner: account_of(owner).ok_or_else(|| no("the owner is not a classic account"))?,
            main_key: key(main_key, "main")?,
            main_signature: sig(main_sig)?,
            backup_key: key(backup_key, "backup")?,
            backup_signature: sig(backup_sig)?,
            recovery_delay: *recovery_delay,
            tokens: tokens.iter().map(contract_of).collect::<Option<_>>().ok_or_else(|| no("a listed token is not a contract"))?,
            xlm_amount: i128_of(xlm).ok_or_else(|| no("the XLM amount is not a number"))?,
            call: call.clone(),
            auth: invoke.auth.to_vec(),
        })
    }

    /// Where the assets go: the only safe this mover can make for this owner.
    pub fn safe(&self) -> Result<ContractAddress, Error> {
        ContractAddress::safe_of(self.mover, self.owner)
    }

    /// Both ML-DSA-87 keys must have signed this safe's setup message.
    pub fn key_problems(&self) -> Result<Vec<MoveProblem>, Error> {
        let (main, backup) = (self.main_key.fingerprint(), self.backup_key.fingerprint());
        let message = messages::setup_message(main, backup, self.recovery_delay)?;
        let mut problems = vec![];
        if main == backup {
            problems.push(MoveProblem::SameKeys);
        }
        if !self.main_key.verify(&message, &self.main_signature) {
            problems.push(MoveProblem::KeyNotProven("main"));
        }
        if !self.backup_key.verify(&message, &self.backup_signature) {
            problems.push(MoveProblem::KeyNotProven("backup"));
        }
        Ok(problems)
    }

    /// What the signature allows to leave the old account, by token contract,
    /// and everything in it that is not part of a plain move.
    pub fn authorized(&self) -> Result<(BTreeMap<ContractAddress, i128>, Vec<MoveProblem>), Error> {
        let (safe, xlm) = (self.safe()?, ContractAddress::xlm()?);
        let mut allowed: BTreeSet<_> = self.tokens.iter().copied().collect();
        allowed.insert(xlm);
        let (mut moved, mut problems) = (BTreeMap::new(), vec![]);
        if self.auth.len() != 1 {
            problems.push(MoveProblem::AuthorizationCount(self.auth.len()));
        }
        for entry in &self.auth {
            if entry.credentials != SorobanCredentials::SourceAccount {
                problems.push(MoveProblem::NotSourceAuthorized);
            }
            let root = &entry.root_invocation;
            if !matches!(&root.function, SorobanAuthorizedFunction::ContractFn(c) if *c == self.call) {
                problems.push(MoveProblem::WrongRoot(describe(root)));
                continue;
            }
            for sub in root.sub_invocations.iter() {
                let SorobanAuthorizedFunction::ContractFn(c) = &sub.function else {
                    problems.push(MoveProblem::Unexpected(describe(sub)));
                    continue;
                };
                let token = ContractAddress::from_sc(&c.contract_address).filter(|t| allowed.contains(t));
                let (Some(token), b"transfer", [from, to, amount]) = (token, c.function_name.0.as_slice(), c.args.as_slice()) else {
                    problems.push(MoveProblem::Unexpected(describe(sub)));
                    continue;
                };
                let Some(amount) = i128_of(amount) else {
                    problems.push(MoveProblem::Unexpected(describe(sub)));
                    continue;
                };
                if account_of(from) != Some(self.owner) {
                    problems.push(MoveProblem::WrongSender { token, from: address_text(from) });
                }
                if contract_of(to) != Some(safe) {
                    problems.push(MoveProblem::WrongDestination { token, to: address_text(to), safe });
                }
                if !sub.sub_invocations.is_empty() {
                    let calls = sub.sub_invocations.iter().map(describe).collect::<Vec<_>>().join(", ");
                    problems.push(MoveProblem::Nested { token, calls });
                }
                if moved.insert(token, amount).is_some() {
                    problems.push(MoveProblem::MovedTwice(token));
                }
            }
        }
        Ok((moved, problems))
    }

    /// Everything wrong with this move. Empty means: both keys are proven, and
    /// the one signature moves assets into the owner's own safe and does
    /// nothing else. With `expected` (token contract to amount, XLM not
    /// included), the amounts must also be exactly those, with no token missing.
    pub fn problems(&self, mover: ContractAddress, expected: Option<&BTreeMap<ContractAddress, i128>>) -> Result<Vec<MoveProblem>, Error> {
        let mut problems = vec![];
        if self.mover != mover {
            problems.push(MoveProblem::WrongMover { found: self.mover, expected: mover });
        }
        if self.sender != self.owner {
            problems.push(MoveProblem::SenderIsNotOwner { sender: self.sender, owner: self.owner });
        }
        if self.xlm_amount < 0 {
            problems.push(MoveProblem::NegativeXlm(self.xlm_amount));
        }
        problems.extend(self.key_problems()?);
        let (mut moved, found) = self.authorized()?;
        problems.extend(found);
        let xlm = ContractAddress::xlm()?;
        let sent = moved.remove(&xlm).unwrap_or(0);
        if sent != self.xlm_amount {
            problems.push(MoveProblem::WrongAmount { token: xlm, found: sent, expected: self.xlm_amount });
        }
        if let Some(expected) = expected {
            let all: BTreeSet<_> = expected.keys().chain(moved.keys()).collect();
            for token in all {
                let (found, want) = (moved.get(token).copied().unwrap_or(0), expected.get(token).copied().unwrap_or(0));
                if found != want {
                    problems.push(MoveProblem::WrongAmount { token: *token, found, expected: want });
                }
            }
        }
        Ok(problems)
    }
}
