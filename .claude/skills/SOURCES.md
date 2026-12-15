# Where these skills come from

Copied from Mia's fork of Agent-Native, then reviewed before use.

| Skill | Source in the fork |
| --- | --- |
| `visualize-repo` | `skills/visualize-repo` |
| `visual-plan` | `skills/visual-plans` (the skill's own name is `visual-plan`) |
| `visual-recap` | `skills/visual-recap` |

- Fork: https://github.com/Mhiah/agent-native, commit `fe338f0f` (2026-12-15)
- Upstream: https://github.com/BuilderIO/agent-native
- License: MIT, Copyright (c) 2026 Builder.io, Inc. See `AGENT-NATIVE-LICENSE`.

## The one change made

Every `npx @agent-native/core@latest` became `npx @agent-native/core@0.242.0`,
the version published on npm and in the fork on 2026-12-15. `@latest` would run
whatever version is newest at the time, unreviewed. Version 0.242.0 has no
install scripts (`preinstall`, `install`, `postinstall`). To update: review the
new version's changes, then change the pin in all three skills together.

## What was reviewed and left out

- **The fork's `.claude/settings.json` hooks** (`worktree-setup.sh`, which runs
  `pnpm install` and copies `.env` files, and `file-lease.mjs`). They serve the
  Agent-Native monorepo and do nothing useful here.
- **The marketplace plugins** in `.agents/plugins`. They connect hosted MCP
  servers (`plan.agent-native.com`, `design.agent-native.com`) with `autoUpdate`
  on. Connect one only when a hosted feature is wanted, by choice.
- **`visual-edit`.** Left out until the web app exists. It shows a running local
  app inside the hosted Design canvas, so it must only ever see demo data, never
  a screen showing a key, seed or backup.
- **Every other skill** (`an`, `assets`, `content`, `context-xray`,
  `design-exploration`, `remix`, `turn-into-app`). They don't fit this repo.

## How the kept skills handle data

- **visualize-repo** writes MDX docs to `.agent-native/visual-docs/` in this
  repo and serves them through a local bridge on your machine. The viewer page is
  hosted at plan.agent-native.com and reads the docs from that local bridge
  through your browser. The docs describe public code; never put secrets in them.
- **visual-plan** and **visual-recap** run in local-files mode here
  (`AGENT_NATIVE_PLANS_MODE=local-files` in `.claude/settings.json`), so plan
  content is not sent to the hosted Plan database. To publish one on purpose,
  unset that variable for the session.
