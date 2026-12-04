# Caseload redesign: a student rail, run controls, Support notes and Student supports

Approved by Paul 2026-12-02 (grilling session). Decision record: `docs/adr/0017-support-staff-can-run-an-assignment-for-one-student.md`, which amends ADR 0015. Glossary: Support staff, Caseload, Student supports, Support note. Builds on [SUPPORT_STAFF.md](SUPPORT_STAFF.md); its decisions (S1 to S24) stand except S6, amended by C7 below.

## Problem

The Caseload page is a narrow column in the middle of a wide screen. It groups students under each Class, so a student in three Classes appears three times, and it puts every Class's assignments in one long list beside them. Nothing is organised around the student.

It is also view-only. When a student takes a test in the Support staff member's room and the Class is Closed, the attempt is locked or the time has run out, the Support staff member has to find the classroom teacher. And the two adults have no place in SpartBoard to tell each other anything about the student, and the classroom teacher has no one place to see who supports which student and what has been set for them.

## Decisions

### Who and layout

- **C1. Anyone with a caseload gets the whole page.** No second, view-only tier. This is S2 unchanged: there is no job-title list.
- **C2. The page uses the full width**, with a left rail of students and the selected student in the main area.
- **C3. The rail lists each student once, A to Z**, as plain rows with hairline dividers (no cards), a search box, and a dot on a student with something new (C17).
- **C4. The main area has four tabs: Assignments (default), Accommodations, Notes, Activity log.** A student's Classes are a filter inside the main area, not a level of the rail.
- **C5. The Assignments tab is the student's own `/my-assignments` view**: open, expired and completed work for each Class, and that Class's agenda where the teacher has one on the class page.
- **C6. Reach is unchanged (S3, S4).** A Support staff member sees a student's work only in the Classes where they hold a grant. A student attached by a teacher in one Class shows that Class only.

### Running an assignment for one student

