# OmniSafe — guide for agents and judges

## What this repo is

A Soroban smart contract (Rust, Stellar Protocol 30) that holds many customers'
funds in one contract. Each customer deposits to their own `W...` address
(CAP-84) and can only be spent from with their own ML-DSA-87 signature (CAP-87).
See README.md for the idea and design, and docs/MESSAGES.md for the signed
message format.

## Layout

| Path | What it is |
| --- | --- |
| `contracts/omnisafe/src/lib.rs` | The contract |
| `contracts/omnisafe/src/test.rs` | Tests, with real ML-DSA-87 keys and signatures |
| `docs/MESSAGES.md` | Exact bytes each key signs |

## Requirements

- Rust 1.92 or later
- For building the Wasm: the `wasm32v1-none` target and Stellar CLI 30.0.1 or later

## Run the tests

```bash
cargo test
```

To print the measured CPU and memory cost of register, withdraw and rotate:

```bash
cargo test costs_fit_network_limits -- --nocapture
```

## Build the contract

```bash
rustup target add wasm32v1-none
stellar contract build
```

## Status

Contract and tests are done. Testnet deployment, the deposit watcher, the
signing library, the web app and the one-command demo are not built yet; this
file will list how to run each one as it lands.

## Rules for changes

- Every function that moves money or changes a key must keep a test for its
  success case and each way it can be refused.
- Customer balances must always add up to the credited total, and the credited
  total must never exceed what the vault holds. `books_always_balance_under_random_actions` checks this.
- No secrets in the repo: no seeds, secret keys or `.env` files.
