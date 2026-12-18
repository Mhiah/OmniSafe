//! Read-only Rust SDK for OmniSafe.
//!
//! It answers three questions without trusting the tool that made the move:
//!
//! - What does this account hold, and what would stop a full move?
//!   ([`holdings`])
//! - Does this transaction move everything into the owner's own safe, and
//!   nothing else? ([`movement`])
//! - Did a published move really happen as its record says, to the last
//!   stroop? ([`verify`])
//!
//! Nothing here signs, sends or makes keys, and no function takes a secret.
//! It only talks to Stellar testnet ([`network`]). Not audited.
//!
//! The parts that decide (`movement`, `record`, `crypto`, `messages`) work on
//! plain values and need no network, so they can be tested and reused offline.

#![forbid(unsafe_code)]

pub mod address;
pub mod amount;
pub mod chain;
pub mod client;
pub mod crypto;
pub mod deployment;
mod error;
pub mod holdings;
pub mod messages;
pub mod movement;
pub mod network;
pub mod record;
pub mod report;
pub mod safe;
pub mod verify;

pub use address::{AccountAddress, ClassicAsset, ContractAddress, Hash32};
pub use client::{Client, HttpTransport, Reply, Transport};
pub use deployment::Deployment;
pub use error::{looks_secret, Error, Result};
pub use holdings::{Blocker, Holdings};
pub use movement::{MoveCall, MoveProblem};
pub use record::MigrationRecord;
pub use report::{Check, Report};

/// Compiles, and runs where it can, every example in README.md.
#[cfg(doctest)]
#[doc = include_str!("../README.md")]
struct Readme;
