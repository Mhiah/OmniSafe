//! The SDK against the real contracts: the deployed mover and safe, run on a
//! real testnet account's saved ledger state
//! (contracts/mover/test_fixtures/real-account).

use fips204::{
    ml_dsa_87::{self, PrivateKey},
    traits::{KeyGen, SerDes, Signer, Verifier},
};
use omnisafe_mover::MoverClient;
use omnisafe_safe::SafeClient;
use omnisafe_sdk::{
    amount::parse_units,
    client::LiveEntry,
    crypto::{PublicKey, KEY_LEN, SIG_LEN},
    messages::{key_message, setup_message, KeyAction, CONTEXT},
    network, safe::SafeState, AccountAddress, Client, ContractAddress, Deployment, Error, Hash32, MoveCall, MoveProblem, Reply, Transport,
};
use proptest::prelude::*;
use serde_json::{json, Value};
use soroban_ledger_snapshot::LedgerSnapshot;
use soroban_sdk::{
    testutils::{AuthorizedFunction, AuthorizedInvocation},
    token::TokenClient,
    Address, Bytes, BytesN, Env, TryFromVal,
};
use std::collections::BTreeMap;
use stellar_xdr::{
    HostFunction, InvokeContractArgs, InvokeHostFunctionOp, LedgerKey, Limits, Memo, MuxedAccount, Operation, OperationBody,
    Preconditions, ReadXdr, ScAddress, ScSymbol, ScVal, SequenceNumber, SorobanAuthorizationEntry, SorobanAuthorizedFunction,
    SorobanAuthorizedInvocation, SorobanCredentials, Transaction, TransactionExt, Uint256, WriteXdr,
};

const DIR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../contracts/mover/test_fixtures/real-account");
const DELAY: u64 = 86_400;

/// Throwaway keys, made with a library the SDK doesn't use.
fn key(seed: u8) -> ([u8; KEY_LEN], PrivateKey) {
    let (p, s) = ml_dsa_87::KG::keygen_from_seed(&[seed; 32]);
    (p.into_bytes(), s)
}
fn sign(k: &PrivateKey, m: &[u8]) -> [u8; SIG_LEN] {
    k.try_sign_with_seed(&[0; 32], m, CONTEXT).unwrap()
}
fn public(k: &[u8]) -> PublicKey {
    PublicKey::try_from(k).unwrap()
}

struct Real {
    env: Env,
    owner: AccountAddress,
    tokens: BTreeMap<ContractAddress, i128>,
}
fn real() -> Real {
    let info: Value = serde_json::from_str(&std::fs::read_to_string(format!("{DIR}/account.json")).unwrap()).unwrap();
    let env = Env::from_ledger_snapshot_file(format!("{DIR}/snapshot.json"));
    env.cost_estimate().budget().reset_unlimited();
    let mut tokens: BTreeMap<_, _> = info["classicTokens"].as_array().unwrap().iter()
        .map(|t| (t["contract"].as_str().unwrap().parse().unwrap(), parse_units(t["amount"].as_str().unwrap(), 7).unwrap()))
        .collect();
    let s = &info["sorobanToken"];
    tokens.insert(s["contract"].as_str().unwrap().parse().unwrap(), s["amount"].as_str().unwrap().parse().unwrap());
    Real { owner: info["owner"].as_str().unwrap().parse().unwrap(), env, tokens }
}
fn addr(env: &Env, a: impl ToString) -> Address {
    Address::from_str(env, &a.to_string())
}
fn sc(a: &Address) -> ScAddress {
    ScAddress::try_from(a).unwrap()
}

#[test]
fn the_safe_address_is_the_one_the_deployed_mover_gives() {
    let r = real();
    let mover = Deployment::testnet().unwrap().mover;
    let client = MoverClient::new(&r.env, &addr(&r.env, mover));
    for owner in [r.owner, AccountAddress([0; 32]), AccountAddress([255; 32]), AccountAddress([7; 32])] {
        let theirs = client.safe_address(&addr(&r.env, owner));
        assert_eq!(sc(&theirs), ContractAddress::safe_of(mover, owner).unwrap().into(), "{owner}");
    }
}

