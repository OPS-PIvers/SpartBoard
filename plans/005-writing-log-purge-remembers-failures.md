# Plan 005: The yearly writing-log purge remembers failures between nights

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving on. If
> anything in "STOP conditions" occurs, stop and report; do not improvise. When
> done, update this plan's row in `plans/README.md`, unless a reviewer told you
> they maintain it.
>
> **Drift check (run first)**: `git diff --stat 06edf1874..HEAD -- functions/src/writingLogPurge.ts functions/src/writingLogPurge.test.ts`
> If a file changed, compare the excerpts below with the live code; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2 (must be live before 1 August 2027)
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `06edf1874`, 2026-12-24
- **Suggested executor**: Sonnet at high

## Why this matters

Writing assignments keep an edit log of everything a student typed, including
deleted text. `docs/adr/0010-edit-logs-are-deleted-each-school-year.md` says it's
deleted each 1 August. The purge runs nightly on 1-7 August so it can retry. But
if one student's log fails and that night's run also hits its time limit, the next
night resumes past the failure, finishes cleanly and marks the year done. That
student's log then stays at least another year.

## Current state

`functions/src/writingLogPurge.ts`, `runWritingLogPurge(db, now, deadline)`. State
is kept in `writing_log_purge_runs/{year}`:

```ts
const run = await runRef.get();
if (run.get('done') === true) return { purged: 0, checked: 0, done: true };
let after: string | null =
  typeof run.get('after') === 'string' ? (run.get('after') as string) : null;
let purged = 0;
let checked = 0;
let failed = 0;
```

When the deadline passes, only the position is saved, so `failed` is forgotten:

```ts
if (Date.now() > deadline) {
  await runRef.set({ after, done: false, updatedAt: now });
  return { purged, checked, done: false };
}
```

At the end, only this run's own failures count:

```ts
await runRef.set({ after: null, done: failed === 0, updatedAt: now });
return { purged, checked, done: failed === 0 };
```

Starting over is safe and cheap: purged responses carry `logPurgedAt` and are
skipped, which is how a failure in a run that finishes is already retried.

Convention: **no comments in `.ts`** (`local/no-comments` fails lint).

## Commands you will need

Run from the repo root.

| Purpose                  | Command                                                         | Expected |
| ------------------------ | --------------------------------------------------------------- | -------- |
| Install (fresh checkout) | `pnpm run install:all`                                          | exit 0   |
| Tests                    | `pnpm -C functions exec vitest run src/writingLogPurge.test.ts` | all pass |
| All checks for the diff  | `pnpm check:changed`                                            | exit 0   |

## Scope

**In scope**:

- `functions/src/writingLogPurge.ts` (`runWritingLogPurge` only)
- `functions/src/writingLogPurge.test.ts`

**Out of scope**:

- The schedule, the cutoff date, and what a purge keeps or deletes.
- `purgeResponse`, `planLogPurge` and `deleteStrayChunks`.
- Running the purge against any real project.

## Git workflow

- Branch `claude/writing-purge-failures` from `origin/dev-paul`. PRs target `dev-paul`.
- Commit subject: a short plain sentence, e.g. "Writing log purge retries failures after a timed-out night".
- Do NOT push, open a PR or deploy unless the operator told you to.

## Steps

### Step 1: Add the failing test

No test covers `runWritingLogPurge` yet. Add a `describe('runWritingLogPurge')`
with a small in-memory fake `db` that supports only what the function calls:

- `collection('writing_log_purge_runs').doc(year)` with `get()` (returning an
  object with `get(field)`) and `set(data)`, which **replaces** the stored data
- the sessions query: `orderBy().select().limit()`, optional `startAfter(id)`, and
  `get()` returning `{ docs, size, empty }` in id order
- each session's `ref.collection(responses).select().get()`
- each response `ref`, with the log subcollection and `firestore.batch` that
  `deleteStrayChunks` uses (reuse the shape of the existing `fakeRef`)
- `runTransaction(fn)`, which can be told to reject for one response id. Otherwise
  it can mark the response purged and return `true` without calling `fn`; the
  transaction's own logic isn't under test

Import the collection-name constants from `./writingResponses`. Control the time
limit with `vi.spyOn(Date, 'now')` and restore it in `afterEach`.

The test uses two sessions with one response each:

1. Night 1: the response in session 1 fails, and the deadline passes before
   session 2. Expect `done: false`.
2. Night 2: nothing fails. Expect `done: false`, because the earlier failure
   hasn't been retried.
3. Night 3: expect `done: true` and the session 1 response purged.

**Verify**: tests → only the new test fails, on night 2 (`done` is `true`).

### Step 2: Carry the failure forward

- After reading `run`, add `const failedEarlier = run.get('failed') === true;`
- Deadline write:
  `{ after, done: false, failed: failedEarlier || failed > 0, updatedAt: now }`
- End of the scan: `const done = failed === 0 && !failedEarlier;`, then
  `runRef.set({ after: null, done, failed: false, updatedAt: now })`, and return
  `{ purged, checked, done }`

Resetting `failed` to `false` at the end is right: `after: null` makes the next
night rescan everything, so it will meet any remaining failure itself.

**Verify**: tests → all pass.

### Step 3: Cover the neighbouring cases

**Verify**: tests → all pass, then `pnpm check:changed` → exit 0.

## Test plan

1. The three-night case above.
2. No failures, one run: `done: true`.
3. A failure in a run that finishes: `done: false`; the next night purges it and
   returns `done: true`.
4. A deadline with no failures: the next night resumes after the saved session and
   returns `done: true`.
5. When the stored run is `done: true`, no session is read.

## Done criteria

- [ ] Tests exit 0 with the 5 cases above
- [ ] `pnpm check:changed` exits 0
- [ ] `git status` shows only in-scope files (and `plans/README.md`)

## STOP conditions

- `writing_log_purge_runs` is read by any other code
  (`grep -rn "writing_log_purge_runs" functions/src components hooks scripts`
  should match only this file and its test).
- The fake database needs more than the calls listed in Step 1.
- The test passes before Step 2: the bug isn't what this plan describes.

## Maintenance notes

- If a full scan can't finish within one night's 8 minutes, a failure costs an
  extra pass, and there are only seven nights. Check the `purgeWritingLogs` log
  lines in the first week of August; `done` should reach `true`.
- `AB-741` in the backlog plans a similar yearly deletion for student recordings
  and drawings. It should carry failures forward the same way.
