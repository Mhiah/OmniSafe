//! Addresses, hashes and assets as types, so an old account can't be passed
//! where a safe is expected. Each one reads and writes its usual text form,
//! in JSON too.

use crate::{network, Error, Result};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use sha2::{Digest, Sha256};
use std::{fmt, str::FromStr};
use stellar_strkey::{ed25519, Contract};
use stellar_xdr::{
    AccountId, AlphaNum12, AlphaNum4, Asset, AssetCode12, AssetCode4, ChangeTrustAsset, ContractId, ContractIdPreimage,
    ContractIdPreimageFromAddress, Hash, HashIdPreimage, HashIdPreimageContractId, Limits, MuxedAccount, PublicKey,
    ScAddress, ScVal, Uint256, WriteXdr,
};

/// A classic Stellar account, `G...`.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct AccountAddress(pub [u8; 32]);
/// A contract, `C...`: a safe, the mover or a token.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct ContractAddress(pub [u8; 32]);
/// 32 bytes written as hex: a transaction hash, Wasm hash or key fingerprint.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Hash32(pub [u8; 32]);

impl FromStr for AccountAddress {
    type Err = Error;
    fn from_str(s: &str) -> Result<Self> {
        ed25519::PublicKey::from_string(s)
            .map(|k| Self(k.0))
            .map_err(|_| Error::not_a("an account address (G...)", s))
    }
}
impl FromStr for ContractAddress {
    type Err = Error;
    fn from_str(s: &str) -> Result<Self> {
        Contract::from_string(s)
            .map(|k| Self(k.0))
            .map_err(|_| Error::not_a("a contract address (C...)", s))
    }
}
impl FromStr for Hash32 {
    type Err = Error;
    fn from_str(s: &str) -> Result<Self> {
        let bad = || Error::not_a("a 32-byte hash in lowercase hex", s);
        if s.len() != 64 || !s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
            return Err(bad());
        }
        let mut out = [0u8; 32];
        for (i, b) in out.iter_mut().enumerate() {
            *b = u8::from_str_radix(&s[2 * i..2 * i + 2], 16).map_err(|_| bad())?;
        }
        Ok(Self(out))
    }
}

impl fmt::Display for AccountAddress {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", ed25519::PublicKey(self.0))
    }
}
impl fmt::Display for ContractAddress {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", Contract(self.0))
    }
}
impl fmt::Display for Hash32 {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.iter().try_for_each(|b| write!(f, "{b:02x}"))
    }
}

macro_rules! as_text {
    ($($t:ty),*) => {$(
        impl fmt::Debug for $t {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { fmt::Display::fmt(self, f) }
        }
        impl Serialize for $t {
            fn serialize<S: Serializer>(&self, s: S) -> core::result::Result<S::Ok, S::Error> { s.collect_str(self) }
        }
        impl<'de> Deserialize<'de> for $t {
            fn deserialize<D: Deserializer<'de>>(d: D) -> core::result::Result<Self, D::Error> {
                String::deserialize(d)?.parse().map_err(serde::de::Error::custom)
            }
        }
    )*};
}
as_text!(AccountAddress, ContractAddress, Hash32);

