# Decisions recorded in the .github code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 7 entries.

## `.github/scripts/affected-functions.mjs`

- **affected-functions-deploy-scope**: Exports that index.ts added or repointed since the deployed copy; a removed one needs the full pass that deletes it.
- **affected-functions-deploy-scope**: `import type`, `export type` and lists of only `type` names are erased by tsc, so they never load the module.
- **affected-functions-deploy-scope**: devDependencies that never reach lib/: test runners and type-only packages. A compiler bump can change every file.
- **affected-functions-deploy-scope**: Scripts that never shape lib/ or the Cloud Build install; any other script edit (build, an install hook) can.
- **affected-functions-deploy-scope**: Usage: affected-functions.mjs <repo-root> < changed-paths; prints ALL, nothing, or the affected exports (any doubt is ALL). AFFECTED_FUNCTIONS_OLD_INDEX names a copy of the deployed index.ts, so an index.ts that only adds or repoints exports names just those. AFFECTED_FUNCTIONS_OLD_FEATURE_MISSING_DOC does the same for featureMissingDoc.ts, so a new feature id names only the code that uses it. AFFECTED_FUNCTIONS_OLD_PACKAGE and AFFECTED_FUNCTIONS_OLD_LOCKFILE do the same for functions/package.json and its lockfile, so a dependency bump names only the code that imports it.

## `.github/scripts/check-mode.mjs`

- **check-mode-queue-sha**: The queue fast-forwards dev-paul to the group commit it checked, so that run is on this exact sha.

## `.github/scripts/function-delete-check.mjs`

- **function-delete-check-exit-codes**: The wrapper retries this exit code with its backoff; a check violation (1) is never retried.