- **C7. Support staff can run an assignment for one of their students** (amends S6): Reopen it for that student, unlock an attempt, pause or end the student's attempt, add time, print the student's paper copy, and see the student's answers and score at any time, whether the assignment is active, expired or completed.
- **C8. Every control acts on that student alone.** Nothing a Support staff member does changes a Class's state (Open, Paused, Closed) or another student's attempt.
- **C9. No grading.** Grading free responses, changing a score, publishing and the gradebook stay with the teacher. Support staff can't assign work the teacher has not assigned.
- **C10. No approval step.** A change takes effect at once. The teacher sees it in the student's activity log and as a marker on that student's row in the monitor and results (for example "Reopened by" with the name). No notification beyond C17.
- **C11. A live view of the one student.** Opening work the student is doing shows that student's monitor row live: progress, raised hand, tab-switch warnings and locks, with the controls beside it. It replaces the 15-second refresh.
- **C12. Quiz and Writing get the controls first.** Video Activity, Guided Learning, Flashcards and Mini Apps are listed and viewable from the start and get controls in a later PR.
- **C25. A student can be held until an adult starts them** (added 2026-12-02, from a case manager's concern that a student sent to another room could take the test somewhere else). A student is marked "Takes tests with Support staff" for a Class, by the teacher or by Support staff attached to them. The teacher still opens or schedules the quiz as usual. A marked student who joins waits until a Support staff member attached to them, or the teacher, presses Start for that student. Their time begins at that Start. The teacher can switch the hold off for one quiz. A password was considered and dropped: it shows the student has the password, not where they are.

### Support notes

- **C13. A Support note is about one student.** Support staff and the student's teachers can both write and reply.
- **C14. The writer picks the readers**: all of the student's teachers (the default) or chosen ones. Other Support staff attached to the student see it too. A reply goes to the same readers.
- **C15. Note text lives in the writer's own Google Drive**, in a "SpartBoard Caseload" folder. Firestore holds only the Drive file ID, the ClassLink IDs, the chosen readers and an unread marker. A reply is saved in the replier's Drive.
- **C16. Readers get no Drive share.** A function reads the file with the writer's stored token after checking that the reader holds a current grant for the student or teaches a Class the student is in. Access ends when the grant or the Class does.
- **C17. In-app markers only** (S23 unchanged): a count on the sidebar entry and a dot on the student's row, cleared when opened. No email, so nothing about a student goes out by mail.

### The teacher's page

- **C18. Classroom teachers get a "Student supports" sidebar entry**; Support staff keep "Caseload". Someone who is both sees both.
- **C19. Student supports has the same rail**, listing the students in the teacher's Classes who have Support staff. Selecting one shows their Support staff by name, the shared accommodations, Support notes and the activity log.
- **C20. A teacher can read and edit the shared accommodations there** (they already can, S15), read and write notes, read the log, and add or remove Support staff for their own Class. Removing someone an admin attached stays with the admin (S13).
- **C21. One activity log per student, seen by both sides**: accommodation and Student version changes (S22), every run action (C7), who was added or removed, and that a note was written, never its text.

### Documents

- **C22. Not in the first build.** A later phase lets Support staff attach a link to a file already in their own Drive (an IEP or 504 plan). SpartBoard stores only the Drive file ID, shares the file view-only with download off to that student's current teachers, and removes the share when the student leaves the Class or the caseload. SpartBoard never uploads or copies the file.

### Rollout

- **C23. The layout and Student supports ride the existing `support-staff` flag.**
- **C24. Run controls and Support notes each get their own preview flag**: `support-staff-run` and `support-notes` (`GlobalFeature`, `defaultAccessLevel: 'admin'`, `stage: 'preview'`, `afterLaunch: 'keep'`, also listed in `functions/src/featureMissingDoc.ts`). Each is ANDed with `support-staff` on the client and checked again in its callables. `support-staff` can then open to teachers before these two are proven in prod. All admins pass these gates, not only Paul.

## How it works

### Page shell

`CaseloadPage.tsx` becomes a two-pane page: the rail on the left, tabs on the right. `getCaseloadV1` already returns students and their Classes; the client folds rows by `studentSourcedId` so a student appears once. Both pages sit on `SupportPageShell.tsx` (rail, search, tabs); PR 3 adds the Notes tab to each page's `TABS`. Student supports (`components/supportStaff/studentSupports/`, `/student-supports`) is fed by the teacher-route callables (`listSupportStaffV1`, `getSupportAccommodationsV1`). The Activity log on both pages is `listSupportStaffLogV1` called with `studentSourcedId`, which returns that student's record for the caller's own Classes and the Classes their grants cover. The Accommodations tab is the existing `SharedAccommodationsEditor`, with the student-wide set first and each Class's adjustments under it.

### The Assignments tab

The student page reads the student's own `student_assignments/{uid}/items` pointers and session docs through rules, as the student. Support staff can't, and must not (S3 and "Reads go through the server"). So `getCaseloadStudentV1` returns the student's work in each granted Class with their own status and score, plus that teacher's Class page copy from `class_pages/{classId}/teachers/{teacherUid}`. `AssignmentsTab.tsx` lists it as Open, Expired and Completed and shows the Agenda with the student page's `ClassPageAgenda`. The rows are the tab's own, because the student page's rows link to the student player. A row opens the staff view of that assignment (`CaseloadWorkView` cut to the one student).

### Run actions

One callable per action, in `functions/src/supportStaff/run.ts` and `runCallables.ts`: `caseloadReopenV1`, `caseloadUnlockAttemptV1`, `caseloadPauseAttemptV1` (also resumes), `caseloadEndAttemptV1` and `caseloadAddTimeV1`. Each checks both flags (C24), district staff, a current approved grant for (caller, student, Class), the live ClassLink check, and that the work is assigned to that student, then does with the Admin SDK what the owner's client does today, for that one student. Each writes a `support_staff_log` entry (`run-*`, ids and minutes only) and stamps the student's response with `supportAction` (action, time, staff display name), which `RosterSupportChip` in the shared monitor rows shows as the C10 marker for Quiz and Writing.

As built:

- **Quiz pause and added time** live on the student's response as the function-written `supportRun` (`pausedAt`, `extraMs`). The student page shows its paused screen while `pausedAt` is set, and both the page and the server deadline add `extraMs`. Add time takes 1 to 120 whole minutes and needs a timed assignment. Students can't write either field: the response create rule refuses them and the update rules are allowlists.
- **Reopen never un-ends an assignment.** A teacher who ended the assignment is the only one who can open it again (C8), so Reopen is refused there. Where the student's Class is paused or closed, Reopen also gives that one student a 30-minute pass, as the teacher's "Let in now" does.
- **Writing** gets Reopen, Submit for student and Add time. Unlock and Pause are Quiz controls.
- **The marker** shows on monitor rows, which hold submitted students too. The results views don't repeat it.

The paper copy (`getCaseloadPaperCopyV1`) returns the student-safe questions, cut to the student's question set, with their hidden choices, modified wording and Student versions; the page prints them with `printPaperTest`. It is a reading copy with no answer key and no scannable answer sheet, so it does not use the PLC paper batch path. Each print is logged.

No rule changes open sessions to Support staff. `quiz_sessions` writes stay keyed to `teacherUid`.

### Live view

Built as the fallback: `getCaseloadLiveV1` serves the one student's row, answers and state, and the page asks every 3 seconds while its tab is visible. No mirror doc is written, since keeping one current would take a trigger on every response write. With the run flag on, the student's answers and score show at any time (C7).

The design considered first, kept for the record: the live row is served for one student only. Preferred design: the function mirrors that student's live state to a function-written doc keyed by (staff uid, session, student pseudonymous uid), which a small rule lets that staff member read, and stops mirroring when the grant ends or the attempt is submitted. If that mirror costs too much to keep current, fall back to a 3-second poll of the existing callable while the tab is open. Do not add a rule that lets Support staff read the Class's responses or `live` subcollection.

### Hold until started (C25, built in PR 4)

`functions/src/supportStaff/startHold.ts`; callables in `runCallables.ts`.

- **The mark** is `startHold` on the student's Class adjustments doc in `support_accommodations`, switched by `setCaseloadStartHoldV1` (the Class's teacher or Support staff attached there). The Accommodations tab on both pages shows it as a switch once a Class is picked. Each change is logged as `start-hold-changed`.
- **The hold doc.** The same call mirrors the mark to `support_start_holds/{student's pseudonymous uid}`: the student's ClassLink id, the held Class ids and the quizzes already started. No names. Functions write it; the student can read only their own.
- **The hold is enforced by the join rule.** `startOk` in `firestore.rules` refuses a quiz response create while the student's hold doc names one of the session's `classIds` and has no Start for that session. A held student therefore has no response, and can save no answer, before Start. It costs one extra document read per quiz join.
- **Start** for Support staff is `caseloadStartAttemptV1`, a run action with the same checks as the others. The teacher's is `startHeldStudentV1` from the student's row menu in the monitor's Not started list; it needs no grant, only that the quiz is theirs. Both refuse an ended quiz and both are logged as `run-start`.
- **Time** counts from the join that follows Start, because the response and its clock do not exist before it.
- **The student sees** "Waiting for your teacher to start your quiz." The page checks `checkStartHoldV1` after a refused join and then listens to its own hold doc, so the quiz opens by itself after Start.
- **A hold nobody can release drops itself.** `checkStartHoldV1` removes a held Class when the mark is gone or no Support staff is attached there any more.
- **Switching the mark off needs only `support-staff`**, so nobody stays held if `support-staff-run` is switched off.

