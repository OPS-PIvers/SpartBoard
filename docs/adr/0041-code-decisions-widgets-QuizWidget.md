# Decisions recorded in the widgets-QuizWidget code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 103 entries.

## `components/widgets/QuizWidget/SchoologyReviewHost.tsx`

- **schoology-request-board-scope**: A Quiz widget the teacher owns on this board takes the request at once; otherwise it is placed or dropped here, never left for a later board.

## `components/widgets/QuizWidget/SubShareWidget.test.tsx`

- **sub-share-keys-visibility**: The share's keys are readable only by the subs it names; anyone else with the link should be told that, not told the teacher forgot the quiz.

## `components/widgets/QuizWidget/SubShareWidget.tsx`

- **sub-share-quiz-bundle**: The Quiz widget a substitute sees. The quiz lives in the teacher's own `users/` tree and the widget's library, assignments and live sessions are all the teacher's, so a sub reads none of them. What they get is the quiz the widget had open, bundled at share time into the share's `keys/` collection, which only the subs the share names may read (plan §3.1 A2). A named sub can also start it in the teacher's account, when the org switch for that is on (plan §3.6, D8).

## `components/widgets/QuizWidget/Widget.tsx`

- **quiz-review-subs**: Live review games over the same quiz library (docs/plans/shipped/QUIZ_REVIEW_SPLIT.md). Never shared with subs (D13).
- **sub-share-quiz-components**: A substitute gets the bundled quiz instead of the teacher's library, so the two paths are separate components: the teacher's mounts Drive, assignment and live-session listeners a sub has no access to.
- **quiz-drive-file-adoption**: Adopt what was written. Without this a new quiz keeps saving with no drive file id, so every retitled autosave orphans a file.
- **quiz-synced-explicit-save**: A synced quiz publishes a new version to its PLC on every save, so that path keeps an explicit Save.
- **quiz-view-only-mode**: View-only assignments never collect responses — show a notice instead of the live monitor. The mode is frozen at creation, so any session that arrives here as view-only stays that way for its entire life.
- **quiz-assignment-linkage**: Persist the full PlcLinkage with the new sheetUrl — Firestore replaces the entire `plc` field on update, so we have to carry every other field through to avoid wiping the linkage.
- **quiz-assignment-patch-leak**: Class targeting must be dual-written to BOTH the assignment doc AND the live session doc (rosterIds/classIds/classId/ classPeriodByClassId) so SSO + PIN join keep working after an edit — `updateAssignmentSettings` only mirrors periodNames to the session doc, which would leave `sessionData.rosterIds` stale and break `pinLoginV1`. Route targeting through `setAssignmentRosters` (the same dual-write the create flow uses), and send the remaining settings through `updateAssignmentSettings`. Destructure (rather than delete) so `settingsPatch` is type-narrowed to exclude the targeting fields — a future targeting field added to the patch can't silently leak into `updateAssignmentSettings`. Sync both docs to the Tab warnings value the modal showed (the live session's).
- **quiz-cartridge-retry**: A retry after a failed move only re-runs the move, never a second save.
- **quiz-live-session-source**: Reveal and scoreboard sync use the session's own quiz (or frozen copy), never one being previewed or edited.
- **quiz-assign-modal-fetch**: Quiet fetch for the assign modal's lazy question load — must not touch loadingQuizData (the full-pane spinner would unmount QuizManager and the open assign modal with it) or loadedQuizData (which could swap the view).
- **quiz-frozen-assignment**: A copy of the questions as assigned, so editing the quiz later can't re-score the assignment.
- **quiz-paused-no-class-door**: No classIds and paused: never a live door for students.
- **classroom-assign-rollout-interlocks**: "Assign to Google Classroom" visibility: master flag, restricted to admins during the staged Spike-A rollout (CLASSROOM_ASSIGN_ADMIN_ONLY). The hardcoded constants stay (they document the Marketplace-scope rollout interlocks); the admin-managed `google-classroom` permission doc is ANDed in on top — e.g. `minTier: 'internal'` keeps the flow staff-only.
- **quiz-district-copies-readonly**: District library (QUIZ_MCA_PRACTICE.md M27-M28): copies stay linked and read-only. The persisted marker decides; the canonical's mark is a fallback for copies added another way.
- **quiz-import-image-pointers**: Passing no images strips the reader's own ids, so a quiz never carries a pointer to a picture that was not uploaded.
- **quiz-picker-drive-token**: Ensure a drive.file token first (login scope → silent), then hand it to the Picker explicitly so it doesn't depend on the hook's render-time token being fresh right after the ensure.
- **quiz-sheet-import-scope**: Opens the Google Picker so the teacher selects a Sheet to import. Picking grants per-file `drive.file` access to that one sheet, so the import reads it WITHOUT the sensitive `spreadsheets` scope. Returns the sheet URL (the import path extracts the id) or null if the user cancels.

