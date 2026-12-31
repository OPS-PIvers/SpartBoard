# Web tour health: one summary per tour, and an alert when a published tour starts failing

Goal: when a site changes and a published web tour's step stops being found, the people responsible hear about it without opening the Web tours page, and that page reads one small summary per tour instead of every teacher's run.

Drafted from plan 033 on 2026-11-28; approved by Paul 2026-12-24 (answers at the end of the file). It builds on [WEB_TOUR_AUTHORS.md](../WEB_TOUR_AUTHORS.md) (one shared library, authors are not admins) and on C16 in [WEB_TOURS_CLAUDE.md](WEB_TOURS_CLAUDE.md) (when a step is flagged).

**Code references** were taken at `dev-paul` `83c92a6bb`. Symbol names are authoritative; line numbers are hints.

## Starting facts

- **Runs.** Each person's latest run of a tour is `building_guided_learning_tours/{setId}/runs/{uid}`, `StoredRun` in `functions/src/webTourExtension.ts`: `v` (the published `publishedAt`), `startedAt`, `done`, `misses` and `weak` (step ids, and `stepId:clue` entries). The extension writes it through `webTourRunV1`, and the `/tour` page writes it directly (`writeTourRun`, `components/tours/tourRuns.ts`, rule `validRun`). A run in progress rewrites its doc at most every 30 seconds (`TOUR_RUN_WRITE_INTERVAL_MS`), so a run doc's trigger fires that often while a teacher plays.
- **One trigger already reads every run write.** `tourRunCounter` (`functions/src/tourCounts.ts`) turns `runCountDelta(before, after)` into increments on `stats/counts`, and returns early when nothing changed. AB-215 notes that this one doc is contended on busy tours.
- **"Failing" is client code.** `webFieldStatsOf(runs, version)` counts, per step, the runs of that version that missed it and its weak entries (`parseWeak`). `webStepState` flags a step when misses + weak > `ALERT_AFTER_RUNS` (1), as `missed` if any run missed it, else `weak` (`components/tours/web/webTourHealth.ts`). `functions/src/mcp/webTourFixes.ts` already hand-copies `parseWeak` as `weakStepId`.
- **What a list row reads.** `WebTourRow` (`components/tours/web/WebTourList.tsx`) calls `usePublishedTour` (one listener on the published doc, plus one shared `TOURS_META_ID` listener, `components/tours/publishedTours.ts`), `usePublicLinkControls` (one listener, `watchPublicLink` in `publicLinkStore.ts`), `useTourCounts` (one listener on `stats/counts`, for published tours only) and `useWebTourField` (`webTourStatus.ts`: `loadTourRuns` reads every run doc once). The page also listens to every draft (`watchWebTourDrafts`, one listener). Rows report `RowFacts` up for the filters, so hidden rows stay mounted.
- **The editor needs full runs.** `WebTourEditor` calls `loadTourRuns` for `runSuggestions`, the one-press fixes.
- **Rules already cover a sibling doc.** `match /stats/{doc}` allows read to `isAdmin() || authorOfWebTour()` (`firestore.rules`), so `stats/health` needs no new rule, and the rule allows a query of the whole `stats` subcollection. The published query (`allow list` for district staff and admins) and `admin_settings/tour_public_links/tours` (`allow read: if isTourAuthor()`) can also be read as collection queries under today's rules.
- **Who made a tour.** Drafts (`building_web_tours/{setId}`) carry `authorUid` and `authorName` (`authorOf`, `components/tours/webTours.ts`), but no email. The published copy has `publishedBy` (a uid, rewritten on each publish, `publishWebTour`). `provenGoogleEmailForUid` (`functions/src/mailRecipients.ts`) turns a uid into a checked address.
- **How email is sent today.** Functions write a doc to the `mail` collection, and the `firestore-send-email` Firebase extension (`ext-firestore-send-email-processqueue`, `docs/wide-distro-plan.md`) delivers it. `groupReminderEmails` (`functions/src/groupReminderEmails.ts`, the "group email alerts") does this on a 5-minute `onSchedule`, uses `create()` with a fixed id so a retry never sends twice, and checks a kill switch (`admin_settings/group_reminder_emails`) and two flags. No function `defineSecret` is involved: the mail server's login belongs to the extension's own settings in the Firebase console, outside the repo. Clients cannot write `mail` (`plcWeeklyDigest.ts`).
- **No in-app notification centre.** The closest surfaces are `ImportInboxNotice` (`components/layout/`) and the What's New badge. The Web tours page already has a **Needs fixes** status filter (`FILTERS` in `WebToursPage.tsx`, value `issues`).
- **Where a link lands.** `/web-tours?edit-web-tour={setId}` opens the editor (`EDIT_WEB_TOUR_PARAM` in `tourLinks.ts`, read once in `WebToursPage`). There is no step parameter. The page can open at a step (`setOpen({ set, stepId })`, passed as `initialStepId`), but only from a row's Fix issues button. `WebTourEditorHost` forwards an old `/?edit-web-tour=` link and drops any other parameter.
- **No web tour health or alert exists.** The only scheduled tour job, `tourAnchorSweep.ts`, covers live tours. `tourHealth` in `functions/src/mcp/glLiveTour.ts` is for live tours too.

