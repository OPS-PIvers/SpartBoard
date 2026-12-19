# Agent backlog

Work an agent can pick up without asking. Paul points at an ID ("do AB-12"); the brief is the whole hand-off. Anything that needs Paul to click, test, decide or approve is in [PAUL_TODO.md](PAUL_TODO.md), not here.

**Each item is its own file** under [`backlog/agent/`](backlog/agent/), one folder per section, such as `backlog/agent/10-ready-security-and-correctness/AB-480-subs-say-not-open-to-your-account-when-the-rules.md`. Two PRs that change different items never conflict. `pnpm backlog print agent` shows the whole list on one page and `pnpm backlog stats` counts it. Never add an item to this file: `pnpm backlog check`, which runs on every PR, fails on one.

## How to use the backlog

- **Pick from Ready**, the `1x-ready-*` folders. Each item says what and why, where to look, and what counts as done. When an item links a plan, the plan is the source of truth and its decisions (D-numbers) win over this brief.
- **Re-verify first.** Items marked _re-verify_ came from older audits; check the code, and if it's already fixed, delete the item in your PR and say so.
- **Finishing.** Delete the item's file in the PR that finishes it; git keeps history. For a plan entry (`18-ready-plans-with-a-next-slice/`), update its **Next** line instead, and delete the file when the plan moves to `docs/plans/shipped/`.
- **Release review findings.** Fix small (S) findings inside the release as `release fix:` PRs. File an item here only for work that is M or larger, needs a flag or rules design, or can't ship in that release.
- **Agent-only means agent-only.** An item in Ready needs nothing from Paul. When an item needs new wording, the agent builds it and asks Paul with a screenshot and a decision card in its thread; when it needs a real decision, it gets a `PT-` item and its own file moves to `20-blocked/` with `git mv`.
- **New work.** `pnpm backlog next AB` gives the next free ID (IDs are never reused). Add `backlog/agent/<section>/AB-<n>-<a-few-words>.md` holding one bullet, `- **AB-<n> Title** (effort). Brief.`, in the right section. If it needs Paul first, add the `PT-` item too and put the agent half in `20-blocked/`, naming that `PT-` ID. If CI reports a duplicate ID because two PRs took the same number, give the newer item a new one.
- **Known limits** (`31-known-limits/`): one file per accepted limit, holding one bullet with its one-line reason.
- **Flags.** Never open a flag on prod. Retiring or graduating a gate happens after Paul opens it, from the prompt on his PAUL_TODO row.
- Effort: S (under a day), M (a few PRs), L (a plan's worth). Risk shown only when it isn't low.

Last audited 2026-11-15 (drift and blocker check; see the backlog drain routine). The nightly [backlog drain routine](docs/routines/backlog-drain.md) works through Ready, so Paul never needs to read the backlog.
