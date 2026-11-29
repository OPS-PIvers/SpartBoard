# Plan 030: Recording into a tour and editing it at the same time no longer loses either person's work

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`, unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 8351f7ae..HEAD -- components/tours/webTours.ts components/tours/web/intakeSave.ts components/tours/web/useWebTourDraft.ts components/tours/web/webPictures.ts components/tours/web/WebTourEditor.tsx`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: M
- **Risk**: MED (touches the editor's autosave)
- **Depends on**: plans/028-web-tour-author-leftovers.md (uses its `updatedByName` field for the message; works without it, with a generic message)
- **Category**: bug
- **Planned at**: commit `8351f7ae`, 2026-11-28

## Why this matters

Web tour drafts are one shared library that a whole department edits. Every save writes the whole draft document. Two paths can therefore put an old copy back over someone else's newer save:

- **The recorder (certain).** "Save to an existing draft" in the extension's side panel loads the draft once per batch of up to 10 recorded steps, then saves after each step from that copy, uploading a picture between saves. Anything an author changes in the editor during that batch is overwritten by the next step's save.
- **The editor (narrow window).** The editor does listen for other people's saves and adopts them. But its own autosave fires 800 ms after typing, and if another author's save lands in that gap before the listener delivers it, the autosave writes the older copy over it.

The Claude connector already refuses a stale write (it saves with a `lastUpdateTime` precondition). People get no such protection. After this plan the recorder appends onto the stored copy, and the editor's autosave declines to overwrite a save it has not seen and loads it instead, with the author's own edit kept in Undo.

## Current state

Files:

- `components/tours/webTours.ts` — `saveWebTourDraft`, `loadWebTourDraft`, `watchWebTourDraft`, `isOwnWebTourStamp`.
- `components/tours/web/intakeSave.ts` — the recorder's save path; test `intakeSave.test.ts`.
- `components/tours/web/webPictures.ts` — `saveStepDraft`, the editor's thin wrapper.
- `components/tours/web/useWebTourDraft.ts` — the editor's draft hook (301 lines): undo history, debounced autosave, and the listener for outside saves.
- `components/tours/web/WebTourEditor.tsx` — shows the status line.

`webTours.ts:126-139` (stamps this page made, so the listener can ignore its own saves):

```ts
const ownStamps = new Map<string, Set<number>>();
...
export const isOwnWebTourStamp = (setId: string, updatedAt: number): boolean =>
  ownStamps.get(setId)?.has(updatedAt) ?? false;
```

`webTours.ts:163-197` (`saveWebTourDraft`; it already reads the stored doc before writing):

```ts
/** Saves a web tour draft. Admins only (rules). */
export async function saveWebTourDraft(set: GuidedLearningSet): Promise<void> {
  // A copy loaded before a Claude step edit lacks its revision pictures, so the stored list is merged in.
  const now = stampFor(set.id);
  // Offline the read fails; the write still has to queue, so it keeps the copy's own list.
  const saved = await getDoc(draftRef(set.id)).then(
    (snap) => ({
      exists: snap.exists(),
      list: snap.get('webRevisionPictures') as unknown,
      authorUid: snap.get('authorUid') as unknown,
      authorName: snap.get('authorName') as unknown,
    }),
    () => null
  );
  ...
  assertGuidedLearningDocFits(`${WEB_TOURS_COLLECTION}/${set.id}`, data);
  await setDoc(draftRef(set.id), data);
}
```

Offline saves must keep working: the read fails, `saved` is `null`, and the write is queued. Do **not** convert this to a Firestore transaction (transactions fail offline).

`intakeSave.ts:66-86`:

```ts
/** Appends recorded steps one at a time, saving after each, so `onSaved` only reports what is stored. */
export async function appendRecordedSteps(
  set: GuidedLearningSet,
  steps: readonly RecordedWebStep[],
  onSaved: (stepId: string) => void
): Promise<GuidedLearningSet> {
  let current = set;
  for (const recorded of steps) {
    // A step sent again after a lost ack is already here.
    if (!current.steps.some((s) => s.id === recorded.id)) {
      const picture = await uploadRecordedPicture(recorded, current.id);
      current = {
        ...current,
        steps: [...current.steps, toWebStep(recorded, picture)],
      };
      await saveWebTourDraft(current);
    }
    onSaved(recorded.id);
  }
  return current;
}
```

Its caller (`components/tours/web/WebTourIntakePage.tsx:120-130`) loads the draft with `intakeDraftFor(...)` and passes it in. Do not change the caller.

`webPictures.ts:76-78`:

```ts
/** Saves the draft; the offline dev harness has no backend to save to. */
export const saveStepDraft = (set: GuidedLearningSet): Promise<void> =>
  webTourEditorDevSeed()?.offline ? Promise.resolve() : saveWebTourDraft(set);
```

`useWebTourDraft.ts:150-164` (the debounced autosave):

```ts
// Debounced draft save while the admin edits.
useEffect(() => {
  if (!dirty.current) return;
  const timer = setTimeout(() => {
    if (deleted.current) return;
    dirty.current = false;
    void track(saveStepDraft(set)).then(
      () => {
        if (!dirty.current) setSaveState('saved');
      },
      (err: unknown) => {
        logError('web tour draft save', err, { setId: set.id });
        setSaveState('error');
      }
    );
  }, SAVE_DELAY_MS);
  return () => clearTimeout(timer);
}, [set]);
```

`useWebTourDraft.ts:166-188` (adopting a save from elsewhere):

```ts
// A save from outside this tab replaces what is shown, as one undoable edit, so the next save can't put old words back.
const seen = useRef(initial.updatedAt);
const loadElsewhere = useEffectEvent((saved: GuidedLearningSet) => {
  if (deleted.current || saved.updatedAt === seen.current) return;
  seen.current = saved.updatedAt;
  const words = (s: GuidedLearningSet) =>
    JSON.stringify([s.title, s.webGoal ?? '', s.webStartUrl ?? '', s.steps]);
  if (words(saved) === words(latest.current)) return;
  pushHistory(latest.current);
  latest.current = saved;
  setSet(saved);
  // Saving it back would race Claude's next edit; only a save of ours still in flight could have overwritten it.
  if (inFlight.current) {
    dirty.current = true;
    setSaveState('saving');
  }
  onLoadedElsewhere?.();
});
useEffect(() => {
  if (webTourEditorDevSeed()) return;
  return watchWebTourDraft(initial.id, loadElsewhere);
}, [initial.id]);
```

`seen.current` is the `updatedAt` of the last outside save this editor has taken in (or of the draft as it was opened).

`WebTourEditor.tsx:203-205`:

```tsx
const draft = useWebTourDraft(initial, () =>
  setStatus('Loaded new changes to this tour.')
);
```

## Repo facts you need

- SpartBoard is React 19 + TypeScript + Vite + Firebase. There is **no `src/` directory**: code lives in root folders (`components/`, `functions/`, `extension/`, `locales/`), and `@/` means the repo root.
- `extension/` is the Chrome extension. It has its own type-check and lint pass; its tests run in the root Vitest suite.
- **Comments are one short line at most.** No multi-line comment blocks or docstrings. Put reasoning in the PR description.
- **`useEffect` only to sync with an outside system** (DOM events, timers, network, storage). Never to compute derived state.
- **Any on-screen string**: read `.claude/rules/ui-copy.md` first and follow it. Work is "submitted", never "turned in". Plain words, no em dashes.
- **Any change under `extension/`** must raise `"version"` in `extension/manifest.json` by one patch step in the same PR (read the current value; it was `0.1.54` when this plan was written).
- Never run `pnpm run validate`, full `pnpm run lint`, full `pnpm run test` or bare `tsc`. They are too heavy for this machine. Use the scoped commands below.

## Commands you will need

| Purpose                                            | Command                                                                                                                             | Expected on success |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Install (once)                                     | `pnpm run install:all`                                                                                                              | exit 0              |
| Tests for files you changed                        | `pnpm exec vitest related --run <changed source and test files>`                                                                    | all pass            |
| Functions tests (only if you changed `functions/`) | `pnpm -C functions exec vitest run <test file path relative to functions/>`                                                         | all pass            |
| Extension types (only if you changed `extension/`) | `pnpm -C extension run type-check`                                                                                                  | exit 0              |
| App types (once, at the end)                       | `pnpm run type-check`                                                                                                               | exit 0              |
| Lint and format                                    | happens in the commit hook (`eslint --fix --max-warnings 0`, `prettier --write` on staged files); a commit that succeeds has passed | commit succeeds     |

Do not write `pnpm run <script> -- <flags>`: the extra `--` makes Vitest ignore the flags.

## Git workflow

- Branch from `origin/dev-paul`: `git fetch origin dev-paul && git checkout -b improve/030-web-tour-saves-do-not-overwrite-another-author origin/dev-paul`.
- Commit messages are one plain sentence saying what changed, for example `Fix board save race and make cross-board saves atomic`.
- The PR targets **`dev-paul`**, never `main`. Do not push or open a PR unless the person who gave you this plan told you to.
- Delete this plan file in the PR that finishes it and set its row in `plans/README.md` to DONE.

## Scope

**In scope**:

- `components/tours/webTours.ts`, `components/tours/webTours.test.ts`
- `components/tours/web/intakeSave.ts`, `components/tours/web/intakeSave.test.ts`
- `components/tours/web/webPictures.ts`
- `components/tours/web/useWebTourDraft.ts` (and its test if one exists: `ls components/tours/web/useWebTourDraft*.test.*`; if none, cover through `WebTourEditor.test.tsx`)
- `components/tours/web/WebTourEditor.tsx` (the status line only)

**Out of scope**:

- `functions/**` and `firestore.rules`.
- `components/tours/web/WebTourIntakePage.tsx`.
- Merging two people's edits field by field, presence ("Name is editing"), or locking. This plan only stops silent overwrites.
- Other callers of `saveWebTourDraft` (`createWebTourDraft`, `duplicateWebTourDraft`, `WebToursPage.tsx`, `WebTourEditor.tsx:301`): they pass no base and keep today's behaviour.

## Steps

### Step 1: The recorder appends onto the stored draft

In `intakeSave.ts`, change `appendRecordedSteps` so each step is added to the draft as it is stored **now**:

- Add an optional fourth parameter `load: (setId: string) => Promise<GuidedLearningSet | null> = loadWebTourDraft` (already imported in this file; it is used by `intakeDraftFor`).
- Inside the loop, when a step is not already present: upload the picture first (as today), then `const fresh = await load(current.id).catch(() => null);`. Use `fresh ?? current` as the base. If the base already contains the step id, skip the save. Otherwise append the step to the base's `steps`, save that, and make it `current`.
- A failed re-read (offline) falls back to `current`, which is today's behaviour.
- Update the function's one-line comment.

**Verify**: `pnpm exec vitest related --run components/tours/web/intakeSave.ts` → existing tests still pass (they mock `saveWebTourDraft`; pass a `load` in new tests).

### Step 2: `saveWebTourDraft` can refuse to overwrite an unseen save

In `webTours.ts`:

- Export an error class: `export class WebTourSaveConflict extends Error {}` with a one-line comment (`/** Someone else saved this tour after the copy being saved was loaded. */`).
- Add an optional second parameter: `opts?: { base?: number }`.
- Add `updatedAt: snap.get('updatedAt') as unknown` to the object built from the `getDoc` snapshot.
- After that read, before building `data`:

  ```ts
  const stored = saved?.exists ? saved.updatedAt : undefined;
  if (
    opts?.base !== undefined &&
    typeof stored === 'number' &&
    stored !== opts.base &&
    !isOwnWebTourStamp(set.id, stored)
  )
    throw new WebTourSaveConflict();
  ```

  Mind the name clash: the file already has a helper called `stored(...)` used in `data`. Name the local variable `storedAt`.

- When the read failed (`saved === null`, offline) or `opts.base` is undefined, nothing changes.
- Call `stampFor(set.id)` only after the conflict check passes, so a refused save leaves no own stamp behind. `now` is used further down; move the `const now = stampFor(set.id);` line below the check and confirm nothing above the check uses `now`. If something does (the revision-picture merge uses `now`), keep the order as it is and instead leave the stamp in place; a spare own stamp is harmless. Say which you did in your report.

In `webPictures.ts`, pass the option through: `saveStepDraft(set, opts?)`.

**Verify**: `grep -n "WebTourSaveConflict" components/tours/webTours.ts` → at least 2 matches.

### Step 3: The editor's autosave uses the guard and loads the other save

In `useWebTourDraft.ts`:

- Move the `const seen = useRef(initial.updatedAt);` line up, above the debounced save effect, so the effect can read it.
- In the debounced save effect, call `saveStepDraft(set, { base: seen.current })`. Read `seen.current` inside the timer callback, not during render.
- In that effect's rejection handler, before the existing error handling: if `err instanceof WebTourSaveConflict`, do not log an error and do not set `'error'`. Instead load the stored draft and hand it to the existing adopt path:

  ```ts
  void loadWebTourDraft(set.id).then((saved) => {
    if (saved) loadElsewhere(saved);
    if (!dirty.current) setSaveState('saved');
  });
  ```

  `loadElsewhere` already pushes the author's current copy onto the undo history before replacing it, and already ignores a save it has seen. `loadElsewhere` is declared with `useEffectEvent` below the effect today; move the save effect below it, or move `loadElsewhere` up, so it is defined before use. Do not change what `loadElsewhere` does, except the next bullet.

- Change the `onLoadedElsewhere` callback's type to receive the saver's name: `onLoadedElsewhere?: (by?: string) => void`, and call it with `saved.updatedByName` (that field exists after plan 028; before it, read it defensively as `(saved as { updatedByName?: string }).updatedByName`).
- Look at every other `saveStepDraft(` call in this file (`grep -n "saveStepDraft(" components/tours/web/useWebTourDraft.ts`). For a call that flushes the draft on close or on demand (names like `saveNow` or `flush`), pass the same `{ base: seen.current }` and treat `WebTourSaveConflict` the same way. For side saves that the file's comments say "never count as edits" (check runs, fixes), leave them alone; they use other functions.

In `WebTourEditor.tsx`, change the callback:

```tsx
const draft = useWebTourDraft(initial, (by) =>
  setStatus(
    by
      ? `Loaded ${by}'s changes to this tour. Undo brings back yours.`
      : 'Loaded new changes to this tour. Undo brings back yours.'
  )
);
```

Read `.claude/rules/ui-copy.md` before finalising that wording.

**Verify**: `grep -n "base: seen.current" components/tours/web/useWebTourDraft.ts` → at least one match.

## Test plan

- `components/tours/web/intakeSave.test.ts`, modelled on its existing `appendRecordedSteps` tests (around lines 74-120):
  1. With a `load` that returns the draft plus a step `x` added by someone else, appending step `b` saves a draft containing both `x` and `b`, in that order.
  2. With a `load` that already contains `b`, nothing is saved and `onSaved('b')` is still called.
  3. With a `load` that rejects, the step is appended to the passed-in copy (today's behaviour).
- `components/tours/webTours.test.ts`, modelled on its existing `saveWebTourDraft` tests:
  1. `base` given, stored `updatedAt` equal to it → saves.
  2. `base` given, stored `updatedAt` different and not an own stamp → rejects with `WebTourSaveConflict` and `setDoc` is not called.
  3. `base` given, stored `updatedAt` is this page's own earlier stamp (save twice in a row) → saves.
  4. `base` given, `getDoc` rejects (offline) → saves.
  5. No `base` → saves whatever is stored (existing behaviour).
- Editor: one test, in whichever file already renders the hook with mocked `saveStepDraft` and `watchWebTourDraft`: when the autosave rejects with `WebTourSaveConflict`, the stored draft is loaded and shown, the save state is not `'error'`, and Undo brings back the author's edit.

**Verify**: `pnpm exec vitest related --run components/tours/webTours.ts components/tours/web/intakeSave.ts components/tours/web/useWebTourDraft.ts components/tours/web/WebTourEditor.tsx` → all pass.

## Done criteria

ALL must hold:

- [ ] The vitest command above exits 0 with the nine cases covered.
- [ ] `pnpm run type-check` exits 0.
- [ ] `grep -n "runTransaction" components/tours/webTours.ts` → no matches.
- [ ] `git status --short` lists only in-scope files (plus this plan file and `plans/README.md`).

## STOP conditions

Stop and report back if:

- The excerpts in "Current state" don't match the live code.
- `useWebTourDraft.ts` has a save path you cannot classify as "draft save" or "side save" from its comments.
- Moving `seen` or `loadElsewhere` trips the `react-hooks` lint rules in a way a simple reorder does not fix.
- An existing editor test that covers Claude's connector edits arriving mid-edit starts failing. That flow must keep working exactly as before.

## Maintenance notes

- Bug fix, no feature flag.
- This narrows the editor race; it does not close it. The read and the write are still two steps, so two saves inside the same few milliseconds can still cross. Closing it fully needs a server-side write or a transaction, which would break offline saves.
- The recorder fix means a step recorded while someone reorders steps lands at the end of the new order. That is the intended outcome.
- A human should try it on the dev site with two browsers on one tour: type in both within a second and check neither title is lost without a message.
- Deferred: showing who else has the tour open, and version history in the editor.
