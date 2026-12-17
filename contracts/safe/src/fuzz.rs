//! Fuzz test: hundreds of forged or malformed ML-DSA-87 signatures sent to the
//! safe's `__check_auth`. Every one must be refused. Each forgery is also
//! checked with two ML-DSA libraries outside the contract:
//! - RustCrypto `ml-dsa`, the library the Stellar host itself uses, and
//! - `fips204`, an independent implementation (different authors and code),
//!   used as the reference.
//! The run is deterministic (fixed seed), so a failure can be replayed.

extern crate std;

use crate::{setup_msg, Error, Safe, SafeSignature, CONTEXT, KEY_LEN, SIG_LEN};
use fips204::ml_dsa_87 as reference;
use fips204::traits::{KeyGen, SerDes, Signer, Verifier};
use ml_dsa::{EncodedSignature, ExpandedSigningKey, MlDsa87, Signature};
use soroban_sdk::{auth::Context, contracttype, Address, Bytes, BytesN, Env, IntoVal, Val, Vec};
use std::{format, println, string::String as StdString, vec, vec::Vec as StdVec};

const DELAY: u64 = 60;

/// splitmix64: a small fixed-seed generator, so every run sends the same forgeries.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    fn bytes(&mut self, out: &mut [u8]) {
        for b in out.iter_mut() {
            *b = self.next() as u8;
        }
    }
}

fn rc_key(seed: u8) -> ExpandedSigningKey<MlDsa87> {
    ExpandedSigningKey::from_seed(&[seed; 32].into())
}
fn rc_public(k: &ExpandedSigningKey<MlDsa87>) -> [u8; KEY_LEN] {
    k.verifying_key().encode().into()
}
fn rc_sign(k: &ExpandedSigningKey<MlDsa87>, msg: &[u8], ctx: &[u8]) -> [u8; SIG_LEN] {
    k.sign_deterministic(msg, ctx).unwrap().encode().into()
}
/// RustCrypto's answer (the host's library), outside the contract.
fn rc_verify(pk: &[u8; KEY_LEN], msg: &[u8], sig: &[u8; SIG_LEN]) -> bool {
    let vk = ml_dsa::VerifyingKey::<MlDsa87>::decode(&(*pk).into());
    let enc: EncodedSignature<MlDsa87> = (*sig).into();
    match Signature::<MlDsa87>::decode(&enc) {
        Some(s) => vk.verify_with_context(msg, CONTEXT, &s),
        None => false,
    }
}
/// The independent reference library's answer.
fn ref_verify(pk: &[u8; KEY_LEN], msg: &[u8], sig: &[u8; SIG_LEN]) -> bool {
    match reference::PublicKey::try_from_bytes(*pk) {
        Ok(k) => k.verify(msg, sig, CONTEXT),
        Err(_) => false,
    }
}

struct Target {
    env: Env,
    safe: Address,
    main_pk: [u8; KEY_LEN],
}

fn target() -> Target {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    let (main, backup) = (rc_key(1), rc_key(2));
    let (mpk, bpk) = (rc_public(&main), rc_public(&backup));
    let fp = |pk: &[u8; KEY_LEN]| crate::fingerprint(&env, &BytesN::from_array(&env, pk));
    let msg: StdVec<u8> = setup_msg(&env, &fp(&mpk), &fp(&bpk), DELAY).iter().collect();
    let safe = env.register(
        Safe,
        (
            BytesN::from_array(&env, &mpk),
            BytesN::from_array(&env, &rc_sign(&main, &msg, CONTEXT)),
            BytesN::from_array(&env, &bpk),
            BytesN::from_array(&env, &rc_sign(&backup, &msg, CONTEXT)),
            DELAY,
        ),
    );
    Target { env, safe, main_pk: mpk }
}

impl Target {
    /// What the safe says, as a transaction would see it.
    fn accepts(&self, payload: &[u8; 32], pk: &[u8; KEY_LEN], sig: &[u8; SIG_LEN]) -> bool {
        let s = SafeSignature {
            public_key: BytesN::from_array(&self.env, pk),
            signature: BytesN::from_array(&self.env, sig),
        };
        self.accepts_val(payload, s.into_val(&self.env))
    }
    fn accepts_val(&self, payload: &[u8; 32], sig: Val) -> bool {
        self.env
            .try_invoke_contract_check_auth::<Error>(
                &self.safe,
                &BytesN::from_array(&self.env, payload),
                sig,
                &Vec::<Context>::new(&self.env),
            )
            .is_ok()
    }
}

#[test]
fn both_libraries_agree_with_the_contract_on_a_real_signature() {
    let t = target();
    let payload = [7u8; 32];
    // Same seed, same key: the two implementations agree byte for byte.
    let (ref_pk, ref_sk) = reference::KG::keygen_from_seed(&[1u8; 32]);
    assert_eq!(ref_pk.clone().into_bytes(), t.main_pk, "fips204 and RustCrypto derive the same public key");
    // A signature made by the independent library is accepted by the contract.
    let ref_sig = ref_sk.try_sign_with_seed(&[9u8; 32], &payload, CONTEXT).unwrap();
    assert!(t.accepts(&payload, &t.main_pk, &ref_sig), "the contract accepts a fips204 signature");
    // And one made by RustCrypto verifies under the reference library.
    let rc_sig = rc_sign(&rc_key(1), &payload, CONTEXT);
    assert!(t.accepts(&payload, &t.main_pk, &rc_sig));
    assert!(ref_verify(&t.main_pk, &payload, &rc_sig) && rc_verify(&t.main_pk, &payload, &ref_sig));
}

