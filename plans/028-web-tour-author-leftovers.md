# Plan 028: The Web tours list agrees with the editor about "changed", shows who changed a tour last, cleans up public link records, and authors can reach the page

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`, unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 8351f7ae..HEAD -- components/tours/web/WebTourList.tsx components/tours/webTours.ts functions/src/webTours.ts components/help/HelpCenterModal.tsx types.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: S (parts A to C), plus S for part D
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `8351f7ae`, 2026-11-28

## Why this matters

Web tours are recorded and edited by a department of "tour authors" who share one library at `/web-tours` (design: `docs/plans/WEB_TOUR_AUTHORS.md`). Four gaps remain:

- **A.** The list marks a tour "changed since publish" whenever its draft was saved after publishing. The editor compares content instead. An edit that was undone still shows as changed in the list, and its "Changed since publish" filter, so authors re-check tours that are identical to what teachers see.
- **B.** The plan's decision L1 says every save records who made it. Only the creator is stored. In a shared library nobody can tell who changed a tour last.
- **C.** The plan's decision L3 says deleting a tour also removes its public link record. The cleanup function removes the published copy, the FreshService record and the pictures, but leaves the link record behind.
- **D.** The plan's decision E2 says the Help Center shows a Web tours link to authors and admins. The only link is inside Admin Settings, which a non-admin author cannot open. Their only way in is the Chrome extension's Manage tours button.

## Current state

Files:

- `components/tours/web/WebTourList.tsx` — the list rows (`WebTourRow`).
- `components/tours/tourSnapshot.ts` — `tourPublishStatus`, the content comparison the editor uses.
- `components/tours/webTours.ts` — `saveWebTourDraft` and `authorOf`.
- `types.ts` — `GuidedLearningSet` (has `authorUid?: string` at line 9625 and `authorName?: string` at 9627).
- `functions/src/webTours.ts` — `cleanUpDeletedWebTour`; test in `functions/src/webTours.test.ts`.
- `functions/src/tourPublicLinkModel.ts` — `PUBLIC_LINKS_DOC = 'admin_settings/tour_public_links'` and `PUBLIC_LINKS_SUBCOLLECTION`. A tour's link record is the doc `admin_settings/tour_public_links/tours/{setId}`.
- `components/help/HelpCenterModal.tsx` — the teacher Help Center.
- `components/tours/web/useTourAuthor.ts` — `useTourAuthor()` returns `{ ready, admin, author, passes(featureId) }`.

**A.** `WebTourList.tsx:471-477`:

```tsx
const publish: PublishState | null = !published.loaded
  ? null
  : !live
    ? 'draft'
    : (set.updatedAt ?? 0) > live.publishedAt
      ? 'changed'
      : 'published';
```

`live` is a `PublishedTour | null` (imported type, line 29). `PublishState` is `'draft' | 'changed' | 'published'` (line 83).

`tourSnapshot.ts:103-114`:

```ts
export type TourPublishStatus = 'draft' | 'published' | 'changed';

