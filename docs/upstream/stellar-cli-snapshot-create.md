# `stellar snapshot create` leaves out accounts, trustlines and contract code

Found 2026-12-17 while building OmniSafe's snapshot replay test. **Not reported
upstream** (we open nothing upstream without the owner's yes). Kept here so it
can be reported as is.

## Versions

- Stellar CLI `stellar 30.0.1 (f2a7b74175c34585f3b30a1abf42a2d41cbcc390)`
- Network: testnet (`stellar-core 30.1.0`), history archive
  `https://history.stellar.org/prd/core-testnet/core_testnet_001`
- Ubuntu 26.04.1 LTS on WSL 2

## What the help says

> Account addresses include the account, and trustlines.
>
> Contract addresses include the related wasm, contract data.

## What happens

The same checkpoint ledger, 6298239, one filter at a time:

```text
$ stellar snapshot create --network testnet --ledger 6298239 \
    --address GBLV2RZKBPXHRARM5L2BR2DFKQC3N7GMDWPHFAV6EF4GNNQOCSFTKLW5 --out account.json
💾 Saved 0 entries to "account.json"

$ stellar snapshot create --network testnet --ledger 6298239 \
    --wasm-hash 87e1331cda18755e2fed59a4d62290b72ab705f3bb1013adc1d70d20a7438a2c --out wasm.json
💾 Saved 0 entries to "wasm.json"

$ stellar snapshot create --network testnet --ledger 6298239 \
    --address CCE26D34O7K7CUL3OUXMCFZRL2NSKEQGLUCZKYI42CNENOWON46EOEOH --out mover.json
💾 Saved 1 entries to "mover.json"        # the contract instance only, no Wasm
```

With the account, its 6 token contracts, a Soroban token, the XLM contract,
the mover and the Wasm hash together, the file had 13,667 entries, all
`contract_data` (13,658 of them balances in the XLM contract). No `account`,
no `trustline`, no `contract_code` entry at all.

## Why we know the entries exist

- The account `GBLV2RZKBPXHRARM5L2BR2DFKQC3N7GMDWPHFAV6EF4GNNQOCSFTKLW5`:
  Horizon shows it with 7 balances, last changed at ledger 6298167, before the
  snapshot ledger. Its trustlines:
  [4b297f2c…](https://stellar.expert/explorer/testnet/tx/4b297f2ca66c3f68fb04dbd8fedf62157dea221f167c6296fbef5ffd1ae2ecd1),
  payments:
  [58fd3a1e…](https://stellar.expert/explorer/testnet/tx/58fd3a1eea44ed902bdd398b1f3fe30decc1c887ff5af7052fbddb1edd065ccc).
- The Wasm `87e1331c…`: uploaded in
  [9b18f462…](https://stellar.expert/explorer/testnet/tx/9b18f46251779999bc718a76ea5b6c48359ea09cfccf1fdbe26eb56a79a3192c),
  extended to the maximum lifetime, and run by every OmniSafe safe on testnet.
- The mover `CCE26D34…`: deployed in
  [95809e3f…](https://stellar.expert/explorer/testnet/tx/95809e3f125efe1147a7c532bfe0c59d02793660f25e56933ac267c595f60922),
  called by every demo run.

## Related upstream issues

- [stellar/stellar-cli#1739](https://github.com/stellar/stellar-cli/issues/1739)
  "Support classic accounts and trustlines in snapshots" (open, labelled bug
  and stale, reported against CLI 22). Covers the trustlines; this run shows
  the account and contract code missing too.
- [stellar/stellar-cli#2703](https://github.com/stellar/stellar-cli/issues/2703)
  "Support contract executables when working with snapshots" (open). About
  `ExternalRef` executables; our mover is a plain Wasm contract and its code is
  still missing.

## What OmniSafe does instead

`tools/rpc-snapshot/` fetches the same entries from a Stellar RPC server
(`getLedgerEntries`) and writes a snapshot in the format
`Env::from_ledger_snapshot_file` reads. See the README there.