#[test]
fn hundreds_of_forged_signatures_are_all_refused() {
    let t = target();
    let mut rng = Rng(0x0A11_5AFE);
    let main = rc_key(1);
    let payload = [7u8; 32];
    let good = rc_sign(&main, &payload, CONTEXT);
    let others: StdVec<_> = (3u8..8).map(rc_key).collect();

    // (kind, payload the safe is asked about, public key, signature)
    let mut cases: StdVec<(&str, [u8; 32], [u8; KEY_LEN], [u8; SIG_LEN])> = StdVec::new();
    for _ in 0..200 {
        let mut s = good;
        let i = rng.below(SIG_LEN * 8);
        s[i / 8] ^= 1 << (i % 8);
        cases.push(("one flipped bit", payload, t.main_pk, s));
    }
    for _ in 0..150 {
        let mut s = good;
        for _ in 0..(1 + rng.below(16)) {
            s[rng.below(SIG_LEN)] = rng.next() as u8;
        }
        cases.push(("up to 16 bytes overwritten", payload, t.main_pk, s));
    }
    for _ in 0..50 {
        let mut s = [0u8; SIG_LEN];
        rng.bytes(&mut s);
        cases.push(("random bytes", payload, t.main_pk, s));
    }
    cases.push(("all zeros", payload, t.main_pk, [0u8; SIG_LEN]));
    cases.push(("all 0xFF", payload, t.main_pk, [0xFFu8; SIG_LEN]));
    for _ in 0..50 {
        let mut other = [0u8; 32];
        rng.bytes(&mut other);
        cases.push(("valid signature over a different payload", payload, t.main_pk, rc_sign(&main, &other, CONTEXT)));
    }
    for i in 0..50 {
        let k = &others[i % others.len()];
        let mut p = payload;
        p[0] = i as u8;
        cases.push(("another key's signature, main key claimed", p, t.main_pk, rc_sign(k, &p, CONTEXT)));
    }
    for i in 0..50 {
        let k = &others[i % others.len()];
        cases.push(("another key, with its own public key", payload, rc_public(k), rc_sign(k, &payload, CONTEXT)));
    }
    let contexts: [&[u8]; 4] = [b"", b"omnisafe/v2", b"omnisafe/v1 ", b"OMNISAFE/V1"];
    for i in 0..48 {
        let mut p = payload;
        p[1] = i as u8;
        cases.push(("main key, wrong signing context", p, t.main_pk, rc_sign(&main, &p, contexts[i % 4])));
    }

    let mut by_kind: StdVec<(StdString, usize)> = StdVec::new();
    for (kind, p, pk, sig) in &cases {
        let contract = t.accepts(p, pk, sig);
        // Outside the contract, judged against the main key the safe stores.
        let rc = rc_verify(&t.main_pk, p, sig);
        let reference = ref_verify(&t.main_pk, p, sig);
        assert!(!contract, "the safe accepted a forgery: {kind}");
        assert!(!rc && !reference, "a library accepted a forgery ({kind}): RustCrypto {rc}, fips204 {reference}");
        match by_kind.iter_mut().find(|(k, _)| k == kind) {
            Some((_, n)) => *n += 1,
            None => by_kind.push((StdString::from(*kind), 1)),
        }
    }
    let total: usize = by_kind.iter().map(|(_, n)| n).sum();
    println!("{total} forged signatures, all refused by the safe, RustCrypto ml-dsa and fips204:");
    for (k, n) in &by_kind {
        println!("  {n:>4}  {k}");
    }
    assert!(total >= 600);
    // The genuine signature still works after all that.
    assert!(t.accepts(&payload, &t.main_pk, &good));
}

/// Same field names as `SafeSignature`, but any length: how a malformed
/// signature would arrive in a transaction.
#[contracttype]
#[derive(Clone)]
pub struct LooseSignature {
    pub public_key: Bytes,
    pub signature: Bytes,
}

#[test]
fn malformed_lengths_are_refused() {
    let t = target();
    let payload = [7u8; 32];
    let good = rc_sign(&rc_key(1), &payload, CONTEXT);
    let mut tried = 0;
    let mut send = |pk: &[u8], sig: &[u8], what: StdString| {
        let s = LooseSignature {
            public_key: Bytes::from_slice(&t.env, pk),
            signature: Bytes::from_slice(&t.env, sig),
        };
        assert!(!t.accepts_val(&payload, s.into_val(&t.env)), "accepted a malformed signature: {what}");
        tried += 1;
    };
    for len in [0usize, 1, 32, 64, 2420, 3309, SIG_LEN - 1, SIG_LEN + 1, 2 * SIG_LEN] {
        let mut sig = vec![0u8; len];
        let n = len.min(SIG_LEN);
        sig[..n].copy_from_slice(&good[..n]);
        send(&t.main_pk, &sig, format!("signature of {len} bytes"));
    }
    for len in [0usize, 32, 1312, 1952, KEY_LEN - 1, KEY_LEN + 1] {
        let mut pk = vec![0u8; len];
        let n = len.min(KEY_LEN);
        pk[..n].copy_from_slice(&t.main_pk[..n]);
        send(&pk, &good, format!("public key of {len} bytes"));
    }
    println!("{tried} malformed lengths, all refused");
}
