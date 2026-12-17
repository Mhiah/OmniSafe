# CLAUDE.md — working on OmniSafe

Read AGENTS.md first: it holds the layout, build, test and demo commands. This
file adds the rules for Claude Code sessions on top of it.

## What must keep working

- `contracts/safe` and `contracts/mover` are deployed on testnet from the
  attested GitHub release v0.1.0 (`deployments/testnet.json`) and proven by
  `npm run demo`. Changing either contract changes its Wasm hash. Change them
  only for a reviewed reason, say so in the commit, and ship it as a new
  release: tag `vX.Y.Z`, let the Release workflow build and attest it, then
  `node scripts/deploy-release.mjs vX.Y.Z`. Never deploy contracts built locally.
- The signed message formats are fixed by `docs/MESSAGES.md` and by the shared
  vectors in `scripts/test/vectors.json`, which both the Rust and JavaScript
  tests check. If a format changes, update all three together.

## Baseline checks (run before every push)

```bash
stellar contract build   # first: the mover's tests deploy the built safe
cargo test
npm test                 # offline JavaScript client tests
npm run verify           # rechecks the README's claims, no keys
npm run demo             # testnet only; when the contracts or client logic change
```

Never say a feature works without a passing test or a real testnet run. Quote
the result, and link the transaction when it is on-chain.

## Every build follows these nine points

Mia's rule for every build, mapped here to Rust, Soroban and Stellar testnet.
If a point doesn't fit a build, say why in the README and skip it; never fake it.

| # | Point | In OmniSafe |
| --- | --- | --- |
| 1 | Check for an audited standard library before writing your own, and say why if you don't use it | OpenZeppelin `stellar-contracts`; kept our safe (README "Why our own safe") |
| 2 | Invariant and fuzz tests, cross-checked against a reference implementation | `contracts/mover/src/invariant.rs` (proptest), `contracts/safe/src/fuzz.rs` (checked against `fips204`) |
| 3 | A security scanner in CI on every push; fix or review every finding; badge in the README | Scout, `scripts/scout-check.mjs`, `docs/scout/reviewed.json` |
| 4 | Formal verification where the tools can model the code; otherwise say why not | Skipped: Certora and Komet don't model `ml_dsa_87_verify` (README "Formal verification") |
| 5 | Replay against a real account's chain state | `tools/rpc-snapshot`, `contracts/mover/src/replay.rs` |
| 6 | Verified build and attestation; deploy only from the attested release; verify command and its output in the README | `release.yml`, `scripts/deploy-release.mjs`, SEP-55 `source_repo` meta |
| 7 | Every demo run writes a public record | `scripts/lib/record.mjs`, `npm run demo:publish` → `Mhiah/omnisafe-records` |
| 8 | Build a missing tool in its own folder and say so in the README | `tools/rpc-snapshot` |
| 9 | If an upstream tool or the network breaks: stop and tell Mia, reproduce it on testnet with transaction links, and open nothing upstream without her yes | `docs/upstream/` |

And the README that goes with them: it opens with the main result, has a "For
judges, start here" table (what, how long, link, no account needed), CI,
tests, Scout and coverage badges, and one keyless command that rechecks its
claims (`npm run verify`). Keep `npm run verify`, `docs/coverage.json` and the
README's quoted outputs current when the code or deployment changes.

## Keys and secrets

- Never print, log, commit or send to a backend an ML-DSA seed, secret key,
  backup code or Stellar secret key (`S...`). The demo uses throwaway keys and
  prints only public-key fingerprints. Keep it that way.
- Browser key generation must use `crypto.getRandomValues`. Key material stays
  in memory and in the backup the user saves. It never goes to analytics, error
  reports or `localStorage`.
- Testnet only. Nothing in this repo is audited.

## Visual tools (`.claude/skills`, see `.claude/skills/SOURCES.md`)

- **`/visualize-repo`:** durable visual docs of the contracts and client, kept in
  `.agent-native/visual-docs/`. Runs on your own machine.
- **`/visual-plan`:** plans for the web app and larger changes. It runs in
  local-files mode (set in `.claude/settings.json`), so plans stay in the repo.
- **`/visual-recap`:** a visual summary of a branch or diff before review.
- **Pinned version.** All three call `@agent-native/core@0.242.0`. Don't change
  that to `@latest`; review a new version before moving the pin.
- **`visual-edit` is not installed yet.** When the web app exists it may be
  added, but only ever pointed at screens showing demo data, never at a screen
  showing a key, seed or backup.
- **Out of scope.** Don't move OmniSafe into the Agent-Native app framework or
  copy its monorepo rules, hooks or plugins.

## Commits and UI

- Commit as Mhiah, with no Claude attribution (the `commit-as-mhiah` skill).
- Push each non-visual change once the baseline checks pass. For anything
  visual, show a preview of each screen (old and new) and push only when Mia
  says "push".
- For the web app, follow Jackson's UI Skills Collection (the PDF Mia
  shared), not Fine-log. Use its written guidance only: its scripts and data
  files aren't included, and its scripts aren't run without review. The rules
  that apply here are listed in `plans/web-app/plan.mdx` under "Design rules".
