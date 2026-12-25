# Assigned work: one list, one page, the bell does the reminding

**Redesigned 2026-12-25.** Paul found the first build of this plan not intuitive enough for non-technical staff and picked a simpler design from three mockups (interactive version: https://claude.ai/artifact/5BwYR68YsDVs5dq9pgRVK7). It replaces the first build behind the same `assignment-page` flag, and the first build's code is deleted. Decision record: `docs/adr/0045-the-assigned-tab-lists-each-assignment-once.md`. The decisions marked "Replaced" below no longer hold. The bell reminder (B), make-up (M) and shared shells (P4) still do.

## The design (2026-12-25)

- **H1. The tab lists each active assignment once**, with one line per class inside it: its status, how many submitted, and Open, Monitor, Resume or Close. There is no class switcher, because an assignment is shared by its classes.
- **H2. Whole-assignment buttons sit beside the title**: Grade, or Import for a paper quiz. Assignments with an open class come first, then paused, then not opened. One never opened drops off after 30 days.
- **H3. Grading** (hidden when empty) lists closed work to grade or publish from the last 30 days. Each row has Grade or Publish, plus Dismiss, which can be undone. An assignment is never in both lists.
- **H4. All quizzes** is every assignment, newest first, with a search by title or student.
- **H5. An assignment opens to numbered steps**: Take quiz (one line per class), Grade, Publish scores. A kind shows only the steps it has. Results appears once someone has submitted. Everything else is in the ⋯ menu.
- **H6. Buttons are one width in fixed columns, and one color per meaning.** Green opens or resumes. Blue is only Grade and Publish. Everything else is outlined: Monitor, Close, Schedule, Import, Copy link, Dismiss. Labels are one word where possible and never repeat the class name, because the line already says it.

Approved by Paul 2026-12-03 (grill-with-docs session, cloud). Replaces the layout and status decisions of `docs/plans/shipped/ASSIGNED_TAB.md` (listed under "What changes from ASSIGNED_TAB" below); its model, compatibility and data decisions still hold. Decision record: `docs/adr/0018-assigned-work-is-one-list-in-date-order.md`. Mockups: https://claude.ai/artifact/U4z4YETjpbyhdhUogJi14j (boards R3 to R6 are the approved ones).

## Problem

Teachers testing the `assigned-tab` design called it "WAY too much going on". An audit of the Quiz Assigned tab found:

1. About 18 actions per row and its open panel, with overlaps: Pause in 2 places, Close in 3, Open in 3.
2. Seven button labels in seven tints, a red-tinted Grade (breaks R4), and a publish chip that is secretly a menu (breaks R2).
3. Rows that move when their status changes, so a teacher hunts for the quiz they just used.
4. Words that read as synonyms: Open and Ready, Closed and Finished, Scheduled and Not open yet.
5. Status shown a second time as badges in the Library.

It also lost capabilities the old tabs had: Stop sharing results with PLC (filtered at `assignedMenu.ts:15`), the monitor on a closed quiz, Copy link for normal assignments, and Reopen for chosen students unless every class is closed. R9's "Published scores…" item was never built, and Quiz passes no `meta`, so the sync pill and "Edited since assigned" are gone.

## Decisions

### List

- **L1. (Replaced by H1 to H4)** **One list, newest assignment first. Rows never move.** No groups, no Active or Finished sections. Old closed assignments sink by date.
- **L2. (Replaced by H4)** **Filters: Search, Class, and Show** (Everything, Open now, To grade, To publish). The list keeps its date order inside any filter.
- **L3. (Replaced: not in the new design)** **Select stays**, as a toolbar button. With rows picked: Close, Publish scores and Delete, each with Undo; Delete also confirms.
- **L4. The Library shows no status badges.** An assigned item shows one plain link in the Assigned tab's words ("Open for Period 2") that opens that assignment's page.

### Row

- **W1. (Replaced by H2)** **A row is the title and one sentence.** Clicking anywhere on it opens the assignment page.
- **W2. (Replaced by H6)** **A button shows only when something is due now**: "Open for Period 3" when that class is in session and not opened, "Close Period 1" when its bell has rung and it is still open. Otherwise no button.
- **W3. (Replaced by H5: the menu is on the assignment only)** **The row keeps a ⋯ menu**, the same whole-assignment menu as the page header, so common actions don't need the page.

### Words

- **V1. Teachers see three status words: Open, Paused, Closed.** Ready, Scheduled, Not open yet and Finished are gone from the UI (the code may keep Ready and Scheduled internally; D24's `closedAt` test still tells them apart).
- **V2. A class not opened yet has no status word.** The row says what happens next: "Opens Fri 8:05 AM", "Opens at different times", "Period 3 is in class now".
- **V3. Closed rows say what is left**: "12 students to grade", "scores not published", "scores published".
- **V4. Students' My Assignments** shows "Opens Fri 8:05 AM" when there is an opening time and "Upcoming" when there isn't. Replaces D22's "Not open yet".
- **V5. "Monitor" retires as a button word.** The place is the assignment page; its views are Students and Results.

### Assignment page

- **P1. (Replaced by H5)** **One page per assignment, in every state**, opened from its row. Class picker, then a Students / Results switch. On screen it shows only the assignment's title.
- **P2. (Replaced by H5)** **It opens on Students** while any class is open or not opened yet, and on **Results** once every class is closed.
- **P3. (Replaced by H5)** **The header shows the picked class's next action** (Open for Period 3, Pause and Close Period 2, Grade and Publish scores) and the same ⋯ menu as the row.
- **P4. It reuses today's monitor and results shells** (`components/widgets/QuizWidget/components/monitor/`, `results/`); see `.claude/rules/assignment-shells.md`.

### Assigning

- **A1. The When step's default stays Manual.**

### Bell reminder

- **B1. When a class's bell rings, one corner card on the board** lists every assignment still open for that class, each ticked: "Period 2 has ended. 2 assignments are still open for Period 2." Buttons: Keep open, Close for Period 2. With one assignment it names it ("Cells Quiz is still open for Period 2") and the button is "Close Period 2". It stays until answered and is announced to screen readers (`role="status"`).
- **B2. Keep open** stops cards for that class for the rest of the day. The row's "Close Period 2" button (W2) stays until the teacher acts.
- **B3. A class that closes by itself** on a scheduled end gets the same card with Schedule and Dismiss, leading to the make-up step.
- **B4. With no bell schedule**, there are no cards during the day. The next time the teacher opens a board, one card lists what is still open from before ("Still open from yesterday: Cells Quiz for Period 2") with Keep open and Close. Keep open there silences that assignment for good, which covers homework left open on purpose. Close stays in the row ⋯ and on the page. Replaces D11's pinned flag.

### Make-up after closing

- **M1. Closing a class with students who didn't submit asks next**: "Period 2 is closed. Select any students to schedule this assignment for a later time."
- **M2. Students who didn't start are ticked; students who started but didn't submit are unticked.** SpartBoard has no attendance data, so "absent" means "didn't start".
- **M3. Opens and Closes default to that class's next meeting.** One set of times applies to every ticked student; "Different time for each student" puts an Opens/Closes pair directly under each ticked student, as the Assign steps' per-student times do, with no repeated names. Buttons: Skip, Schedule.
- **M4. Schedule writes per-student passes** on the same assignment (`studentAccessFrom`, `studentAccess`, kept live by `passHold`), not a new assignment.
- **M5. Closing several assignments from one bell card** steps through the make-up prompt once per assignment that has students to schedule ("1 of 2").

### Every kind

- **K1. Quiz, Video Activity, Mini App, Guided Learning, Flashcards and Writing share all of it**: the list, rows, words, bell reminder, make-up step and assignment page. Each page shows only what that kind has: no Results view without scores or answers, no Grade or Publish without grading, no Reopen for a teacher-paced Video Activity run.

### Capabilities kept

Everything the old tabs and the `assigned-tab` design could do stays reachable from the row ⋯ or the page header: Close for all classes, Reopen… (everyone or chosen students, whatever the other classes' states, R7), Share results with PLC… and Stop sharing, Copy link, Student view, Settings, student links, Open app, Google Classroom, paper printing and importing, Published scores… with Unpublish (R9), Delete. The sync pill and "Edited since assigned" come back (pass `meta` for Quiz). "Move to Finished" is removed because Finished no longer exists.

## What changes from ASSIGNED_TAB

| ASSIGNED_TAB                                    | Now                                                 |
| ----------------------------------------------- | --------------------------------------------------- |
| D2 five class statuses                          | V1, V2: three words, plus "what happens next"       |
| D3, D5 Active or Finished derived               | Gone. A closed assignment is just closed (ADR 0018) |
| D7 Monitor button                               | V5, P1: the row opens the page                      |
| D8 main button always shown                     | W2: only when something is due now                  |
| D10 Move to Finished                            | Removed; Close for all classes stays in ⋯           |
| D11 pinned still-open flag                      | B1 to B4 bell reminder                              |
| D12, D13 Active/Finished sections, status sort  | L1 one newest-first list                            |
| D14, R1 to R5 row, chips, tinted buttons, panel | W1 to W3, L2                                        |
| D19 `assigned-tab` flag                         | Rollout below                                       |
| D22 "Not open yet"                              | V4                                                  |

Still holding: D1, D4, D6 (verbs), D9, D15, D16 (minus "Finished"), D18, D20 (minus the Finished bucket), D21, D23, D24, R6 to R10 (minus Move to Finished).

## Rollout

- **F1. A new preview flag, `assignment-page`** (label "Assignment page"): `GlobalFeature` id, `FEATURE_DEFAULTS` entry with `defaultAccessLevel: 'admin'`, `defaultEnabled: true`, `missingDocPublic: false`, `stage: 'preview'`, `afterLaunch: 'retire'`, the same `previewWidgets` as `assigned-tab`; also in `functions/src/featureMissingDoc.ts`. Admin path to open it: Admin Settings > Access > Previews > Assignment page > Public.
- **F2. The new flag wins.** With both flags on, the new design shows. To compare, switch `assignment-page` off and the `assigned-tab` design returns. No in-widget switch. With neither on, teachers keep today's three tabs.
- **F3. Quiz first.** Paul tries it on `spartboard-dev` and in prod; no teacher task test before the other five kinds. Then the other kinds in one PR (see PRs below).
- **F4. When `assignment-page` opens to everyone,** retire both flags together: delete `assigned-tab`'s design and the three-tab view, then this plan moves to `docs/plans/shipped/` with ASSIGNED_TAB.

## PRs

Three PRs. Everything is behind the admin-only flag, so no teacher sees a half-built state.

1. **Quiz, end to end.** The `assignment-page` flag (F1, F2); the helper changes (drop the Active/Finished bucket, add "what happens next" V2, "what is left" V3, the due-now button W2 and the open-after-bell test the row and the bell reminder share); the list and row (L1 to L4, W1 to W3) with tour anchors; the assignment page (P1 to P4) on the shared monitor and results shells; My Assignments words (V4). Paul tries this on `spartboard-dev`.
2. **Bell reminder and make-up** (B1 to B4, M1 to M5), built once for every kind. Kept separate because it carries the timers and the per-student passes, the riskiest part to review.
3. **The other five kinds** (K1) on the same helper, row and page. Mini App and Guided Learning also get per-class Close and Reopen. Split into two PRs only if review can't take it whole.

Paul OKs PRs 1 and 2 on `spartboard-dev` before PR 3 starts.

## Not in scope

- Attendance data. "Didn't start" stands in for absent.
- Publishing scores per class.
- A class grid view or a view filtered by the clock (dropped in ASSIGNED_TAB for the same reasons).
