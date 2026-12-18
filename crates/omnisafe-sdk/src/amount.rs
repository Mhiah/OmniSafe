//! Token amounts: whole numbers of the smallest unit (stroops for XLM and
//! classic assets), never floating point, so large balances keep every digit.

use crate::{Error, Result};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::{fmt, str::FromStr};

/// Decimal places of XLM and every classic asset.
pub const CLASSIC_DECIMALS: u32 = 7;

/// Reads exact decimal text, as Horizon writes balances
/// (`922337203685.4775807`). Refuses signs, exponents, spaces inside, more
/// than `decimals` places, and anything too large for a token balance.
pub fn parse_units(text: &str, decimals: u32) -> Result<i128> {
    let bad = || Error::amount(decimals, text);
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    let (whole, frac) = match text.split_once('.') {
        Some((w, f)) if digits(f) => (w, f),
        Some(_) => return Err(bad()),
        None => (text, ""),
    };
    let places = decimals as usize;
    if !digits(whole) || frac.len() > places {
        return Err(bad());
    }
    format!("{whole}{frac:0<places$}").parse().map_err(|_| bad())
}

/// Writes an amount with `decimals` places: `12345678901` is `1234.5678901`.
pub fn format_units(units: i128, decimals: u32) -> String {
    let sign = if units < 0 { "-" } else { "" };
    let places = decimals as usize;
    let digits = format!("{:0>width$}", units.unsigned_abs(), width = places + 1);
    let (whole, frac) = digits.split_at(digits.len() - places);
    if frac.is_empty() { format!("{sign}{whole}") } else { format!("{sign}{whole}.{frac}") }
}

/// An amount in a migration record: a whole number written as JSON text,
/// because JSON numbers lose digits past 2^53.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Default)]
pub struct Units(pub i128);

impl fmt::Display for Units {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Display::fmt(&self.0, f)
    }
}
impl fmt::Debug for Units {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Display::fmt(&self.0, f)
    }
}
impl FromStr for Units {
    type Err = Error;
    /// Only the one way a record writes it: no `+`, spaces or leading zeros.
    fn from_str(s: &str) -> Result<Self> {
        let u = Self(s.parse().map_err(|_| Error::amount(0, s))?);
        if u.to_string() != s {
            return Err(Error::amount(0, s));
        }
        Ok(u)
    }
}
impl Serialize for Units {
    fn serialize<S: Serializer>(&self, s: S) -> core::result::Result<S::Ok, S::Error> {
        s.collect_str(self)
    }
}
impl<'de> Deserialize<'de> for Units {
    fn deserialize<D: Deserializer<'de>>(d: D) -> core::result::Result<Self, D::Error> {
        String::deserialize(d)?.parse().map_err(serde::de::Error::custom)
    }
}
