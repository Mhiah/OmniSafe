# rpc-snapshot

Saves a Soroban ledger snapshot of the accounts, trustlines and contracts you
name, read from a Stellar RPC server (`getLedgerEntries`). The file is the
format `Env::from_ledger_snapshot_file` reads (soroban-sdk 30), so a contract
test can run against real network state, offline.

**Why it exists.** `stellar snapshot create` in Stellar CLI 30.0.1 leaves out
accounts, trustlines and contract code, though its help says they are
included. The reproduction is in
[`docs/upstream/stellar-cli-snapshot-create.md`](../../docs/upstream/stellar-cli-snapshot-create.md).
OmniSafe built this small tool instead of waiting for a fix.

## Use

```bash
cargo run --release --manifest-path tools/rpc-snapshot/Cargo.toml -- \
  --out snapshot.json \
  --account G... \
  --asset CODE:ISSUER --contract <that asset's contract> \
  --contract C... \
  --wasm-hash <hex>
```

`--rpc` and `--passphrase` default to testnet. `npm run snapshot-account` runs
it for OmniSafe's replay test.

## What it saves

| You give | It saves |
| --- | --- |
| `--account G...` | The account entry (its XLM balance, reserves, signers). |
| `--asset CODE:ISSUER` | The issuer's account, and each `--account`'s trustline for that asset, if there is one. |
| `--contract C...` | The contract instance, the Wasm code it runs, and each `--account`'s `Balance(address)` entry in it (the key SEP-41 tokens built from the Soroban examples use), if there is one. |
| `--wasm-hash` | That contract code. |

Plus the network's settings at that ledger: protocol, sequence, close time,
base reserve, and the entry lifetimes.

## Limits

- It saves the latest ledger the RPC server has, not an older one: RPC keeps
  current state only. The history archive is the source for older ledgers.
- It reads the entries in two requests (the code each contract runs is found
  from its instance), so a fast-changing account could differ by a ledger or
  two between them. Contract code never changes, so this only matters for
  entries changing in that moment.
- Contract data stored under any other key is not discovered.
- A required entry (an account, a contract instance, its code) that isn't
  found stops the run with an error; a missing trustline or balance is just
  reported.
- Base reserve is set to 0.5 XLM, the value on testnet and mainnet; RPC
  doesn't return it.