/** Draft = never published; changed = the set differs from what teachers run. */
export function tourPublishStatus(
  set: GuidedLearningSet,
  published: PublishedTour | null
): TourPublishStatus {
  if (!published) return 'draft';
  return fingerprint(set) === fingerprint(published.set)
    ? 'published'
    : 'changed';
}
```

**B.** `webTours.ts:141-161` and the write at `:188-197`:

```ts
/** Who made the tour: the stored author wins, and a tour saved for the first time gets the signed-in person. */
function authorOf(
  set: GuidedLearningSet,
  saved: { exists: boolean; authorUid: unknown; authorName: unknown } | null
): { authorUid?: string; authorName?: string } {
  ...
  const me = auth.currentUser;
  return pair(me?.uid, me?.displayName ?? me?.email) ?? {};
}
```

```ts
const data = {
  ...stored({ ...set, webRevisionPictures: undefined }),
  ...(webRevisionPictures.length ? { webRevisionPictures } : {}),
  ...authorOf(set, saved),
  surface: 'web',
  updatedAt: now,
};
assertGuidedLearningDocFits(`${WEB_TOURS_COLLECTION}/${set.id}`, data);
await setDoc(draftRef(set.id), data);
```

The Firestore rule for drafts (`firestore.rules`, `match /building_web_tours/{setId}`) only requires that an author's update keeps `authorUid` unchanged. It does not restrict other keys, so a new field needs **no rules change**.

The list row shows the creator at `WebTourList.tsx:616-618`:

```tsx
{
  set.authorName && (
    <span className="2xl:hidden">{` · by ${set.authorName}`}</span>
  );
}
```

**C.** `functions/src/webTours.ts:17-30`:

```ts
/** Deletes the set's published web snapshot (never a SpartBoard one), its FreshService record and its picture folder, unless the draft was re-created. */
export async function cleanUpDeletedWebTour(
  setId: string,
  deps: WebTourCleanupDeps
): Promise<void> {
  const draft = await deps.db.collection(WEB_TOURS_COLLECTION).doc(setId).get();
  if (draft.exists) return;
  const snapRef = deps.db.collection(GL_TOURS_COLLECTION).doc(setId);
  const snap = await snapRef.get();
  if (snap.exists && snap.get('surface') === 'web') await snapRef.delete();
  // The article itself stays in FreshService; only the link to this tour goes.
  await deps.db.collection(FRESHSERVICE_ARTICLES).doc(setId).delete();
  await deps.deletePrefix(`${WEB_TOUR_PICTURES_PREFIX}/${setId}/`);
}
```

**D.** The admin-only link, `components/admin/HelpCenter/HelpCenterManager.tsx:192` and `:541-551`:

```tsx
const webToursOn = isAdmin === true && canAccessFeature('web-tours');
```

```tsx
{
  webToursOn && (
    <a
      href="/web-tours"
      target="_blank"
      rel="noopener"
      {...tourAttr('admin.help-center.web-tours-link')}
      className="flex h-11 items-center gap-1 px-2 text-sm font-semibold text-slate-600 hover:text-slate-900 hover:underline"
    >
      Web tours
      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
    </a>
  );
}
```

Its anchor is registered in `config/tourAnchors.ts:9868-9871`:

```ts
  'admin.help-center.web-tours-link': {
    label: 'Web tours link in Help Center admin',
    panel: true,
  },
```

`components/help/HelpCenterModal.tsx` already tags controls, for example `tourAttr('help-center.close')` (line 112).

The repo rule for new controls (from `components/CLAUDE.md`): every new link or button a teacher could be walked to gets a `tourAttr` anchor registered in `config/tourAnchors.ts`; `tests/tourAnchors.test.ts` fails on an unregistered or unrendered id; `tests/tourAnchorRoutes.test.ts` checks the anchor's route and is refreshed by rerunning it with `UPDATE_TOUR_ANCHOR_LIST=1`.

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

- Branch from `origin/dev-paul`: `git fetch origin dev-paul && git checkout -b improve/028-web-tour-author-leftovers origin/dev-paul`.
- Commit messages are one plain sentence saying what changed, for example `Fix board save race and make cross-board saves atomic`.
- The PR targets **`dev-paul`**, never `main`. Do not push or open a PR unless the person who gave you this plan told you to.
- Delete this plan file in the PR that finishes it and set its row in `plans/README.md` to DONE.

## Scope

**In scope**:

- `components/tours/web/WebTourList.tsx` and its test (`components/tours/web/WebToursPage.test.tsx` covers the list; add cases there, or create `WebTourList.test.tsx` if that is simpler)
- `components/tours/webTours.ts`, `components/tours/webTours.test.ts`
- `types.ts` (two optional fields on `GuidedLearningSet`, next to `authorName`)
- `functions/src/webTours.ts`, `functions/src/webTours.test.ts`
- Part D only: `components/help/HelpCenterModal.tsx`, its test, `config/tourAnchors.ts`, and the generated anchor files that `tests/tourAnchorRoutes.test.ts` rewrites

**Out of scope**:

- `firestore.rules` and `storage.rules`. Nothing here needs a rules change; if you think one is needed, STOP.
- `components/tours/web/WebTourEditor.tsx` and `useWebTourDraft.ts` (plan 030 uses the new field there).
- `functions/src/tourPublicLink.ts`.
- Backfilling "changed by" onto existing tours.

## Steps

### Step 1 (A): Use the content comparison in the list

In `WebTourList.tsx`, import `tourPublishStatus` from `@/components/tours/tourSnapshot` (the file already imports the `PublishedTour` type from there) and replace the excerpt above with:

```tsx
const publish: PublishState | null = !published.loaded
  ? null
  : tourPublishStatus(set, live);
