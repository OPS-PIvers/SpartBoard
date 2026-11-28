# Plan 032 (design): A teacher can pick a web tour back up where they left it, and a tour link opens a page that shows the tour

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`, unless a reviewer dispatched you and told you they
> maintain the index.
>
> **This is a design plan.** Its product is one design document and a list of questions for Paul. Do **not** change any source code.
>
> **Drift check (run first)**: `git diff --stat 8351f7ae..HEAD -- extension/src/playback/controller.ts extension/src/tourList.ts extension/src/serviceWorker.ts components/tours/web/WebTourHubPage.tsx components/tours/web/extensionProtocol.ts functions/src/webTourExtension.ts`
> If any of these changed since this plan was written, re-read them before relying on the excerpts below.

## Status

- **Priority**: P2
- **Effort**: S for this design; the build it specifies is M (rough estimate)
- **Risk**: LOW (no code changes)
- **Depends on**: none. Plan 027 changes nearby side panel code; read it if it has merged.
- **Category**: direction
- **Planned at**: commit `8351f7ae`, 2026-11-28

## Why this matters

Web tours are played on other websites by the SpartBoard Chrome extension. Two things make a long tour fragile for the teacher following it:

1. **No way to resume from the extension.** If a teacher closes the site's tab at step 9 of 14, or restarts Chrome, the tour is gone and the side panel only offers Start, from step 1. The two other places tours run both offer Resume: the in-app tour runner, and the older tour link page.
2. **The tour link page is nearly empty.** A shared link is `/tour/{setId}`. With a current extension, the page asks the extension to open the tour and then shows only a title and a "Start again" button, which always restarts at step 1. A much fuller page already exists in the same file (step list with progress, Resume, printable pictures), but it is only reached when the extension path fails.

The pieces to fix both mostly exist. This plan asks you to work out the smallest design that joins them, and to write it down for Paul to approve.

## What exists today (verified at the planned-at commit)

**The side panel can only start at step 1.** `extension/src/tourList.ts:104-108`:

```ts
export type TourPanelMessage =
  | { type: 'tours/list'; refresh: boolean }
  | { type: 'tours/start'; setId: string; tabId: number | null }
  | { type: 'tours/steps'; setId: string };
```

**But playback can already start at any step.** `extension/src/playback/controller.ts`, `startNow` (line 1098):

```ts
    // A start on a later site's step waits on that site instead of the tour's start (X8).
    const firstIndex = targetedFrom(parsed.tour.steps, parsed.stepIndex);
    ...
        state: {
          ...state,
          index: parsed.stepIndex,
          furthest: parsed.stepIndex,
          status: 'armed',
        },
```

**Closing the tab forgets the run.** `controller.ts:1349-1360`:

```ts
    tabClosed: (tabId: number) =>
      serial(tabId, async () => {
        const rec = await load(tabId);
        if (!rec) return;
        if (rec.state.status !== 'done' && rec.state.status !== 'exited') {
          postWrongPageMiss(rec, rec.state);
          postEnd(rec, 'closed', rec.state.index);
        }
        await forget(rec);
      }),
```

Run state lives in `chrome.storage.session`, which is also emptied when the browser restarts.

**The server already stores where each person stopped.** Every run is posted to `webTourRunV1` and saved at `building_guided_learning_tours/{setId}/runs/{uid}` (`functions/src/webTourExtension.ts:665-682`), one doc per person per tour, with this shape (`:479-490`):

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

`v` is the tour version the run was on. A staff member with no SpartBoard account has no `uid` and no run doc.

**The panel cannot tell a tour is playing.** `controller.ts:1417` defines `isPlaying(tabId)`, and nothing outside tests calls it. The side panel shows no "playing now" state and no Stop.

**The link page, extension path.** `components/tours/web/WebTourHubPage.tsx:196-205` and the `OpenedTour` component (`:230-266`):

```tsx
void pingExtension().then(async (status) => {
  if (cancelled) return;
  if (!canOpenWebTours(status)) {
    setOpen('fallback');
    return;
  }
  const result = await openWebTour(setId);
  if (!cancelled) setOpen(result.ok ? 'open' : 'fallback');
});
```

`OpenedTour` renders `webTourHub.openedTitle`, an optional "start failed" line and one "Start again" button. Any failure of `openWebTour` (the tour needs a newer extension, the account has no access) falls through to `'fallback'` without showing the reason.

The message it sends has no step index (`components/tours/web/extensionProtocol.ts:160-164`):

```ts
/** Protocol 8, staff only: the extension loads the published tour itself and opens it. */
export interface WebTourOpenMessage {
  type: 'web-tour/open';
  setId: string;
}
```

**The link page, full path.** The `Hub` component in the same file (from about line 340) loads the tour itself, watches the extension over a port (`watchWebTour`), and renders `PlayControls` with Resume (`:775-830`), a step checklist, and `StepsView` with Walk through and Print. Its Resume comes from port events:

```tsx
const resumeAt =
  play.kind === 'closed' || play.kind === 'exited' ? play.index : null;
