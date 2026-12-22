//! A real move whose fee was too large for a transaction to declare, so it was
//! sent inside a fee bump (testnet, 2026-12-22), as Horizon returned it.
mod common;

use common::deployment;
use omnisafe_sdk::{chain::ChainTx, verify::review_move, MoveCall};
use serde_json::Value;
use stellar_xdr::{FeeBumpTransactionInnerTx, MuxedAccount, TransactionEnvelope, Uint256};

fn saved() -> ChainTx {
    let v: Value = serde_json::from_str(include_str!("fixtures/wrapped-move.json")).unwrap();
    ChainTx::from_horizon(&v).unwrap()
}

#[test]
fn a_wrapped_move_is_read_like_any_other() {
    let t = saved();
    assert_eq!(t.hash.to_string(), "0bc790370f33f5dc09ad5db5744d1e9471039fd832b912e8c42555238b14d2a1");
    assert!(t.successful && t.signed_by_sender());
    let call = MoveCall::decode(t.tx().unwrap()).unwrap();
    assert_eq!((Some(call.owner), call.tokens.len(), t.fee()), (t.sender(), 3, 2_109_107_621));
    assert_eq!(t.balance_before, Some(199_999_999_500));
    assert!(t.close().unwrap_err().contains("not a plain transaction"), "a close never needs a wrapper");
}

#[test]
fn both_signatures_and_the_payer_have_to_be_the_old_accounts() {
    let change = |f: &dyn Fn(&mut stellar_xdr::FeeBumpTransactionEnvelope)| {
        let mut t = saved();
        let TransactionEnvelope::TxFeeBump(b) = &mut t.envelope else { unreachable!() };
        f(b);
        t
    };
    let t = change(&|b| b.signatures = vec![].try_into().unwrap());
    assert!(!t.signed_by_sender(), "no signature on the wrapper");
    let t = change(&|b| {
        let FeeBumpTransactionInnerTx::Tx(e) = &mut b.tx.inner_tx;
        e.signatures = b.signatures.clone();
    });
    assert!(!t.signed_by_sender(), "the wrapper's signature doesn't sign the move inside it");
    let t = change(&|b| b.tx.fee_source = MuxedAccount::Ed25519(Uint256([7; 32])));
    assert!(t.tx().is_none() && t.sender().is_none() && !t.signed_by_sender(), "someone else paid");
}

#[test]
fn a_wrapped_move_is_not_reviewed_as_a_plain_one() {
    // `check-tx` reads what a wallet is asked to sign, and no wallet is asked to sign a wrapper.
    let r = review_move::<common::Replay>(None, &saved().envelope, &deployment()).unwrap();
    assert!(!r.pass);
}
