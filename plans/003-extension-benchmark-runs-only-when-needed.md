# Plan 003: The extension benchmark runs only when its inputs change

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving on. If
> anything in "STOP conditions" occurs, stop and report; do not improvise. When
> done, update this plan's row in `plans/README.md`, unless a reviewer told you
> they maintain it.
>
> **Drift check (run first)**: `git diff --stat 06edf1874..HEAD -- .github/scripts/needs-job.mjs .github/workflows/pr-validation.yml tests/ci.needsJob.test.ts`
> If a file changed, compare the excerpts below with the live code; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: dx
- **Planned at**: commit `06edf1874`, 2026-12-24
- **Suggested executor**: Sonnet at high

## Why this matters

Every PR with code in it installs Chromium and plays benchmark web tours through
the Chrome extension. In run 51680744927 those two steps took 408 of the job's
449 seconds, and this is often the longest job in PR Validation. In a prototype
of the gate below, 10 of the last 45 code commits needed the benchmark. The rest
can skip it.

## Current state

`.github/workflows/pr-validation.yml`, job `extension` (`:607`), is gated only by
`if: needs.changes.outputs.docs_only != 'true'`. Its steps, in order:

1. Checkout, setup
2. "Build and zip the extension"
3. "Extension changes need a version bump"
4. "Upload extension zips"
5. "Install Chromium for the web tour benchmark"
6. "Web tour playback budgets"
7. "Upload web tour benchmark results" (`if: always()`)

Steps 1-4 must keep running on every code PR: decision D7 in
`docs/plans/CHROME_EXTENSION.md` requires the build and zip. Only 5-7 change.

The gating pattern already exists for the rules tests, in the `changes` job (`:87`):

```yaml
# Rules tests run only when the rules, their tests or app code those tests import changed.
- id: rules
  run: |
    rules=$(node .github/scripts/needs-job.mjs rules < changed-files.txt) || rules=true
    [[ "${{ steps.classify.outputs.complete }}" == true ]] || rules=true
    [[ "$rules" == false ]] || rules=true
    echo "Rules tests needed: $rules"
    echo "rules=$rules" >> "$GITHUB_OUTPUT"
```

with `rules: ${{ steps.rules.outputs.rules }}` under the job's `outputs:` (`:40`).

`.github/scripts/needs-job.mjs`:

- `resolveSpec(repoRoot, from, spec)` resolves `@/` and relative imports and
  throws `Ambiguous` when it can't; the CLI then answers `true`.
- `rulesImports(repoRoot)` walks imports from `tests/rules` and returns a Set of
  repo paths.
- `needsJob(job, changed, repoRoot)` handles only `'rules'` and throws for others.
  `SHARED` (package.json, lockfile, tsconfig, workflows, this script) already
  forces `true`.

Two traps:

- Three extension files import CSS as `./overlay.css?inline`. `resolveSpec` can't
  resolve the `?inline`, so without a fix the gate would always answer `true`.
- `extension/node_modules` and `extension/dist` exist on disk and must not be walked.

## Commands you will need

| Purpose                  | Command                                                         | Expected          |
| ------------------------ | --------------------------------------------------------------- | ----------------- |
| Install (fresh checkout) | `pnpm run install:all`                                          | exit 0            |
| Gate tests               | `pnpm exec vitest run tests/ci.needsJob.test.ts`                | all pass          |
| Ask the gate             | `echo "<path>" \| node .github/scripts/needs-job.mjs extension` | `true` or `false` |
| All checks for the diff  | `pnpm check:changed`                                            | exit 0            |

## Scope

**In scope**:

- `.github/scripts/needs-job.mjs`
- `.github/workflows/pr-validation.yml`
- `tests/ci.needsJob.test.ts`

**Out of scope**:

- The benchmark itself (`extension/scripts/bench/`) and its budgets.
- The `rules` and `quiz_e2e` gates' behaviour.
- The `summary` job: the `extension` job still runs and reports, so nothing there changes.

## Git workflow

- Branch `claude/gate-extension-benchmark` from `origin/dev-paul`. PRs target `dev-paul`.
- Commit subject: a short plain sentence, e.g. "Run the extension benchmark only when its inputs change".
- Do NOT push or open a PR unless the operator told you to.

