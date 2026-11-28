# Plan 033 (design): Authors hear when a published web tour starts failing, and the Web tours list reads one summary per tour

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`, unless a reviewer dispatched you and told you they
> maintain the index.
>
> **This is a design plan.** Its product is one design document and a list of questions for Paul. Do **not** change any source code.
>
> **Drift check (run first)**: `git diff --stat 8351f7ae..HEAD -- functions/src/tourCounts.ts functions/src/webTourExtension.ts components/tours/web/WebTourList.tsx components/tours/web/webTourStatus.ts components/tours/web/webTourHealth.ts`
> If any of these changed since this plan was written, re-read them before relying on the excerpts below.

## Status

- **Priority**: P3
- **Effort**: S for this design; the build it specifies is M (rough estimate)
- **Risk**: LOW (no code changes)
- **Depends on**: none
- **Category**: direction
- **Planned at**: commit `8351f7ae`, 2026-11-28

## Why this matters

A web tour points at controls on someone else's website. When that site changes, a step stops being found and teachers see a "Find this button" picture instead of a spotlight. SpartBoard already records this: every run reports the steps that were missed or only weakly matched, and the editor turns those into one-press suggested fixes. But an author only learns of a problem by opening the Web tours page and looking. Until then every teacher who plays the tour hits the same broken step.

The same page has a cost problem with the same root. To show each tour's status it opens three live listeners per row and reads every teacher's run for that tour, and rows hidden by a filter stay mounted. With a department adding tours, a 100-tour list is about 300 listeners and 100 collection reads on every visit.

One small server-written summary per tour would serve both: something to alert from, and one cheap document for the list to read.

## What exists today (verified at the planned-at commit)

**Runs.** The extension posts each run to `webTourRunV1`, which writes `building_guided_learning_tours/{setId}/runs/{uid}` (`functions/src/webTourExtension.ts:665-682`): one doc per person per tour, overwritten by that person's next run. Its shape (`:479-490`):

```ts
export interface StoredRun {
  v: number;
  startedAt: number;
  furthest: number;
  done: boolean;
  exit?: number;
  misses: string[];
  surface: 'web';
  weak: string[];
  fixes?: Record<string, unknown>;
  admin?: true;
}
```

`misses` and `weak` are lists of step ids. `v` is the tour version.

**A trigger on runs already exists.** `functions/src/tourCounts.ts:39-62` counts plays and finishes into `building_guided_learning_tours/{setId}/stats/counts`:

```ts
export const tourRunCounter = onDocumentWritten(
  {
    document: `${GL_TOURS_COLLECTION}/{setId}/runs/{uid}`,
    memory: '256MiB',
    maxInstances: 10,
  },
  async (event) => {
    const delta = runCountDelta(
      event.data?.before.data(),
      event.data?.after.data()
    );
    if (!delta.plays && !delta.finished) return;
    await admin
      .firestore()
      .doc(TOUR_COUNTS_PATH(event.params.setId))
      .set(
        {
          ...(delta.plays ? { plays: inc(delta.plays) } : {}),
          ...(delta.finished ? { finished: inc(delta.finished) } : {}),
        },
        { merge: true }
      );
  }
);
```

Backlog item AB-215 notes this single counter doc is contended on busy tours. Any design that writes a second doc from the same trigger should say how it avoids making that worse.

**How a step is judged failing.** `components/tours/web/webTourHealth.ts:60-76`:

```ts
/** A step is flagged only once it struggled in more than this many runs of the version (C16). */
export const ALERT_AFTER_RUNS = 1;