## Decisions

### The summary

- **H1. `stats/health`.** At `building_guided_learning_tours/{setId}/stats/health`: `v` (the version it describes), `runs` and `done` (runs of `v`, finished runs of `v`), `steps: { [stepId]: { misses, weak } }` (nonzero steps only, at most 200: a tour's step cap, `MAX_STEPS`), `alerted: string[]` (step ids already reported for `v`, H6), and `updatedAt`. It holds counts, not states, so changing `ALERT_AFTER_RUNS` needs no rewrite. About 12 KB at most.
- **H2. Written by `tourRunCounter`.** The trigger already runs on every run write; a sibling trigger would double the invocations, which run every 30 seconds per playing teacher. It works out whether the write changed this person's contribution to the version: first run of the version, a new or a dropped id in `misses` or `weak`, or `done`. Most interval writes change nothing and return. When something changed, it recomputes the summary in a transaction: read the published tour's `publishedAt` and `stats/health`, query `runs` where `v == publishedAt`, rebuild the counts with the shared rule (H3), and write. Recomputing is right under retries, out-of-order events, and a second run that no longer misses a step: the old doc is gone, so nothing needs subtracting. A new version replaces `v` and starts every count from that version's runs. A run doc with an older or made-up `v` never moves the summary, because `v` comes from the published tour, not the run (built 2026-12-28: a run's `v` is whatever a staff client writes). Cost: one query of R docs per changing write, about three per run. It is a different doc from `stats/counts`, written a few times per run, so AB-215's contention on the counter is unchanged; the counter's own sharding stays in AB-215. The health step sits in its own try, so a failure there never retries the increments.
- **H3. One rule, generated.** Move the pure part (`parseWeak`, `ALERT_AFTER_RUNS`, and a counts-based `stepStateOf(misses, weak)` that `webStepState` then calls) into an import-free `components/tours/web/webTourHealthRule.ts`. A test generates `functions/src/webTourHealthRule.gen.ts` from it and fails when the copy differs, as `tests/focusSharedCopy.test.ts` does for `utils/focus/`. `webTourFixes.ts` drops its hand copy for the generated one.
- **H4. The list reads the summary.** Each row replaces `useTourCounts` and `useWebTourField` with one listener on its `stats` subcollection, which returns `counts` and `health` together. Rows then show status from `health` when `health.v` equals the published `publishedAt`, and "no runs yet" when it doesn't, as `webFieldStatsOf` does today. With no `health` doc at all (no run since release), the row reads runs once, as today. A one-off backfill (H11) makes that rare. The editor keeps `loadTourRuns`.
- **H5. Then hidden rows unmount.** Move the facts the filters need to the page: one query listener on published web tours, one on `admin_settings/tour_public_links/tours`, and one `stats` listener per tour kept by the page. All three fit today's rules. Rows hidden by a filter then unmount.

For 100 tours with an average of 30 runs each:

|           | Listeners                                                         | Reads on opening the page                                                                                               |
| --------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Today     | 302: drafts 1, meta 1, published 100, public link 100, counts 100 | 3,400: drafts 100, meta 1, published 100, public link 100 (a missing record still costs a read), counts 100, runs 3,000 |
| H4        | 302: the counts listener becomes the `stats` listener             | 600: drafts 100, meta 1, published 100, public link 100, stats 200                                                      |
| H4 and H5 | 104: drafts, published query, public link query, 100 `stats`      | 500: as H4, less the meta doc and links that have no record                                                             |

### The alert