```

`TourPublishStatus` and `PublishState` have the same three values, so no mapping is needed. If the comparison shows up as slow in a test with many rows, wrap it in `useMemo` keyed on `set`, `live` and `published.loaded`.

**Verify**: `grep -n "updatedAt ?? 0) > live.publishedAt" components/tours/web/WebTourList.tsx` → no matches.

### Step 2 (B): Record who saved last, and show it

- `types.ts`: next to `authorName?: string;` (line 9627) add `updatedByUid?: string;` and `updatedByName?: string;`.
- `webTours.ts`, in `saveWebTourDraft`: after `...authorOf(set, saved),` add the signed-in person, only when there is one:

  ```ts
    ...changedBy(),
  ```

  with a small helper above `saveWebTourDraft`:

  ```ts
  /** Who is saving now; nothing when signed out. */
  function changedBy(): { updatedByUid?: string; updatedByName?: string } {
    const me = auth.currentUser;
    if (!me) return {};
    const name = me.displayName ?? me.email;
    return { updatedByUid: me.uid, ...(name ? { updatedByName: name } : {}) };
  }
  ```

  `auth` is already imported in this file (it is used by `authorOf`).

- `WebTourList.tsx`: in the `meta` line shown above, after the "by" span, show the last editor only when it is a different person from the creator:

  ```tsx
  {
    set.updatedByName && set.updatedByUid !== set.authorUid && (
      <span className="2xl:hidden">{` · changed by ${set.updatedByName}`}</span>
    );
  }
  ```

  Lines 660-668 render the author again in a wide-screen column (`title={set.authorName}`). Leave that column as it is.

**Verify**: `grep -n "updatedByName" types.ts components/tours/webTours.ts components/tours/web/WebTourList.tsx` → matches in all three.

### Step 3 (C): Delete the public link record with the tour

In `functions/src/webTours.ts`, import `PUBLIC_LINKS_DOC` and `PUBLIC_LINKS_SUBCOLLECTION` from `./tourPublicLinkModel` and add, after the FreshService delete:

```ts
await deps.db
  .doc(PUBLIC_LINKS_DOC)
  .collection(PUBLIC_LINKS_SUBCOLLECTION)
  .doc(setId)
  .delete();