fn to_xdr(env: &Env, i: &AuthorizedInvocation) -> SorobanAuthorizedInvocation {
    let AuthorizedFunction::Contract((contract, name, args)) = &i.function else { panic!("not a contract call") };
    let args: Vec<ScVal> = args.iter().map(|v| ScVal::try_from_val(env, &v).unwrap()).collect();
    SorobanAuthorizedInvocation {
        function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
            contract_address: sc(contract),
            function_name: ScSymbol(name.to_string().as_str().try_into().unwrap()),
            args: args.try_into().unwrap(),
        }),
        sub_invocations: i.sub_invocations.iter().map(|s| to_xdr(env, s)).collect::<Vec<_>>().try_into().unwrap(),
    }
}

/// Runs the whole move on the deployed contracts, then reads the result the
/// way the SDK would: the authorization the contracts really ask for, and the
/// safe's state as it is really stored.
#[test]
fn a_real_move_through_the_deployed_contracts_reads_back_exactly() {
    let r = real();
    let env = &r.env;
    let d = Deployment::testnet().unwrap();
    let ((main, main_s), (backup, backup_s)) = (key(1), key(2));
    let message = setup_message(public(&main).fingerprint(), public(&backup).fingerprint(), DELAY).unwrap();
    let owner = addr(env, r.owner);
    let xlm_token = ContractAddress::xlm().unwrap();
    let xlm = TokenClient::new(env, &addr(env, xlm_token)).balance(&owner) - 50_000_000;
    let mut list = soroban_sdk::Vec::new(env);
    r.tokens.keys().for_each(|t| list.push_back(addr(env, t)));

    env.mock_all_auths();
    let safe = MoverClient::new(env, &addr(env, d.mover)).migrate(
        &owner, &BytesN::from_array(env, &main), &BytesN::from_array(env, &sign(&main_s, &message)),
        &BytesN::from_array(env, &backup), &BytesN::from_array(env, &sign(&backup_s, &message)), &DELAY, &list, &xlm,
    );
    let auths = env.auths();
    assert_eq!(auths.len(), 1, "one signature");
    assert_eq!(auths[0].0, owner);

    let root = to_xdr(env, &auths[0].1);
    let SorobanAuthorizedFunction::ContractFn(call) = root.function.clone() else { unreachable!() };
    let auth = vec![SorobanAuthorizationEntry { credentials: SorobanCredentials::SourceAccount, root_invocation: root }];
    let op = InvokeHostFunctionOp { host_function: HostFunction::InvokeContract(call), auth: auth.try_into().unwrap() };
    let tx = Transaction {
        source_account: MuxedAccount::Ed25519(Uint256(r.owner.0)), fee: 100, seq_num: SequenceNumber(1), cond: Preconditions::None, memo: Memo::None,
        operations: vec![Operation { source_account: None, body: OperationBody::InvokeHostFunction(op) }].try_into().unwrap(), ext: TransactionExt::V0,
    };
    let m = MoveCall::decode(&tx).unwrap();
    assert_eq!(m.problems(d.mover, Some(&r.tokens)).unwrap(), []);
    assert_eq!((m.xlm_amount, m.recovery_delay, ScAddress::from(m.safe().unwrap())), (xlm, DELAY, sc(&safe)));
    let mut short = r.tokens.clone();
    let (left_out, n) = short.pop_first().unwrap();
    assert_eq!(m.problems(d.mover, Some(&short)).unwrap(), [MoveProblem::WrongAmount { token: left_out, found: n, expected: 0 }]);

    // The safe's stored state, against what the safe says itself.
    let state = SafeClient::new(env, &safe).state();
    let address = m.safe().unwrap();
    let read = || {
        let snapshot = env.to_ledger_snapshot();
        let (_, (entry, until)) = snapshot.ledger_entries.iter()
            .find(|(k, _)| matches!(&**k, LedgerKey::ContractData(k) if k.contract == sc(&safe) && k.key == ScVal::LedgerKeyContractInstance)).unwrap();
        SafeState::from_entry(address, &LiveEntry { data: entry.data.clone(), live_until: *until }).unwrap()
    };
    let s = read();
    assert_eq!(s.wasm_hash, d.safe_wasm_hash);
    assert_eq!((s.main_key.0, s.backup_key.0), (state.main_key.to_array(), state.backup_key.to_array()));
    assert_eq!((s.main_key, s.backup_key), (public(&main).fingerprint(), public(&backup).fingerprint()));
    assert_eq!((s.recovery_delay, s.nonce, s.recovery, s.backup_change), (DELAY, 0, None, None));

    // The messages the SDK builds are the ones this safe asks for.
    let safe_client = SafeClient::new(env, &safe);
    let fp = Hash32([5; 32]);
    let theirs = |b: Bytes| b.iter().collect::<Vec<u8>>();
    let new = BytesN::from_array(env, &fp.0);
    let ours = |action| key_message(address, action, 0, fp).unwrap();
    assert_eq!(theirs(safe_client.rotate_message(&new)), ours(KeyAction::Rotate));
    assert_eq!(theirs(safe_client.backup_message(&new)), ours(KeyAction::StartBackupChange));
    assert_eq!(theirs(safe_client.cancel_backup_message(&new)), ours(KeyAction::CancelBackupChange));
    assert_eq!(theirs(safe_client.recovery_message(&new)), ours(KeyAction::StartRecovery));

    // A backup change that is waiting, approved with the SDK's own message.
    let (third, third_s) = key(3);
    let third_fp = public(&third).fingerprint();
    let m = key_message(address, KeyAction::StartBackupChange, 0, third_fp).unwrap();
    let ready = safe_client.start_backup_change(&BytesN::from_array(env, &third), &BytesN::from_array(env, &sign(&third_s, &m)));
    let s = read();
    assert_eq!((s.backup_change, s.recovery, s.nonce), (Some((third_fp, ready)), None, 1));
    assert_eq!(ready, env.ledger().timestamp() + DELAY);
}

