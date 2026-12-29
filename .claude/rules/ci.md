---
paths:
  - '.github/**'
  - 'scripts/weightedShardSequencer.ts'
  - 'scripts/checkTestCounts.mjs'
  - 'scripts/recordTestDurations.mjs'
  - 'scripts/smoke-test.mjs'
  - 'vitest*.config.ts'
---

# How CI runs

- `pnpm run test:counts` fails if Vitest silently collected fewer suites than baseline. CI shards with `test:shard --shard=I/N` (rules with `RULES_SHARD=I/N pnpm run test:rules`; `scripts/weightedShardSequencer.ts` balances both by the times in `scripts/test-durations.json`, refreshed with `scripts/recordTestDurations.mjs`), then `test:merge-reports` before `test:counts`.
- A PR into `dev-*` runs only the unit tests its files can reach (`.github/scripts/affected-tests.mjs`); the push after the merge runs them all before the backend deploys.
- `pr-validation.yml` runs on every PR; its `summary` job is the required check and fails when any job fails. Docs-only PRs pass in seconds. `preflight` waits for an in-progress `firebase-dev-deploy.yml` run on the PR's head SHA and, if it passed, skips everything except E2E. Release PRs (`dev-paul` into `main`) skip the widget grader.
- A push to `main` skips the checks when its tree equals an already-validated PR head, deploys only changed backend targets, then smoke-tests prod (`scripts/smoke-test.mjs`) and rolls hosting back to the previous release, opening an issue, if it fails.