/** Missed: the picture showed in real runs; weak: found only by its text or page position, or scored close to another control; flagged past ALERT_AFTER_RUNS runs. */
export function webStepState(
  stepId: string,
  stats: WebTourFieldStats | null
): WebStepState {
  if (!stats) return 'ok';
  const misses = stats.misses.get(stepId) ?? 0;
  const w = stats.weak.get(stepId);
  const weak = w ? w.text + w.css + w.score : 0;
  if (misses + weak <= ALERT_AFTER_RUNS) return 'ok';
  return misses > 0 ? 'missed' : 'weak';
}
```

`webFieldStatsOf(runs, publishedAt)` in the same file builds those stats from the run docs of the current published version.

**How the list gets it.** Each row in `components/tours/web/WebTourList.tsx` (`WebTourRow`, lines 444-466) calls:

```tsx
  const watched = usePublishedTour(set.id);
  ...
  const publicLink = usePublicLinkControls({ ... });
  const watchedCounts = useTourCounts(set.id, !!live && !seed);
  ...
  const field = useWebTourField(set.id, live?.publishedAt ?? null);
```

`usePublishedTour` listens to the whole published copy, `usePublicLinkControls` to the public link record, `useTourCounts` to the counts doc, and `useWebTourField` (`components/tours/web/webTourStatus.ts:77-107`) reads every run doc once through `loadTourRuns(setId)`. The page's filters depend on facts each row reports up, which is why hidden rows stay mounted.

**Who made a tour.** Drafts in `building_web_tours/{setId}` carry `authorUid` and `authorName` (set at first save, `components/tours/webTours.ts` `authorOf`). No email address is stored on the draft. The author list is `tour_authors/{email}`; admins are `admins/{email}`.

**No alert exists.** The only scheduled tour job is `functions/src/tourAnchorSweep.ts`, which covers SpartBoard's own live tours, not web tours.

## Decisions that already bind the design

- **Release rule (repo `CLAUDE.md`):** a new user-facing feature ships behind a flag, on for admins first. Web tours themselves are behind the `web-tours` preview flag. Internal and admin-only tools are exempt. An alert to authors is author-facing; recommend flag or no flag and leave it to Paul.
- **Firestore rules are near their size cap.** Any new readable path must be costed: read `.claude/rules/firestore-rules.md` and say which existing rule the new doc would fall under. The `stats/counts` doc is already readable by admins and authors, so a sibling doc under `stats/` may need no new rule; check `firestore.rules` for the `stats` match and say so.
- **Web tour authors plan** (`docs/plans/WEB_TOUR_AUTHORS.md`): one shared library; any author may edit any tour; authors are not admins.
- **No student data** is involved: runs come from staff only.
- **Emails from functions are on-screen strings**: wording follows `.claude/rules/ui-copy.md`.

## What to produce

Write `docs/plans/WEB_TOUR_HEALTH_ALERTS.md`, in the style of `docs/plans/WEB_TOUR_AUTHORS.md` (read that file first: goal, starting facts, numbered decisions, slices, out of scope). Keep it under about 120 lines. It must answer the following.

### Part 1: The summary

1. **Where it lives and its exact fields.** For example `building_guided_learning_tours/{setId}/stats/health` with the published version it describes, runs counted, finished, and per failing step `{ stepId, state: 'missed' | 'weak', runs }`, plus when it last changed. Keep it small and bounded (a tour has at most 200 steps).
2. **What writes it.** Compare: extending `tourRunCounter`; a sibling trigger on the same path; or a scheduled job. A run doc is overwritten by the same person's next run, so a trigger sees before and after: say precisely how a per-step count is kept correct when a person's second run no longer misses a step, and when the tour is republished (version change resets everything). Note the contention point from AB-215.
3. **One source of truth for "failing".** `webStepState` and `ALERT_AFTER_RUNS` live in client code. Functions cannot import from `components/`. Say how the rule is shared (the repo has a pattern of a copied file kept equal by a test: see `tests/focusSharedCopy.test.ts` and `tests/tourPublicLinkParity.test.ts`).
4. **What the list reads instead.** Which of the four per-row reads the summary replaces, which remain, and whether rows hidden by a filter can then unmount. Give before and after counts of listeners and reads for 100 tours. Say whether the editor (which needs full run detail for suggested fixes) keeps reading runs; it should.

### Part 2: The alert

1. **What triggers one.** A step newly failing on the current published version. State the rule so one bad afternoon does not send five messages: at most one alert per tour per version per newly failing step, or a daily digest. Recommend one.
2. **Who gets it.** The tour's creator (`authorUid`), whoever published it last (`publishedBy` on the published copy), all authors, or admins. Note that the draft stores a uid and a name but no email; say where the address would come from.
3. **How it is delivered.** Find what the repo already has before proposing anything new: search `functions/src` for how existing emails are sent (the repo mentions "group email alerts"; find that code and name the function and its secret), and consider channels that need no email at all:
   - a count on the Web tours page header and a "Needs a fix" filter (the filter exists already; check `WebToursPage.tsx`);
   - a marker on the extension's side panel for people it already treats as authors (`list.admin` from `webToursListV1`), which would need an extension release;
   - an entry in the app's existing notification surface, if one exists.
     Recommend the cheapest channel that an author will actually see without opening the Web tours page, and say what it costs to build.
4. **Where the alert lands.** The editor opens at a step with `/web-tours?editWebTour={setId}&step={stepId}`; confirm the exact parameters by reading `components/tours/web/WebTourEditorHost.tsx` and `tourLinks.ts`.
5. **Wording.** Give the exact subject and body, or the exact on-screen strings.

### Part 3: Release

- Flag or no flag, with the reasoning above.
- New secrets, if any, and that they must exist in both Firebase projects (`spartboard` and `spartboard-dev`) before a deploy.
- Slices, each one PR into `dev-paul`. The summary and the list change should be able to ship before any alert.
- What a `main` release must tolerate: an already-open tab running the previous client must keep working, so the list cannot depend on the summary existing for a tour that has had no run since the release. Say what the list shows then.

### Questions for Paul

End the document with a short numbered list of the decisions only he can make, each with your recommendation. Expect at least: who is alerted; email or in-app; immediate or daily; flag or no flag.

## Commands you will need

| Purpose                     | Command                            | Expected                                                                          |
| --------------------------- | ---------------------------------- | --------------------------------------------------------------------------------- |
| Read code                   | your file reading and search tools | n/a                                                                               |
| Check you changed only docs | `git status --short`               | only `docs/plans/WEB_TOUR_HEALTH_ALERTS.md`, this plan file and `plans/README.md` |

Do not install, build, lint or run tests. Nothing here needs them.

## Git workflow

- Branch from `origin/dev-paul`: `git fetch origin dev-paul && git checkout -b improve/033-web-tour-health-alerts-design origin/dev-paul`.
- One commit, message like `Design: web tour health summary and author alerts`.
- The PR targets `dev-paul`. Do not push or open a PR unless the person who gave you this plan told you to.

## Done criteria

- [ ] `docs/plans/WEB_TOUR_HEALTH_ALERTS.md` exists and answers every numbered item above, each with a recommendation and the file and symbol it rests on.
- [ ] It includes the before and after read counts for a 100-tour list.
- [ ] It ends with the questions for Paul.
- [ ] `git status --short` shows no source file changed.
- [ ] `plans/README.md` status row for this plan updated to DONE, with the path of the design document.

## STOP conditions

Stop and report back if:

- A health summary or an alert for web tours already exists (search `functions/src` for `health` and `webTour` first).
- The run doc no longer carries `misses`, `weak` or `v`.
- The repo has no existing way to send an email and email is the only channel that would work. Report that instead of designing a mail system.

## Maintenance notes

- Related backlog items the design should name and, where natural, fold in: AB-56 (store each tour's start host and step count at publish so the tour list function stops reading every step), AB-215 (the shared counter doc is contended), AB-28 (save a fresh picture with a suggested fix).
- Once Paul answers the questions, the build follows the design document, not this plan.
