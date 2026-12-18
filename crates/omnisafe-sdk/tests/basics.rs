//! Amounts, addresses and messages: the small parts everything rests on.

use omnisafe_sdk::{
    amount::{format_units, parse_units, Units},
    messages::{key_message, setup_message, KeyAction},
    network,
    record::paths_in_index,
    AccountAddress, ClassicAsset, ContractAddress, Deployment, Hash32,
};
use proptest::prelude::*;
use serde_json::Value;

#[test]
fn messages_are_the_shared_vectors() {
    let v: Value = serde_json::from_str(include_str!("../../../scripts/test/vectors.json")).unwrap();
    let hash = |v: &Value| v.as_str().unwrap().parse::<Hash32>().unwrap();
    let hex = |b: Vec<u8>| b.iter().map(|b| format!("{b:02x}")).collect::<String>();
    assert_eq!((v["networkPassphrase"].as_str(), hash(&v["networkId"])), (Some(network::PASSPHRASE), network::id()));
    let s = &v["setup"];
    let m = setup_message(hash(&s["mainFingerprint"]), hash(&s["backupFingerprint"]), s["recoveryDelay"].as_u64().unwrap()).unwrap();
    assert_eq!(hex(m), s["message"].as_str().unwrap());
    for (name, action, fp) in [
        ("rotate", KeyAction::Rotate, "newFingerprint"),
        ("startBackupChange", KeyAction::StartBackupChange, "newFingerprint"),
        ("cancelBackupChange", KeyAction::CancelBackupChange, "pendingFingerprint"),
    ] {
        let k = &v[name];
        let safe = k["safe"].as_str().unwrap().parse().unwrap();
        let message = |action, nonce| hex(key_message(safe, action, nonce, hash(&k[fp])).unwrap());
        let nonce = k["nonce"].as_u64().unwrap();
        assert_eq!(message(action, nonce), k["message"].as_str().unwrap(), "{name}");
        assert_ne!(message(action, nonce + 1), message(action, nonce));
        assert_ne!(message(KeyAction::StartRecovery, nonce), message(action, nonce));
    }
}

#[test]
fn token_contracts_are_the_networks_own() {
    assert_eq!(ContractAddress::xlm().unwrap(), Deployment::testnet().unwrap().xlm_token);
    let info: Value = serde_json::from_str(include_str!("../../../contracts/mover/test_fixtures/real-account/account.json")).unwrap();
    let issuer = info["issuer"].as_str().unwrap().parse().unwrap();
    for t in info["classicTokens"].as_array().unwrap() {
        let asset = ClassicAsset { code: t["code"].as_str().unwrap().into(), issuer };
        assert_eq!(ContractAddress::of_asset(&asset).unwrap().to_string(), t["contract"].as_str().unwrap());
    }
}

#[test]
fn asset_codes_keep_their_length_and_bad_ones_are_refused() {
    let issuer = AccountAddress([1; 32]);
    let contract = |code: &str| ContractAddress::of_asset(&ClassicAsset { code: code.into(), issuer });
    assert_ne!(contract("ABCD").unwrap(), contract("ABCDE").unwrap());
    for bad in ["", "THIRTEENCHARS", "US D", "US\0D", "ÜSD"] {
        assert!(contract(bad).is_err(), "{bad:?}");
    }
}

#[test]
fn amounts_are_exact_and_strict() {
    assert_eq!(parse_units("922337203685.4775807", 7).unwrap(), i128::from(i64::MAX));
    assert_eq!(parse_units("0.0000001", 7).unwrap(), 1);
    assert_eq!(parse_units("5", 0).unwrap(), 5);
    assert_eq!(format_units(12_345_678_901, 7), "1234.5678901");
    assert_eq!(format_units(-5, 7), "-0.0000005");
    assert_eq!(format_units(0, 0), "0");
    assert_eq!(format_units(i128::MIN, 7), "-17014118346046923173168730371588.4105728");
    for bad in ["", ".", "1.", ".5", "-1", "+1", "1e7", "1 000", " 1", "0.00000001", "1.2.3", "٣", "340282366920938463463374607431768211456"] {
        assert!(parse_units(bad, 7).is_err(), "{bad:?}");
    }
    for bad in ["", "+1", "01", " 1", "1.0", "-0"] {
        assert!(bad.parse::<Units>().is_err(), "{bad:?}");
    }
}

#[test]
fn addresses_are_not_interchangeable() {
    let (g, c) = (AccountAddress([4; 32]).to_string(), ContractAddress([4; 32]).to_string());
    assert!(g.starts_with('G') && c.starts_with('C'));
    assert!(c.parse::<AccountAddress>().is_err() && g.parse::<ContractAddress>().is_err());
}

/// A secret key pasted in the wrong place is refused, and never repeated.
#[test]
fn a_secret_key_is_never_printed() {
    let secret = format!("S{}", "AB2".repeat(19))[..56].to_string();
    let issuer = AccountAddress([1; 32]);
    let errors = [
        secret.parse::<AccountAddress>().unwrap_err(),
        secret.parse::<ContractAddress>().unwrap_err(),
        secret.parse::<Hash32>().unwrap_err(),
        secret.parse::<Units>().unwrap_err(),
        parse_units(&secret, 7).unwrap_err(),
        ContractAddress::of_asset(&ClassicAsset { code: secret.clone(), issuer }).unwrap_err(),
        format!(" {secret}\n").parse::<AccountAddress>().unwrap_err(),
    ];
    for e in errors {
        assert!(!format!("{e} {e:?}").contains(&secret[1..20]), "a secret key was repeated");
        assert!(e.to_string().contains("not shown"));
    }
    // Other mistakes are still shown, so they can be found.
    assert!("GABC".parse::<AccountAddress>().unwrap_err().to_string().contains("GABC"));
}

#[test]
fn only_record_files_are_read_from_the_index() {
    let index = "| [record](records/2026-12/a.json) | [again](records/2026-12/a.json) | [b](records/2026-12/b.json) \
        | [x](https://example.com/records/c.json) | [up](records/../../x/d.json) | [doc](README.md) | [odd](records/a b.json) | [open](records/e.json";
    assert_eq!(paths_in_index(index), ["records/2026-12/a.json", "records/2026-12/b.json"]);
    assert!(paths_in_index("").is_empty());
}

proptest! {
    #[test]
    fn amounts_survive_the_round_trip(n in 0..=i128::MAX, decimals in 0u32..=18) {
        prop_assert_eq!(parse_units(&format_units(n, decimals), decimals).unwrap(), n);
        prop_assert_eq!(Units(-n).to_string().parse::<Units>().unwrap(), Units(-n));
    }

    #[test]
    fn no_text_makes_the_parsers_panic(s in any::<String>(), decimals in 0u32..40) {
        let _ = (parse_units(&s, decimals), s.parse::<AccountAddress>(), s.parse::<ContractAddress>(), s.parse::<Hash32>(), paths_in_index(&s));
        let _ = omnisafe_sdk::MigrationRecord::parse(&s);
    }

    #[test]
    fn addresses_and_hashes_survive_the_round_trip(k in any::<[u8; 32]>()) {
        prop_assert_eq!(AccountAddress(k).to_string().parse::<AccountAddress>().unwrap(), AccountAddress(k));
        prop_assert_eq!(ContractAddress(k).to_string().parse::<ContractAddress>().unwrap(), ContractAddress(k));
        prop_assert_eq!(Hash32(k).to_string().parse::<Hash32>().unwrap(), Hash32(k));
    }
}