## Steps

### Step 1: Share the import walk

In `needs-job.mjs`:

1. In `resolveSpec`, strip a query first: `spec = spec.replace(/\?.*$/, '')`.
2. Extract the loop in `rulesImports` into
   `importsFrom(repoRoot, startFiles, ignore = () => false)`, which returns the
   same kind of Set. Paths for which `ignore(repoRelativePath)` is true are
   neither added nor followed.
3. Make `rulesImports` call it with its current start files.

**Verify**: gate tests → all pass, unchanged.

### Step 2: Add the `extension` job

1. Export `extensionImports(repoRoot)`: start from every `.ts`, `.tsx`, `.mjs` and
   `.js` file under `extension/src` and `extension/scripts` that isn't a
   `.test.` file. Ignore `types.ts` and anything under `locales/`: they hold types
   and wording, which don't affect playback speed, and they change in many
   unrelated PRs.
2. In `needsJob`, for `job === 'extension'`, return true when a changed code path
   starts with `extension/` or `components/tours/`, or is in `extensionImports`.
   The broad `components/tours/` rule is deliberate, because the tour CSS build
   scans those files without importing them all.
3. Update both JSDoc types from `'rules'` to `'rules' | 'extension'`.

**Verify**, one command each:

- `echo "extension/src/overlay/mount.tsx" | node .github/scripts/needs-job.mjs extension` → `true`
- `echo "utils/selectMenu.ts" | node .github/scripts/needs-job.mjs extension` → `true`
- `echo "components/widgets/Clock/Widget.tsx" | node .github/scripts/needs-job.mjs extension` → `false`
- `printf 'types.ts\nlocales/en.json\n' | node .github/scripts/needs-job.mjs extension` → `false`

None may print a `::warning::` line.

### Step 3: Wire it into the workflow

In the `changes` job, add output
`extension_bench: ${{ steps.extension_bench.outputs.extension_bench }}` and a step
with `id: extension_bench`, copied from the `rules` step with the names changed
and `needs-job.mjs extension`. Keep all three fail-safe lines.

In the `extension` job, add
`if: needs.changes.outputs.extension_bench == 'true'` to the Chromium install and
budget steps, and change the results upload to
`if: always() && needs.changes.outputs.extension_bench == 'true'`.
Leave the job-level `if` alone.

**Verify**: `grep -c "extension_bench == 'true'" .github/workflows/pr-validation.yml` → `3`

### Step 4: Tests

**Verify**: gate tests → all pass, then `pnpm check:changed` → exit 0.

## Test plan

In `tests/ci.needsJob.test.ts`, add a `needs-job.mjs extension` block modelled on
the `rules` one:

1. True for `extension/manifest.json`, `extension/src/overlay/overlay.css`,
   `components/tours/TourBar.tsx`, `pnpm-lock.yaml` and the workflow file.
2. `extensionImports` includes `utils/selectMenu.ts` and has no path containing
   `node_modules`; that file triggers the job.
3. False for the Clock widget, `functions/src/aiRouter.ts`, `types.ts`,
   `locales/en.json` and `extension/README.md`.
4. The workflow contains `node .github/scripts/needs-job.mjs extension`, and
   "Build and zip the extension" has no `if:` of its own.

## Done criteria

- [ ] Gate tests exit 0 with the 4 new cases
- [ ] The four commands in Step 2 print the stated values
- [ ] `pnpm check:changed` exits 0
- [ ] `git status` shows only in-scope files (and `plans/README.md`)

## STOP conditions

- The gate prints a `::warning::` for a normal path: an import can't be resolved
  and the gate would always answer `true`.
- The existing `rules` tests change result.
- Another job or workflow uses the `web-tour-bench` artifact.

## Maintenance notes

- This PR edits the workflow, so its own run still plays the benchmark. The saving
  first shows on the next unrelated PR.
- If the extension starts loading app files without importing them (a new Tailwind
  content path, for example), add that path to the `extension` rule.
- A slowdown caused by a dependency still triggers, because `package.json` and the
  lockfile are shared inputs.