Differences from the decision as first written:

- **No "Started by" chip on the monitor row.** The student has no response when Start is pressed, so there is no row to stamp. The Start shows in the activity log with who pressed it.
- **The teacher's per-quiz off switch is Start itself.** The teacher can press Start for a held student at any time, before the student arrives too.
- **Questions are hidden by the page, not by a rule.** The session's questions stay readable to the Class as before; the rule blocks joining and answering.
- **The hold applies to signed-in students.** A quiz that lets students join with a code and PIN and no sign-in can't hold anyone, as with every other accommodation.
- **An older open student tab** gets a refused join and its usual error; reloading shows the waiting screen.

### Support notes

Built in PR 3 (`functions/src/supportStaff/notes.ts`, `notesCallables.ts`; `components/supportStaff/notes/NotesTab.tsx`).

Writing a note: the client saves the text as a plain-text file in the writer's Drive, in `Caseload` inside the app folder (`GoogleDriveService.uploadFile`, never shared). The file name is "Support note" and the time, with no student name. It then calls `saveSupportNoteV1`, which checks with the writer's stored token that the file is theirs, is plain text, is not in the trash and is shared with nobody, and records a pointer in the function-written `support_notes` collection: Drive file ID, writer uid and email, student ClassLink ID, the Classes the note was written through (`classKeys`), the chosen teachers' uids (`readerUids`), the note it replies to, time and school year. A refused note's file goes to the writer's Drive trash.

Who can be chosen (C14): a Support staff writer picks from the teachers of the Classes where they hold a grant for the student, all of them by default. A teacher's own note goes to the Support staff attached to the student in that teacher's Classes; the student's other teachers are not offered, because a teacher's reach is their own Classes. A reply copies the note's Classes and readers.

