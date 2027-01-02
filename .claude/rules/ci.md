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
- It also lints with oxlint, plus the full type-aware ESLint on the files it changes (`scripts/lintApp.mjs --files`, also in `pnpm check:changed` in cloud sessions). The push after the merge runs the full lint on every file.
- `pr-validation.yml` runs on every PR; its `summary` job is the required check and fails when any job fails. Docs-only PRs pass in seconds. `preflight` waits for an in-progress `firebase-dev-deploy.yml` run on the PR's head SHA and, if it passed, skips everything except E2E. Release PRs (`dev-paul` into `main`) skip the widget grader.
- A push to `main` skips the checks when its tree equals an already-validated PR head, deploys only changed backend targets, then smoke-tests prod (`scripts/smoke-test.mjs`) and rolls hosting back to the previous release, opening an issue, if it fails.
- **Function deploys on `dev-paul`.** A push deploys at once the functions it changes directly, any reached by a changed file that at most 20 functions use, new ones, and any its changed screens call by name. The rest wait for `dev-functions-nightly.yml`, which finishes before the 4:44 AM Central sweep. `.github/scripts/waiting-functions.mjs` lists what deploys everything at once: the `deploy-now` label, `pnpm dev:functions deploy`, a push between 2 and 7 AM Central, a day's wait, or any failed lookup. A successful run whose `functions-waiting` job ran left some waiting; renaming that job breaks the bookkeeping. Repo variable `HOLD_FUNCTIONS=0` turns waiting off.
- A PR into `main` fails **Functions ran on dev** while a function change in it hasn't fully deployed to dev. Run `pnpm dev:functions deploy`, wait for the run to pass, then re-run the job.
