---
name: ship
description: Open a PR from the current branch into dev-paul, wait for CI and the Claude review, fix what they find, and merge when green. Use for "/ship", "ship it", "it's ready", "open the PR", "merge this".
---

# Ship

Every PR goes into `dev-paul`, never `main`. Paul promotes dev-paul to prod.

## 1. Ready?

- `git status` is clean and every commit belongs to this change.
- `git fetch origin && git rebase origin/dev-paul`, unless the branch merges `origin/main` back in (a hotfix carry-back): never rebase that, and merge it with `--merge` below.
- `pnpm check:changed --fix` passes. It rewrites out-of-date generated files; commit what it changed. It never lowers a size baseline: edit those by hand.
- Screen change? Ask "what did this remove?" and list it in the PR body. A removal nobody asked for goes back.
- User-facing change? It's behind a feature flag (see `/new-feature`). A new What's New entry waits until the flag opens to everyone. Notes go in a new `changelog.d/<name>.json` file, never in `public/changelog.json` itself.

## 2. Open the PR

```bash
git push --force-with-lease -u origin HEAD
gh pr create --base dev-paul --title "<plain summary>" --body "<body>"
```

The body says: what changed and why, how it was checked (tests, `/show-me` screenshot), and for a flagged feature the flag id, its starting access level, and the admin path to open it (Admin Settings > Access > Previews, or Widgets, > Public). End with the Claude Code attribution line.

## 3. Wait for checks and review

- `gh pr checks <number> --watch` in the background. The required check is `summary`.
- No checks a few minutes after a push, or a `merge-conflict` label: the branch conflicts with `dev-paul`, and GitHub runs no checks until it doesn't. Check with `gh pr view <number> --json mergeable` (`CONFLICTING`). Run `git fetch origin dev-paul && git merge origin/dev-paul`, resolve keeping both sides, run the related tests and push. Do it yourself; don't wait to be asked.
- Don't update the branch because `dev-paul` moved. Updating restarts CI; the push run on `dev-paul` after the merge rechecks the merged tree. Update only on a conflict (above).
- When the Claude PR Review finishes, read it: `gh pr view <number> --comments` and `gh api repos/OPS-PIvers/SpartBoard/pulls/<number>/comments`.
- Every finding gets either a fix (new commit, push) or a one-line reply saying why it doesn't apply. Don't ignore any.
- A check fails: read the log (`gh run view <run id> --log-failed`), fix the cause, push. Never skip or disable a check or a test.

## 4. Merge

When `summary` is green and every review finding is answered, merge as it is, even if `dev-paul` has moved since:

```bash
gh pr merge <number> --squash --delete-branch
```

A branch that merges `origin/main` back in uses `--merge` instead, so main stays an ancestor of dev-paul. After it merges, run `git fetch origin && git merge-base --is-ancestor origin/main origin/dev-paul`; a non-zero exit means a merge queue squashed it, so merge `origin/main` into a new branch from dev-paul and land that with `--merge`.

If it's still red after two real attempts, stop. Summarize what fails and what you tried, and suggest sending it to Paul.

## 5. After

The merge deploys dev-paul to https://spartboard-dev.web.app. If the PR changed `functions/`, or you're about to ask someone to test, run `pnpm dev:functions` once the deploy finishes. If this change is listed, run `pnpm dev:functions deploy` and wait for that run to pass before you ask. If nobody is testing it yet, leave it for the nightly deploy. Tell the user it's in, and that it reaches teachers with Paul's next release.