```

Update the function's one-line comment to mention the public link record. Check that `PUBLIC_LINKS_SUBCOLLECTION` is exported from `tourPublicLinkModel.ts` (`grep -n "PUBLIC_LINKS_SUBCOLLECTION" functions/src/tourPublicLinkModel.ts`); if it is exported from a different file, import it from there.

The test's fake `db` in `functions/src/webTours.test.ts` (the `h.db` object near the top) may only implement `collection(...).doc(...)`. Extend the fake so `db.doc(path).collection(name).doc(id).delete()` removes `${path}/${name}/${id}` from `h.store`.

**Verify**: `pnpm -C functions exec vitest run src/webTours.test.ts` → all pass.

### Step 4 (D): A Web tours link in the Help Center for authors

In `components/help/HelpCenterModal.tsx`:

- Call `const access = useTourAuthor();` (import from `@/components/tours/web/useTourAuthor`).
- Show a link when `access.ready && access.author && access.passes('web-tours')`. Copy the `<a>` from the admin excerpt above (same text "Web tours", same `ExternalLink` icon, `href="/web-tours"`, `target="_blank"`, `rel="noopener"`), with the anchor `tourAttr('help-center.web-tours-link')`.
- Place it in the modal's header row, next to the control tagged `help-center.close`. Read the surrounding JSX first and match its spacing classes.
- Register the anchor in `config/tourAnchors.ts` next to the other `help-center.*` ids, copying the shape of a neighbouring `help-center.*` entry (not the admin one, whose `panel: true` belongs to Admin Settings):

  ```ts
  'help-center.web-tours-link': {
    label: 'Web tours link in the Help Center',
    ...same fields as the neighbouring help-center entry...
  },
  ```

- Run `UPDATE_TOUR_ANCHOR_LIST=1 pnpm exec vitest run tests/tourAnchorRoutes.test.ts` to refresh the generated anchor maps, then run it again without the variable.

**Verify**: `pnpm exec vitest run tests/tourAnchors.test.ts tests/tourAnchorRoutes.test.ts` → all pass, and `pnpm run check:tour-anchors` → exit 0.

If Step 4 hits a STOP condition, finish and ship Steps 1 to 3 and report Step 4 as not done.

## Test plan

- **A**: a list test where the draft's `updatedAt` is later than `publishedAt` but its steps and title equal the published set's → the row reads as published, not changed. And one where a step's text differs → changed. Follow the seeded rows in `components/tours/web/WebToursPage.test.tsx`.
- **B**: in `components/tours/webTours.test.ts`, following its existing `saveWebTourDraft` tests: the written doc carries `updatedByUid` and `updatedByName` of the mocked `auth.currentUser`; with no signed-in user neither field is written. A list test: "changed by Name" shows only when `updatedByUid` differs from `authorUid`.
- **C**: in `functions/src/webTours.test.ts`, following "deletes the web snapshot and the picture folder when the draft is deleted": seed `admin_settings/tour_public_links/tours/w1`, run the trigger, expect it gone. And the existing "draft was re-created" case still leaves it.
- **D**: in the Help Center modal's test: the link shows for an author with the flag on, and not for a teacher who is not an author.

**Verify**: `pnpm exec vitest related --run components/tours/web/WebTourList.tsx components/tours/webTours.ts components/help/HelpCenterModal.tsx` → all pass.

## Done criteria

ALL must hold:

- [ ] Both vitest commands (root and functions) exit 0.
- [ ] `pnpm run type-check` exits 0 (this plan touches `types.ts`).
- [ ] `grep -n "PUBLIC_LINKS_DOC" functions/src/webTours.ts` → at least one match.
- [ ] `git status --short` lists only in-scope files (plus this plan file and `plans/README.md`).

## STOP conditions

Stop and report back if:

- The excerpts in "Current state" don't match the live code.
- Step 1 makes an existing test fail in a way that shows the list relied on the timestamp on purpose (for example a test named for it).
- Step 4: `HelpCenterModal.tsx` renders somewhere that has no `AuthContext` provider (the hook returns `author: false` there, which is fine, but a crash is not), or the anchor checks still fail after one refresh of the generated maps.
- You believe a `firestore.rules` change is needed.

## Maintenance notes

- No feature flag: A and C are fixes, B and D finish decided parts of `docs/plans/WEB_TOUR_AUTHORS.md` on pages that are already limited to authors and admins. Say so in the PR description.
- `updatedByName` is written by the client, like `authorName`. It is a convenience label, not an audit record.
- Plan 030 (save conflicts) reads `updatedByName` to say whose changes were loaded. Land this plan first.
- A human should open `/web-tours` on the dev site, edit and undo a published tour's title, and check the row still says Published.