```

It needs a SpartBoard sign-in, because it reads the tour from Firestore. The extension path exists so staff need not sign in to SpartBoard.

**The in-app pattern for a saved position.** `components/tours/tourResume.ts` keeps `{ setId, index, addedIds }` in `sessionStorage` and offers the tour back after a reload.

## Decisions that already bind the design

From `docs/plans/CHROME_EXTENSION.md` and `docs/plans/shipped/WEB_TOURS_HELP_PANEL.md`. Do not propose anything that contradicts them; if the best design needs to, say so as a question for Paul.

- The extension holds no Firebase login or SDK. It talks to SpartBoard through HTTPS functions with a Google token (`webToursListV1`, `webTourLoadV1`, `webTourRunV1`).
- The extension never clicks, types or submits on other sites. Resuming must not replay the earlier steps for the teacher; it starts the tour at a step and the teacher gets the page there themselves.
- Protocol changes are additive. `EXTENSION_PROTOCOL_VERSION` is bumped for a new message or field, and the page only uses what the installed extension reports. Extensions already installed keep working.
- Nothing is stored on the visited site. Extension storage (`chrome.storage.local` / `.session`) is fine.
- New on-screen controls in the SpartBoard app need a tour anchor; the `/tour` page is exempt (`no-tour-anchor: the /tour page is outside the board`).

## What to produce

Write `docs/plans/WEB_TOUR_RESUME.md`, in the style of `docs/plans/WEB_TOURS_CROSS_SITE.md` (read that file first: goal, starting facts, numbered decisions, slices, out of scope). Keep it under about 120 lines. It must answer the following.

### Part 1: Resume from the side panel

1. **Where the position is kept.** Compare at least these two and recommend one:
   - _In the extension_ (`chrome.storage.local`, written when a run ends unfinished): works with no SpartBoard account and offline, but only on that device.
   - _From the server's run doc_ (returned by `webTourLoadV1`, or by `webToursListV1` for the caller's own runs): follows the teacher to another device, but costs a read, and people without a SpartBoard `uid` have none. Check what `webToursListV1` reads today (`functions/src/webTourExtension.ts` from line 626) and say what each option adds in Firestore reads per panel open. Backlog item AB-56 already wants that function to read less, so do not make it read more per tour without saying so.
2. **When a saved position is dropped.** At least: the tour was republished (the run's `v` differs from the published version), the tour finished, or the position is older than some limit. Propose the limit.
3. **What resuming does at a step on another page.** The tour may be at a step whose page the teacher is no longer on. Read `startNow` and `targetedFrom` and describe exactly what the teacher sees when Resume starts at step 9: which address opens, and what happens if step 9's page needs a state the earlier steps created (an open dialog, a draft assignment). Recommend whether Resume should back up to the first step on that page, or start at the exact step and rely on the existing "This step is on another page" and picture fallbacks.
4. **The panel's wording and layout.** Where "Resume at step 9" appears (the tour's row, the steps pane, or both), and what Start does when a position exists. Give the exact strings; follow `.claude/rules/ui-copy.md`.
5. **Playing now.** Whether the panel should show the tour that is playing in the current window, with its step and a Stop button, using `isPlaying` or by reading the run record. Say what it costs and whether it belongs in the first slice.
6. **The message change.** The exact new field on `tours/start` (for example `stepIndex?: number`) and how `parseTourPanelMessage` validates it.

### Part 2: The tour link page

1. **What the page shows after the extension opens the tour.** Options to compare:
   - Keep the extension path and enrich `OpenedTour` with what the extension can tell it over a port (progress, Resume), without a SpartBoard sign-in. Check what `watchWebTour` in `components/tours/web/extensionClient.ts` needs, and whether a port works for a tour the extension loaded itself.
   - After the extension opens the tour, also offer the full `Hub` to people who are signed in to SpartBoard, and the thin page otherwise.
     Recommend one, and say what a person with no SpartBoard account sees.
2. **Resume from the page.** Whether `web-tour/open` gains an optional `stepIndex`, at which protocol number, and what an older extension does.
3. **Refusals.** Today a refusal silently becomes the sign-in fallback. List each reason `openWebTour` can fail (`StartResult` in `extensionClient.ts`) and what the page should say for each. The hub already has strings for a wrong Chrome profile and for an old extension with an Update now button (`webTourHub.wrongProfile`, `webTourHub.needsUpdate`, `webTourHub.updateNow` in `locales/en.json`).
4. **No double counting.** The extension's own run recorder already logs these runs. State how the page avoids logging the same run twice if it starts watching.

### Part 3: Release

- Which parts need an extension release (and so a Web Store review) and which are page-only.
- Whether this needs its own feature flag. Web tours are already behind the `web-tours` preview flag (admins and tour authors only until Paul opens it), and an installed extension cannot be flagged. Recommend, and leave the choice to Paul.
- Slices, each one PR into `dev-paul`, ordered so that nothing ships to the page that an installed extension would reject.

### Questions for Paul

End the document with a short numbered list of the decisions only he can make, each with your recommendation. Expect at least: device-only or cross-device resume; exact step or first step on that page; flag or no flag.

## Commands you will need

| Purpose                     | Command                            | Expected                                                                   |
| --------------------------- | ---------------------------------- | -------------------------------------------------------------------------- |
| Read code                   | your file reading and search tools | n/a                                                                        |
| Check you changed only docs | `git status --short`               | only `docs/plans/WEB_TOUR_RESUME.md`, this plan file and `plans/README.md` |

Do not install, build, lint or run tests. Nothing here needs them.

## Git workflow

- Branch from `origin/dev-paul`: `git fetch origin dev-paul && git checkout -b improve/032-web-tour-resume-design origin/dev-paul`.
- One commit, message like `Design: resume a web tour and a fuller tour link page`.
- The PR targets `dev-paul`. Do not push or open a PR unless the person who gave you this plan told you to.
- Before writing into `docs/plans/`, list open PRs that touch `docs/plans/` (`gh api repos/OPS-PIvers/SpartBoard/pulls?state=open\&per_page=100`, then check each one's files if a title suggests web tours) and say in your report if one overlaps.

## Done criteria

- [ ] `docs/plans/WEB_TOUR_RESUME.md` exists and answers every numbered item above, each with a recommendation and the file and symbol it rests on.
- [ ] Every claim about current behaviour in it names a file and symbol you opened.
- [ ] It ends with the questions for Paul.
- [ ] `git status --short` shows no source file changed.
- [ ] `plans/README.md` status row for this plan updated to DONE, with the path of the design document.

## STOP conditions

Stop and report back if:

- A resume feature already exists in the extension (search `extension/src` for `resume` first).
- The run doc no longer has `furthest` or `v`, or `startNow` no longer honours `stepIndex`.
- The best design you can find breaks one of the binding decisions above. Write up the conflict instead of choosing.

## Maintenance notes

- Once Paul answers the questions, the build is a normal feature: it follows the design document, not this plan.
- Related backlog items the design should mention but not absorb: AB-56 (the tour list function reads every step) and AB-208 (step counting disagrees between the extension and the public link).
