//! Reading the closing transaction: the real one, and every way it could be
//! something else.

mod common;

use common::{demo_record, Replay, HORIZON};
use omnisafe_sdk::{chain::ChainTx, AccountAddress};
use serde_json::Value;
use stellar_xdr::{
    AccountMergeResult, ChangeTrustAsset, MuxedAccount, MuxedAccountMed25519, Operation, OperationBody, OperationResult, OperationResultTr,
    TransactionEnvelope, TransactionResultResult, Uint256,
};

fn saved() -> Value {
    let hash = demo_record().transactions.close.hash;
    serde_json::from_str(&Replay::testnet().0[&format!("{HORIZON}/transactions/{hash}")].1).unwrap()
}
fn real() -> ChainTx {
    ChainTx::from_horizon(&saved()).unwrap()
}
fn ops(f: impl FnOnce(&mut Vec<Operation>)) -> ChainTx {
    let mut t = real();
    let TransactionEnvelope::Tx(e) = &mut t.envelope else { unreachable!() };
    let mut o = e.tx.operations.to_vec();
    f(&mut o);
    e.tx.operations = o.try_into().unwrap();
    t
}

#[test]
fn the_real_close_is_read_in_full() {
    let (t, r) = (real(), demo_record());
    let c = t.close().unwrap();
    assert_eq!(c.removed.iter().map(|a| a.code.as_str()).collect::<Vec<_>>(), ["TEUR", "TUSD"]);
    assert_eq!((c.destination, c.sent), (r.xlm.sent_at_close_to, r.xlm.sent_at_close.0));
    assert_eq!((t.sender(), t.fee(), t.signed_by_sender()), (Some(r.old_account), 300, true));
    assert_eq!(t.balance_before, Some(c.sent + t.fee()));
}

#[test]
fn a_close_that_does_anything_else_is_refused() {
    let stranger = || Some(MuxedAccount::Ed25519(Uint256([9; 32])));
    let muxed = OperationBody::AccountMerge(MuxedAccount::MuxedEd25519(MuxedAccountMed25519 { id: 7, ed25519: Uint256([9; 32]) }));
    for (what, t, why) in [
        ("empty", ops(|o| o.clear()), "no operations"),
        ("no merge", ops(|o| drop(o.pop())), "does not end by closing"),
        ("a trustline kept open", ops(|o| if let OperationBody::ChangeTrust(c) = &mut o[0].body { c.limit = 5 }), "something other than"),
        ("a pool or XLM line", ops(|o| if let OperationBody::ChangeTrust(c) = &mut o[0].body { c.line = ChangeTrustAsset::Native }), "something other than"),
        ("an extra operation", ops(|o| o[0].body = OperationBody::Inflation), "something other than"),
        ("another account's operation", ops(|o| o[1].source_account = stranger()), "another account"),
        ("a muxed destination", ops(|o| o[2].body = muxed), "muxed"),
    ] {
        let e = t.close().expect_err(what);
        assert!(e.contains(why), "{what}: {e}");
    }
    let mut t = real();
    t.result.result = TransactionResultResult::TxBadSeq;
    assert_eq!(t.close().unwrap_err(), "it failed");
    t.result.result = TransactionResultResult::TxSuccess(vec![OperationResult::OpInner(OperationResultTr::AccountMerge(AccountMergeResult::Malformed))].try_into().unwrap());
    assert!(t.close().unwrap_err().contains("no closing amount"));
}

#[test]
fn only_the_senders_own_signature_counts() {
    let mut t = real();
    let TransactionEnvelope::Tx(e) = &mut t.envelope else { unreachable!() };
    let mut s = e.signatures.to_vec();
    let mut bytes = s[0].signature.0.to_vec();
    bytes[0] ^= 1;
    s[0].signature.0 = bytes.try_into().unwrap();
    e.signatures = s.try_into().unwrap();
    assert!(!t.signed_by_sender());
    let TransactionEnvelope::Tx(e) = &mut t.envelope else { unreachable!() };
    e.signatures = vec![].try_into().unwrap();
    assert!(!t.signed_by_sender());
    // Not a real curve point, and a signature of the wrong size.
    let hash = demo_record().transactions.close.hash;
    assert!(!omnisafe_sdk::crypto::account_signed(AccountAddress([2; 32]), hash, &[0; 64]));
    assert!(!omnisafe_sdk::crypto::account_signed(demo_record().old_account, hash, &[0; 10]));
}

#[test]
fn a_transaction_answer_with_a_part_missing_is_an_error() {
    for key in ["envelope_xdr", "result_xdr", "ledger"] {
        let mut v = saved();
        v.as_object_mut().unwrap().remove(key);
        assert!(ChainTx::from_horizon(&v).unwrap_err().to_string().contains(key), "{key}");
    }
    let mut v = saved();
    v["envelope_xdr"] = "AAAA".into();
    assert!(ChainTx::from_horizon(&v).is_err());
    // The balance before the fee is only missing evidence, not an error.
    let mut v = saved();
    v.as_object_mut().unwrap().remove("fee_meta_xdr");
    assert_eq!(ChainTx::from_horizon(&v).unwrap().balance_before, None);
}