## `components/widgets/QuizWidget/adapters/quizImportAdapter.test.ts`

- **quiz-sheets-drive-file-scope**: The non-sensitive drive.file token the wizard threads into every Sheets call (the Picker-selected sheet read + the template create). After the drive.file refactor NO path requests the sensitive `spreadsheets` scope.

## `components/widgets/QuizWidget/adapters/quizImportAdapter.tsx`

- **quiz-doc-import-save-time**: Uploads a read document's pictures to the teacher's Drive and links them to the questions that use them (D13). Called at save, not at read, so a teacher who backs out of the wizard leaves nothing behind. Omitted when the consumer cannot reach Drive; the quiz is then created without them.
- **quiz-import-drive-scope**: Acquires a usable `drive.file` access token for the adapter's Sheets-API operations: reading a Picker-selected sheet (the picked file is drive.file-readable) and creating the template sheet (a new app-owned file). `drive.file` is the login scope, so this is silent (no popup) for every signed-in user — and needs NO sensitive `spreadsheets` scope. Resolving to `null` means the user has no Google access; the adapter then throws a clear error the wizard surfaces. CSV import does NOT call this (no Drive/Sheets API involved).

## `components/widgets/QuizWidget/components/BackTranslationPanel.tsx`

- **back-translation-primary-record**: BackTranslationPanel — explicit teacher-side back-translation of one free-response answer (docs/plans/QUIZ_TRANSLATION.md §6). The student's own words stay the primary record; the English rendering is machine-generated and clearly labelled as such.

## `components/widgets/QuizWidget/components/BankPickerModal.tsx`

- **quiz-library-origin-share**: Library questions keep their origin so the quiz can never go on a share link.

## `components/widgets/QuizWidget/components/FreeResponseGrader.tsx`

- **quiz-grader-rehydrate**: A landed transcript or newer bubbled score rewrites the grade server-side; rehydrate so stale values never save back.
- **quiz-grader-queue-key**: A doc id never holds a slash, so an earlier attempt's queue key can't collide with a live one.

## `components/widgets/QuizWidget/components/PaperImportModal.tsx`

- **paper-import-key-first**: Key first (Q19): grading reads the quiz, so the key must land before any response that will be graded against it. Tags ride the same save.

## `components/widgets/QuizWidget/components/PaperPrintModal.tsx`

- **quiz-paper-stimulus-block**: A stimulus that cannot be fetched would print as an empty box the teacher only discovers at the copier, so it blocks the print instead.
- **quiz-print-pdfjs**: A PDF is not printable as it stands: the teacher picks the page and it is rendered and uploaded as a PNG, so the print never sees pdf.js.
- **paper-asset-unshared-upload**: Uploaded unshared: it stays the teacher's until the quiz is published to a PLC, which is where the sharing prompt belongs (D6).
- **quiz-paper-saved-choices**: What the assignment saves: the teacher's box choices, never the print-only banks.
- **paper-print-setup-persist**: Persist the answer-sheet stimuli and written box sizes onto the quiz. Called just before the print, so what is on the paper is what the quiz records (D18).

## `components/widgets/QuizWidget/components/PaperQuestionTextModal.tsx`

- **quiz-paper-ocr-privacy**: PaperQuestionTextModal — read a printed test paper and fill in the placeholder question text of a paper stub (plan §8.3, Increment 3). OCR runs in the browser; nothing is uploaded. Grading never depends on this: the key comes from the bubbled key sheet, scores from bubbles, so a misread can only mislabel a question, and every row is editable first.

