//! What the old account's signature may allow, tested by changing a real move
//! transaction from testnet in every way a hostile token or page might.

mod common;

use common::{demo_move, demo_record, deployment};
use omnisafe_sdk::{AccountAddress, ContractAddress, MoveCall, MoveProblem};
use proptest::prelude::*;
use std::collections::BTreeMap;
use stellar_xdr::{
    HostFunction, Int128Parts, InvokeContractArgs, InvokeHostFunctionOp, Limits, MuxedAccount, MuxedAccountMed25519, Operation,
    OperationBody, ReadXdr, ScSymbol, ScVal, SorobanAddressCredentials, SorobanAuthorizationEntry, SorobanAuthorizedFunction,
    SorobanAuthorizedInvocation, SorobanCredentials, Transaction, TransactionEnvelope, Uint256, WriteXdr,
};

fn tx() -> Transaction {
    match demo_move() {
        TransactionEnvelope::Tx(e) => e.tx,
        _ => unreachable!(),
    }
}
fn edit(f: impl FnOnce(&mut InvokeHostFunctionOp)) -> Transaction {
    let mut t = tx();
    let mut ops: Vec<Operation> = t.operations.to_vec();
    let OperationBody::InvokeHostFunction(op) = &mut ops[0].body else { unreachable!() };
    f(op);
    t.operations = ops.try_into().unwrap();
    t
}
/// Changes the transfers the signature allows, leaving the call alone.
fn subs(f: impl FnOnce(&mut Vec<SorobanAuthorizedInvocation>)) -> Transaction {
    edit(|op| {
        let mut auth = op.auth.to_vec();
        let mut list = auth[0].root_invocation.sub_invocations.to_vec();
        f(&mut list);
        auth[0].root_invocation.sub_invocations = list.try_into().unwrap();
        op.auth = auth.try_into().unwrap();
    })
}
fn call_of(i: &mut SorobanAuthorizedInvocation) -> &mut InvokeContractArgs {
    let SorobanAuthorizedFunction::ContractFn(c) = &mut i.function else { unreachable!() };
    c
}
fn set_arg(i: &mut SorobanAuthorizedInvocation, n: usize, v: ScVal) {
    let c = call_of(i);
    let mut args = c.args.to_vec();
    args[n] = v;
    c.args = args.try_into().unwrap();
}
/// Changes migrate's arguments in the call and in the authorization alike.
fn call_args(f: impl Fn(&mut Vec<ScVal>)) -> Transaction {
    edit(|op| {
        let HostFunction::InvokeContract(c) = &mut op.host_function else { unreachable!() };
        let mut args = c.args.to_vec();
        f(&mut args);
        c.args = args.try_into().unwrap();
        let c = c.clone();
        let mut auth = op.auth.to_vec();
        auth[0].root_invocation.function = SorobanAuthorizedFunction::ContractFn(c);
        op.auth = auth.try_into().unwrap();
    })
}
fn expected() -> BTreeMap<ContractAddress, i128> {
    demo_record().assets.iter().map(|a| (a.contract, a.before.0)).collect()
}
fn problems(t: &Transaction) -> Vec<MoveProblem> {
    MoveCall::decode(t).unwrap().problems(deployment().mover, Some(&expected())).unwrap()
}
fn amount(n: i128) -> ScVal {
    ScVal::I128(Int128Parts { hi: (n >> 64) as i64, lo: n as u64 })
}
fn account(n: u8) -> AccountAddress {
    AccountAddress([n; 32])
}

#[test]
fn the_real_move_is_read_in_full() {
    let (c, r) = (MoveCall::decode(&tx()).unwrap(), demo_record());
    assert_eq!((c.mover, c.owner, c.sender), (r.deployment.mover, r.old_account, r.old_account));
    assert_eq!(c.safe().unwrap(), r.safe);
    assert_eq!((c.xlm_amount, c.tokens.len(), c.recovery_delay), (r.xlm.moved_to_safe.0, 3, 60));
    assert_eq!(problems(&tx()), []);
    assert_eq!(c.problems(deployment().mover, None).unwrap(), []);
}

