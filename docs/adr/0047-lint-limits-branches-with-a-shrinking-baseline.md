# Lint limits branches, with a baseline that only shrinks

Status: accepted (2026-12-31).

Most new code here is written by agents, and agents add a branch more readily than they remove one. A written rule does not stop that. A lint error does.

- In app code, a function may have at most 20 branches (`complexity`) and four nested blocks (`max-depth`).
- On that day, 850 functions were over the first limit and 94 over the second. `eslint-suppressions.json` lists how many each file is allowed. A file that goes over its own number fails.
- A `switch` on a union must handle every member or have a `default` (`switch-exhaustiveness-check`), so a new member of a union shows up as a list of places to update.
- `else` after a `return`, an `if` alone inside an `else`, and `{ ...(x ?? {}) }` are errors that `--fix` corrects.

## Consequences

- When the limit fails on your change, split the function or replace the branches with a lookup table. Don't raise the number in `eslint-suppressions.json`.
- After simplifying a file, run `pnpm exec eslint -c eslint.fast.config.js --prune-suppressions <file>` to lower its number.
- After moving or renaming a listed file, rename its key in `eslint-suppressions.json`.
- `no-unnecessary-condition` stays off. It reports about 3,200 checks that the types call impossible, but old Firestore records do not always match the types, so removing those checks can break a teacher's older work.
- Tests, `components/dev/`, `functions/` and `extension/` have no limit yet.
