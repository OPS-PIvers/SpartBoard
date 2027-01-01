# Resume a web tour, and a tour link page that shows the tour

Goal: a teacher who closes a web tour's tab at step 9 of 14, or restarts Chrome, can pick it back up from the extension's side panel or from the tour's link, and the `/tour/{setId}` page shows where the tour stands instead of a title and one "Start again" button.

Drafted from plan 032 on 2026-11-28; approved by Paul 2026-12-24 (answers at the end of the file). It builds on [WEB_TOURS_HELP_PANEL.md](WEB_TOURS_HELP_PANEL.md) and [WEB_TOURS_CROSS_SITE.md](WEB_TOURS_CROSS_SITE.md), and keeps their binding rules: no Firebase in the extension, no clicks or typing on other sites, additive protocol changes, nothing stored on the visited site.

**Code references** were taken at `dev-paul` `83c92a6bb`. Symbol names are authoritative; line numbers are hints.

**Built (2027-01-01):** all three slices. By slice 2 the protocol had reached 24 and `RESUME_PROTOCOL` (22) already meant the editor's check resume, so this plan's "protocol 17" shipped as **25**, `SAVED_STEP_PROTOCOL`. Read every "17" below as 25. What slice 2 settled:

- `web-tour/saved` answers `saved: { stepIndex, steps, resumeAt } | null`. `resumeAt` is where R3 lands for a page, which has no tab on the tour's site, so the button label uses it ("Resume at step {resumeAt + 1}"). The page sends `stepIndex` back on `web-tour/open` unchanged.
- A `stepIndex` counts only while the saved position's version is the version the extension loads. Otherwise the tour starts at step 1.
- Step 1 is never kept as a position. `web-tour/open` with no `stepIndex`, which is all a page below 25 sends, starts at step 1 and drops the position.
- The panel offers Resume only once the tour has stopped. `web-tour/saved` also answers while it plays.

What slice 3 settled:

- A `web-tour/saved` reply that is missing or malformed counts as no position, so the page opens the tour as it does today.
- With a position and no tour open yet, the page's heading is "Step 9 of 14". `web-tour/saved` carries no title.
- After a close or a stop the page asks `web-tour/saved` again, so its Resume button uses the extension's own `resumeAt`.
- If the tour is still playing when the page reloads, the port's replay hides Resume and the page follows the tour.

## Starting facts

- **The panel only starts at step 1.** `TourPanelMessage` `tours/start` carries `setId` and `tabId` (`extension/src/tourList.ts`). The worker's `openPublished` (`extension/src/serviceWorker.ts`) calls `openedTour`, which always builds `stepIndex: 0` (`extension/src/playback/openTour.ts`).
- **Playback can start anywhere.** `startNow` (`extension/src/playback/controller.ts`) arms the tour at `parsed.stepIndex`; `toPlayback` clamps it to the last step (`startMessage.ts`).
- **Nothing outlives the tab.** `tabClosed` posts `web-tour/closed` with the step index and then `forget`s the tab record. Tab records and the extension's own run (`createRunRecorder`, key `wt:run:{setId}`) live in `chrome.storage.session`, which Chrome empties on restart. `chrome.storage.local` holds only the tour list (`wt:list`).
- **The server keeps one run per person per tour.** `webTourRunV1` writes `building_guided_learning_tours/{setId}/runs/{uid}` as `StoredRun` (`v`, `startedAt`, `furthest`, `done`, `exit`, ...) in `functions/src/webTourExtension.ts`. A caller with no SpartBoard account has no `uid` and gets `{ recorded: false }`.
- **The tour list reads every web tour once per call.** `webToursListV1` runs one query over `building_guided_learning_tours` where `set.surface == 'web'`, selecting the header fields plus `listing`. A doc whose `listing` is missing or stale has its steps read as a fallback, and the summary is then written back. The panel calls it each time it opens (`PanelShell`, `tours/list` with `refresh: true`) and on a 6-hour alarm (`TOUR_LIST_REFRESH_MINUTES`).
- **A resumed run need not count twice.** `startTourRunLog` (`components/tours/tourRunLog.ts`) continues a `from` run of the same version and keeps its `startedAt`; `countRun` (`functions/src/tourCounts.ts`) counts a play only for a new `startedAt`.
- **Where a start lands.** `startNow` always navigates the tab to the tour's `startUrl`, even when `openPublished` reuses the current tab because it is on the tour's site. The armed tour leaves `armed` on that page (`leavesArm`), and `reducePlayback` (`progress.ts`) then sets step 9 to `seeking` if the page matches its `urlPattern`, else `wrong-page`: "This step is on another page. Open it to continue." (`tours.webOtherPage`) with step 9's picture. **Take me back** is not offered, because `takeBackFor` picks only from pages this run visited. If the teacher then opens step 9's page, or a page up to three steps ahead (`LOOKAHEAD_STEPS`), the tour catches up. Starting at a Message step shows it at once (X7); `targetedFrom` picks the first targeted step at or after the index, and a step on another site opens that site instead (X8).
- **`isPlaying(tabId)` has no caller** outside tests.
- **The link page's extension path.** `WebTourHubPage` pings, and on protocol 8 or later (`canOpenWebTours`) sends `web-tour/open` and renders `OpenedTour`: a title and "Start again", which sends `web-tour/open` again. Any failure becomes `'fallback'`, the signed-in `Hub`.
- **Why a start fails is lost.** The handler answers `web-tour/open` with `error: 'unavailable'` whenever `openPublished` failed (`extension/src/handler.ts`), whatever the `ApiFailure` (`signed-out`, `no-access`, `not-set-up`, `not-found`, `offline`, `needs-update`). `openWebTour` (`components/tours/web/extensionClient.ts`) adds `'no-reply'` (no answer in 60 seconds). The handler can also return `unsupported`, `invalid` or `refused` (a non-staff profile).
- **Messages have exact keys.** `parseExtensionMessage` rejects a message whose keys differ from its spec, so today's extension answers `invalid` to a `web-tour/open` with an extra field. Optional fields need a spec change. `EXTENSION_PROTOCOL_VERSION` is 16.
- **A port follows any tour by set id.** The worker's `post` sends every progress post to each port watching that `setId`, however the tour was started, and `replay` catches a late watcher up (`serviceWorker.ts`). `watchWebTour` needs only the set id and protocol; the port is staff-only. The events carry `stepIndex` but no step count or title.
- **Only a page that starts a run logs it.** `Hub` logs only when `startedHere` or `readSavedRun` holds a run this tab saved. An extension-opened tour is logged by the extension's run recorder (`runs.begin` in `openPublished`); a page handoff calls `runs.forget`.