- **H6. A daily digest.** A new `webTourHealthDigest` `onSchedule` runs once a day, at 6:43 AM district time. It queries published web tours and reads each `stats/health`: about 200 reads a day for 100 tours. A step is reported when it is failing on the current `v` and not in `alerted`. The job adds it to `alerted` once the mail is queued, so each step is reported once per published version, and a bad afternoon makes one email the next morning. A republish clears `alerted`, because a new `v` starts a new summary. The mail id is `web-tour-health_{setId}_{v}_{date}_{uid}` with `create()`, so a rerun never sends twice.
- **H7. Who gets it.** The tour's creator (`authorUid` on the draft) and whoever published it last (`publishedBy`), one email each, through `provenGoogleEmailForUid`. Each must still pass the web tours gate: the same test as `defaultDeps().allowed` in `webTourExtension.ts`. A tour whose creator and publisher both fail it gets no email, and the list's Needs fixes count still shows it. Emailing every author would send each person every tour's problems.
- **H8. Email, plus a count on the page.** Email is the one channel an author sees without opening the Web tours page, and it reuses the `mail` path above with no new secret, about a day's work. The **Needs fixes** filter option also shows its count ("Needs fixes (3)"), for free once H5 lands. A marker on the extension's side panel (for `list.admin`, from `webToursListV1`) would need an extension release and a new list field. It is out of scope. There is no in-app notification centre to use.
- **H9. Where it lands.** The email links to `/web-tours?edit-web-tour={setId}&step={stepId}` for the first failing step. `WebToursPage` gains the `step` parameter, opening the editor with `initialStepId` and removing it from the address with `edit-web-tour`. `WebTourEditorHost` forwards it. The origin is the deployed site of the project the function runs in.
- **H10. Wording** (follows `.claude/rules/ui-copy.md`):
  - Subject: `A web tour needs a fix: {title}`
  - Body: "Some steps in {title} stopped working for staff who played it." Then one line per step: "Step 4, Open the Assign menu: not found in 3 of 5 runs." or "Step 9, Select a class: found only by a weaker match in 2 of 5 runs." Then "Open the tour to see the suggested fixes: {link}" and, in gray, "You get this email because you made or last published this tour."

### Release

- **H11. Order and old tabs.** The summary (H1 to H3) ships first and starts filling as runs arrive. A one-off backfill script (`scripts/cloud-run.sh`, dry run first) writes `stats/health` for each published web tour. The list change (H4, H5) can merge right after, because the list falls back to reading runs whenever `health` is missing. An open tab on the previous client keeps reading runs: no rule or run shape changes. The digest (H6 to H10) ships last.
- **H12. Flag.** The summary and the list change are internal and admin-only (Web tours is `web-tours`, Admin, preview): no flag. The digest emails authors, who are not admins, so it is author-facing. Recommended: a kill switch `admin_settings/web_tour_health_emails` in `config/rolloutSwitches.ts`, off in both projects, AND'd with the web tours gate that H7 already applies to each recipient. While `web-tours` is admin-only, only admins get email.
- **H13. Secrets.** None new. Check that the `firestore-send-email` extension is installed and configured in `spartboard-dev` before testing there. Its mail server login is set in the console, per project.

## Slices

Each is one PR into `dev-paul`.

1. **Summary.** H3's shared rule and generated copy; H1 and H2 in `tourCounts.ts`, with tests for a second run that drops a miss, a republish, an older-version write, a retried event, and an interval write that changes nothing. Then the backfill script.
2. **List.** H4, then H5 and the count on Needs fixes, with the fallback for a missing summary. Built 2026-12-30; a published or ready status stays hidden until the tour's summary or runs load.
3. **Digest.** H6 to H10: the scheduled job, the email builder (`escapeHtml` like `buildGroupAlertEmail`), the `step` parameter, and the kill switch. Built 2026-12-31 (`functions/src/webTourHealthDigest.ts`). The mail docs and `alerted` are written in one transaction, so a step is marked only when its mail is queued. Turning the switch on is PT-655.

## Out of scope

- AB-56 (store each tour's start host and step count at publish): the published query in H5 still reads whole published docs, as today; AB-56 shrinks them.
- AB-215 (shard the counter, and stop staff bumping their own counts): H2 adds no load to that doc.
- AB-28 (save a fresh picture with a suggested fix): the email links to the existing fixes.
- A side panel marker, alerts by chat, per-person email settings, and alerts for SpartBoard live tours.

## Answers

Paul approved the recommended answer to each question on 2026-12-24. The prod backfill (5) still needs his typed OK when slice 1 is on `main`.

1. **Who is alerted?** Recommended: the creator and the last publisher, while they still have web tours (H7). Other choices: every author, or admins only.
2. **Email or in-app?** Recommended: email, plus the Needs fixes count on the page (H8).
3. **Immediate or daily?** Recommended: a daily digest, at most once per step per published version (H6).
4. **Flag or no flag?** Recommended: a kill switch AND'd with the web tours gate, off in both projects (H12).
5. **Backfill on prod.** Run the one-off `stats/health` backfill (H11) after slice 1 reaches `main`? It needs your typed OK for the exact script and arguments.
