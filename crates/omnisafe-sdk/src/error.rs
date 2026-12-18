use thiserror::Error;

/// Why a question could not be answered. A check that was answered "no" is
/// not an error: it is a failed [`crate::Check`] or a [`crate::MoveProblem`].
#[derive(Debug, Error)]
#[non_exhaustive]
pub enum Error {
    /// Text that should be a `G...` or `C...` address, a hash or an asset.
    #[error("not {expected}: {found}")]
    NotA { expected: &'static str, found: String },
    /// Text that should be a plain decimal amount.
    #[error("not an amount with at most {decimals} decimal places: {found}")]
    Amount { decimals: u32, found: String },
    /// A request got no usable answer, after retries.
    #[error("no answer from {url}: {reason}")]
    Network { url: String, reason: String },
    /// The server answered, with an error or with something unexpected.
    #[error("{what}: {reason}")]
    Answer { what: String, reason: String },
    /// A contract refused a read-only call.
    #[error("{function} on {contract} failed: {reason}")]
    Simulation { contract: String, function: String, reason: String },
    #[error("XDR: {0}")]
    Xdr(#[from] stellar_xdr::Error),
    #[error("JSON: {0}")]
    Json(#[from] serde_json::Error),
}

pub type Result<T> = core::result::Result<T, Error>;

/// Whether a piece of text has the shape of a Stellar secret key (`S...`).
pub fn looks_secret(text: &str) -> bool {
    let t = text.trim();
    t.len() == 56 && t.starts_with(['S', 's']) && t.bytes().all(|b| b.is_ascii_alphanumeric())
}
/// Text as an error may repeat it: never a secret key pasted by mistake.
fn shown(text: &str) -> String {
    if looks_secret(text) { "what looks like a secret key (not shown)".into() } else { text.into() }
}

impl Error {
    /// [`Error::NotA`], without repeating a secret key.
    pub fn not_a(expected: &'static str, found: &str) -> Self {
        Error::NotA { expected, found: shown(found) }
    }
    pub(crate) fn amount(decimals: u32, found: &str) -> Self {
        Error::Amount { decimals, found: shown(found) }
    }
    pub(crate) fn answer(what: impl Into<String>, reason: impl ToString) -> Self {
        Error::Answer { what: what.into(), reason: reason.to_string() }
    }
}