#[test]
fn another_contract_is_not_taken_for_a_safe() {
    let client = Client::new(Ledger::load());
    let d = Deployment::testnet().unwrap();
    let e = SafeState::read(&client, d.mover).unwrap_err();
    assert!(e.to_string().contains("not an OmniSafe safe: no MainKey"), "{e}");
    let e = SafeState::read(&client, d.xlm_token).unwrap_err();
    assert!(e.to_string().contains("it runs no Wasm"), "{e}");
    assert_eq!(SafeState::read(&client, ContractAddress([1; 32])).unwrap(), None);
}

// ------------------------------------------------- the saved ledger state

/// Answers `getLedgerEntries` from the saved ledger state.
struct Ledger(LedgerSnapshot);
impl Ledger {
    fn load() -> Self {
        Self(LedgerSnapshot::read_file(format!("{DIR}/snapshot.json")).unwrap())
    }
}
impl Transport for Ledger {
    fn get(&self, url: &str) -> omnisafe_sdk::Result<Reply> {
        Err(Error::Network { url: url.into(), reason: "the ledger only".into() })
    }
    fn post(&self, _: &str, body: &str) -> omnisafe_sdk::Result<Reply> {
        let q: Value = serde_json::from_str(body).unwrap();
        assert_eq!(q["method"], "getLedgerEntries");
        let entries: Vec<Value> = q["params"]["keys"].as_array().unwrap().iter().filter_map(|k| {
            let text = k.as_str().unwrap();
            let key = LedgerKey::from_xdr_base64(text, Limits::none()).unwrap();
            let (_, (e, until)) = self.0.ledger_entries.iter().find(|(k, _)| **k == key)?;
            Some(json!({ "key": text, "xdr": e.data.to_xdr_base64(Limits::none()).unwrap(), "liveUntilLedgerSeq": until }))
        }).collect();
        Ok(Reply { status: 200, body: json!({ "result": { "latestLedger": self.0.sequence_number, "entries": entries } }).to_string() })
    }
}

