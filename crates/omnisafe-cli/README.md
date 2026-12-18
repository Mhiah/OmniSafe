# omnisafe

A read-only command line over [`omnisafe-sdk`](../omnisafe-sdk), for Stellar
testnet. No command signs, sends or changes anything, and none takes a key.

```bash
cargo run -q -p omnisafe-cli -- status          # from the repository root
cargo install --path crates/omnisafe-cli        # or install it as `omnisafe`
```

| Command | What it answers |
| --- | --- |
| `omnisafe inspect <G... or C...>` | What an account holds, or a safe's keys, waiting period and pending changes |
| `omnisafe plan <G...> [--token C...]` | What a move would take, the safe's address, and what blocks it |
| `omnisafe check-tx <XDR or ->` | Whether a move transaction does only what it should, before anyone signs it. `--offline` skips comparing it with the account's balances now |
| `omnisafe status` | Whether testnet runs the published contracts, and for how many more days |
| `omnisafe verify-record <files or links>` | Whether a migration record matches the chain. `--all` checks every published one |

Add `--json` to any of them for one JSON document. `status`, `check-tx` and
`verify-record` use the schema `omnisafe-verification-report/1`, where each
check has an `id`, a `claim`, `pass` and a `detail`.

| Exit status | Meaning |
| --- | --- |
| 0 | Everything holds |
| 1 | A check failed, or something blocks the move |
| 2 | The question could not be answered (bad input, or testnet gave no answer) |

If you paste a secret key (`S...`) by mistake, the command stops before
doing anything and doesn't print it. It may still be in your shell's history.
