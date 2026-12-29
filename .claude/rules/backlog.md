---
paths:
  - 'backlog/**'
  - 'AGENT_BACKLOG.md'
  - 'PAUL_TODO.md'
---

# The two backlogs

- `AGENT_BACKLOG.md` holds work an agent can do without asking, as self-contained `AB-n` briefs; `PAUL_TODO.md` holds work that needs Paul, as `PT-n` items marked "You" (only he can) or "🤖 With an agent" (he approves or steers; the item carries a paste-ready prompt).
- **Each item is its own file**, `backlog/agent/<section>/AB-n-<words>.md` or `backlog/paul/<section>/PT-n-<words>.md`; the two root files hold only the instructions, and `pnpm backlog check` (run on every PR) fails on an item written into them. `pnpm backlog print` shows the whole list.
- The nightly backlog drain routine (`docs/routines/backlog-drain.md`) works through Ready, so Ready holds only work that needs nothing from Paul. Release reviews fix S findings as `release fix:` PRs instead of filing them, and PR sweeps and drain workers fix S findings in the PR they're in; file only M+ work or work that needs Paul, and send a no-impact minor (never security) straight to Known limits.
- Delete an item's file in the PR that finishes it. A new item takes `pnpm backlog next AB` (or `PT`); IDs are never reused. Anything needing Paul's click, test, decision or OK becomes a `PT-` item, with its agent half in `backlog/agent/20-blocked/` naming the `PT-` ID. A flag waiting on his prod test is one table row in `backlog/paul/23-flags-to-test-and-open/` with its retire prompt.
