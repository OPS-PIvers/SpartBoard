# Agent ergonomics routine

A weekly Claude Code routine that makes the repo cheaper and more predictable for agents: fewer flaky checks, less to read, and repeated lessons turned into tests. It started from the Dec 6 2026 audit (https://claude.ai/artifact/2jj68YXXcXzycNubgaicJ5) and its first PR, #7391 (four flaky checks, the root `.ignore`, `pnpm check:changed`).

A scheduled task runs it Saturdays at 7:23 AM America/Chicago, one new project thread per run, on Sonnet 5.6 high (the run switches itself). It ships at most 2 small PRs into `dev-paul` a week, files bigger work as `AB-` items, and posts one summary line.

## Each run

1. **Preflight.** Fetch `origin/dev-paul`. Read `docs/routines/agent-ergonomics-metrics.json` (last week's numbers) and open PRs whose title starts `ergonomics:`. Finish or close an open one before starting new work; it counts toward this week's 2.
2. **Flakes.** List the last 7 days of PR Validation and Deploy Dev Branches runs (`gh api .../actions/workflows/<id>/runs?per_page=100&page=N`). A flake is a job that failed on attempt 1 and passed on a rerun of the same commit, or a job that failed on a PR whose next push changed nothing near it. Read the failing step's log and group by job and test. The most frequent flake gets the first PR: fix its cause (stub the backend, wait instead of asserting at once, re-measure a timing budget once). Never skip, quarantine, retry-wrap a whole suite or loosen a budget to get green.
3. **Sizes.** Measure and record in the metrics file:
   - bytes of `CLAUDE.md`, `components/CLAUDE.md`, `components/widgets/CLAUDE.md`, every `.claude/rules/*.md` and `.claude/skills/*/SKILL.md`;
   - open item counts of the agent backlog and Paul's to-do (`pnpm backlog stats`; one file per item under `backlog/`);
   - line counts of the 20 largest hand-written `.ts`/`.tsx` files (skip `*.generated.ts` and `functions/src/shared/tour/tourAnchorKeys.generated.ts`);
   - any tracked file over 200 KB that is not in `.ignore`.
   A file that grew more than 10% in a week, or a new 200 KB+ generated or log file, is this week's second candidate.
4. **Lessons into guards.** Read new or changed `/channel_private/` memory documents from the past week and the review comments on merged PRs (Claude review and agent reviews). Pick one rule that came up at least twice and that no test enforces yet (copy words, no gradients, no native `<select>`, extension version bump, and so on). Add it as a `tests/*.static.test.ts` guard or a `copyGuard` entry. Prefer one shared word list over a second copy of it.
5. **Pick the PRs.** At most 2 a run, chosen in this order: a flake fix, a guard, a size fix from step 3. Each PR is small, touches no visible UI, and titles itself `ergonomics: <plain summary>`. Anything that needs more than one PR (splitting `types.ts`, the per-item backlog layout, trimming CLAUDE.md by more than a few paragraphs) becomes an `AB-` item instead, with the next free ID.
6. **Review and merge.** Run `pnpm check:changed` before pushing. The automatic Claude review is enough. Start a fresh agent on the diff only if no review comment was posted on a PR that isn't docs-only. Merge on a green `summary` check under Paul's standing merge grant, since nothing here is visible UI.
7. **Report.** Commit the updated metrics file in one of the PRs (or a docs-only PR if there were none) and post one line in the thread, for example: "Flakes 9 → 3 (bench fixed). CLAUDE.md 25.9 KB → 25.1 KB. Backlog 257 KB. Biggest file types.ts 14,200 lines. New guard: no gradients. PRs #1, #2." Post a decision card only for a real choice; never leave the thread waiting on Paul.

## Never

Change UI or on-screen text, touch prod data or prod config, push to `main`, disable or skip a test, raise a budget or timeout just to pass, delete branches, or take work another open PR covers.