## Decisions

### Resume from the side panel

- **R1. The position is kept on the device.** When a run started by the extension (`web-tour/open` or the panel) ends unfinished, or moves to a new step, the run recorder also writes `wt:resume:{setId}` to `chrome.storage.local`: `{ v, index, at, run }`, where `run` is the `TourRun` it already keeps. This adds no Firestore reads, works for staff with no SpartBoard account, and survives a restart, since it is written at each step rather than only at the close. Reading the server's run doc instead would add one read per tour per list call in `webToursListV1` (100 tours, 100 more reads on every panel open, against AB-56), or one read per Start in `webTourLoadV1` but nothing to show on the row before Start, and nothing at all for people without a `uid`. Cross-device resume can be added later through `webTourLoadV1` alone (Q1).
- **R2. When it is dropped.** On `web-tour/done`; when the listed tour's `version` (its `publishedAt`, `parseTourList`) differs from the saved `v`; when the tour drops out of the list; when it is older than **14 days**; and when the teacher presses Start over. Leaving with **Stop the tour** still keeps it, as the hub's Resume does after an exit.
- **R3. Where Resume lands.** If the panel's current tab already matches the step's `urlPattern`, the tour starts at that exact step in place, with no navigation. Otherwise it backs up to the **first step of the run of consecutive steps that share that step's `urlPattern`**, and opens that step's `openUrl` when set, else the tour's `startUrl` as today. Backing up within one page recreates a dialog the earlier steps opened. The teacher still does each click; the extension replays nothing. A state made on an earlier page, such as a draft assignment, is not recreated. The tour shows `wrong-page` with the step's picture, and catches up once the teacher opens the page. The label states the step it will start at. Exact step every time is the alternative (Q2).
- **R4. Panel wording.** On a tour's row the subtitle reads "14 steps · Stopped at step 9", and its one button reads **Resume** (`aria-label` "Resume {title} at step 7"). In the steps pane (`TourStepsPane`), the primary button reads "Resume at step 7" and the secondary button reads **Start over**, which starts at step 1 and drops the position. These are the hub's `webTourHub.resume` and `webTourHub.startOver` wordings. With no position the panel is unchanged.
- **R5. Playing now: not in the first slice.** Showing the playing tour with its step and a Stop button needs a new `tours/playing` panel message that reads `TABS_KEY` and the tab records, a push to the panel on every step change, and a Stop path into `overlayAction('exit')`. It is about as much work as R1 to R4, and the overlay already has Stop. Plan it after resume ships.
- **R6. The message.** `tours/start` gains `stepIndex?: number`. `parseTourPanelMessage` accepts it only when `Number.isInteger(stepIndex) && stepIndex >= 0 && stepIndex <= 500` (`MAX_RUN_STEP`), and `openPublished(setId, tab, stepIndex)` passes it to `openedTour`, which clamps as `toPlayback` does. The worker, not the panel, applies R3, because it has the steps and the tab. `runs.begin` takes the saved `run` as `from` when its `v` matches, so the play is not counted twice. This message never leaves the extension, so it needs no protocol number.

### The tour link page

