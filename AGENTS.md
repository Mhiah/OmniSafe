# OmniSafe — guide for agents and judges

## What this repo is

A tool that moves everything in an existing Stellar account (`G...`) into a
contract account that can only be spent from with an ML-DSA-87 post-quantum
signature (Protocol 30, CAP-87). See README.md for the idea and design, and
docs/MESSAGES.md for the exact signed bytes.

## Layout

| Path | What it is |
| --- | --- |
| `contracts/safe` | The ML-DSA-87 contract account (`__check_auth`, rotation, recovery) |
| `contracts/mover` | Creates the safe and moves the funds in one call |
| `docs/MESSAGES.md` | Exact bytes each key signs |

## Requirements

- Rust 1.92 or later, with the `wasm32v1-none` target
- Stellar CLI 30.0.1 or later

## Build and test

```bash
rustup target add wasm32v1-none
stellar contract build   # must come first: the mover's tests deploy the built safe
cargo test
```

To print measured CPU and memory costs:

```bash
cargo test cost -- --nocapture
```

## Status

Contracts and tests are done. Testnet deployment, the one-command demo and
the web app are not built yet; this file will list how to run each one as it lands.

## Rules for changes

- Every function that moves money or changes a key keeps a test for its
  success case and each way it can be refused.
- The mover must leave every listed token at zero in the old account, or fail.
- No secrets in the repo: no seeds, secret keys or `.env` files.
