# Backlog drain routine

A Claude Code routine that works through the Ready items of the agent backlog (`backlog/agent/1x-ready-*/`, one file per item; see `AGENT_BACKLOG.md`) every night, so items get done without Paul reading the file. Each night it ships up to 8 PRs into `dev-paul`. A PR carries one item, or a batch of up to 5 S items from one area, and deletes every item it finishes. It reports to Paul only when it needs him, plus one line a week.

A scheduled trigger runs this nightly at 8:40 PM America/Chicago, in the "Audit whether agent backlog work gets done" project thread. Never resolve that thread: a routine can't fire into a resolved thread. It can also be run by hand with "run the backlog drain".

## Each night

1. **Preflight.** Fetch `origin/dev-paul`. If a release PR (`dev-paul` into `main`) is open, stop: `dev-paul` takes only `release fix:` PRs then. Also stop if `dev-paul`'s latest `summary` check is red; post one line naming the failing job instead.
2. **Finish stalled drafts first.** Any `AB-<n>:` draft an earlier night left open counts toward tonight's 8 PRs: merge `dev-paul` into it and finish it, or close it with a comment and leave the item in Ready.
3. **Pick the rest** from Ready, in this order, skipping any item another thread's open PR covers or that is marked _Taken_ by another session:
   1. Security items, then items that say "before `<flag>` opens".
   2. Items marked _re-verify_ (cheap, and they shrink the list).
   3. Everything else, oldest ID first.
   Take S items, and an M item only if it fits in one PR. Skip L items and plan entries (they belong to a plan thread). Skip an item whose `Needs:` line names an AB item that still has a file anywhere under `backlog/agent/` on `dev-paul` (Blocked and Known limits included), or names a PT item that still has a file under `backlog/paul/`. A chain is every item linked by `Needs:` to the same root item; take at most one item per chain per night, and never batch two items of one chain.
   Then **batch**: group the picked S items by area (the Ready folder they sit in), up to 5 per batch. Security items and anything touching `firestore.rules` or `storage.rules` stay one per PR. Keep picking until there are 8 PRs.
4. **Work each PR** with one worker agent per single item or batch, at most 3 at a time, each on its own branch `claude/backlog-ab-<n>-<yyyymmdd>` (a batch uses its lowest id) from `origin/dev-paul`. Workers use Sonnet 5.6 high; security items and anything touching `firestore.rules` or `storage.rules` use Opus 5.6. At most one rules PR per night, so they don't conflict on the size budget. Each worker:
   - Re-reads the item on latest `dev-paul` and greps the code first. If it's already done, the PR only deletes the item and says which commit did it.
   - Follows CLAUDE.md: tests with `vitest related`, `pnpm check:changed --fix` before the push to rewrite out-of-date generated files, the flag rule for anything teachers would see, tour anchors for new controls, no comments in `.ts`/`.tsx`, `.claude/rules/firestore-rules.md` and rules tests for reads and writes on rules changes.
   - Deletes the item's file in the same PR. Leftovers it finds that are S get fixed in the same PR. Only M+ leftovers, or ones that need Paul, become a new item file with `pnpm backlog next AB`; a minor with no user impact (never security) goes straight to `31-known-limits/` instead.
   - Titles the PR `AB-<n>: <plain summary>` (a batch: `AB-<n>, AB-<m>, …: <area> fixes`, with one section per item in the description) and opens it as a draft into `dev-paul`, with the attribution lines the session gives.
5. **Review and merge.** Rely on the automatic Claude review, and start a second reviewer (a fresh one that gets the diff, not the worker's conclusion) only where CLAUDE.md asks for one: security, sign-in or rules changes, changes to how saved data is stored or moved, or a non-docs PR with no review comment posted. Fix what's real, then mark the PR ready. Merge the latest `dev-paul` into the branch only when it conflicts, keep every deletion, and let CI run again. Merge once CI is green and the first Claude review is handled; after that, merge if only nits are left. The Claude review skips `**/*.md` and `docs/**`, so a PR that changes only those merges on a green `summary` check. Never merge a security PR with failing CI. If a PR can't get green in the run, leave it as a draft, comment why, and move on.
6. **When an item needs Paul:**
   - New wording: build it, take a screenshot in the real app, post it in the thread with a decision card (two or three wording options), and keep the PR open until he picks.
   - A real decision, a prod data step or a prod check: add a `PT-` item file under `backlog/paul/`, `git mv` the AB item to `backlog/agent/20-blocked/` naming it, and post one decision card in the thread.
   - An item that isn't worth doing (a minor with no user impact, never security): replace it with a one-bullet file in `backlog/agent/31-known-limits/` giving a one-line reason, in the same PR, and list it in the weekly line.
7. **Close out.** Post in the thread only if something needs Paul or a PR is stuck.

## Weekly line (Sunday run)

After the Sunday run, post one line in the thread from the git history of `backlog/agent/` over the past 7 days (`pnpm backlog stats` gives today's counts): open count then and now, items closed, items added, items moved to Known limits, and what is waiting on Paul. Example: "Backlog 197 → 168: 36 closed, 7 added, 2 to Known limits. Waiting on you: PT-146, PT-213."

## Never

Push to `main`, open a flag on prod, run anything against prod data, delete branches, skip or disable a test to get green, or take an item that another thread's open PR already covers.