## `components/widgets/QuizWidget/components/QuizAssignStepper.tsx`

- **quiz-supports-not-deleted**: Supports already in use, by a class preset or the saved assignment, are never deleted here.

## `components/widgets/QuizWidget/components/QuizAssignedTab.tsx`

- **quiz-assigned-load-retry**: A failed load is retried next time, never read as nothing to grade.

## `components/widgets/QuizWidget/components/QuizAssignmentSettingsModal.tsx`

- **quiz-assignment-dual-write**: Unified targeting: derive both `rosterIds` (new source of truth) and `periodNames` (back-compat read path) from the selected rosters. Writing BOTH keeps existing readers (period-name fallback) working while moving the assignment into roster-ID space — `deriveSessionTargetsFromRosters` is the same derivation the create flow uses, so the two paths stay in lock-step on dedup. Unknown picked IDs (roster deleted after selection) drop out via the lookup.
- **quiz-assignment-empty-strings**: Intentionally pass empty strings (not undefined) so that clearing a field actually writes '' to Firestore. Using `|| undefined` would cause updateDoc to skip the field and leave the previous value in place. The PLC link is never part of this patch — the Share / Stop sharing actions write it through the widget's share hooks.

## `components/widgets/QuizWidget/components/QuizDocumentReview.tsx`

- **quiz-strictmode-thumbnails**: Released a tick after unmount: StrictMode's rehearsal unmount must not empty the thumbnails.

## `components/widgets/QuizWidget/components/QuizEditor.tsx`

- **quiz-editor-permission-fail-closed**: Fail-closed: no permission record means the controls never mount, so the editor is pixel-identical to today for everyone else.
- **quiz-editor-memo-comparator**: Memo comparator for QuestionRow. Compares the question by reference (an edit replaces the question object, so the edited row still re-renders its preview text) and intentionally EXCLUDES the drag-handle props: dnd-kit recreates `attributes`/`listeners` objects on every render, but for a given sortable id they are functionally equivalent, so comparing them would defeat the memo without changing behavior.

## `components/widgets/QuizWidget/components/QuizManager.tsx`

- **share-link-view-count-gate**: Admin-only by default — view-count display fires one Firestore aggregation per visible card per dashboard tab-focus, gated behind the `share-link-tracking` global permission.
- **quiz-tour-keys**: ─── Shell header actions ───────────────────────────────────────────────── New Quiz always opens a menu so every create path starts in one place. Item ids keep the old positional tour keys so saved live tours still find them.
- **badge-chip-disabled-click**: While a pull is in flight, show a disabled "Syncing…" pill with a spinning icon. `disabled: true` makes BadgeChip render as a disabled button — the browser swallows user clicks so the event doesn't bubble to the card body and accidentally open the editor (which a plain <span> would let happen).
- **quiz-assign-behavior-no-writeback**: Per-assignment behavior overrides, seeded from the quiz's saved settings when the modal opens. Edits here never write back to the quiz doc.
- **assigned-tab-precedence**: ASSIGNED_TAB.md D12/D19: Library and Assigned, Quiz only, behind the preview flag. ADR 0018: the assignment page design wins over the Assigned tab design when both are on (F2).
- **quiz-needs-key-metadata**: How many of a quiz's questions still need an answer key (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D6). Read from the metadata so the library never loads the quiz body from Drive to answer it; absent on quizzes saved before the field existed, which is correctly "none".
- **quiz-manager-stable-module-constants**: Module-level constants passed to useLibraryView / useSortableReorder — keeping these stable across renders prevents `visibleItems` from being re-derived every render (which would drive `useSortableReorder` into a setState-during-render loop).

## `components/widgets/QuizWidget/components/QuizResults.tsx`