Reading: `listSupportNotesV1` checks the caller against each pointer and the current grants and Classes, then reads each file with its writer's stored Drive token and returns the text. The writer, Support staff with a live grant in one of the note's Classes, and a chosen teacher who still teaches one of them can read it. Both sides are checked through a live grant and the live ClassLink check, so a teacher reads a student's notes while the student has Support staff in their Class. Text is never cached in Firestore or logged, the Drive file ID is never sent to a reader, and View as lists the notes without reading any text.

Markers (C17): `support_notes_seen/{email}` holds the time the reader last opened each student's notes. `getSupportNotesUnreadV1` counts the notes written since, for the rail dots and the two sidebar counts. There is no per-note marker and nothing is written for a reader when a note is saved.

A writer without the offline Drive grant sees "Connect Google Drive to write notes" in place of the note field, and can still read. If a writer later revokes Drive access or deletes the file, readers see "This note is no longer available", and the pointer stays in the log.

Coverage of the offline grant, checked 2026-12-02: 3 of the 4 accounts on `spartboard-dev` have a stored grant, which says nothing about the district. The prod number is Paul's to read.

On dev, note files fall under the dev Drive write guard: they are created by that tab inside the dev folder, so writes pass.

### Year rollover

`purgeSupportStaffYear` deletes every collection in `SUPPORT_STAFF_COLLECTIONS`, which now lists `support_notes` and `support_notes_seen` (no live mirror docs exist). Note files stay in the writer's Drive; nothing in SpartBoard points to them after the purge.

### Rules for the build

- On-screen words go through the `ui-copy` skill. "Support staff", never "case manager".
- Every new control gets a tour anchor; the rail and each tab panel keep bottom padding (`components/CLAUDE.md`).
- No new Storage paths and no writable `storage.rules` path.
- A student never sees who reopened, unlocked or extended their work, as with accommodations.
- `firestore.rules` changes follow `.claude/rules/firestore-rules.md`. PR 2 added no match; it added `supportRun` and `supportAction` to the fields a student can't set when creating a quiz response.

## PRs

Three PRs, one per flag, then a fourth for C25.

1. **The pages (built).** Behind `support-staff`. The two-pane Caseload page with the student rail folded by student and the four tabs (C2 to C4); the Assignments tab with its student-assignments callable, the open, expired and completed sections and the Class agenda (C5); and the teacher's Student supports sidebar entry and page (C18 to C21). Accommodations and Activity log use today's callables. The Notes tab stays hidden until PR 3. Update `/caseload-dev`.
2. **Run controls for Quiz and Writing (built).** The `support-staff-run` flag, the action callables for both kinds, the log entries, the teacher-side marker in the shared shells, the paper copy, and the live view (C7 to C11).
3. **Support notes (built).** The `support-notes` flag, the Drive folder and connect prompt, the pointer collection, the read callable, reader choice, replies and markers (C13 to C17), shown on both Caseload and Student supports.
4. **Hold until started (built).** Behind `support-staff-run`. The mark in the shared accommodations, the server hold on a marked student's Quiz attempt, Start for Support staff and for the teacher, and the log entries (C25). Builds on PR 2.

PR 1 merges first, since 2 and 3 add to its tabs. PRs 2 and 3 touch different surfaces and can be built alongside each other. Paul OKs PR 1 on `spartboard-dev` before 2 and 3 merge.

### Later

- **Run controls for the other kinds** (C12): Video Activity, Guided Learning, Flashcards and Mini Apps.
- **Document links** (C22). Needs its own short grill on the Drive share and unshare steps before it starts.

## Before prod is switched on

- **Privacy policy wording.** SUPPORT_STAFF.md already lists this. It now also has to say that Support staff can change a student's access to an assignment, and that notes about a student are kept in the writer's Google Drive. Paul's.
- **District privacy review of notes.** The review should see C15 and C16 before `support-notes` opens to teachers.
- **Release-time compatibility.** The marker on the teacher's monitor row (C10) is a new field on rows an older open tab also reads; it must be optional.

## Not in scope

- Grading by Support staff, and assigning work the teacher has not assigned (C9).
- Starting, pausing or ending a Class (C8).
- Emails or push notifications (C17).
- Uploading documents through SpartBoard (C22).
- Hand-made rosters (S11) and a whole-Class co-teacher.
