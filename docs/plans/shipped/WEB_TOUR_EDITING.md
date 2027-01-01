# Web tour editing and checking that never leaves you guessing

Goal: an author can change any step in the middle of a web tour, and check a whole tour, without hunting for the next click. The website comes to the front when it is needed, already at the right step, with the controls on the page; SpartBoard comes back when the job is done. It has to work for a first tour with no guidance and for someone's fiftieth.

Agreed with Paul on 2026-11-29 in a grilling session (19 questions). Decisions below are settled unless marked open. It builds on [WEB_TOURS_UX.md](WEB_TOURS_UX.md) and [WEB_TOURS_CLAUDE.md](WEB_TOURS_CLAUDE.md), and reverses one rule from each of [CHROME_EXTENSION.md](../CHROME_EXTENSION.md) and WEB_TOURS_CLAUDE.md C12; see [ADR 0013](../../adr/0013-an-authors-check-presses-real-controls.md).

**Code references** were taken at `dev-paul` `05d7cef`. Symbol names are authoritative; line numbers are hints.

## Starting facts

- **List chips only open the editor.** `WebToursPage` wires `onEdit={edit}` and `onCheck={edit}`; the "Check tour" tooltip says it plays the tour on its website. Nothing starts a check on opening.
- **No way to check again.** After a passing check the main button becomes Publish, then a disabled Published (`tourMainAction.ts`). The editor has no other Check control.
- **Fix on site needs the side panel, and nothing says so.** `fixOnSite` (`WebTourEditor.tsx`) posts `recorder/repick` and calls `window.open` on the Step page, a new tab every click. The status line says "Click the right control on the site to fix step N", but a pick is recorded only after the author opens the side panel and presses "Pick on this page" (`extension/src/recorder/worker.ts`, `SidePanel.tsx`). No code opens the panel. WEB_TOURS_UX.md says Fix on site "puts the side panel in pick mode"; the code doesn't.
- **Nothing puts the site at step N.** Fix on site and Retake open the step's own page; Record from here opens nothing. A Target inside a menu or dialog is not on screen.
- **Nothing returns to SpartBoard.** After Send fix, Save or a finished check the author switches tabs by hand.
- **Record from here takes three more clicks and can land in the wrong place.** Send N steps, Save to, Save. Steps go after the step selected when Record was pressed, while the banner says "New steps go after the selected one."
- **Moving a step is drag only**, on a grip hidden until hover (`TourEditorShell.tsx`). No Move up or down, no duplicate, no insert before.
- **Delete step has no confirmation and no toast.** Undo in the header is the only way back.
- **A check is driven by hand.** The author presses Next on every step and Next does not click (C12), so a Target behind a menu reads "Not found" unless the author clicks the real control.
- **Type and Choose steps store no value**, so nothing can fill them in.
- **Silent failures.** A blocked popup and a non-staff Chrome profile both fail Fix on site with no message.

## Decisions

### Outline (shared with the Live tour editor)

- **E1. The grip is always visible.**
- **E2. Each row has a ⋯ menu:** Move up, Move down, Duplicate, Add step before, Add step after, Record from here, Check from here, Delete. Record from here and Check from here show for Web tours only. Live tours get the rest through the shared `TourEditorShell`; nothing else in this plan changes the Live tour editor.
- **E3. Delete shows an Undo toast.** No confirm dialog.

### Getting to the site

- **S1. One site tab per tour.** Fix on site, Retake, Record from here and Check reuse the tour's site tab and bring it to the front, instead of a new tab per click.
- **S2. Play up to the step.** The extension plays the tour on the site and stops at the step being worked on, so menus, dialogs and typed values are really there.
- **S3. Resume.** If the tour's tab is still on a run and behind the wanted step, the run resumes from there. Otherwise, or on **Start over**, it reloads the start page and plays from step 1.
- **S4. A broken step on the way is fixed in place.** "Step 7 can't be found, and step 12 comes after it. Pick it now." The author picks it and the run continues. **Get there myself** hands the site over to click through by hand, and the fix at step 12 still works.
- **S5. The controls are on the page.** A SpartBoard bar on the site (the **Page bar**) says what is happening and what to do, with Cancel, Skip and Done as the moment needs. Fix, Retake, Record from here and Check need no side panel. The side panel stays for starting a new recording.
- **S5a. A pick starts with a press on the bar.** The bar opens with **Pick the control**; nothing on the page is recorded before that press. The author needs those clicks to get a menu or dialog on screen, and the extension's rule that a page message never starts a capture stays true ([ADR 0014](../../adr/0014-a-pick-can-start-from-the-page-bar.md)). The bar sits at the foot of the page.
- **S5b. A pick from the bar is sent at once.** There is no review in the side panel first. The page is blurred with the saved blur settings before its picture, as in any recording; drawn blur boxes are added in SpartBoard's Blur tool, and Publish still asks about pictures.
- **S6. SpartBoard comes back.** After a fix or a retake the SpartBoard tab returns to the front on that step, with the new picture showing.
- **S7. Record from here lands live.** Each recorded step drops into the tour after the step the recording started from, as it is clicked; the Page bar counts them ("Added step 13"). One **Done** ends it and returns to SpartBoard with the new steps selected. Undo removes the whole batch. There is no Send, Save to or Save.

