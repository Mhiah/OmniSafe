//! The exact bytes OmniSafe's post-quantum keys sign (docs/MESSAGES.md). The
//! contract, the JavaScript client and this crate are all tested against the
//! same vectors, `scripts/test/vectors.json`.

use crate::{network, ContractAddress, Hash32, Result};
use stellar_xdr::{Limits, ScBytes, ScSymbol, ScVal, ScVec, WriteXdr};

/// FIPS 204 context string of every OmniSafe signature.
pub const CONTEXT: &[u8] = b"omnisafe/v1";
/// First item of every message.
pub const TAG: &str = "omnisafe_v1";

/// What a key proves it agrees to when it signs a [`key_message`].
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum KeyAction {
    Rotate,
    StartBackupChange,
    CancelBackupChange,
    StartRecovery,
}
impl KeyAction {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Rotate => "rotate",
            Self::StartBackupChange => "start_backup_change",
            Self::CancelBackupChange => "cancel_backup_change",
            Self::StartRecovery => "start_recovery",
        }
    }
}

fn symbol(s: &str) -> Result<ScVal> {
    Ok(ScVal::Symbol(ScSymbol(s.try_into()?)))
}
fn bytes(h: Hash32) -> Result<ScVal> {
    Ok(ScVal::Bytes(ScBytes(h.0.to_vec().try_into()?)))
}
fn encode(items: Vec<ScVal>) -> Result<Vec<u8>> {
    Ok(ScVal::Vec(Some(ScVec(items.try_into()?))).to_xdr(Limits::none())?)
}

/// What both keys sign before a safe is created with them.
pub fn setup_message(main: Hash32, backup: Hash32, recovery_delay: u64) -> Result<Vec<u8>> {
    encode(vec![symbol(TAG)?, bytes(network::id())?, symbol("setup")?, bytes(main)?, bytes(backup)?, ScVal::U64(recovery_delay)])
}

/// What a key signs to prove itself for a change to an existing safe.
pub fn key_message(safe: ContractAddress, action: KeyAction, nonce: u64, fingerprint: Hash32) -> Result<Vec<u8>> {
    encode(vec![
        symbol(TAG)?,
        bytes(network::id())?,
        ScVal::Address(safe.into()),
        symbol(action.as_str())?,
        ScVal::U64(nonce),
        bytes(fingerprint)?,
    ])
}