impl From<AccountAddress> for AccountId {
    fn from(a: AccountAddress) -> Self {
        AccountId(PublicKey::PublicKeyTypeEd25519(Uint256(a.0)))
    }
}
impl From<&AccountId> for AccountAddress {
    fn from(a: &AccountId) -> Self {
        let AccountId(PublicKey::PublicKeyTypeEd25519(Uint256(k))) = a;
        Self(*k)
    }
}
impl From<AccountAddress> for ScAddress {
    fn from(a: AccountAddress) -> Self {
        ScAddress::Account(a.into())
    }
}
impl From<ContractAddress> for ScAddress {
    fn from(c: ContractAddress) -> Self {
        ScAddress::Contract(ContractId(Hash(c.0)))
    }
}
impl AccountAddress {
    /// The plain account behind a transaction or operation source. A muxed
    /// source (`M...`) names the same account with an extra number; OmniSafe
    /// never makes one, so it is not accepted.
    pub fn from_source(m: &MuxedAccount) -> Option<Self> {
        match m {
            MuxedAccount::Ed25519(Uint256(k)) => Some(Self(*k)),
            MuxedAccount::MuxedEd25519(_) => None,
        }
    }
    pub fn from_sc(a: &ScAddress) -> Option<Self> {
        match a {
            ScAddress::Account(id) => Some(id.into()),
            _ => None,
        }
    }
}
impl ContractAddress {
    pub fn from_sc(a: &ScAddress) -> Option<Self> {
        match a {
            ScAddress::Contract(ContractId(Hash(h))) => Some(Self(*h)),
            _ => None,
        }
    }

    fn from_preimage(contract_id_preimage: ContractIdPreimage) -> Result<Self> {
        let p = HashIdPreimage::ContractId(HashIdPreimageContractId { network_id: Hash(network::id().0), contract_id_preimage });
        Ok(Self(Sha256::digest(p.to_xdr(Limits::none())?).into()))
    }

    /// The Stellar Asset Contract of a classic asset: where Soroban sees it.
    pub fn of_asset(asset: &ClassicAsset) -> Result<Self> {
        Self::from_preimage(ContractIdPreimage::Asset(asset.to_xdr()?))
    }

    /// The network's XLM token contract.
    pub fn xlm() -> Result<Self> {
        Self::from_preimage(ContractIdPreimage::Asset(Asset::Native))
    }

    /// The only address `mover` can give `owner`'s safe, worked out the way
    /// the contract does it (`contracts/mover/src/lib.rs`, `salt`): no network
    /// and no trust in whoever says where the safe is.
    pub fn safe_of(mover: ContractAddress, owner: AccountAddress) -> Result<Self> {
        let salt = Sha256::digest(ScVal::Address(owner.into()).to_xdr(Limits::none())?);
        Self::from_preimage(ContractIdPreimage::Address(ContractIdPreimageFromAddress {
            address: mover.into(),
            salt: Uint256(salt.into()),
        }))
    }
}

/// A token issued by a classic account, such as `USDC:G...`.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub struct ClassicAsset {
    pub code: String,
    pub issuer: AccountAddress,
}
impl ClassicAsset {
    pub fn to_xdr(&self) -> Result<Asset> {
        let bad = || Error::not_a("an asset code (1 to 12 letters and digits)", &self.code);
        let b = self.code.as_bytes();
        if !b.iter().all(u8::is_ascii_alphanumeric) {
            return Err(bad());
        }
        let issuer = self.issuer.into();
        Ok(match b.len() {
            1..=4 => {
                let mut c = [0; 4];
                c[..b.len()].copy_from_slice(b);
                Asset::CreditAlphanum4(AlphaNum4 { asset_code: AssetCode4(c), issuer })
            }
            5..=12 => {
                let mut c = [0; 12];
                c[..b.len()].copy_from_slice(b);
                Asset::CreditAlphanum12(AlphaNum12 { asset_code: AssetCode12(c), issuer })
            }
            _ => return Err(bad()),
        })
    }

    /// The asset a trustline operation names; `None` for XLM and pool shares.
    pub fn from_trust(line: &ChangeTrustAsset) -> Option<Self> {
        let (code, issuer) = match line {
            ChangeTrustAsset::CreditAlphanum4(a) => (&a.asset_code.0[..], &a.issuer),
            ChangeTrustAsset::CreditAlphanum12(a) => (&a.asset_code.0[..], &a.issuer),
            ChangeTrustAsset::Native | ChangeTrustAsset::PoolShare(_) => return None,
        };
        let end = code.iter().position(|b| *b == 0).unwrap_or(code.len());
        Some(Self { code: String::from_utf8_lossy(&code[..end]).into_owned(), issuer: issuer.into() })
    }
}