### Checking

- **K1. The list chips start.** "Check tour" opens the editor and starts the check in the same click. "Fix issues" opens the editor on the first problem step and takes the author to the site at that step (S2).
- **K2. Check is always there.** A Check tour control stays in the editor whatever the main button says, and **Check from here** on a row plays up to that step and checks the rest.
- **K3. The check walks the tour itself and presses real controls.** It stops only on a step that is Not found, Weak or Matches more than one, or on a step it must not press (K5). See ADR 0013.
- **K4. A problem is fixed where it is found.** The check pauses with "Pick the right control"; the author clicks it, the step gets its new Target and picture, and the check carries on. **Skip** leaves it for SpartBoard.
- **K5. Don't press during a check.** A per-step switch. SpartBoard turns it on when the control reads like Submit, Send, Delete, Save, Post, Pay or Publish; the author can change it. On such a step the check highlights the Target, confirms it was found, and waits for the author to press it or skip it.
- **K6. Check value.** A Type or Choose step has an optional "Use this when checking" value, kept with the draft and never published or shown to a learner. Set: the run fills it in. Blank: the run pauses for the author to do the step. The field says not to put a password in it; other authors of the tour can read it. The Claude connector doesn't return it.
- **K7. The ending.** SpartBoard returns to the front with one line, for example "14 steps found, 2 fixed on the site." If all passed, the main button is Publish or Publish changes. Nothing publishes by itself. If a problem was skipped, the first one is selected. The site tab stays open.

### First-timers

- **F1. A next-step line.** One sentence in the editor always says what to do next and why: Record steps, Write text, Check tour, Fix step 4, Publish.
- **F2. The Page bar is worded in full** at every moment; no state shows a control without saying what it is for.
- **F3. A Live tour of the editor**, offered the first time an author opens it and kept in the Help Center. The editor already registers `web-tour-editor.*` anchors. **Not built:** a Live tour can't play on `/web-tours` (see [F3: not built](#f3-not-built)).

### Release

- **G1. No new flag.** Paul chose to ship each slice straight to everyone who has Web tours, which sit behind `web-tours` (Admin, preview). Every current tour author gets each slice as it lands.
- **G2. Extension slices ask for the newer extension**, as cross-site steps already do, and bump `extension/manifest.json`.
- **G3. Protocol changes stay additive.** No Firebase in the extension; nothing stored on the visited site.

## Slices

Each is one PR into `dev-paul`.