#[test]
fn anything_beyond_the_move_is_refused() {
    let safe = demo_record().safe;
    let first = |f: fn(&mut SorobanAuthorizedInvocation)| problems(&subs(|s| f(&mut s[0])));
    let t0 = { let mut t = None; subs(|s| t = ContractAddress::from_sc(&call_of(&mut s[0]).contract_address)); t.unwrap() };

    assert_eq!(first(|i| set_arg(i, 1, ScVal::Address(ContractAddress([9; 32]).into()))),
        [MoveProblem::WrongDestination { token: t0, to: ContractAddress([9; 32]).to_string(), safe }]);
    assert_eq!(first(|i| set_arg(i, 1, ScVal::Address(account(9).into()))),
        [MoveProblem::WrongDestination { token: t0, to: account(9).to_string(), safe }]);
    assert_eq!(first(|i| set_arg(i, 0, ScVal::Address(account(9).into()))),
        [MoveProblem::WrongSender { token: t0, from: account(9).to_string() }]);
    assert!(matches!(first(|i| set_arg(i, 2, amount(1)))[..], [MoveProblem::WrongAmount { found: 1, .. }]));
    // A hostile token that asks to approve itself, instead of a transfer or under one.
    assert!(matches!(&first(|i| call_of(i).function_name = ScSymbol("approve".try_into().unwrap()))[..],
        [MoveProblem::Unexpected(w), MoveProblem::WrongAmount { found: 0, .. }] if w.starts_with("approve on C")));
    let nested = subs(|s| { let other = s[1].clone(); s[0].sub_invocations = vec![other].try_into().unwrap() });
    assert!(matches!(&problems(&nested)[..], [MoveProblem::Nested { token, calls }] if *token == t0 && calls.starts_with("transfer on C")));
    // A transfer of a token the owner never listed.
    let unlisted = subs(|s| { let mut x = s[0].clone(); call_of(&mut x).contract_address = ContractAddress([7; 32]).into(); s.push(x) });
    assert!(matches!(&problems(&unlisted)[..], [MoveProblem::Unexpected(w)] if w.contains(&ContractAddress([7; 32]).to_string())));
    let twice = subs(|s| s.push(s[0].clone()));
    assert_eq!(problems(&twice), [MoveProblem::MovedTwice(t0)]);
    let missing = subs(|s| drop(s.remove(0)));
    assert!(matches!(problems(&missing)[..], [MoveProblem::WrongAmount { token, found: 0, .. }] if token == t0));
    assert!(matches!(&first(|i| set_arg(i, 2, ScVal::U32(5)))[..], [MoveProblem::Unexpected(_), MoveProblem::WrongAmount { .. }]));
}

#[test]
fn only_one_authorization_for_this_very_call_is_accepted() {
    let auth = |f: fn(&mut Vec<SorobanAuthorizationEntry>)| {
        problems(&edit(|op| { let mut a = op.auth.to_vec(); f(&mut a); op.auth = a.try_into().unwrap() }))
    };
    assert!(auth(|a| a.clear()).contains(&MoveProblem::AuthorizationCount(0)));
    assert!(auth(|a| a.push(a[0].clone())).contains(&MoveProblem::AuthorizationCount(2)));
    assert_eq!(auth(|a| a[0].credentials = SorobanCredentials::Address(SorobanAddressCredentials {
        address: account(1).into(), nonce: 1, signature_expiration_ledger: 1, signature: ScVal::Void,
    })), [MoveProblem::NotSourceAuthorized]);
    // A root that looks right but carries different arguments, such as another key.
    let other_root = auth(|a| set_arg(&mut a[0].root_invocation, 5, ScVal::U64(1)));
    assert!(matches!(&other_root[0], MoveProblem::WrongRoot(w) if w.starts_with("migrate on C")));
}

#[test]
fn the_call_itself_is_checked() {
    let mover = ContractAddress([3; 32]);
    assert!(MoveCall::decode(&tx()).unwrap().problems(mover, None).unwrap().contains(&MoveProblem::WrongMover { found: deployment().mover, expected: mover }));
    assert!(problems(&call_args(|a| a[0] = ScVal::Address(account(5).into())))
        .contains(&MoveProblem::SenderIsNotOwner { sender: demo_record().old_account, owner: account(5) }));
    assert!(problems(&call_args(|a| a[7] = amount(-1))).contains(&MoveProblem::NegativeXlm(-1)));
    // More XLM in the call than the signature allows.
    assert!(matches!(problems(&call_args(|a| a[7] = amount(5)))[..], [MoveProblem::WrongAmount { expected: 5, .. }]));
    // Keys: a changed waiting period breaks both proofs; swapped signatures too.
    let both = [MoveProblem::KeyNotProven("main"), MoveProblem::KeyNotProven("backup")];
    assert_eq!(problems(&call_args(|a| a[5] = ScVal::U64(61))), both);
    assert_eq!(problems(&call_args(|a| a.swap(2, 4))), both);
    let same = problems(&call_args(|a| { a[3] = a[1].clone(); a[4] = a[2].clone() }));
    assert!(same.contains(&MoveProblem::SameKeys));
}

