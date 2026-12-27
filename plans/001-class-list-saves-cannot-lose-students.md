# Plan 001: Class list saves can't silently lose students

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving on. If
> anything in "STOP conditions" occurs, stop and report; do not improvise. When
> done, update this plan's row in `plans/README.md`, unless a reviewer told you
> they maintain it.
>
> **Drift check (run first)**: `git diff --stat 06edf1874..HEAD -- hooks/useRosters.ts tests/hooks/useRosters.test.ts types.ts docs/adr/0033-code-decisions-hooks.md docs/adr/0038-code-decisions-tests-misc.md`
> If a file changed, compare the excerpts below with the live code. On a
> mismatch in `hooks/useRosters.ts`, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (every class save goes through this hook)
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `06edf1874`, 2026-12-24
- **Suggested executor**: Opus at medium

## Why this matters

Student names live only in one JSON file per class in the teacher's Google
Drive. Each open tab keeps that file in memory and rewrites the whole file on
save. A tab left open at school doesn't notice an edit made at home, so its next
save wipes the students, groups or accommodations added there and still reports
success. Separately, if Drive fails while a class is being created or imported,
the app reports success and leaves an empty class; the typed names are gone.

## Current state

- `hooks/useRosters.ts`: the only client code that writes roster files.
- `types.ts:135`: `ClassRosterMeta`, the Firestore roster doc (no student names).
- `tests/hooks/useRosters.test.ts`: the hook's tests, with mocked Firestore/Drive.

The cache is dropped only for two signals (`hooks/useRosters.ts:860-873`):

```ts
for (const meta of metaList) {
  const cached = studentsCacheRef.current.get(meta.id);
  const prevFileId = prevDriveFileIdRef.current.get(meta.id) ?? null;
  const prevSyncedAt = prevSyncedAtRef.current.get(meta.id);
  if (
    cached &&
    (meta.driveFileId !== prevFileId ||
      meta.classlinkSyncedAt !== prevSyncedAt)
  ) {
    studentsCacheRef.current.delete(meta.id);
  }
```

But a teacher edit rewrites the same file and keeps its id
(`uploadRosterFileToDrive`, `:641-644`), so neither signal changes.
`updateRoster` (`:968`) then builds the file from the cache and, after the Drive
write, updates the Firestore doc:

```ts
const rosterUpdates = {
  ...metaUpdates,
  driveFileId,
  studentCount: nextContent.students.length,
};
```

`appendRosterGroupsNow` (`:1108`) re-reads Drive first, but updates the
Firestore doc only when the file id changed, so other tabs never hear about it.

`buildRosters` (`:693-708`) stores a download in the cache when it finishes:

```ts
const cached = studentsCacheRef.current.get(meta.id);
if (cached) {
  content = cached;
} else if (driveService) {
  try {
    content = await loadRosterFileFromDrive(meta.driveFileId);
    studentsCacheRef.current.set(meta.id, content);
```

`addRoster` (`:908`) swallows a Drive failure (`:942-959`):

```ts
if (driveService && withPins.length > 0) {
  try {
    const driveFileId = await uploadRosterFileToDrive(ref.id, fileContent);
    const rosterRef = doc(db, 'users', user.uid, 'rosters', ref.id);
    await viewAsDirectSave(rosterRef, ['driveFileId'], () =>
      updateDoc(rosterRef, { driveFileId })
    );
    studentsCacheRef.current.set(ref.id, fileContent);
  } catch (err) {
    console.error('Failed to upload roster students to Drive:', err);
    // Roster is still usable — Drive sync will retry next time
  }
} else if (withPins.length > 0) {
  studentsCacheRef.current.set(ref.id, fileContent);
}
```

There is no retry. In the no-Drive branch the cached names aren't shown either,
because `buildRosters` reads the cache only when `meta.driveFileId` is set.

The callers already handle a rejection, so no UI or wording changes are needed:

- `components/classes/RosterEditorModal.tsx` `handleSave` catches, keeps the
  dialog open and shows "Could not save this class. Your changes are still here…"
- `components/classes/ClassLinkImportDialog.tsx:223` catches and shows its
  "Failed to import {{name}}" toast instead of closing.
- `RosterEditorModal.tsx:583` `changedElsewhere` already warns and pauses
  autosave when the roster it's editing changes underneath it. It works once the
  hook delivers the fresh roster.

Conventions:

- **No comments in `.ts`/`.tsx`** (`local/no-comments` fails lint). Names must
  carry the meaning; lasting decisions go in `docs/adr/`. Deleting an existing
  comment is fine.
- Never read or write `ref.current` during render; handlers and snapshot
  callbacks are fine.