- **L1. Keep the extension path; enrich `OpenedTour`.** After `web-tour/open` succeeds, the page opens `watchWebTour(setId, ...)` and shows "Step 9 of 14", the closed, exited and done lines (`webTourHub.closed`, `exited`, `done`), and **Resume at step N** with **Start over** once the tour's tab closes. The port already works for a tour the extension loaded itself. The page needs the count and title, so at protocol 17 the `web-tour/open` reply adds `title` and `steps` beside `tabId`; older pages ignore them. A person with no SpartBoard account sees exactly this page; nothing needs a sign-in. Offering the full `Hub` to signed-in people as well would read the tour and every picture a second time, and would put a second run logger beside the extension's, for a step list the side panel's steps pane already shows.
- **L2. Resume from the page, protocol 17.** A new `RESUME_PROTOCOL = 17` bumps `EXTENSION_PROTOCOL_VERSION`. `web-tour/open` gains optional `stepIndex` (the spec grows an optional-field list). A new staff-only `web-tour/saved` `{ setId }` answers `{ ok: true, saved: { stepIndex, steps } | null }` from R1's record. At 17 the page asks `web-tour/saved` first. With a position it shows Resume and Start over and opens nothing; otherwise it opens the tour as today. Below 17 the page sends neither and behaves as today, since an older extension would answer `invalid` or `unsupported`.
- **L3. Refusals.** At protocol 17 the error reply adds `why` (the `ApiFailure`) beside `error: 'unavailable'`. The page then says:
  - `not-found`: the existing `webTourHub.unavailableTitle` and `unavailableBody`.
  - `needs-update`: the hub's `NeedsUpdate` component, which shows **Update now** (`webTourHub.updateNow`).
  - `no-access`: "Web tours aren't available for your account yet."
  - `signed-out`: "Sign in to Chrome with your Orono account to play this tour."
  - `not-set-up`: "Web tours aren't set up yet."
  - `offline`: "The tour couldn't open. Check your connection and try again." with **Try again**.
  - `refused`, `unsupported`, `invalid`, `no-reply`, and `unavailable` with no `why` (below 17): fall back to the signed-in `Hub` as today. It has its own `wrongProfile` and `oldExtension` lines.
- **L4. No double counting.** The enriched `OpenedTour` never creates a `TourRunLog`: it only reads port events. The extension's run recorder logs the run, and continues it on a Resume (R6). The fallback `Hub` mounts only after `web-tour/open` failed, so no extension run exists to double. `Hub`'s own Resume goes through a page handoff, which calls `runs.forget`, so only the page logs it.

### Release

- **G1. What needs an extension release.** R1 to R4, R6, protocol 17, `web-tour/saved`, the optional `stepIndex`, and the `why` and count fields all ship in the extension and wait for Web Store review. L1's progress line, and L3's fallback for the codes that exist today, are page-only: they use protocol 8 messages.
- **G2. No new flag (recommended).** Web tours sit behind `web-tours` (Admin, preview), and `webToursListV1` lists tours only to callers that flag admits, so no teacher sees Resume until Paul opens it. An installed extension can't be flagged, and resume restores behaviour the in-app runner and the hub already have. Paul decides (Q3).

## Slices

Each is one PR into `dev-paul`.

1. **Page only.** L1's progress line and Start over on `OpenedTour` through `watchWebTour`, and L3's fallback for today's codes. Nothing new is sent to the extension.
2. **Extension, protocol 17.** R1, R2, R3, R4, R6, `web-tour/saved`, optional `stepIndex` on `web-tour/open`, `why` on refusals, `title` and `steps` on the open reply, with tests for each drop rule and for a restart between steps. Bump `extension/manifest.json`.
3. **Page at 17.** The Resume button on `OpenedTour`, `web-tour/saved` before the automatic open, and L3's full refusal list, each gated on the protocol the ping reports. It can merge after slice 2 merges; it sends nothing to an extension below 17.

Slice 2 before 3, so the page never sends a field an installed extension rejects.

## Out of scope

- Cross-device resume through the server's run doc (Q1).
- Playing now and Stop in the panel (R5).
- The panel navigating a tab that is already on the start page (left out in plan 032's audit), apart from R3's resume case.
- AB-208 (the extension and the public link count steps differently), which keeps its own brief. This design adds no reads to the list function.

## Answers

Paul approved the recommended answer to each question on 2026-12-24.

1. **Device only or across devices?** Recommended: device only (R1). It adds no reads and works for staff without a SpartBoard account. Cross-device can follow, through `webTourLoadV1` only.
2. **Exact step, or the first step on that page?** Recommended: the exact step when the teacher is already on its page, otherwise the first step of that page's run (R3).
3. **Flag or no flag?** Recommended: no new flag; `web-tours` already gates who sees tours (G2).
4. **How long is a position kept?** Recommended: 14 days (R2).
5. **Does Stop the tour keep the position?** Recommended: yes, as the hub's Resume does after an exit (R2).
