# The Rust SDK and command line

Added on 2026-12-18. [`crates/omnisafe-sdk`](../crates/omnisafe-sdk) is a
read-only library; [`crates/omnisafe-cli`](../crates/omnisafe-cli) is the
`omnisafe` command over it.

## Why

Before, the only client was JavaScript, and the same code made a move, wrote
its record and rechecked it. A mistake in that code could hide itself. The
published records' amounts and fees were also never compared with the chain by
`npm run verify`, only the old address, the closed account and the move's
hash.

The Rust code was written separately and shares nothing with the JavaScript
client but the message vectors and the saved test data. It decodes each
transaction itself, verifies the Ed25519 and ML-DSA-87 signatures, works out
the safe's address and compares every amount and fee.

## Before and after

| | Before (`bacac6a`) | After |
| --- | --- | --- |
| Rust code | The contracts and a snapshot tool | Also a library and a command line |
| Check a move before signing | Inside the JavaScript client only | Also `omnisafe check-tx`, on any transaction, from any tool |
| Recheck a published record | Old account closed, old address empty, move found on-chain | Also every amount, fee, signature and the safe's address (62 checks over 3 records) |
| Machine-readable report | None | `--json`, schema `omnisafe-verification-report/1` |
| `npm run verify` | 16 claims | 18 claims |
| Rust tests | 42 | 118 (48 contracts, 57 SDK, 10 command line, 3 README examples) |
| JavaScript tests | 133 | 133 |
| Contract line coverage | 92.7% | 93.5% (more contract tests since; still measured alone) |
| SDK and command-line line coverage | None | 95.4% (1190 of 1248 lines) |
| Rust, by size of tracked code | 17.8% (105 kB) | 36.6% (281 kB) |
| JavaScript | 80.8% (476 kB) | 62.3% (478 kB) |
| HTML and CSS | 1.4% (8 kB) | 1.1% (8 kB) |
| Deployed contracts | v0.1.0 | v0.1.0: same source, same Wasm hashes, nothing redeployed |

Sizes count every `.rs`, `.mjs`, `.js`, `.jsx`, `.html` and `.css` file
in git, tests included. They follow from the work; they were not a target.

## Decisions

- **Read-only.** It never signs, sends or makes keys, so it needs no secret
  and can't lose money. The web app, wallet signing, key making and the demo
  stay in JavaScript, where they are already tested and used.
- **Testnet only.** The network is fixed in the code, with no option to change it.
- **No new cryptography.** ML-DSA-87 is checked with RustCrypto's `ml-dsa`,
  the library the network itself uses, and compared in the tests with the
  independent `fips204`. Ed25519 uses `ed25519-dalek`.
- **Strict reading.** An unknown field in a record, an unknown kind of
  balance or a missing answer is an error, never "nothing there".
- **A secret key pasted by mistake is never printed back.**
- **No WebAssembly build.** The page already has a tested client. A second one
  in Wasm would make it larger and need a looser Content-Security-Policy
  (`wasm-unsafe-eval`), and would give visitors nothing they don't have.

## Known advisories in its dependencies

Checked against [osv.dev](https://osv.dev) on 2026-12-22. Four packages in
`Cargo.lock` have an advisory. All four were there before, through
soroban-sdk's test tools; one of them is also used by the new crates.

| Package | Advisory | Does it matter here? |
| --- | --- | --- |
| `curve25519-dalek` 4.1.3 | [RUSTSEC-2026-0620](https://osv.dev/vulnerability/RUSTSEC-2026-0620): wrong results with the AVX-512 backend | Used by the SDK to check Ed25519 signatures. Version 4.1.3 has that backend only on nightly Rust, and this repo pins stable 1.97.0 |
| `crypto-bigint` 0.5.5 | [RUSTSEC-2026-0387](https://osv.dev/vulnerability/RUSTSEC-2026-0387): timing differences on secret numbers | Not used by the SDK or the command line |
| `chrono` 0.4.46, `paste` 1.0.15 | No longer maintained | Not used by the SDK or the command line |

## What it doesn't prove

- Scout scans contracts, so it doesn't cover this code. Its tests do.
- It trusts Horizon and RPC to say truthfully which transactions succeeded and
  what an account holds now. It recomputes hashes and signatures, so they
  can't invent a move.
- A Soroban-only token's balance is whatever its own contract says.
- `check-tx` refuses a move that could cost more than 5 XLM. While testnet's
  storage price is [as high as on 2026-12-22](BENCHMARKS.md#why-the-fees-are-so-high),
  it refuses every move there for that reason. Checking a finished move is not affected.
- It was written by the same developer as the rest. It is separate code, not
  an independent review.