- Never put student names in Firestore. The new field below is a random id.
- pnpm only. Don't run full `lint`, `test` or `validate`.

## Commands you will need

| Purpose                  | Command                                                                             | Expected |
| ------------------------ | ----------------------------------------------------------------------------------- | -------- |
| Install (fresh checkout) | `pnpm run install:all`                                                              | exit 0   |
| Hook tests               | `pnpm exec vitest run tests/hooks/useRosters.test.ts`                               | all pass |
| Related tests            | `pnpm exec vitest related --run hooks/useRosters.ts tests/hooks/useRosters.test.ts` | all pass |
| Types (once, at the end) | `pnpm run type-check`                                                               | exit 0   |
| All checks for the diff  | `pnpm check:changed`                                                                | exit 0   |

## Scope

**In scope**:

- `hooks/useRosters.ts`
- `types.ts` (one optional field on `ClassRosterMeta`)
- `tests/hooks/useRosters.test.ts`
- `docs/adr/0033-code-decisions-hooks.md`, `docs/adr/0038-code-decisions-tests-misc.md`

**Out of scope**:

- `firestore.rules`: the roster rule already lets the owner write any field, and
  the file is near its size cap.
- `functions/src/classlinkRosterSync.ts`: it already signals with
  `classlinkSyncedAt`.
- `RosterEditorModal.tsx` and `ClassLinkImportDialog.tsx`: they already cope.
- The `updateRoster` branch for when Drive is unavailable. Leave as is.
- Merging two edits made at the same moment in two tabs.

## Git workflow

- Branch `claude/roster-save-safety` from `origin/dev-paul`. PRs target
  `dev-paul`, never `main`.
- Commit subjects are short plain sentences, e.g. "Version the refresh token key".
- Do NOT push or open a PR unless the operator told you to.

## Steps

### Step 1: Add the revision field

In `types.ts`, add `contentRev?: string;` to `ClassRosterMeta` after
`classlinkSyncedAt`. In `validateRosterMeta` (`hooks/useRosters.ts:499`), copy it
the same way as the other strings:

```ts
if (typeof d.contentRev === 'string') {
  meta.contentRev = d.contentRev;
}
```

**Verify**: hook tests → all pass.

### Step 2: Route every cache write through two helpers

An older download must not land on top of newer content. Beside
`studentsCacheRef`, add `cacheGenRef = useRef<Map<string, number>>(new Map())`
and two stable `useCallback([])` helpers:

- `setCachedContent(id, content)`: adds 1 to the id's generation, then sets the cache.
- `dropCachedContent(id)`: adds 1 to the id's generation, then deletes the entry.

Replace every direct `studentsCacheRef.current.set(...)` and `.delete(...)` in
the hook with a helper, and add the helpers to the `useCallback`/`useEffect`
dependency lists that use them. The one exception is `buildRosters`:

```ts
const gen = cacheGenRef.current.get(meta.id) ?? 0;
content = await loadRosterFileFromDrive(meta.driveFileId);
if ((cacheGenRef.current.get(meta.id) ?? 0) === gen) {
  studentsCacheRef.current.set(meta.id, content);
} else {
  content = studentsCacheRef.current.get(meta.id) ?? content;
}
```

**Verify**: `grep -nE "studentsCacheRef\.current\.(set|delete)" hooks/useRosters.ts`
→ exactly 3 lines (one in each helper, one in `buildRosters`). Hook tests → all pass.

### Step 3: Stamp each content save and react to other tabs' stamps

1. Add `ownContentRevsRef = useRef<Set<string>>(new Set())`,
   `prevContentRevRef = useRef<Map<string, string | undefined>>(new Map())`, and a
   stable `nextContentRev()` that creates `crypto.randomUUID()`, adds it to
   `ownContentRevsRef` and returns it. It must be registered **before**
   `updateDoc` is called: Firestore fires the local snapshot before the
   `updateDoc` promise resolves.
2. In `updateRoster`, in the branch where Drive is available, add
   `contentRev: nextContentRev()` to `rosterUpdates`. Keep the order: Drive write
   first, Firestore second. Don't add it to the Drive-unavailable or
   metadata-only branches.
3. In `appendRosterGroupsNow`, always update the Firestore doc after the Drive
   write, with `contentRev: nextContentRev()` plus `driveFileId` when it changed.
4. In `handleSnapshot`, also drop the cache when another tab saved:

```ts
const savedElsewhere =
  meta.contentRev !== prevContentRevRef.current.get(meta.id) &&
  !(meta.contentRev && ownContentRevsRef.current.has(meta.contentRev));
```

Combine it with the two existing conditions using `||`, and record
`prevContentRevRef` next to the other two `prev…` maps.