#[test]
fn transactions_that_are_not_moves_say_why() {
    let why = |t: &Transaction| match MoveCall::decode(t) {
        Err(MoveProblem::NotAMove(w)) => w,
        other => panic!("{other:?}"),
    };
    let ops = |f: fn(&mut Vec<Operation>)| { let mut t = tx(); let mut o = t.operations.to_vec(); f(&mut o); t.operations = o.try_into().unwrap(); t };
    assert!(why(&ops(|o| o.clear())).contains("0 operations"));
    assert!(why(&ops(|o| o.push(Operation { source_account: None, body: OperationBody::AccountMerge(MuxedAccount::Ed25519(Uint256([1; 32]))) }))).contains("2 operations"));
    assert!(why(&ops(|o| o[0].body = OperationBody::Inflation)).contains("not a contract call"));
    assert!(why(&ops(|o| o[0].source_account = Some(MuxedAccount::Ed25519(Uint256([1; 32]))))).contains("another account"));
    assert!(why(&edit(|op| op.host_function = HostFunction::UploadContractWasm(vec![0].try_into().unwrap()))).contains("deploys or uploads"));
    assert!(why(&edit(|op| { let HostFunction::InvokeContract(c) = &mut op.host_function else { unreachable!() }; c.function_name = ScSymbol("drain".try_into().unwrap()) })).contains("calls drain"));
    let mut muxed = tx();
    muxed.source_account = MuxedAccount::MuxedEd25519(MuxedAccountMed25519 { id: 1, ed25519: Uint256([1; 32]) });
    assert!(why(&muxed).contains("muxed"));
    for (i, v, part) in [
        (0, ScVal::Address(deployment().mover.into()), "owner is not a classic account"),
        (1, ScVal::Bytes(vec![0; 10].try_into().unwrap()), "main key is not"),
        (2, ScVal::Void, "signature is not bytes"),
        (3, ScVal::Void, "backup key is not"),
        (5, ScVal::Void, "wrong shape"),
        (6, ScVal::Vec(Some(vec![ScVal::Void].try_into().unwrap())), "token is not a contract"),
        (7, ScVal::U64(1), "XLM amount is not"),
    ] {
        let t = call_args(|a| a[i] = v.clone());
        assert!(why(&t).contains(part), "argument {i}: {}", why(&t));
    }
    assert!(why(&call_args(|a| drop(a.pop()))).contains("wrong shape"));
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 192, ..ProptestConfig::default() })]

    /// Change any one byte of the real transaction: it can't be read as a
    /// transaction, or it has another hash, so it is never taken for it.
    #[test]
    fn one_changed_byte_is_always_noticed(at in any::<proptest::sample::Index>(), flip in 1u8..) {
        let real = demo_move();
        let id = omnisafe_sdk::network::id().0;
        let mut bytes = real.to_xdr(Limits::none()).unwrap();
        let i = at.index(bytes.len());
        bytes[i] ^= flip;
        let Ok(changed) = TransactionEnvelope::from_xdr(&bytes, Limits::none()) else { return Ok(()) };
        // Only the signatures at the end are outside the hash, and those must verify.
        if changed.hash(id).unwrap() == real.hash(id).unwrap() {
            let TransactionEnvelope::Tx(e) = &changed else { unreachable!() };
            let owner = demo_record().old_account;
            let hash = omnisafe_sdk::Hash32(changed.hash(id).unwrap());
            let signed = e.signatures.iter().any(|s| omnisafe_sdk::crypto::account_signed(owner, hash, s.signature.0.as_slice()));
            let hint_only = e.signatures[0].signature == match &real { TransactionEnvelope::Tx(r) => r.signatures[0].signature.clone(), _ => unreachable!() };
            prop_assert_eq!(signed, hint_only);
        }
    }

    /// Any wrong amount for any token is reported for that token alone.
    #[test]
    fn any_wrong_amount_is_reported(i in 0usize..4, n in any::<i128>()) {
        let mut token = None;
        let mut real = amount(0);
        let t = subs(|s| {
            token = ContractAddress::from_sc(&call_of(&mut s[i]).contract_address);
            real = call_of(&mut s[i]).args[2].clone();
            set_arg(&mut s[i], 2, amount(n));
        });
        prop_assume!(amount(n) != real);
        let found = problems(&t);
        prop_assert!(matches!(found[..], [MoveProblem::WrongAmount { token: t, found: f, .. }] if Some(t) == token && f == n), "{:?}", found);
    }
}