#[test]
fn the_saved_ledger_state_holds_the_published_deployment() {
    let d = Deployment::testnet().unwrap();
    let r = d.check(&Client::new(Ledger::load())).unwrap();
    assert!(r.pass, "{:?}", r.failed().collect::<Vec<_>>());
    assert_eq!(r.ledger, Some(6_299_480));

    let mut other = d.clone();
    other.safe_wasm_hash = d.mover_wasm_hash;
    let failed: Vec<_> = other.check(&Client::new(Ledger::load())).unwrap().failed().map(|c| c.id).collect();
    assert_eq!(failed, ["mover.safeCode"]);
    let mut other = d.clone();
    other.mover = ContractAddress([1; 32]);
    let failed: Vec<_> = other.check(&Client::new(Ledger::load())).unwrap().failed().map(|c| c.id).collect();
    assert_eq!(failed, ["mover.code", "mover.safeCode", "mover.xlm", "live.mover"]);
}

#[test]
fn an_archived_entry_is_not_live() {
    let mut late = Ledger::load();
    late.0.sequence_number = u32::MAX;
    let r = Deployment::testnet().unwrap().check(&Client::new(late)).unwrap();
    assert!(r.failed().any(|c| c.id == "live.safeCode" && c.detail.contains("archived")));
    assert!(!r.pass);
}

// ------------------------------------------------------------- signatures

proptest! {
    #![proptest_config(ProptestConfig { cases: 48, ..ProptestConfig::default() })]

    /// For real, changed and random signatures alike, the SDK's answer is the
    /// independent library's answer.
    #[test]
    fn the_sdk_and_an_independent_library_agree(seed in any::<u8>(), message in proptest::collection::vec(any::<u8>(), 0..200), at in any::<proptest::sample::Index>(), flip in any::<u8>(), part in 0..3) {
        let (p, s) = key(seed);
        let (mut p, mut m, mut sig) = (p, message.clone(), sign(&s, &message));
        match part {
            0 => sig[at.index(SIG_LEN)] ^= flip,
            1 => p[at.index(KEY_LEN)] ^= flip,
            _ if !m.is_empty() => { let i = at.index(m.len()); m[i] ^= flip }
            _ => (),
        }
        let theirs = ml_dsa_87::PublicKey::try_from_bytes(p).is_ok_and(|k| k.verify(&m, &sig, CONTEXT));
        prop_assert_eq!(public(&p).verify(&m, &sig), theirs);
        if flip == 0 { prop_assert!(theirs) }
    }
}

#[test]
fn a_signature_made_for_something_else_is_refused() {
    let (p, s) = key(9);
    let p = public(&p);
    let m = setup_message(Hash32([1; 32]), Hash32([2; 32]), 60).unwrap();
    assert!(p.verify(&m, &sign(&s, &m)));
    let other_context = s.try_sign_with_seed(&[0; 32], &m, b"omnisafe/v2").unwrap();
    assert!(!p.verify(&m, &other_context));
    assert!(!p.verify(&m, &sign(&s, &setup_message(Hash32([1; 32]), Hash32([2; 32]), 61).unwrap())));
    assert!(!p.verify(&m, &[]));
    assert!(!p.verify(&m, &sign(&s, &m)[1..]));
    assert!(PublicKey::try_from(&[0u8; 32][..]).is_err());
    assert_eq!(network::id().to_string(), "cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472");
}