- **quiz-lockout-persists**: Mirror QuizLiveMonitor.handleUnlockResultsForStudent — same toast copy and same one-shot semantics (decrement warnings by 1; one more tab-switch re-locks). Surfacing this on the post-session Results view matters because the live monitor goes away once the assignment ends, but the lockout flag persists on the response doc.
- **quiz-results-hidden-names**: Hidden names sort by the masked label so the order can't hint at real last names.
- **quiz-classroom-grade-scale**: Push the SpartBoard quiz scores into the linked Google Classroom gradebook as DRAFT grades. Only available when this assignment was attached to one or more Classroom coursework items via the add-on (which writes `session.classroomAttachments`, back-compat singular `classroomAttachment`). The grade scale is the quiz's total points (`maxPoints`), and we push each student's RAW earned points capped to that total — so a 17/20 quiz reads as 17/20 in Classroom, never a percentage out of 100. Students map to their Classroom grade by `r.studentUid`, which equals the ClassLink SSO pseudonym key the batch CF resolves to a Classroom userId. When the assignment is linked to multiple courses, the SAME payload fans out to each (Item D multi-course).
- **quiz-sheet-export-delta**: Smart re-export: when there's an append-delta, append. When there isn't, do a clear-and-rewrite ("regenerate") on the same sheet so the teacher has a way to force a clean rebuild without abandoning the canonical URL. This branches on newResponsesToAppend.length — empty delta = rebuild, non-empty delta = append. Re-export Sheet is gated on `exportsToSharedSheet` upstream (`canShowUpdateSheet`).
- **quiz-sheets-scope**: PLC-only (gated by `canShowUpdateSheet = exportsToSharedSheet && …`): appends to / regenerates the shared sheet a teammate may own → keeps the broad `spreadsheets` scope. This is an org-only surface, so external users never reach it. (Solo paths above use the non-sensitive `drive.file` scope.)
- **solo-sheet-no-update**: Solo-mode export sheets carry a "Question Analysis" stats block at the bottom (see quizDriveService.exportResultsToSheet solo branch). Appending would land NEW response rows AFTER the stats, fragmenting the sheet. PLC-mode sheets are append-friendly by construction (Results tab is header + rows, no trailing blocks).
- **quiz-sheet-append-rebuild**: Tracking is "initialized" once a per-response export-id snapshot exists for this assignment. Two cases set it: (1) the prop hydrated with a non-null array from Firestore, (2) we just ran an in-session export which populated `exportedResponseIds` locally. Without tracking, an UPDATE SHEET click would treat the empty set as "everything is new" and duplicate-append every row to the sheet — see Copilot review on PR #1442.
- **google-scope-drive-file**: Always creates a fresh PERSONAL sheet (plcMode:false below) → the non-sensitive `drive.file` login scope is sufficient; no `spreadsheets`.
- **plc-export-await-persist**: Await: a failed persist here means the assignment doc keeps stale exported IDs. Next session re-seeds from stale Firestore and UPDATE SHEET re-appends already-exported rows. Surface a warning toast and don't claim success.
- **quiz-drive-consent-gesture**: Scope depends on mode. SOLO export CREATES a brand-new sheet the user owns → the non-sensitive `drive.file` login scope suffices (silent, no consent — it's always in the login grant). PLC export APPENDS to a shared sheet a teammate may own → that genuinely needs the broad `spreadsheets` scope (acquired on demand, Path B: silent for already-granted users, a one-time consent popup otherwise — this is a user gesture, so interactive). Null → reuse the existing "Google access required" branch.
- **quiz-plc-wrong-doc**: Use filter + require exactly-one match. `find` would silently pick the first when two PLCs accidentally share the same URL (legacy manual-paste assignments); we'd rather surface the original error than touch the wrong plcs/{id}.
- **quiz-scoreboard-empty-bail**: buildScoreboardTeams drops responses that can't be scored yet (answer key still loading / id drift), so `completed` can be non-empty while `newTeams` is empty. Bail before touching the widget — otherwise we'd overwrite an already-populated scoreboard with an empty roster and toast a misleading "0 students" success.
- **scoreboard-push-hold-ungraded**: The Scoreboard publishes a FINAL score, so an ungraded written response is held back rather than seated at its provisional 0 — same fence as the Classroom push (`buildQuizClassroomGradeEntries`).
- **quiz-unscoreable-average**: Only average responses we can actually score. A completed response that can't be graded yet (answer key not loaded, or question-id drift) would otherwise contribute a phantom 0 and drag the class average down — see `canScoreResponse`.
- **media-grade-clear-not-zero**: Undo path for the media grader: removing the key returns the slot to "still owed a grade" — writing an empty grade would read as a real 0.
- **firestore-fieldpath-composite-key**: FieldPath, not dot notation: a composite `qid::addendum` key is not a parseable dotted path. Still merges this one map key only.
- **quiz-written-grade-field-path**: Save a manual grade for a single response/question pair. Uses Firestore's dotted-field-path syntax so concurrent grades on different questions of the same response don't clobber each other (which would happen if we read-modify-wrote the whole `grading` map). Field-path updates merge atomically at the map-key level on the server.

## `components/widgets/QuizWidget/components/ResponseFormatSection.readsite.test.tsx`

- **quiz-authored-controls-runtime**: RR-10 sub-decision 7: every authored control must be shown to reach a runtime code path that reads it. Each case authors through the real section, projects the question the way the session does, and drives the real student-side reader — closing the editor→runtime loop that the Video Activity `shuffleAnswerOptions` toggle never closed.

## `components/widgets/QuizWidget/components/ResponseFormatSection.tsx`

- **quiz-speed-bonus-timer**: Speed bonus and the recording timer cannot both own the clock (RR-A1 sub-decision 3), so the editor writes the zero it implies and stashes the clock it replaced.

## `components/widgets/QuizWidget/components/ResultsPrintModal.tsx`

- **quiz-print-blob-urls**: The sandboxed preview can't read object URLs, so its one student gets data URLs.
- **quiz-print-blob-urls**: The print window and the sandboxed preview can't read this page's `blob:` URLs.

## `components/widgets/QuizWidget/components/RubricBuilderPanel.tsx`

- **quiz-rubric-paid-read**: The discard question was asked before Import opened, so a paid AI read is never thrown away.

## `components/widgets/QuizWidget/components/RubricStrandChips.tsx`

- **rubric-strand-chips-aria**: Deliberately not a list role: these render inside a button in the grader's highlights rail, where list semantics are dropped anyway. A visually-hidden prefix carries the meaning instead.
- **quiz-rubric-strand-snapshot**: Strand tagging chips for a single annotation — shared by the text popover (`AnnotatedResponseView`) and the audio timestamp notes (`AudioAnnotatedResponseView`). The `name` on each tag is snapshotted when the tag is added, because the student review reads the question's base `rubricSnapshot` and can't resolve a criterion id that came from a per-student override rubric. The live name wins whenever the id is still in the effective rubric. Tag mutation lives in `utils/rubricStrandTags.ts`.

## `components/widgets/QuizWidget/components/StimulusManagerPanel.tsx`

- **quiz-stimulus-share-copy**: userDomain intentionally unused today: stimulus sharing is always type:'anyone' (anonymous students), never domain-scoped.
- **quiz-stimulus-share-copy**: Shares a copy so picking or linking a file never changes the original's sharing.
- **quiz-stimulus-link-sharing**: Quiz-level stimulus management for the quiz editor, plus the compact per-question attach section used in the detail pane. Both entry points operate on the same `stimuli` array owned by `useQuizEditorState`. Sources: device upload or paste (teacher's Drive), Drive picker, URL paste. Uploaded and Drive-pasted files require link-viewable sharing so anonymous students can load them — the teacher is prompted to confirm on every attach (never auto-shared silently).

## `components/widgets/QuizWidget/components/monitor/MonitorShell.tsx`

- **quiz-end-reopen-order**: The quiz leaves Ended first, so End's delayed turn-in can't undo the reopens.
- **quiz-live-view-restamp**: Pause or a lost gate closes the panel so it can't re-open and re-stamp on resume.

## `components/widgets/QuizWidget/components/monitor/RosterParts.tsx`

- **quiz-support-marks-privacy**: "Reopened by Kim Lee" for the caseload view only; never on a monitor row students may see.
- **quiz-support-marks-privacy**: "Reopened by Kim Lee" in a row menu: students may see a row, so never on the row itself.

## `components/widgets/QuizWidget/components/monitor/openPart.ts`

- **quiz-pin-response-key**: The session doc is readable by every joiner, so a PIN-bearing response key never goes in it; an old one is cleared.

## `components/widgets/QuizWidget/components/present/PresentControls.tsx`

- **quiz-present-names-privacy**: Teacher-side panel for the presentation. Lives in the private monitor, never in the popup — the class must not see the names control.

## `components/widgets/QuizWidget/components/present/PresentPacedAnswering.tsx`

- **present-paced-no-choices**: Answer choices are deliberately absent: `shuffleAnswerOptions` defaults true and shuffles per student, so a projected option list would contradict every device in the room.

## `components/widgets/QuizWidget/components/present/PresentSession.tsx`

- **quiz-present-names-privacy**: Owns everything that lives only for the duration of one presentation. Mounting it fresh is what makes the names toggle reset to off each time — a review game must never leave names on for the assessment that follows.

## `components/widgets/QuizWidget/components/questionFieldUpdates.ts`

- **rubric-detach-on-type-change**: A rubric only applies to written types, and its Detach button only renders there — so drop it here, restoring the stashed manual points, or Points stays locked with no way to unlock.

## `components/widgets/QuizWidget/components/results/UploadStudentAudioButton.tsx`

- **quiz-audio-drive-orphan**: A file the response never points at would sit unseen in Drive.

## `components/widgets/QuizWidget/components/useQuizEditorState.ts`

- **firestore-undefined-key-delete**: An explicit `undefined` deletes the key rather than persisting it as a present-but-undefined field, so a question with no recording block saves exactly as it does today.
- **quiz-editor-reset-keyed-on-id**: Reset draft state when the editor is pointed at a different quiz. Keyed on id, not object identity: autosave writes come back through the listener as a fresh object, and resetting on that would wipe keystrokes mid-edit.

## `components/widgets/QuizWidget/useLiveScoreboardSync.ts`

- **quiz-scoreboard-dedupe**: Deduped like getEarnedPoints, so an arrayUnion race cannot deflate accuracy.

## `components/widgets/QuizWidget/useLiveSessionQuiz.ts`

- **live-session-quiz-copy**: The quiz a live session grades and reveals against: the loaded quiz when it is the session's own, else the copy held from when it was.

## `components/widgets/QuizWidget/utils/quizScoreboard.test.ts`

- **pin-lookup-class-period-scope**: The bug this fix addresses: each roster numbers its students 01, 02, 03... so PIN 01 exists in every section. The map must scope lookups by classPeriod or all PIN-1 students collapse onto roster #1's row.
- **scoreboard-denominator-dedup**: Live per-question scoreboard mode divides getEarnedPoints (which dedupes via selectRepresentativeAnswers) by this denominator. Without the same dedup here, a raced duplicate answer for q1 counts its points twice, deflating the displayed running-accuracy percentage.
- **response-answer-dedup**: Firestore arrayUnion races (or Drive-sync double-writes) can produce two identical answer entries for the same questionId. Without dedup the question is graded twice and the student's score is inflated.

## `components/widgets/QuizWidget/utils/quizScoreboard.ts`

- **pin-name-lookup**: Build a (classPeriod, PIN) → student name lookup formatted for spreadsheet export: "Last, First" when both names exist, just first or last name alone otherwise. Keys are composite (see `PIN_KEY_SEP`); always look up via `resolvePinName`.
- **pin-name-lookup**: Build a (classPeriod, PIN) → student full-name lookup from matching rosters. Accepts an array of period names to support multi-class assignments. Keys are composite (see `PIN_KEY_SEP`); always look up via `resolvePinName`, never index the map directly.
- **pin-name-period-scoping**: classPeriod was provided but nothing matched. Don't fall through to the legacy suffix scan: a wrong-period response (typo, deleted roster, drift between periodNames and rosters) would otherwise resolve to whichever student happens to share the PIN in any roster, attributing the wrong name confidently. Returning undefined surfaces the mismatch as `PIN <n>` in the UI.
- **pin-name-period-scoping**: Look up the roster name for a `(classPeriod, pin)` pair. Resolution order: 1. Period-scoped composite key — the correct path. When `classPeriod` is provided we ONLY trust this tier; a miss returns `undefined` so the caller renders `PIN <n>` rather than risk a wrong-period collision via suffix scan. 2. Composite-key suffix scan — only when `classPeriod` is missing (legacy SSO and pre-period-scoping responses). When more than one distinct candidate matches the same PIN the function still returns the first hit (preserves pre-PR behavior) but emits a `console.warn` so observability picks up the ambiguity. 3. Bare-PIN flat lookup — for older callers and tests that build maps without composite keys. Also gated on missing `classPeriod`. Both zero-padded (`"01"`) and stripped (`"1"`) PIN forms are accepted. A retired PIN (`formerPins`) names its student only when `joinedAt` predates the retirement.
- **quiz-final-score-push**: Responses eligible for a one-time push of FINAL scores (Scoreboard, gradebook). Drops what can't be scored yet and what's still awaiting a teacher grade — a phantom 0 published as final is the failure mode. Live in-session views rank provisional totals instead and must NOT use this.
- **gradebook-awaiting-grade-omit**: Whether any question on the response is still awaiting a teacher grade. Its score leaves those questions out (`getResponseScoreBreakdown`), so the number will change once they're graded. Gradebook pushes must omit these responses entirely (a phantom partial score in a real gradebook is persistent and hard to notice), and every surface that renders the score must mark it.
- **score-on-read-question-set**: Whether a response can be meaningfully scored against the given question set. Guards the "false 0" failure mode. Scores are computed on read by grading each answer against `questions[].correctAnswer` — so if the question set is the wrong one, `getEarnedPoints` silently yields 0 (every `qMap.get` misses and the answer is skipped). That 0 then renders as a real "0%"/"0 pts", which reads as a student who failed rather than a scoring artifact. Two cases produce it: 1. **Answer key not loaded** — `questions` is empty. The teacher's view loads the full quiz (with `correctAnswer`) from Drive asynchronously; before it resolves (or if the Drive fetch fails / the Google token lapsed) the array is empty and EVERY completed response scores 0. 2. **Question-id drift** — a completed response's answers reference no question in the loaded set (e.g. a PLC-synced quiz whose question IDs were regenerated after the student submitted). Grading skips all of them and the response scores 0 despite real answers. Callers should render a pending / "—" indicator (not a score) when this returns false, and ranking helpers should keep these out of the numeric leaderboard rather than seating them at 0. A response with zero answers is treated as gradable: its 0 is a genuine "didn't answer", not a missing-key artifact, so the caller can still show 0.
- **quiz-score-parity**: The one client score for a quiz response: earned over the full counted total (mirrors `max` in functions/src/quizResponseTotal.ts). Ungraded points stay in the total and are reported in `awaitingPossible`. A blank answer is a genuine 0. Questions are deduped by id so a Drive-sync duplicate can't inflate the denominator while `getEarnedPoints` (which dedupes answers) stays correct.
- **quiz-score-dedupe**: Denominator for the live "per-question" running-accuracy scoreboard: total point value of every question the student has actually answered so far (not the whole quiz — that's `getResponseScore`'s job for completion mode). Dedupes via `selectRepresentativeAnswers`, the same guard `getEarnedPoints` applies to the numerator. Without it, an arrayUnion-race or Drive-sync duplicate answer for the same question counts its points twice here while `getEarnedPoints` still counts it once, deflating the live running score (e.g. a student who answered the only real question correctly shows 50% instead of 100% while the quiz is in progress). Same bug family as the `getResponseScore` fix above.
- **quiz-scoreboard-dedupe**: Deduplicate by questionId: highest takeIndex wins, ties (equal or absent takeIndex — e.g. a Firestore arrayUnion race or Drive-sync double-write) broken by earliest answeredAt. Without this guard a student's score is inflated (same fix applied to computeVideoActivityScorePct, #1728/#1777). Then re-sort the survivors chronologically so streaks compute in answer order.

## `components/widgets/QuizWidget/utils/resolveDisplayName.ts`

- **scoreboard-team-id-shape**: Stable, unique team id for scoreboard rows. PIN joiners keep their historical `pin-{pin}` shape so existing scoreboard widgets that reference those ids (via `parseInt(response.pin, 10)`) keep working. SSO students fall back to `uid-{studentUid}`.
