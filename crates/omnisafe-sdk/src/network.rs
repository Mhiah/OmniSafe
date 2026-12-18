//! The one network this SDK talks to. OmniSafe is not audited, so there is
//! deliberately no mainnet setting.

use crate::Hash32;
use sha2::{Digest, Sha256};

pub const NAME: &str = "testnet";
pub const PASSPHRASE: &str = "Test SDF Network ; September 2015";
pub const RPC_URL: &str = "https://soroban-testnet.stellar.org";
pub const HORIZON_URL: &str = "https://horizon-testnet.stellar.org";
/// Half an XLM, in stroops: what each account entry keeps locked.
pub const BASE_RESERVE: i128 = 5_000_000;
/// About one ledger every 5 seconds.
pub const LEDGERS_PER_DAY: u32 = 17_280;

/// The network ID every signature on this network is bound to.
pub fn id() -> Hash32 {
    Hash32(Sha256::digest(PASSPHRASE.as_bytes()).into())
}
