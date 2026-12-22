//! A finished transaction, as evidence. Its envelope is checked against its
//! hash and its sender's signature, so neither can be altered by the server
//! that returned it. The fee, the result and the balance before it are what
//! Horizon reports.

use crate::{crypto, network, AccountAddress, ClassicAsset, Error, Hash32, Result};
use serde_json::Value;
use stellar_xdr::{
    AccountMergeResult, DecoratedSignature, FeeBumpTransactionInnerTx, LedgerEntryChange, LedgerEntryChanges, LedgerEntryData,
    Limits, OperationBody, OperationResult, OperationResultTr, ReadXdr, Transaction, TransactionEnvelope, TransactionResult,
    TransactionResultResult, TransactionV1Envelope,
};

#[derive(Clone, Debug)]
pub struct ChainTx {
    /// The hash worked out from the envelope, not the one the server says.
    pub hash: Hash32,
    pub successful: bool,
    pub ledger: u32,
    pub envelope: TransactionEnvelope,
    pub result: TransactionResult,
    /// The sender's XLM just before the fee was taken, in stroops.
    pub balance_before: Option<i128>,
}

/// What a closing transaction did.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Close {
    /// Trustlines removed. Stellar refuses to remove one that still holds anything.
    pub removed: Vec<ClassicAsset>,
    pub destination: AccountAddress,
    /// XLM the closing sent on, in stroops.
    pub sent: i128,
}

impl ChainTx {
    /// Reads Horizon's `/transactions/{hash}` answer.
    pub fn from_horizon(v: &Value) -> Result<Self> {
        let text = |k: &str| v[k].as_str().ok_or_else(|| Error::answer("Horizon transaction", format!("no {k}")));
        let envelope = TransactionEnvelope::from_xdr_base64(text("envelope_xdr")?, Limits::none())?;
        let fee_meta = match v["fee_meta_xdr"].as_str() {
            Some(x) => LedgerEntryChanges::from_xdr_base64(x, Limits::none())?.0.to_vec(),
            None => vec![],
        };
        let mut tx = Self {
            hash: Hash32(envelope.hash(network::id().0)?),
            successful: v["successful"].as_bool().unwrap_or(false),
            ledger: v["ledger"].as_u64().and_then(|l| l.try_into().ok()).ok_or_else(|| Error::answer("Horizon transaction", "no ledger"))?,
            result: TransactionResult::from_xdr_base64(text("result_xdr")?, Limits::none())?,
            envelope,
            balance_before: None,
        };
        let sender = tx.sender();
        tx.balance_before = fee_meta.iter().find_map(|c| match c {
            LedgerEntryChange::State(e) => match &e.data {
                LedgerEntryData::Account(a) if Some(AccountAddress::from(&a.account_id)) == sender => Some(i128::from(a.balance)),
                _ => None,
            },
            _ => None,
        });
        Ok(tx)
    }

    /// The transaction itself. A move whose fee is too large for its 32-bit
    /// field comes inside a fee bump, which its own sender pays for; `None`
    /// for one that anyone else pays for, and for the old v0 form.
    pub fn tx(&self) -> Option<&Transaction> {
        match &self.envelope {
            TransactionEnvelope::Tx(e) => Some(&e.tx),
            TransactionEnvelope::TxFeeBump(b) => {
                let FeeBumpTransactionInnerTx::Tx(e) = &b.tx.inner_tx;
                (b.tx.fee_source == e.tx.source_account).then_some(&e.tx)
            }
            TransactionEnvelope::TxV0(_) => None,
        }
    }

    pub fn sender(&self) -> Option<AccountAddress> {
        AccountAddress::from_source(&self.tx()?.source_account)
    }

    /// Whether the sender's own wallet signature is on it: on both the
    /// transaction and the fee bump, if it is inside one.
    pub fn signed_by_sender(&self) -> bool {
        let Some(who) = self.sender() else { return false };
        let on = |hash, by: &[DecoratedSignature]| by.iter().any(|s| crypto::account_signed(who, hash, s.signature.0.as_slice()));
        match &self.envelope {
            TransactionEnvelope::Tx(e) => on(self.hash, &e.signatures),
            TransactionEnvelope::TxFeeBump(b) => {
                let FeeBumpTransactionInnerTx::Tx(e) = &b.tx.inner_tx;
                let inner = TransactionEnvelope::Tx(e.clone()).hash(network::id().0).map(Hash32);
                on(self.hash, &b.signatures) && inner.is_ok_and(|h| on(h, &e.signatures))
            }
            TransactionEnvelope::TxV0(_) => false,
        }
    }

    /// Fee charged, in stroops, after any refund.
    pub fn fee(&self) -> i128 {
        i128::from(self.result.fee_charged)
    }

    /// Reads it as OmniSafe's closing transaction: remove every trustline,
    /// then merge the account. `Err` says what else it does.
    pub fn close(&self) -> core::result::Result<Close, String> {
        let TransactionEnvelope::Tx(TransactionV1Envelope { tx, .. }) = &self.envelope else { return Err("it is not a plain transaction".into()) };
        let Some((last, trust)) = tx.operations.as_slice().split_last() else { return Err("it has no operations".into()) };
        if tx.operations.iter().any(|o| o.source_account.as_ref().is_some_and(|s| *s != tx.source_account)) {
            return Err("an operation runs as another account".into());
        }
        let OperationBody::AccountMerge(to) = &last.body else { return Err("it does not end by closing the account".into()) };
        let destination = AccountAddress::from_source(to).ok_or("it closes into a muxed account")?;
        let removed = trust
            .iter()
            .map(|o| match &o.body {
                OperationBody::ChangeTrust(c) if c.limit == 0 => ClassicAsset::from_trust(&c.line),
                _ => None,
            })
            .collect::<Option<Vec<_>>>()
            .ok_or("it does something other than removing trustlines and closing the account")?;
        let sent = match &self.result.result {
            TransactionResultResult::TxSuccess(ops) => match ops.last() {
                Some(OperationResult::OpInner(OperationResultTr::AccountMerge(AccountMergeResult::Success(n)))) => i128::from(*n),
                _ => return Err("its result has no closing amount".into()),
            },
            _ => return Err("it failed".into()),
        };
        Ok(Close { removed, destination, sent })
    }
}