1. **Editor only.** E1, E2 (Record from here uses today's recorder; Check from here waits for slice 4; Live tours get Move up, Move down, Add step after and Delete), E3, K1's Check chip, K2's permanent Check tour, and wording that tells the truth about today's Fix on site and where recorded steps go. No extension change.
2. **Page bar and the round trip.** S1, S5, S5a, S5b and S6 for Fix on site and Retake, on the step's own page, at protocol 17 (`PAGE_BAR_PROTOCOL`, extension 0.1.58). K1's Fix issues chip goes to the site when the opening step wasn't found and has no suggested fix. The editor says when the site couldn't be opened. An older extension keeps the side panel flow.
   Not built: F1 moves to slice 5, written with the editor's Live tour.
3. **Record from here on the Page bar.** S7 at protocol 18 (`RECORD_BAR_PROTOCOL`, extension 0.1.59): the bar opens with **Start recording**, each click lands in the tour after the step it started from, the bar counts them, and **Done** returns to SpartBoard with "N steps added." An older extension, or a tour with no page to open yet, keeps the side panel.
   Undo removing the whole batch came in slice 5. Selecting the batch on return is not built (the last step is selected).
4. **The check runs itself.** K3, K5, K6 and K7's return to SpartBoard, at protocol 19 (`AUTO_CHECK_PROTOCOL`, extension 0.1.60). ADR 0013 takes effect here. The editor sends the steps the check does itself (`press`); the frame that finds a step clearly shows it for 700 ms, does it, and the run moves on. A weak or missing step, a step set to **Stop for me**, and a Type or Choose step with no check value wait for the author as before. Only `web-tour/check` carries `press`: the editor strips it from a learner start and the extension ignores it there.
   4b. **The check says why it stopped, and a missing step is fixed where it stopped.** K4 and K7's summary line, at protocol 20 (`PICK_IN_CHECK_PROTOCOL`, extension 0.1.61).
   - A check plays in the tour's one site tab (S1), the tab its fixes and recordings use.
   - A found step the run leaves to the author says so on the tip: "The check stops here. Press it yourself, or press Next to skip it."
   - A step that is Not found, Weak or Matches more than one offers **Pick the right control**. That press starts the pick in the check's own tab, with the menu or dialog the earlier steps opened still there. The click fixes the step, and the editor runs the check again by itself (`recorder/recheck`), because a changed Target expires the old results (C13). The author stays on the site throughout.
   - The check ends with what it found: "All 14 steps found. 2 fixed on the site." or "12 of 14 steps found."
     4c. **Play up to a step, and Check from here.** S2, and K2's Check from here, at protocol 21 (`PLAY_TO_PROTOCOL`, extension 0.1.62).
   - Fix on site and Retake on any step after the first play the tour up to it: the fix waits (`play` on `recorder/fix`), a run starts with `stopAt`, hurries through the earlier steps (150 ms each instead of 700) and ends on the step's page, where the Page bar appears on the tab as it stands. Record from here does the same up to the step it records after, or to the tour's end.
   - Such a run is not a check: nothing is saved as a check run and SpartBoard is not brought forward when it ends.
   - **Check from here** on a row is a whole check that hurries through the steps before that row (`fastTo`). Every step is still checked, so it can pass the publish gate.
   - A tour that can't be played (no start page, an older extension) opens the step's own page as before.
     Changed from the decisions:
   - S3 (Resume) was left out of this slice and built straight after, at protocol 22 (`RESUME_PROTOCOL`, extension 0.1.63), when Paul asked why it had been skipped. The editor remembers the step the site tab is ready for: the one after a fix or a retake (the pick is a real click), the one after the last recorded step, or the one a cancelled run played up to. The next fix or recording resumes from there in the same page, or uses the tab as it stands when it is already at the step. A check, or anything that fails, forgets it. The Page bar offers **Start over** until the pick or recording starts, which plays from the tour's start page again.
   - S4: a step that can't be found on the way stops the run there, as a check would. The author presses it or Next and the run goes on to the step they asked for. Pick the right control there fixes that step and re-checks the tour; the original fix is asked for again afterwards.
5. **F1, and S7's one Undo per recording.** F3 was not built.

## Left for later

Built 2026-11-29 to 2026-11-30 in #6925 to #6930 and the PR after them. What is left is in the backlogs:

- **AB-439:** the rest of S4, words for a step the check couldn't do, typing checked on framework forms, and selecting a whole recorded batch.
- **PT-347:** the Web Store upload and Paul's run on a real site. Nothing here has been tried on a real site or a signed-in staff profile; every end-to-end run used the bench build on local test pages.

F1 is built as one sentence under the header that shows only when something is left to do. S7 is built except for selecting the batch: one Undo takes a whole site recording out.

## F3: not built

Checked on 2027-01-01. A Live tour can't play on `/web-tours`.

- The runner is mounted by the board (`LiveTourHost` in `DashboardView`), the substitute portal and the student pages. The `/web-tours` route renders `WebToursGate`, which mounts none of them. Its only dashboard context holds class rosters, which is not enough for `LiveTourRunner`.
- Run on the dummy backend: a two-step fixture tour played on the board. On `/web-tours` the same start event did nothing, although the `web-tours.new` anchor was on the page.
- A tour can't be carried over from the board. The Help Center's Web tours links open a new tab with `noopener`, and a running tour is kept in that tab's `sessionStorage`.

Building it means mounting the runner on `/web-tours` with a stand-in dashboard (as `StudentTourLayer` does), adding a control there that starts the tour, and offering it on first open. The last two are changes authors see.

## Notes

- **Whether a page click can open the side panel** no longer matters for these flows (S5), so it is not being looked into.
- **How "reads like Submit" is decided** (K5): whole words in the control's name, in English: submit, send, delete, remove, save, post, assign, pay, publish, purchase, buy, confirm, archive, invite, share, reset, unenroll, drop (`stopsForAuthor` in `handoff.ts`). The author's own choice on the step wins either way.
- **Slices 2 to 4 need the fixture site** (`components/dev/WebTourFixtureSite.tsx`) to grow a menu, a dialog and a form with a submit, so each is tested end to end.