**Verify**: hook tests → all pass. If an `appendRosterGroups` test asserts that
`updateDoc` was not called, update it to expect only the `contentRev` write.

### Step 4: Make `addRoster` fail when the names weren't saved

1. After `withPins` is computed and before `addDoc`, throw
   `new Error('Google Drive is not connected')` when
   `withPins.length > 0 && !driveService`.
2. Remove the `else if (withPins.length > 0)` branch.
3. In the `catch`, undo the half-made class, then throw:
   - Declare `let uploadedFileId: string | null = null` before the `try` and set
     it after the upload.
   - If it's set, `await driveService.deleteFile(uploadedFileId)`, logging any error.
   - Delete the new doc as `deleteRoster` does:
     `await viewAsDirectSave(rosterRef, null, () => deleteDoc(rosterRef))`,
     logging any error. Declare `rosterRef` before the `try`.
   - `throw new Error('Failed to save the new class to Drive', { cause: err });`
4. `syncRosterPinIndex` must run only on success, as it now will.

An empty class (no students) must still be created without Drive.

**Verify**: hook tests → only "still resolves with the new id when the Drive
upload fails" fails. Step 5 replaces it. Tests that add students with
`currentDriveService = null` may also need a mock Drive service.

### Step 5: Tests

See the test plan.

**Verify**: hook tests → all pass; related tests → all pass.

### Step 6: Record the decisions

- `docs/adr/0033-code-decisions-hooks.md`, in the `hooks/useRosters.ts` section,
  add: "**roster-content-rev**: Every content save stamps a random `contentRev`
  on the roster doc after the Drive write. A tab that sees a stamp it didn't
  write drops its cached file, so it can't overwrite another device's edit with
  an old copy." and "**roster-create-needs-drive**: `addRoster` with students
  rejects and removes the new doc when Drive fails, because the names exist
  nowhere else."
- `docs/adr/0038-code-decisions-tests-misc.md:543`: change "addRoster and
  updateRoster both cache" to "updateRoster caches", and fix the grammar.

**Verify**: `pnpm run type-check` → exit 0, then `pnpm check:changed` → exit 0.

## Test plan

In `tests/hooks/useRosters.test.ts`, modelled on "re-downloads a roster after the
nightly ClassLink sync rewrites it" and "uploads students in-place to the
existing Drive file and patches count":

1. **The regression**: load a roster; emit a snapshot with the same `driveFileId`
   and a new `contentRev`; Drive now returns an extra student and group. Wait for
   the extra student, call `updateRoster` with only `defaultOverridesByStudentId`,
   and assert the uploaded body still has the extra student and group.
2. **Own save isn't re-downloaded**: call `updateRoster` with students, read
   `contentRev` from the `updateDoc` call, emit a snapshot carrying it, and assert
   `downloadFile` was still called once.
3. **A slow old download can't overwrite a save**: hold the first `downloadFile`
   open for a snapshot, save, release it, and assert the next partial save keeps
   the saved students.
4. **`appendRosterGroups` stamps `contentRev`** when the file id is unchanged.
5. **Drive upload fails in `addRoster`**: rejects and deletes the new doc
   (replaces the old "still resolves" test).
6. **The `driveFileId` write fails after the upload**: rejects, and deletes both
   the Drive file and the doc.
7. **No Drive, with students**: rejects and never calls `addDoc`.
8. **No Drive, empty class**: still resolves with an id.

## Done criteria

- [ ] `pnpm exec vitest related --run hooks/useRosters.ts tests/hooks/useRosters.test.ts` exits 0 with the 8 cases above
- [ ] `pnpm run type-check` exits 0
- [ ] `pnpm check:changed` exits 0
- [ ] `grep -n "will retry next time" hooks/useRosters.ts` returns nothing
- [ ] `git status` shows only in-scope files (and `plans/README.md`)

## STOP conditions

- Another client file writes roster JSON to Drive outside `useRosters.ts`.
- A caller depends on `addRoster` resolving with students while Drive is off.
- An in-app save makes the class editor show "This class changed while it was
  open." The tab isn't recognizing its own stamp; don't hide the message.
- The fix seems to need a `firestore.rules` change.

## Maintenance notes

- Any future code that rewrites a roster file must stamp `contentRev` (or
  `classlinkSyncedAt`, as the nightly sync does), or open tabs go stale again.
- Tabs still running the old build don't stamp, so the protection is complete
  only once both devices have reloaded.
- Reviewers should check the order (Drive, then Firestore) and that the own stamp
  is registered before `updateDoc`.
- Not covered: two saves within the same few seconds on two devices, or an edit
  made before a waking laptop receives its first snapshot.
- Try it on `spartboard-dev` with two browser windows before release; the unit
  tests mock both Drive and Firestore.
