//! Signature checks, all through established libraries: RustCrypto `ml-dsa`
//! for the safe's post-quantum keys and `ed25519-dalek` for the old account's
//! wallet signature. Verification only; nothing here can sign.

use crate::{messages, AccountAddress, Error, Hash32, Result};
use ml_dsa::{EncodedSignature, EncodedVerifyingKey, MlDsa87, Signature, VerifyingKey};
use sha2::{Digest, Sha256};
use std::fmt;

/// Size of an encoded ML-DSA-87 public key (FIPS 204).
pub const KEY_LEN: usize = 2592;
/// Size of an encoded ML-DSA-87 signature (FIPS 204).
pub const SIG_LEN: usize = 4627;

/// An encoded ML-DSA-87 public key.
#[derive(Clone, PartialEq, Eq)]
pub struct PublicKey(Box<[u8; KEY_LEN]>);

impl TryFrom<&[u8]> for PublicKey {
    type Error = Error;
    fn try_from(b: &[u8]) -> Result<Self> {
        match <[u8; KEY_LEN]>::try_from(b) {
            Ok(k) => Ok(Self(Box::new(k))),
            Err(_) => Err(Error::NotA { expected: "an ML-DSA-87 public key (2592 bytes)", found: format!("{} bytes", b.len()) }),
        }
    }
}
impl fmt::Debug for PublicKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "PublicKey(fingerprint {})", self.fingerprint())
    }
}
impl PublicKey {
    /// SHA-256 of the key: what a safe stores and the apps show.
    pub fn fingerprint(&self) -> Hash32 {
        Hash32(Sha256::digest(&self.0[..]).into())
    }

    /// Whether `signature` is this key's ML-DSA-87 signature over `message`
    /// with OmniSafe's context string. A signature of the wrong size is
    /// simply not valid.
    pub fn verify(&self, message: &[u8], signature: &[u8]) -> bool {
        let Ok(sig) = <[u8; SIG_LEN]>::try_from(signature) else { return false };
        let Some(sig) = Signature::<MlDsa87>::decode(&EncodedSignature::<MlDsa87>::from(sig)) else { return false };
        VerifyingKey::<MlDsa87>::decode(&EncodedVerifyingKey::<MlDsa87>::from(*self.0)).verify_with_context(message, messages::CONTEXT, &sig)
    }
}

/// Whether `signature` is the classic account's own Ed25519 signature over a
/// transaction hash.
pub fn account_signed(account: AccountAddress, hash: Hash32, signature: &[u8]) -> bool {
    let (Ok(key), Ok(sig)) = (ed25519_dalek::VerifyingKey::from_bytes(&account.0), ed25519_dalek::Signature::from_slice(signature)) else {
        return false;
    };
    key.verify_strict(&hash.0, &sig).is_ok()
}
