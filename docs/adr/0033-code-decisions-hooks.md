# Decisions recorded in the hooks code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 464 entries.

## `hooks/bankRubricSave.ts`

- **bank-rubric-background**: A rubric edited on Results is also saved to the bank question it was drawn from, after the assignment and quiz copies are saved and without waiting for it. A slow or failed bank save then never holds up or undoes the scores.
- **bank-rubric-newer-wins**: Only the same question, with the same type, is updated, and only while its rubric still matches the one the edit replaced. A rubric changed in the bank since the draw stays. After a failed save the replaced versions are remembered per quiz until the page closes, so the next edit still catches the bank up. Another assignment of the quiz uses that memory only when it shows the last edit: a wording-only edit, or a refresh that failed, never reaches the quiz's other assignments.
- **bank-rubric-total-kept**: A draw gives every question the slot's points and caps the rubric score there. An edit that changes the rubric's total is not saved to the bank, because any quiz or PLC teammate drawing from it at the old points would score wrongly (AB-908).

## `hooks/gradebook/gradebookUndoStore.ts`

- **gradebook-undo-scope**: Teacher and class the change belongs to, so another class or account never undoes it.

## `hooks/gradebook/useGradebookColumnWrites.ts`

- **gradebook-column-read-null**: The column doc, or null when none exists; a missing doc fails the owner read rule, so only permission-denied reads as null.

## `hooks/quizAssign/assignFromCourse.ts`

- **district-copy-plc**: A District library copy is read-only, so it never becomes a PLC template.

## `hooks/quizAssign/builders.ts`

- **targeting-cf-owned**: `targetMode` and `targetStudents` are written by `setAssignmentTargetsV1`, never here.
- **district-copy-plc**: A District library copy: teammates can't join its canonical, so no PLC template.

## `hooks/quizAssign/plcLinkage.ts`

- **plc-phantom-participant**: Leave the group so no phantom participant points at a quiz that never linked.
- **plc-translations-copy**: Copies the quiz's translations onto a newly minted group, since teammates can't read the owner's files.
- **district-copy-plc**: False for a District library copy, whose canonical teammates can't join.

## `hooks/quizAssignments/perClassConversion.ts`

- **per-class-response-isolation**: One by one, so a response the rules refuse can't hold back the rest.

## `hooks/quizAssignments/publishGrading.ts`

- **publish-stale-score-delete**: `deleteField()` so a stale score can't linger once a slot awaits grading.
- **key-location-per-response**: One response's class-publish patch; the key lives on each response, never the session (D4).
- **rescore-reveal-trust**: What a rescore may leave on a response, from the teacher's publication alone: never from verdicts or key fields a student wrote.
- **publish-grading-perf**: Count questions the student didn't answer toward the denominator so a blank response scores 0%, not undefined. Use a Set lookup (O(Q) total) rather than `answers.some(...)` per question (O(Q*A)) — the inner `.some` would otherwise become a noticeable stall on PLC-shared assignments with hundreds of submissions × dozens of questions. Iterate questionsById (already deduped) rather than the raw quizData.questions array. A duplicate question id in the raw array (possible when a Drive export writes the same question twice via an arrayUnion-style race) would cause pointsMax to count the same question's points more than once, inflating the denominator and deflating every student's published score. Mirrors the identical fix in publishAssignmentScores for Video Activity (#1728, #1787).
- **choose-n-extra-unscored**: An ungraded extra answer in a choose-N section is not scored, so it can't hold the score.
- **publish-verdict-probe**: Only the graded answer per served question gets a verdict, so extra entries can't probe the key.
- **archive-manual-grades**: Pull manual grades for written types so a teacher's stored grade survives the archive snapshot. Without this, archiving a quiz that contained essays would freeze them at 0 points and the archive would silently disagree with the live results view forever after.
- **publish-duplicate-answer**: Pick one representative answer per questionId — highest takeIndex wins, ties (equal or absent takeIndex, e.g. an arrayUnion race) broken by earliest answeredAt — so a duplicate answer can't inflate pointsEarned and pointsMax. Each answer is still graded for its `isCorrect` flag, but only the representative contributes to the totals — matching the dedup already applied in the unanswered loop below and mirroring the identical guard in `useVideoActivityAssignments.publishAssignmentScores` (#1728, #1787, #1803).
- **quiz-publish-ungraded-zero**: Set when any answered slot is still owed a teacher grade (ungraded written response, or a rubric with criteria left unscored). Such a response gets its `answers` refreshed but NO published `score` — the ungraded slot counts as 0 here, so publishing now would show the student a grade the teacher hasn't finished awarding.
- **locale-server-truth**: Teacher-side truth only: never the client-asserted `response.locale`.
- **bank-slots-not-stored**: The assignment doc never stores bankSlots; resolvedDriveFileId is written iff the session draws from banks.
- **quiz-translation-publish-gate**: Review AND staleness are both gated here, at publish (§4.3): a question is projected for a locale only when the teacher reviewed it and the sidecar's recorded hash still matches the live English body. `freshQuestionIdsByLocale` is computed by the caller, which holds the quiz body and can await the hash.

## `hooks/quizAssignments/publishedScoreSync.ts`

- **published-sync-version-guard**: A load for an older version never syncs, even while its reload is pending or failed.
- **published-key-load**: A frozen copy whose current keys didn't load would grade with the old key.

## `hooks/quizAssignments/sessionPatch.ts`

- **session-admin-gate-create-only**: `handRaiseEnabled` is deliberately NOT mirrored: it is resolved against the admin gate at create time only, so a later patch (e.g. a PLC sync) can't switch raise hand on inside a force-off building. Running sessions keep the value they were created with.

## `hooks/quizAssignments/types.ts`

- **plc-share-privacy**: The importer's own view of the live PLC; the share's sheet, name and roster are never kept.
- **assignment-target-sole-writer**: M17 individual-assignment targeting (spec §5 B3). `targetMode: 'students'` marks the assignment doc so the CF's `individualTargeting` session flag makes sense downstream; `targetStudents` itself is NOT written here — `setAssignmentTargetsV1` is the sole writer of that field (division of labor, spec §2a). Caller invokes the CF separately after `createAssignment` resolves, passing the same `assignmentId` (== the returned `id`, == the session id) as `sessionId`.
- **plc-template-group-promotion**: Optional override for the canonical synced-quiz group when bubbling up a template. Default behavior is "use whatever group the source quiz already participates in (via `quiz.sync` on the user's library card)". When the source quiz isn't yet synced, callers MUST mint a group up-front and pass its id here — this hook does NOT promote Drive-only quizzes to synced groups (that lives in the QuizWidget `handleShareWithPlc` path, which has Drive content already loaded).
- **plc-template-recursion**: Phase 3 reverse-bubble-up suppression. Set by the PLC Library "Add to my board" import flow so picking up an existing template doesn't recursively create another template. Default `false` — every PLC- mode personal assignment authored from scratch fires a template write so teammates see it on their PLC Assignments tab without an extra step.

## `hooks/quizAssignments/writers.ts`

- **join-code-legacy-takeover**: An unclaimed legacy code may still carry a live session; claiming it would take it over.

## `hooks/quizRubricRefresh.ts`

- **rubric-refresh-order**: Grading must never run ahead of the copy that grades on reload.
- **rubric-refresh-trigger**: The session write wakes the gradebook and PLC triggers, which never watch the content doc.
- **rubric-peer-count**: Counting the quiz's other assignments stops the save on a temporary failure (network, quota, expired Drive access), so a short count is never shown as complete. It leaves out an assignment it can never read, because the save cannot rescore that one either and it must not block every later edit.

## `hooks/quizSession/collections.ts`

- **attempt-ledger-scope**: Top-level cross-launch attempt ledger. Sits alongside `/quiz_sessions/` and accumulates a student's completed-attempt count across every LAUNCH of a single ASSIGNMENT. It is scoped per (assignment, student) — NOT per quiz template — so a student can complete every assignment a teacher builds from the same library quiz; the cap only stops re-attempts of the SAME assignment across re-launches (where the per-session `responses/{key}` counter resets each launch and a teacher's "1 attempt" intent would otherwise be bypassed). Doc id: `${assignmentId}__${studentUid}` (see `quizLedgerKey`), where `assignmentId` is the session id — a deep-link/Classroom attach is 1:1 with a session, and re-launching the same assignment resolves to the same session by code. Schema: `QuizAttemptLedger` in types.ts.
- **archived-responses-design**: Archive subcollection for responses removed by the teacher. Holds a copy of the original response doc plus archive metadata (`archivedAt`, `archivedBy`, `archiveReason`). The live doc is deleted so the deterministic key is freed for a fresh rejoin; the archive preserves partial answers for teacher recovery + dev queries beyond the 48h window the user asked for. Cleanup is intentionally not scheduled — retention is currently indefinite; revisit if storage cost becomes a concern.

## `hooks/quizSession/draftHelpers.ts`

- **pin-shared-response-doc**: Unknown ownership → conservatively keep (never clobber a PIN-mate whose snapshot we can't time-bound).
- **pin-shared-response-doc**: Decide whether a single history doc belongs to the removed student's own occupancy of the (possibly shared) response key, and may therefore be deleted. Anonymous PIN joiners share a deterministic `pin-{period}-{pin}` response doc (and its `/history` subcollection) with any roster-mate on the same normalized period+PIN. Deleting the _entire_ subcollection on `removeStudent` would clobber a still-present classmate's recovery history. We bound the delete to `[joinedAt - skew, removalTime + skew]` — the window during which the removed student occupied the doc. `joinedAt` is immutable once set and is stamped only when the response doc is (re)created, i.e. after any prior occupant's doc was deleted and the key freed. So a prior occupant's orphaned snapshots were all written before this occupant's `joinedAt`, fall outside the window, and survive. Callers only invoke this when a `joinedAt` lower bound is actually known (the removed student's response doc was resolved). Without that anchor there is no basis to define the occupant's window, so the caller falls back to the legacy whole-subcollection delete instead of calling this. Robustness: - `snapshotAtMs === null` (legacy/unreadable timestamp): KEEP the doc. The `create` rule has always stamped `snapshotAt == request.time`, so a genuinely missing server timestamp means a malformed/legacy doc whose owner we can't prove on a shared key — leave it rather than risk deleting a classmate's entry. Worst case is a small orphan tail (teacher/admin can sweep), never cross-student data loss. - The `skewMs` pad absorbs client/server clock disagreement (server `snapshotAt` vs. client `joinedAt`) so the current occupant's own boundary entries aren't stranded.
- **history-owner-unknown-keep**: Coerce a history doc's `snapshotAt` (Firestore Timestamp), or any Timestamp/number/null shape, to epoch milliseconds. Returns `null` when the value can't be interpreted as a time — callers treat that as "owner unknown" and conservatively keep the doc rather than risk clobbering a PIN-mate's entry.
- **history-removal-clock-skew**: Clock-skew tolerance applied to the history-removal window. History `snapshotAt` is a Firestore server timestamp while the response doc's `joinedAt` is a client `Date.now()` from a (possibly skewed) Chromebook, so the two clocks can disagree by a few seconds. We pad the window by this amount on both ends so the current occupant's own early/late snapshots are never accidentally left behind — without widening it so far that a colliding classmate's neighbouring entries get swept in. A prior occupant of a `pin-{period}-{pin}` key joined and answered an entire session earlier (far more than this pad), so they remain safely outside the window.
- **draft-legacy-status**: Mirror `isUnsafeStatusDowngrade`: treat legacy entries with `status === undefined` as submitted so a downgrade attempt on a legacy answer still gets a forensic snapshot.
- **draft-legacy-status**: Use `!== 'draft'` rather than `=== 'submitted'` so legacy entries with `status === undefined` (predate the draft flag — treated as submitted everywhere else via `isAnswerSubmitted`) are also protected from being silently downgraded to draft.
- **draft-status-downgrade-race**: Defensive predicate: refuse a draft autosave that would downgrade an already-submitted answer's status to 'draft'. The cache-driven autosave path can re-fire for the same question during the SSO listener-fast race window (back-nav before the response listener echoes the just-submitted answer back, so the local `submitted` state briefly flips false), and without this guard the autosave silently flips status 'submitted' → 'draft' and drops the question from the teacher's "Finished" view. Explicit submits (`isDraft=false`) still pass through.
- **draft-settle-timeout**: Resolves once every pending draft write settles, or after `ms` so an offline queue can't hang a submit.
- **draft-blank-guard**: Defensive predicate: refuse a draft autosave that would overwrite a non-empty saved answer with the empty string. Almost always indicates a race (editor briefly emitted '' after a remount or a hydration miss) rather than a deliberate clear. Explicit submits (`isDraft=false`) bypass this — a student who really wants to clear an answer can still submit empty.

## `hooks/quizSession/joinHelpers.ts`

- **response-probe-pin**: Probe the deterministic key. For anonymous joiners, `permission-denied` here means either no doc yet or a doc written by a different anon UID (a PIN collision, or the same student on a fresh browser session): the read rule denies both alike so the key can't be used to probe PINs. Treat it as "no doc from here" so the caller falls through to the legacy probe / create path; a create on a taken key is then denied and surfaces through joinQuizSession's outer catch. For SSO/studentRole users, `permission-denied` is a legitimate class-gate denial (and `deterministicKey === authUid`, so the legacy probe wouldn't run anyway) — let it propagate so the join fails fast instead of attempting a doomed write.
- **seat-ref-anon-key**: `seats/{uid}` points the content rule at the caller's response (anonymous keys aren't the uid).

## `hooks/supportStaff/useCaseload.ts`

- **caseload-poll-no-teacher-data**: Live progress is polled from the callable; support staff never open the teacher's live data.

## `hooks/useActivityWallLibrary.ts`

- **activity-wall-blank-class**: Spread the full entry so all optional fields (including classIds, rosterIds, and any future additions) are persisted. Strip `classId` when empty so Firestore never stores a blank legacy class id.
- **activity-wall-session-id**: Upsert an activity. Caller controls the `id` (stable across edits so existing `activity_wall_sessions/{teacherUid}_{id}` continue to match) and the `createdAt`/`updatedAt` timestamps.
- **activity-wall-library-per-user**: useActivityWallLibrary — per-user Activity Wall library. Streams reusable Activity Wall activity definitions from `/users/{userId}/activity_wall_activities/{activityId}` and exposes upsert/delete operations. Activities used to live inline on the Activity Wall widget's `config.activities` array, but that meant removing the widget destroyed the activities. This hook is the new source of truth so activities survive widget removal and stay in sync across multiple open Activity Wall widgets via `onSnapshot`. Submissions are NOT stored here — they continue to live in `activity_wall_sessions/{teacherUid}_{activityId}/submissions/*`. The `id` of a library entry matches the `activityId` portion of the session id, so existing sessions keep matching after migration.

## `hooks/useAdminBuildings.ts`

- **buildings-seed-leak**: No org, or another district: empty, never the Orono seed.
- **buildings-seed-loading-window**: `orgBuildingsLoaded` flips to true after the first snapshot (or the "no org" reset). The seed fallback is returned in the org-set-but-loading window so the UI never shows blank, but consumers can suppress destructive actions (like removing orphan chips) until the list is confirmed.
- **buildings-seed-leak**: No org, or another district: never leak the Orono seed.
- **org-buildings-seed-leak**: Use useContext directly rather than useAuth() so the hook still works in test setups (e.g. WidgetBuildingToggle) that render without AuthProvider. If no provider is mounted, `orgId` is undefined — treated like "no org" so a provider-less render yields an empty list rather than another district's seed names.

## `hooks/useAssignmentClassActions.ts`

- **single-gate-clock**: A single line's own clock must not hold students out once the teacher opens it; other open classes keep it.
- **assignment-decision-fresh-read**: Decisions read the stored doc, never this render's snapshot, so a second tab or a quick double click can't race.

## `hooks/useAssignmentDetailActions.ts`

- **targetgroupids-replace**: Client-owned sibling the CF never writes (spec §2a division of labor). `targetGroupIds` is safe to replace wholesale — it isn't a nested map.
- **deargeted-archive**: An un-skip deletes a marker pointer; it is not a de-targeting, so it must never be archived as a removed student.
- **close-now-accommodated**: A window edit must still reach the pointer docs this assignment already fanned out, or "Close now" never reaches accommodated students.
- **accommodation-no-retro**: Expand once so the assignment doc stores the same snapshot the CF fans out. Roster defaults are NOT re-applied: the stored snapshot is frozen, so a standing accommodation added later never lands retroactively.

## `hooks/useAssignmentPseudonyms.ts`

- **pseudonym-unhandled-rejection**: `allSettled` itself can't reject, but the `.then` handler body can throw (non-iterable shape drift in `byStudentUid`, an error inside `logError`, a `setResolved` race during unmount). Without this `.catch`, that becomes a global `unhandledrejection` and the viewer is stuck on empty maps forever with no signal.
- **pseudonym-partial-resolution**: `Promise.allSettled` (not `Promise.all`) so a single classId's lookup failing — 403 from a revoked share, transient CF unavailability, etc. — must not zero out the entire map. Partial resolution is strictly better than zero; downstream consumers fall back to PIN / 'Student' for unresolved uids.
- **classids-key-parsing**: Value-stable identity for the ref list's content, same rationale as `classIdsKey`. Used ONLY as an effect-dependency trigger — never parsed back into refs (a sourcedId/email containing '|' would mis-split a joined key). The effect reads the actual refs from the `targetStudents` prop directly (closed over at effect-run time), not from this key.
- **pseudonyms-former-students**: Students who left the class; names only, never class members.
- **student-pseudonym-privacy**: `studentUid` -> namespaced `StudentTargetRef` key (`classlink:{sourcedId}` / `test:{emailLower}`, see `utils/studentTargetRef.ts`). Lets grading viewers (C4) resolve a response's `overridesBySourcedId` entry on the teacher's assignment doc without ever seeing the raw sourcedId/email.

## `hooks/useAudioRecording.ts`

- **recording-duration-source**: Client-measured duration: Chrome-recorded webm reports Infinity on the media element, so the element is never the source of truth.
- **recording-write-order**: Serialized so a wipe can never land before a chunk queued ahead of it.
- **quiz-recording-privacy**: Audio capture state machine for a quiz recording question. Modeled on `hooks/useScreenRecord.ts` (re-entrancy guard, mounted guard, onstop blob handoff) but for `getUserMedia({ audio: true })`. Nothing leaves memory until `commit()`: `discard()` drops the blob and writes nowhere, which is the only refusal mechanism a student has. There is deliberately no pause/resume.

## `hooks/useAutosave.ts`

- **autosave-failure-reset**: A different record starts clean, so the previous one's failure must not follow it here and leave it reading "Couldn't save" untouched.
- **autosave-write-ok-ref**: Set synchronously inside the write; `status` lags it by a React render, so reading that instead would call a just-failed write a success.
- **autosave-outstanding-state**: The draft as it stood when the last write started, seeded with the draft the editor opened on so an untouched record is never written back. Held as state because `outstanding` is read during render, and mirrored into a ref because `flush` has to read it synchronously mid-promise.
- **autosave-reset-key**: Identifies what is being edited. When it changes the editor has been pointed at a different record, so the baseline moves to the incoming draft and an untouched record is never written back.
- **autosave-token-baseline**: The draft's fields, as a dependency-array-shaped value. Outstanding work is measured against what was last written rather than against what the editor opened with, so a field edited, autosaved, and then typed back to its original wording is still owed a write. A caller's `isDirty` cannot do that job — its baseline goes stale the moment autosave persists anything.

## `hooks/useBackdropDismiss.ts`

- **backdrop-drag-click**: Props for an overlay element that should dismiss on a backdrop click but survive a drag that started inside the panel and ended on the backdrop. A `click` fires on the nearest common ancestor of the pointerdown and pointerup targets, so a select-drag from inside a modal released over the backdrop targets the backdrop itself — indistinguishable from a real backdrop click, and the reason a modal would close and discard everything in it. Tracking where the press and release actually landed tells the two apart; a click with no pointer events behind it still dismisses. Capture phase so a descendant that stops propagation can't leave the tracking refs stale. Spread the result on the backdrop element.

## `hooks/useBackgrounds.ts`

- **backgrounds-admin-queries**: Non-admins need separate queries to avoid reading restricted documents (admin-only)

## `hooks/useBankSources.ts`

- **bank-district-canonical**: Only site admins can mark a canonical with a district item, so that id verifies it.

## `hooks/useClaudeReview.ts`

- **sub-share-no-teacher-listeners**: A substitute's shared view opens no teacher listeners and never shows the mark.

## `hooks/useClickOutside.ts`

- **click-outside-pointer-events**: Listen on `pointerdown` rather than `mousedown` + `touchstart`. Pointer events are the source events; mouse events are synthesized from them as compatibility. When a React handler calls `e.preventDefault()` on a `pointerdown` (e.g. DraggableWindow.handleDragStart suppressing native text-selection during drag), the synthesized `mousedown` is also suppressed — which would silently break click-outside dismissal for any popover whose host widget started a drag. Listening on `pointerdown` itself avoids that compatibility-event gap and also unifies mouse/touch/pen handling under one listener. A popped-out window is its own document, so every open window listens.
- **click-outside-ref-deps**: Track the latest ignoreRefs in a ref so the listener always sees the current value WITHOUT the array being an effect dependency. Otherwise consumers that pass an inline literal (e.g. `[buttonRef]` — see DraggableWindow, ToolDockItem, FolderItem) would tear down and re-add the document listeners on every render of the consuming component. Using useLayoutEffect ensures the ref is updated before any subsequent event listener invocation can read a stale value.

## `hooks/useCommentBank.ts`

- **comment-bank-no-overwrite**: Never write over a bank this tab couldn't read.

## `hooks/useDictation.ts`

- **dictation-mic-prompt-focus**: The first listen can show the browser's mic prompt, which must not count as leaving the tab.

## `hooks/useDistrictLibraryAdmin.ts`

- **district-header-id**: Never derived from the item id: staff who can't read the header must not be able to find the content.
- **district-library-canonical-idempotent**: Creates the canonical at the item's recorded id, or updates it when an earlier attempt already made it.

## `hooks/useDistrictLibraryFolders.ts`

- **folder-merge-nameless**: Throws when another admin deleted the folder, so a merge write cannot bring it back nameless.

## `hooks/useDistrictPackage.ts`

- **district-package-org**: Which org doc limits this user: null when nothing does, so Orono staff and students never read one.

## `hooks/useDragScroll.ts`

- **pointer-passive-listeners**: Explicit { passive: false } so preventDefault() reliably suppresses native scroll/text-selection. Some browsers default pointermove to passive, which would silently ignore preventDefault.
- **drag-scroll-dnd-kit**: Block dnd-kit's document-level sensors from seeing this move. stopPropagation prevents the event from bubbling to document/window; stopImmediatePropagation alone wouldn't help since dnd-kit listens higher up the tree.

## `hooks/useDriveReconnected.ts`

- **drive-reconnect-ref-after-render**: Sync the latest callback into the ref AFTER render to avoid mutating a ref during the render phase (which React Compiler / React 19 prohibit). The cost is one extra effect run per render, which is negligible — the subscription itself only mounts once via the empty-deps effect below.

## `hooks/useEphemeralAppLanguage.ts`

- **ephemeral-language-unmount**: An unmount mid-switch must not let the in-flight change win the revert.
- **ephemeral-language-no-persist**: Switches the app shell to a student's accommodation language for the life of one session WITHOUT persisting it (D34): the detector caches to `spart_language`, and a shared Chromebook must not inherit the choice. The key's value is snapshotted and restored after every switch.

## `hooks/useFileDrop.ts`

- **file-drop-default-prevent**: Disabled only stops the file being taken. The default is prevented either way: a zone that lets the drop through navigates the tab to the file, and whatever the teacher had half-filled in is gone.
- **file-drop-default-prevent**: Drag-and-drop onto a file zone, alongside the click-to-browse input it already has. The browser opens a dropped file as a page unless every drag event over the zone is prevented, so all four handlers belong on the zone.

## `hooks/useFirestore.saveTransaction.test.ts`

- **legacy-timer-migration-merge**: The snapshot path renames timer/stopwatch to time-tool with a new config. Without the same rename here the merge takes the server's legacy config onto the locally migrated time-tool widget and corrupts it.
- **legacy-doc-merge**: A pre-Collections, pre-proportional doc must not be folded back in as-is: that would write widgets with no proportional bounds and a board with no collectionId, undoing both migrations.
- **offline-blind-write**: navigator.onLine is a hint, not a verdict: a blind setDoc fallback here would queue an overwrite of the server copy the rules just refused.
- **offline-blind-writes**: A blind write queued offline would overwrite, on reconnect, whatever another device (or Claude) saved during the outage.
- **board-merge-baseline**: The save that folded in the other device's edit advanced updatedAt to a value this device now owns. A timestamp gate would blind-write here and undo that edit; the merge keeps it because the baseline still holds this device's own pre-save copy of the widget.

## `hooks/useFirestore.ts`

- **shared-board-update-vs-set**: update (not set) preserves participants/originalAuthor/sharedAt so guests and host bookkeeping survive across mirrors.
- **share-no-run**: A Run belongs to the device carrying it out, so the share never holds one.
- **shared-board-merge**: Push the host or collaborator's local dashboard state into the shared doc. Strips the doc id and link bookkeeping so they don't leak to the other side. With a baseline, the write folds in a co-teacher's edits the local copy has not received yet instead of overwriting them.
- **sub-share-frozen**: The widgets array is captured both at the top level (for renderers that read `widgets`) and as `initialState` (for the sub-board "Reset board" action to deep-clone from). Two copies are deliberate and stay in sync only at creation time — the host can't update either after the fact.
- **share-self-parent**: Strip link metadata so the frozen snapshot can never reference itself as a parent, mirroring the regular `shareDashboard` write path.
- **sub-share-distinct-write**: Write a substitute-mode share. Distinct from `shareDashboard()` because substitute shares carry extra fields (expiresAt, buildingId, initialState, subEmails, driveGrants) and have different lifecycle semantics — no live mirror, no linkedShareId on the host's dashboard, expiration sweeps remove them. `driveGrants` is passed in here (not added via a follow-up updateDoc) so the share doc lands with the grants atomically. A crash after Drive grants succeed but before this write would orphan permissions; the caller is responsible for ordering: grant first, then call this. Even with that sequencing, the failure window is one network call instead of two.
- **share-id-adoption**: A doc someone else wrote at this id is never adopted as this user's share.
- **share-picks-seeding**: Every item on a never-shared board is this teacher's, whatever stale stamp a widget carries.
- **share-picks-seeding**: A never-shared board is only this teacher's, so its items are their picks; a re-shared one carries its old share's picks.
- **share-created-nonce**: Binds item copies to this share instance, so a re-created id can't read an old one's.
- **share-self-parent**: Drop link metadata from the snapshot so guests don't inherit the host's role bookkeeping and so a shared board can never reference itself as a parent.
- **shared-board-plc-tag**: Phase 6 — when set, tags the resulting `/shared_boards/{id}` doc with `plcId` so members of that PLC see it on the PLC Dashboard's Shared Boards tab. Mutating the field post-create is restricted to the host (rules pin it immutable for collaborators).
- **offline-batch-vs-tx**: Only whole writes: a batch queues offline, which a transaction can't.
- **viewas-no-autosave**: View as never autosaves boards (plan D11); the tab edits a local copy.
- **deferred-save-order**: A queued offline save for this board must land first, or this one would merge against a server that never saw it.
- **share-legacy-pick-fallback**: False under `share-content-safeguards`: a re-shared legacy board's widgets never stand in for picks.
- **save-merge-every-baseline**: Another device may have written since this one last synced; merge inside the transaction so that write survives. The merge runs on every baselined save rather than only when `updatedAt` moved: this device's own merged write advances the server timestamp to a value it then treats as its own, so a timestamp gate would let the very next save blind-write over the edit that was just folded in. When the server still matches the baseline the merge is a no-op by construction.
- **offline-error-code**: Firestore transactions reject outright while offline; a blind write queues instead. Gated on the error code alone — `navigator.onLine === false` may corroborate but must never stand in for it, or a permission-denied transaction while offline would fall through to a blind overwrite.
- **migrate-order**: Snapshot-path order: without migrateWidget the merge folds a legacy timer config onto a migrated time-tool widget.
- **normalize-server-board**: Bring a raw server doc up to the same shape the snapshot path produces before merging against it. Without this the merge folds an un-migrated legacy doc back in — widgets with no proportional bounds, boards with no `collectionId` — and writes that regression to Firestore.
- **share-marker-old-clients**: A new share skips an empty `connections` but keeps the `shareConnections` marker old clients' stale copies are ignored by.

## `hooks/useFirstRun.ts`

- **first-run-welcome-window**: A welcome left pending past the first week never appears, so a teacher who joined before the flag opened isn't interrupted (D4).

## `hooks/useFlashcardAssignments.ts`

- **delete-order-rules**: Its own write, and it must land first: once the session goes, no rule can reach it.
- **flashcard-getafter**: Same batch: the content rule checks the session's teacher via getAfter.

## `hooks/useFlashcardSets.ts`

- **flashcard-voice-patch-scope**: `checks` is the starting save's own Check sync, so a fill started by a draft never reaches a Check.
- **speak-admin-read**: Null when no stamp is possible, so a teacher without the flag never reads admin_settings.
- **flashcard-write-order**: Writes to one set run in order, so a background voice fill never overwrites a newer save.

## `hooks/useFocusLossPoll.ts`

- **focus-loss-poll**: Polls `document.hasFocus()` on an interval and invokes `onFocusLoss` on each `true → false` edge. Why a poll instead of just listening to `window.blur`? Modern Chrome and Firefox no longer fire `window.blur` when focus shifts to the URL bar, bookmark dropdowns, devtools, or other browser-chrome targets — the focus shift stays inside the browser's own chrome. `document.hasFocus()` still flips false in all those cases, so a poll watching the `true → false` edge restores the stricter detection without depending on which event the browser chose to dispatch. The seed is gated to first-call only, surviving subsequent re-renders driven by external state churn (e.g. Firestore snapshot listeners whose `myResponse.status` change tears the calling effect down and rebuilds it). Re-seeding on every render would silently swallow a focus loss that happened while the snapshot was in flight — the re-seed would land at `false` while focus was already lost, the next tick would see `false → false`, and the edge would be missed.

## `hooks/useFolderTree.ts`

- **folder-delete-rehome**: mode === 'delete-all' Collect this folder + all descendants. Delete folder docs for each. For items, we STILL re-home to the deleted folder's parent rather than deleting — destructive content loss must be explicit, not a side-effect of folder cleanup.

## `hooks/useForceReload.ts`

- **force-reload-loop-guard**: Without storage the loop guard can't hold, so don't force the reload.

## `hooks/useGlobalStyleEditor.ts`

- **window-transparency-board-switch**: originBoardId is re-checked against the active board when the debounce fires, so a board switch mid-drag can't write onto the wrong board.

## `hooks/useGoogleDrive.ts`

- **drawing-sharing-visibility**: Upload a drawing/annotation PNG to the user's Drive "Drawings" folder and return a shareable Drive viewer URL. Sharing: when the user is on a Google Workspace domain, the file is shared with that domain (so only colleagues at the same school can open it). Consumer accounts (gmail.com etc.) fall back to "anyone with the link" automatically — `makePublic` handles the consumer-domain case. Annotations can contain classroom info, so domain-restricted sharing is the safer default when available. NOTE: Returns a `drive.google.com/file/d/.../view` URL — intended for teachers clicking through to open the saved annotation in Drive's native viewer. This is **different** from `uploadBackgroundToDrive`, which returns a `lh3.googleusercontent.com/d/...` URL so the image can be rendered via CSS `background-image` (requires CORS-friendly headers). Annotations are teacher-facing artifacts, not embedded images, so the viewer URL is the appropriate return value.
- **drive-readonly-lookup**: Fetch all background images previously uploaded to Drive by this user. Returns an array of renderable URLs sorted newest-first. Uses a read-only folder lookup (findFolder) so browsing the "My Uploads" tab never creates empty folders as a side effect.
- **background-drive-public**: Upload an image file to the user's Drive "Backgrounds" folder and return a publicly-renderable URL for use as a dashboard background. Files are always shared as type: 'anyone' (anyone with the link) so that the URL works as a CSS background-image across all contexts, including student view and unauthenticated sessions.
- **dev-drive-rename**: Dev never renames a folder: the legacy one belongs to prod.

## `hooks/useGooglePicker.ts`

- **picker-loaded-event**: The Picker also fires `loaded` before the user chooses; resolving there would drop the real pick that follows.
- **picker-api-key**: Only the dedicated Google API key is valid for Picker — the Firebase API key isn't authorized for Picker API in GCP and makes the picker fail with "developer API key not valid". Picker works fine without a developer key (OAuth-only); it's only required for usage/billing tracking.

## `hooks/useGradebookLmsPush.ts`

- **gradebook-lms-same-scores**: AB-389: the server builds the grades from the same final scores this column shows.

## `hooks/useGradebookSettings.ts`

- **settings-cache-seed**: A cache-only empty snapshot must not seed a duplicate.

## `hooks/useGradebookSource.ts`

- **gradebook-mark-batch**: A history create reads its mark with getAfter, so each mark and its history share a batch.

## `hooks/useGuidedLearning.ts`

- **guided-duplicate-orphan**: Hand-rolled write (not via `saveSet`) so we can observe the freshly-created Drive file id and roll it back on Firestore failure — `saveSet` only surfaces the id on success and would leak an orphan Drive file otherwise. Mirrors `useQuiz.duplicateQuiz`. Reviewer flag from PR #1587.
- **guided-merge-fields**: Merge keeps library-owned fields (folderId, order) the editor never sees.
- **drive-no-tx**: Drive can't be transacted, so check the metadata revision before touching it.
- **guided-district-stamp**: Another district can't read Orono's unstamped marker; it lists the full sets instead.
- **guided-district-stamp**: A set stamped with a district other than Orono; Orono's list never shows it.

## `hooks/useGuidedLearningAssignments.ts`

- **key-location-per-response**: The key goes on each submitted response, never the session (as Quiz does).
- **gl-grade-from-key**: Index steps by id for O(1) grading lookups. `glData.steps` is the canonical set loaded by the caller — `session.publicSteps` strips answer keys for student safety, so we can't grade off the session. Dedupe first-wins (matches createSession) — last-wins can grade against a duplicate's differing correctAnswer.
- **delete-order-rules**: Its own write, and it must land first: once the session goes, no rule can reach it.
- **gl-query-index**: Equality-only, so no composite index; open assignments are never capped.
- **gl-reveal-on-response**: Publish student-facing score visibility for an archived assignment. Mirrors `useQuizAssignments.publishAssignmentScores`: recomputes per-response `isCorrect` + `score`, mirrors the visibility flag onto the session doc, and writes `revealedAnswers` onto each submitted response iff the teacher chose `'score-responses-and-answers'` (never the session doc). Pre-existing per-response values are overwritten so the operation is idempotent and self-correcting (responses submitted in student-mode are written with `isCorrect: null`). The signature deliberately excludes `'none'` — use {@link UseGuidedLearningAssignmentsResult.unpublishAssignmentScores} for the rollback path, which is a cheap two-write batch that doesn't require fabricating a placeholder `GuidedLearningSet`.
- **targeting-server-only**: Individual-student targeting (spec §5 B3): `targetMode` and `targetStudents` are persisted server-side only, by `setAssignmentTargetsV1` — the client never writes them.
- **gl-assignment-mode-field**: Frozen at creation from the org-wide `assignment-modes` admin setting. Stored under `assignmentMode` (not `mode`) to avoid colliding with the GL session's existing play-mode field. Defaults to `'submissions'`.

## `hooks/useGuidedLearningSession.ts`

- **gl-student-update-rule**: The student update rule allows only answers and completedAt to change; pin is fixed at join.
- **gl-completedat-rule**: The create rule requires completedAt null; a turn-in follows as an update.
- **session-getafter-batch**: One batch: the content rule checks the session's teacher via getAfter.
- **dedupe-steps-race**: Drop duplicate step ids, keeping the first occurrence. Same Drive-sync/ arrayUnion race documented at the top of this file for `set.steps` — a session-creation caller that derives both a step count and a step list from the same raw array must dedupe once up front so the two can never drift out of sync. Mirrors `dedupeQuestionsById` (`utils/quizMaxPoints.ts`, `utils/videoActivityGrading.ts`).
- **gl-grade-every-bug**: Require the submitted set to be exactly the correct set: every correct pair must be present AND no extra pairs may appear. Without the length guard a student who submits all correct pairs plus one wrong pair would be marked correct because `every` only checks the answer-key side.

## `hooks/useHelpResources.ts`

- **help-retry-permission**: Permission denials never succeed on retry; anything else may, so let it be counted again.

## `hooks/useImportConversionSettings.ts`

- **import-ai-unreadable-off**: An unreadable doc must keep AI off, never strand it half-on.

## `hooks/useInputSignals.ts`

- **input-signals-flush-rules**: Once the attempt moves on (a turn-in), the rules refuse its key; the awaited pre-turn-in flush already saved it.
- **input-signals-privacy**: Counts how answers are entered and logs edits to written answers, saved to the response; never keys pressed outside an answer box.

## `hooks/useLastAssignWhen.ts`

- **last-when-read-before-save**: Before the read lands, saving would overwrite choices the teacher never saw.
- **late-manual-scheduled**: Late work on a Manual due, kept apart so a Scheduled choice never unlocks a Manual due.

## `hooks/useLearningTargets.ts`

- **firestore-undefined-strip**: Strips undefined values so setDoc never rejects on optional fields.

## `hooks/useLinkedCollectionImport.ts`

- **linked-trust-rule**: Trust rule: boards[] is collaborator-written, so the share doc must name this link.
- **linked-collection-join-first**: Join the link first: a removed member or a closed link stops here, before any local writes.

## `hooks/useLinkedCollectionSync.ts`

- **linked-list-order**: The list changes first, so other tabs never put it back where it was.
- **linked-share-claim**: Claimed before the write, so a re-run can't share it twice; a failure stays claimed until reload.
- **linked-leave-walls**: No longer in this share's participants, so its members can't reach the walls.
- **linked-import-no-replace**: Read after the load: an import never replaces a board that already has the id.
- **linked-trust-rule**: Trust rule: boards[] is member-written, so the share must name this link and mode.

## `hooks/useLiveSession.ts`

- **live-session-clear-order**: Old students are listed now but cleared only once the fresh start commits.
- **live-session-rejoin**: Bumped on each join: a removed student's session read is revoked, so a rejoin must re-listen.

## `hooks/useLtiSessionNames.ts`

- **lti-name-resolution**: useLtiSessionNames — teacher-side name resolution for Schoology LTI students. The NRPS analogue of `useAssignmentPseudonymsMulti`. A Schoology student's response doc is keyed by a `schoology-sub` pseudonym uid that lives in no ClassLink roster, so the ClassLink resolver can't name them. (A student whose section IS linked launches under their ClassLink uid instead — the ClassLink resolver names those, and this hook covers the rest.) Instead this hook calls `ltiResolveNamesForAssignmentV1`, which fetches the session's Schoology context roster over NRPS and returns `{ uid → name }` — resolved ON READ, never stored. The result merges into the monitor's existing `byStudentUid` map, so `resolveResponseDisplayName` names Schoology students exactly like ClassLink ones. Gated by `enabled` (the session's `ltiNrps` flag) so it is a complete no-op — zero callable invocations — for every non-LTI session, which is the vast majority. Each NRPS roster is a whole section, so one cached fetch per set of seen sections covers everyone; a section launching later in the day changes `sectionsKey` and refetches. The module-level promise cache de-dupes sibling viewers and is invalidated when the authenticated teacher changes.

## `hooks/useMeetingRecorder.ts`

- **recorder-unmount-mic**: A stream that resolves after unmount would otherwise leave the mic on with nothing to stop it.
- **meeting-upload-create-only**: Create-only rule: the object already exists, or this user may no longer upload here.

## `hooks/useMiniAppAssignments.ts`

- **mini-app-session-cache**: Drop any cached view count so the Shared row re-issues the aggregation query on next mount — students opening the link post-reactivate will be missed otherwise (the cache is keyed by sessionId and module-scoped, so it survives unmount).
- **mini-app-reactivate-status**: The student gate keys off `status`; the old `endedAt` stays as audit history.
- **mini-app-batch-flip**: Row and session flip together so a failed session write can't leave a row that says active over a dead link.
- **mini-app-assignment-classids**: Intentionally do NOT mirror `classIds` onto the assignment doc. The student SSO gate reads `classIds[]` from the MiniAppSession (see `mini_app_sessions` Firestore rules); the assignment archive only needs targeting metadata that teacher-side code actually reads back, and no caller reads `assignment.classIds`. Matches the Quiz/VA/GL shape (their assignment docs also store `rosterIds` only).
- **mini-app-skipped-pii**: Durability for the individual-targeting skipped-ref count (canonical B3 rule): persists a plain, PII-free number onto the teacher's own assignment doc so the archive/In-progress row can render a "N skipped" marker after the create-time toast is gone. Names are never persisted.
- **mini-app-reactivate-status**: Re-open a previously ended share. Symmetric to `endAssignment`: flips the assignment doc's `status` back to `'active'` and the session doc's `status` back to `'active'`. The historical `endedAt` is intentionally left in place — the student gate keys off `status`, not `endedAt`, and preserving the timestamp keeps useful audit history. The session URL works again. Used by the view-only Shared archive's "Reactivate" action.

## `hooks/useMiniAppSession.ts`

- **sub-share-flag-order**: `individualTargeting` is written only by `setAssignmentTargetsV1` (§2a ordering guarantee: flag before pointer docs), never here.
- **mini-app-mode-derived**: Derived from `mode` so the two fields can never diverge. The iframe runner still reads `submissionsEnabled` to decide whether to show its Submit button, and the Firestore rule uses it as a secondary gate alongside the `mode` check.
- **mini-app-mode-derived**: Frozen at creation from the org-wide `assignment-modes` admin setting. Defaults to `'submissions'`. The session's `submissionsEnabled` field (which the iframe runner reads) is derived from this — the two fields can never diverge because callers don't pass `submissionsEnabled` directly.
- **mini-app-class-gate**: ClassLink `sourcedId`s for the student SSO gate. Derived upstream from the targeted rosters' `classlinkClassId` metadata. Empty when all targeted rosters are locally created — the rules' `passesStudentClassGateList` treats the empty list as "open to any student-role user," which matches today's behavior for the MiniApp session collection.

## `hooks/useMountedBoardCache.ts`

- **mounted-board-lru-stale**: Bounded history; stale ids are filtered at read time so a transient empty list can't wipe it.

## `hooks/useMyStudentVersions.ts`

- **student-versions-once**: S16: this student's Student versions for a session marked `hasStudentVersions`. Whether to ask is decided once, when the student's response first appears: a marker that lands mid-attempt never swaps the wording or holds the questions back (S18). `pending` holds the questions back so the original wording never flashes first.

## `hooks/useNotebookSharing.ts`

- **notebook-import-orphans**: Track every blob we upload so we can delete them if a later step (a failed upload, or the Firestore write) throws — otherwise a partial import leaks orphaned Storage objects (quota cost).
- **notebook-share-storage**: Publish + import SMART Notebooks for staff sharing. Sharing writes a `/shared_notebooks/{shareId}` doc that references the author's existing Storage download URLs (no file duplication — the token in each URL grants cross-user read). Importing makes a self-contained COPY: the shared pages/assets are downloaded and re-uploaded into the importer's own Storage so their notebook is independent of the original (a future "synced" mode would instead reference the share doc live).

## `hooks/useOrgBuildings.ts`

- **org-buildings-counts-spoof**: `users` is a derived count maintained server-side; `id`/`orgId` are fixed by the path. Hard-code safe defaults so caller data can't spoof counts — the rules also pin `users == 0` on create.
- **org-buildings-single-path**: AuthContext already runs a live onSnapshot on `/organizations/{orgId}/buildings` for the user's active org (grade-level resolution depends on it). When this hook is asked for that SAME org, reuse AuthContext's `orgBuildings` instead of opening a second listener on the identical path — otherwise every admin session that opens the Organization panel pays doubled Firestore reads on this collection. Super admins inspecting a DIFFERENT org (orgId !== auth.orgId) still fall through to their own subscription below.
- **org-buildings-seed-leak**: Use useContext directly so callers rendered outside AuthProvider (e.g. a test harness) don't throw; they'll simply skip the Firestore subscription and let the consumer fall back to seed data.

## `hooks/useOrgDomains.ts`

- **org-domains-status-spoof**: `status`, `users`, and `addedAt` are server-managed (status is DNS-verified by a Cloud Function; users is a derived count; addedAt is the admin's create stamp). Hard-code safe defaults so caller data can never spoof the verification state — the rules also reject a client-supplied `status != 'pending'` on create.

## `hooks/useOrgMembers.ts`

- **org-user-delete-preserve-sessions**: Full account deletion via the `deleteOrganizationUser` callable: the member doc, `/users/{uid}` and its subcollections, Storage, `/admins`, and the Auth record. `removeMembers` above is the roster-only path and deliberately stays that way — it backs the bulk "Remove from org" action. Pass `dryRun` to preflight: same scan, no writes, which is what the confirmation dialog shows. Student `quiz_sessions` are always preserved.
- **org-members-auth-outage-banner**: A total call failure is different from a partial batch failure: `activityMs` stays empty, so every row shows "Never signed in" — flag that as partial too so the UI surfaces the same banner.
- **org-members-auth-outage-banner**: `true` when at least one `admin.auth().getUsers()` batch failed server-side. The activity map still populates for every successful batch, but some rows will render as "Never signed in" that might actually be active — the UI must surface a banner so admins don't mistake an Auth outage for idleness.
- **org-claim-build-mismatch**: Response shape returned by the `createOrganizationInvites` callable (see `functions/src/organizationInvites.ts`). Mirrored here so view code doesn't need to import from functions/. The CF returns its own `claimUrl` built from a hardcoded prod origin. We rewrite it client-side from `window.location.origin` before handing the result to callers so invite links minted on a dev/preview deploy stay on that deploy — otherwise admins paste a prod URL while testing and the claim transaction runs against a different build than they can see.

## `hooks/useOrgSubscriptionReset.ts`

- **org-subscription-reset-render-timing**: Detects `shouldSubscribe`/`orgId` transitions for org-scoped Firestore subscription hooks and tells the caller whether to reset. Adjusts state during render (not a `useEffect`) so a transition is applied in the SAME render that observes it — a consumer reading the hook's data this render never sees the prior org's stale value. `onTransition` fires exactly once per key change, with `shouldClear` true when the subscription is turning off OR staying on for a _different_ org (see `shouldClearOnOrgKeyChange`). Callers should always reset their `loading` flag from `shouldSubscribe` and clear their data state when `shouldClear` is true.

## `hooks/useOrganization.ts`

- **org-soft-archive**: Subscribes to a single `/organizations/{orgId}` doc. Reads are gated at the rules layer to org members + super admins; non-members will see an error. Writes: `updateOrg` patches the org doc; `archiveOrg` soft-archives by setting `status: 'archived'` (the rules don't allow client delete at the domain-admin tier, and hard-delete cascades across sub-collections). Both mutations require the `org-admin-writes` feature flag to be enabled in the client gate — the rules still enforce role scoping regardless.

## `hooks/useOrganizations.ts`

- **org-listener-gating**: Subscribes to the top-level `/organizations` collection. Firestore rules allow org reads only for members of that org or super admins; a non-super-admin non-member will see a permission error. The hook gates the subscription behind `isSuperAdmin` so the common teacher path never triggers a failing listener. Writes (create / archive) are super-admin-only at the rules tier. Archive is a soft-archive (sets `status: 'archived'`) rather than a hard delete so sub-collections aren't orphaned — the rules allow hard delete via super-admin, but we keep archive non-destructive by default.

## `hooks/usePageProtections.ts`

- **ipad-fullscreen-quirk**: Whether this browser lets a page stay fullscreen; iPads drop it whenever an answer box takes focus, and some embeds can't open it.

## `hooks/usePaperAnswerSheetsSettings.ts`

- **paper-answer-sheets-fail-closed**: An unreadable doc must hide the feature, never strand it half-on.

## `hooks/usePaperSheetImageSharing.ts`

- **drive-link-sharing-domain**: undefined domain forces type:'anyone'. A domain grant does not make a file loadable from lh3.googleusercontent.com, which is the only route a teammate's sheet has to it — the same reason quiz stimuli and backgrounds share this way.

## `hooks/usePaperSheetStimulusImages.ts`

- **paper-sheet-stimulus-preload**: Resolves a quiz's paper sheet stimuli to printable `<img>` sources (docs/plans/shipped/QUIZ_PAPER_SHEET_STIMULI.md D16). Runs as the list changes rather than at print time, so the teacher sees a stimulus they cannot load while they are still editing, and the print button has the sources already in hand.

## `hooks/usePendingTeammateQuizCopies.ts`

- **plc-copy-ordering**: Join first: it is idempotent and leaves nothing local behind if it fails, so a half-built copy can never outlive a failed membership write.
- **plc-deferred-quiz-copies**: usePendingTeammateQuizCopies — once-per-session sweep that builds the library copies a PLC teammate's delegated print run deferred (docs/plans/shipped/PLC_DELEGATED_PAPER_PRINTING.md D20). When a teammate prints response sheets for a teacher who does not yet hold the quiz, and SpartBoard cannot reach that teacher's Drive, the server writes the batch with a reserved quiz id and a `pendingQuizCopy` marker instead of failing. This sweep runs in that teacher's own session — where their Drive is live — and materializes the copy, which is the only thing the print run was ever waiting on. They open SpartBoard before they can scan the stack, so the copy is always there by the time it matters. Bounded and idempotent: a batch already bound to a copy clears its marker without writing anything, and a failed run leaves the marker for next session.

## `hooks/usePeriodAccess.ts`

- **period-close-lock-semantics**: Where a period's close is held: only a Manual due (`dueLocks`); a Scheduled close never caps Start or Extend.

## `hooks/usePlcAggregate.ts`

- **plc-aggregate-parse-strictness**: Parse a Firestore aggregate doc into the typed `PlcAssessmentAggregate`, or `null` if a required scalar is malformed or any nested entry is bad (the doc is dropped, not partially parsed — a half-rollup would render misleading numbers). The doc `id` is authoritative for `assessmentId` (the function keys the doc on the canonical assessment id). `ranAt` tolerates the `serverTimestamp()`-resolved Timestamp, legacy plain millis, and an unresolved pending sentinel (→ 0, the "updating…" window) via `tsToMillis`.
- **plc-aggregate-parse-strictness**: Parse one nested `perQuestion` entry, or `null` if malformed. A single bad entry rejects the whole aggregate doc (rather than silently dropping a question) so a partially-parsed rollup never renders as if it were complete.
- **plc-aggregates-read-model**: Live subscription to a PLC's anonymized assessment aggregates (Decisions 6.0 + 3.3, §3.6). Each `PlcAssessmentAggregate` is the member-readable, **server-written** rollup for one common assessment, stored at `plcs/{plcId}/aggregates/{assessmentId}` (doc id == the assessment id the `aggregatePlcAssessment` Cloud Function keyed it under). Members read these small docs instead of every teacher's raw `PlcContribution` — this is the FERPA fix (no student names / per-student rows) AND the Meeting-Mode data spine (one cheap doc, not the unbounded contributions stream). Clients NEVER write aggregates (the rule pins `allow create,update,delete: if false`); this hook is read-only. Mirrors the other `usePlc*` subcollection hooks: - Back-compat (Decision 1.4): reads the deduped `aggregates` slice from a mounted `PlcProvider` when present, else opens its own `onSnapshot`. - Parser is tolerant of `serverTimestamp()`-backed `ranAt` AND legacy plain-number values during rollout (`tsToMillis`), and defensively drops a doc whose nested arrays are malformed. - Pass `null` for `plcId` to disable the listener cleanly. Two views are exposed: the full list (`aggregates`, ordered by `assessmentId` for a stable render order) and an `aggregatesById` map for the common "render the rollup for THIS assessment" lookup Meeting Mode + Shared Data need.

## `hooks/usePlcAssignmentIndex.ts`

- **plc-index-mirror-failure**: Mirror a status change to the PLC index entry. Called fire-and-forget from `pauseAssignment` / `deactivateAssignment` / `reopenAssignment` whenever the canonical assignment carries `settings.plc`. Failures log but never reject — the canonical assignment update is the primary write and must not be blocked by the mirror. `not-found` here is benign: it means the index entry was deleted (or the PLC was) between the canonical write and this mirror call. The In-progress / Completed sub-tabs will simply not show the entry — same end state as a successful mirror to a deleted row. Quiz assignments made since quiz rows left the index (#2955) have no entry at all; rules deny that update, so a denial on a missing entry is benign too.

## `hooks/usePlcAutoPullSync.ts`

- **plc-auto-pull-dedupe**: Guard against re-firing an auto-pull for the same (groupId@version). This set is NOT cleared on success — once a (groupId@canonicalVersion) has been pulled we never pull it again, even before the local snapshot's `lastSyncedVersion` catches up (snapshot lag would otherwise re-trigger). Entries are removed only on FAILURE so the next canonical bump retries. Keyed `${groupId}@${canonicalVersion}`.
- **plc-auto-pull-policy**: usePlcAutoPullSync — §5.2 auto-pull-when-safe orchestration for PLC synced content (quizzes + video activities). Decision 5.2 (PRD §5.2): a teacher's local Drive replica of a PLC-shared quiz / video activity should AUTOMATICALLY pick up a teammate's published edit when the local replica has no unsaved edits — no manual "pull" click. When the local replica DOES carry unsaved edits and the canonical advanced, we must NOT silently overwrite; we surface a conflict the card renders as a "Synced copy changed — keep yours / pull theirs" prompt. This hook wires the pure {@link decidePlcSyncPull} verdict to the live canonical-version stream and the per-replica pull function. It is generic over the replica metadata so the quiz and VA cards share identical logic: - `replicas` — the teacher's synced personal copies (each carries `id` + `sync.{groupId,lastSyncedVersion}`). - `canonicalGroups` — live `Map<groupId, { version }>` (from `useSyncedQuizGroupsByIds` / VA equivalent). - `dirtyReplicaId` — the replica with unsaved local edits right now (the open collaborative editor's replica id), or null. - `pull` — pulls canonical into one replica (`pullSyncedQuiz` / `pullSyncedVideoActivity`); returns the refreshed meta. Behavior: - For every replica whose canonical advanced AND that is NOT dirty, the hook fires `pull(replica)` exactly once per (groupId, canonicalVersion), surfacing the refreshed title via `onAutoPulled` so the card can toast. - For a dirty replica whose canonical advanced, the hook records a `conflict` entry (keyed by groupId) instead of pulling. The card renders the prompt; `resolveConflict(groupId, 'theirs')` pulls (discarding local edits — the teacher's explicit choice), `resolveConflict(groupId,'mine')` dismisses the prompt and bumps the local `lastSyncedVersion` so the same canonical version doesn't re-prompt (their change is acknowledged; the next teammate publish re-arms it). The hook never blocks the canonical write path and tolerates pull failures (logged, surfaced via `onError`); a failed auto-pull is retried on the next canonical bump.

## `hooks/usePlcBuildingDirectory.ts`

- **plc-directory-privacy**: Reads the slim, PII-free `/plcIndex` mirror (server-written by mirrorPlcIndex) rather than `/plcs` — org peers must never read teacher emails/displayNames off the full root doc. The index doc carries name / orgId / buildingId / opaque memberUids + count, which is exactly what this hook projects.

## `hooks/usePlcDocs.ts`

- **plc-doc-merge-rules**: Patch-only updates so a teammate's concurrent edit on the _other_ field isn't reverted by our stale local snapshot. The rule's `keys.hasOnly(...)` check applies to the post-merge doc, so a partial `updateDoc` passes — `id`/`createdBy`/`createdByName`/`createdAt` stay immutable because they're untouched.

## `hooks/usePlcInvitations.ts`

- **plc-invite-orgid-absent**: Same-org invite default: record the inviting PLC's orgId on the invite when present (only ever write a non-empty string — never `null`/`''`, so a legacy PLC without tenancy leaves the field absent rather than stamping a meaningless null). The create rule imposes no `keys().hasOnly()` lock, so this optional field is permitted.
- **plc-invite-tenancy**: Same-org invite default (PRD §1.1, Decision 1.1). When the inviting PLC's root doc carries an `orgId`, the caller passes it here so the invite record is stamped with the same tenancy — making the invite discoverable/scoped to the org without an extra read of the PLC root. Omit / pass `null` for a legacy PLC that has no `orgId` yet (the field is then simply absent on the invite doc).
- **plc-invite-doc-id**: Deterministic invitation doc id used by both the client and the Firestore security rule (`plcInviteDocId` in firestore.rules). Keeps the rule's accept-flow check `O(1)` — no enumeration required. Re-sending an invite to the same email overwrites the previous record, which is the desired behavior (re-arms a declined invite).

## `hooks/usePlcMeetings.ts`

- **plc-meeting-decision-parse**: Parse one nested `decisions[]` entry, or `null` if malformed. The rules deliberately leave the interior shape unvalidated (CEL can't `.every()` a list), so the parser owns it: a malformed decision is dropped (not the whole meeting) so one bad row doesn't blank an otherwise-readable record. `linkedDataCard` is carried through only when its `assessmentId` is a string.

## `hooks/usePlcNoteCrdt.ts`

- **plc-note-seed-race**: Load the compacted snapshot, seeding it from the note's plain fields the first time this note is opened collaboratively. Seeding runs in a transaction so two teachers opening at once can't both insert the body and converge on a doubled note.
- **note-crdt-compaction**: Only ids folded into the snapshot above — an update written during compaction is not in this list and survives.
- **plc-note-crdt-payload-ceiling**: Merging the burst into one doc is the cheap path, but a big paste can push it past the payload ceiling — and the rule rejects the write after the buffer has already been drained, so the edit would never reach a teammate while the local doc and the mirrored `body` both kept it. Fall back to publishing the buffered updates individually, which `applyTextEdit` keeps individually small by chunking long inserts.
- **plc-note-version-legacy**: A legacy note that never carried `version` must not gain one — the rule rejects introducing the field.
- **plc-note-version-retry**: Write note fields under the rule's `new == old + 1` version precondition, re-reading and retrying when a teammate's write lands first. Safe to retry only because every caller here writes content the CRDT has already converged on — the retry rewrites the same bytes, it doesn't resurrect a stale draft.
- **plc-note-crdt-transport**: Firestore transport for a note's CRDT document. There is no Realtime Database in this project, so Yjs updates ride in a subcollection: `plcs/{plcId}/notes/{noteId}/yUpdates/{updateId}`, each doc one base64 update, streamed to every member by `onSnapshot`. Local edits are batched for ~400ms and merged into a single update doc, so a burst of typing costs one small write rather than one per keystroke. Two derived writes land back on the note doc itself: - `yState`, a compacted snapshot, so a new reader replays one document instead of the whole update log. Compaction deletes only the update ids it actually merged, so an update written mid-compaction survives. - `title` / `body` / `actionItems`, a plain-text mirror, so search snippets, action-item rollups, markdown preview, trash/restore and the OLF converter keep reading the fields they always read. Every note-doc write still bumps `version`, because the security rule requires `new == old + 1`. Losing that race used to mean losing an edit; now the CRDT has already merged the content, so both writers are trying to write the same thing and the loser simply retries against the fresh version. That is why this hook retries where the old editor raised a conflict toast.

## `hooks/usePlcNotes.ts`

- **plc-note-optimistic-version**: Optimistic version precondition (Decision 2.4) via a SINGLE non-transactional `updateDoc`. We deliberately do NOT use `runTransaction`: a transaction auto-retries on write contention and, on retry, would re-read the NEW canonical version and recompute `latest + 1` — which always satisfies the rule and SILENTLY OVERWRITES a teammate's concurrent same-field edit (the very loss this guard must prevent). Instead we send `version: expectedVersion + 1` computed from the version the caller LOADED. When a teammate already bumped the canonical version past `expectedVersion`, the rule's `new == old + 1` check fails and Firestore rejects the write — which we normalize to `PlcNoteVersionConflictError` so the caller reloads. Patch-only fields so a teammate's concurrent edit on the _other_ field isn't reverted by our stale local snapshot. The rule's `keys.hasOnly(...)` check applies to the post-merge doc, so a partial write passes — `id`/`createdBy`/`createdAt` stay immutable (untouched).
- **plc-note-optimistic-version**: Patch an existing note's content. Stamps `lastEditedBy/At` to the current user and enforces the optimistic version precondition (Decision 2.4): sends `version: expectedVersion + 1` computed from the version the caller LOADED (passed via `options.expectedVersion`) — NOT a fresh in-write read. A single non-transactional `updateDoc` is used deliberately: a Firestore `runTransaction` auto-retries on contention and would re-read the canonical version, recompute `latest + 1`, and silently overwrite a teammate's edit. Sending a fixed `expectedVersion + 1` instead makes the rule's `new == old + 1` check fail when a teammate already bumped past the base, surfacing `PlcNoteVersionConflictError` so the caller reloads rather than clobbering. Legacy notes that have never carried a `version` omit `expectedVersion` and keep saving (the rule's both-absent rollout escape hatch, last-write-wins).

## `hooks/usePlcQuizActions.tsx`

- **plc-sidecar-drive-file-scope**: Peers cannot read the owner's drive.file sidecars, so seed the group doc with them at share time (plan §11 PR5).

## `hooks/usePlcRubrics.ts`

- **plc-rubric-revive-update**: One-shot write of a PLC rubric entry. Mirrors `writePlcQuizEntry` — used from surfaces (e.g. the rubric builder) that know the target PLC but aren't subscribed to it. The doc id is the rubric id, so an unshared rubric leaves a tombstone that a re-share must revive with an update: the rules freeze `sharedBy*` / `sharedAt` / `createdAt` after create, so a fresh create payload is denied.

## `hooks/usePlcSharedBoards.ts`

- **shared-boards-rule-gate**: Live subscription to all `/shared_boards` docs tagged with the given `plcId`. Returns entries sorted newest-edit-first by `updatedAt`. Pass `null` for `plcId` to disable the listener (e.g. while the dashboard is closed). The `where plcId == ...` filter is a real rule gate: the `/shared_boards` `allow list` branch resolves that pinned value and requires the caller to be in that PLC's `memberUids`, so dropping the filter denies the query outright. Reading a single share by its (unguessable) id stays open to any authed user via `allow get` — that's the share-URL flow, not this listing.

## `hooks/usePlcTrash.ts`

- **plc-note-trash-rule**: The note update rule pins `lastEditedBy == request.auth.uid`, so the restorer must stamp themselves even on a deletedAt-only flip.
- **plc-note-trash-rule**: Restore a note honoring the optimistic version precondition: clear the tombstone, re-stamp lastEditedAt, and bump version+1 when the doc is versioned (un-versioned notes take the rollout escape hatch — no version introduced). lastEditedBy is left untouched (it stays whoever last edited the note's content); the rule does NOT require restamping it on a deletedAt-only flip because the membership gate covers the writer.

## `hooks/usePlcs.ts`

- **plc-org-tenancy**: Refuse to create an untenanted PLC for a no-org (external/free-tier) caller. PLCs are an org-only collaboration surface; the Sidebar (W1) already hides the entry point for external users, so this is defense-in-depth against any other caller. Orono / org members always resolve a non-null `orgId`, so they are unaffected. `createPlc` is invoked from a user gesture (the "Create PLC" form) where membership has long since resolved, so a null `orgId` here is a genuine "no org" — not the transient loading window.
- **plc-admin-query-rules**: Admin mode reads every PLC the caller's rules permit (apart from a bounded `limit`); member mode scopes to PLCs the current user belongs to. A super admin gets the whole collection unfiltered — the rules' isSuperAdmin() branch is resource-independent, so Firestore can prove an unconstrained query is authorized. Any other admin gets a same-org-filtered query instead: their rules branch requires isOrgMember(resource.data.orgId), which Firestore can only prove holds for every possible result with a matching where() clause — an unfiltered query would be rejected outright for them, not narrowed. We do NOT `orderBy('name')` on the server — that would add an index dependency (and the latency/index-build surprises that come with it). Instead the snapshot handler sorts by name client-side, so the admin list ordering the user sees is unchanged while the query relies only on the automatic `__name__` index (or the single-field `orgId` index).
- **plc-org-less-admin**: Defer so we don't trip react-hooks/set-state-in-effect. Same pattern as useRosters.ts for the signed-out branch. The org-less-admin case can't build a query the rules will ever authorize (see below), so it's treated the same as disabled rather than firing a guaranteed permission-denied listener.
- **plc-admin-query-rules**: Admin read mode. When true, subscribe to every PLC the caller's rules permit instead of the membership `array-contains` query, so an admin who isn't a member of every PLC can still enumerate them (e.g. the admin "push resource to specific PLCs" picker). A site-wide super admin (`isSuperAdminActor`) gets the whole `/plcs` collection, unfiltered — the rules' `isSuperAdmin()` branch is resource-independent, so Firestore can prove an unconstrained query is authorized. Any other admin (e.g. an org-scoped `building_admin`) instead gets a `where('orgId', '==', orgId)` query, since the rules' admin branch for them requires same-org membership and Firestore can only prove that for a filtered query. In this mode the mutation methods are no-ops — the picker only needs the list, and admins manage PLC membership through other surfaces. Defaults to false (membership-scoped list, all current callers unchanged).

## `hooks/usePreviewMode.ts`

- **preview-mode-strict-purity**: Read `?preview=1` on mount and strip it from the URL bar so a teacher copying the URL from the address bar gets the clean student URL. The flag is captured in a pure `useState` initializer (StrictMode double-invokes initializers in dev to verify purity; an impure initializer that mutates `window.location` would return different values on the two calls). The URL strip lives in `useLayoutEffect` instead — same UX guarantee (fires synchronously after commit, before the browser paints, so the address bar never momentarily shows `preview=1`), but the mutation is properly contained in an effect. A page refresh exits preview mode; the preview tab is meant to be looked at and closed, not refreshed.

## `hooks/usePreviewOptIns.ts`

- **preview-optins-auth-context**: Read directly so widget settings still render (with no previews) outside AuthProvider.

## `hooks/useProjectRun.ts`

- **project-run-rule**: A missing run is denied by the get rule; the id embeds our uid, so an existing one is readable.

## `hooks/useProjectUploads.ts`

- **project-upload-transit**: Only the transit copy is the client's to remove; once the archive has run there is nothing left in the bucket and Drive keeps the file.
- **project-upload-audit**: D24 — the log is the teacher's audit trail; a failed entry must never roll back the upload it describes.

## `hooks/useQuiz.ts`

- **quiz-translation-write-order**: Sidecars first, index second: an orphan Drive file is recoverable, a dangling index row is not.
- **quiz-stimuli-copy-shared-files**: Stimuli deep-copy keeps the SAME ids and Drive file references — the duplicate points at the same files (PLC decision Q16-adjacent).
- **quiz-translations-canonical**: A save never clears canonical translations (a peer's locales may be the only ones there), and the helper omits a partial load so a half-loaded map can't replace the whole canonical field.
- **plc-sidecar-drive-file-scope**: Peers cannot read the author's `drive.file` sidecars, so the whole payload rides the group doc (plan §11 PR5).
- **plc-sidecar-drive-file-scope**: Load the owner's translation sidecars so a share site can seed the group doc with them (peers cannot read `drive.file`-scoped sidecars).
- **drive-file-scope**: Parse a Google Sheet (chosen via the Drive Picker) and return quiz questions. `token` (optional) is a fresh `drive.file` access token to use for the Sheets API call — the import wizard threads it after the user picks the sheet (the Picker grants per-file `drive.file` access, so NO sensitive `spreadsheets` scope is needed), so the FIRST read succeeds even before the render-time `googleAccessToken` closure refreshes. Omitting it falls back to the closure token (unchanged behavior for other callers).
- **quiz-duplicate-unsynced**: Duplicate an existing quiz. Loads the source quiz content from Drive, mints a fresh id + Drive file, applies `suggestDuplicateTitle()`, and writes a new `quiz_metadata` doc. The copy is intentionally NOT synced — even when the source is a participant of a synced group, the duplicate becomes a standalone copy (one `(Copy)` collides with "shared with PLC" semantics, and a teacher who duplicates is asking for a private fork). Returns the new quiz metadata so callers can navigate to it (or surface the new title in a toast).

## `hooks/useQuizArtifactPlayback.ts`

- **quiz-artifact-playback-privacy**: Lazy fetch of one archived audio take for the student who recorded it (Brief 3.6). The bytes come back base64 from `getQuizArtifactPlaybackUrl` and become an object URL — the Drive file is never public and no access token reaches the browser. Nothing is requested until the student presses play: a results screen with six recording questions must not make six Drive calls for takes nobody listens to.

## `hooks/useQuizAssign.ts`

- **quiz-hidden-options**: Hidden option ids resolve to option text here so they never reach a student-readable pointer doc.

## `hooks/useQuizAssignments.ts`

- **quiz-review-flags-publish**: Remaining responses in subsequent batches (assignments with > ~398 submissions across a PLC). Each chunk is independently committed. If a chunk fails partway, the assignment + session visibility flags are already published (committed in `firstBatch`) — students will start seeing the review screen for already-graded responses, while the remaining `updates.length - responsesCommitted` rows still carry whatever `score`/`isCorrect` they had pre-publish. Re-running publish is safe and idempotent (the chunk reconstructs every patch from scratch), so we throw a structured error the caller can surface verbatim — "X of Y graded, re-run Publish to finish" — instead of a generic "Failed to publish."
- **quiz-protection-write**: When the caller omits protection (older sites that haven't been wired up yet, or an explicit "no protection" publish), write `deleteField()` so any prior protection on the doc is wiped. This matches the unpublish semantics: republishing without protection must NOT silently re-apply settings from a stale prior publish.
- **quiz-paper-write-order**: Paper rows go first so the visibility flip never exposes a stale transcript.
- **quiz-visibility-none-literal**: Belt-and-suspenders against a future caller that bypasses the type-level `Exclude<…, 'none'>`. The unpublish path lives in `unpublishAssignmentScores` and has different semantics (deleteField vs. mirroring); routing 'none' here would write the literal string and break the gradingStateFrom rule.
- **quiz-score-on-submit**: Without the flag the key can't be refreshed, so drop it rather than grade with stale answers.
- **synced-quiz-batch-order**: First batch: assignment + session writes plus as many response tags as fit. Committing this first means partial progress is safe: even if the second/third batch fails, the session is on the new version and a subsequent call will pick up the rest of the responses (the filter above skips already-tagged ones). We deliberately do NOT overwrite `quizTitle` on the assignment (or the session). The teacher-local quiz title is independent of the canonical synced title — an importer can rename their local copy, and rewriting that on every sync would be a surprise. Sync only touches the question content + version bookkeeping.
- **quiz-recording-sticky-marker**: Revoking the recording block stops NEW capture; it must not strand takes already committed. Clearing the marker would hide the grader, withhold the score and deny playback for work the student finished, so the marker is sticky while any response still carries artifacts. The already-loaded assignment carries the same marker, so a quiz that never recorded costs no extra reads at all.
- **quiz-presync-version-query**: Tag any pre-existing responses with the OLD `syncedVersion` so the results UI can render "Answered before v{N+1} update" chips. The first batch ALWAYS contains the assignment + session writes so a crash before any responses are tagged still leaves the session at the new version (the worst-case is some responses missing their pre-sync chip — recoverable by re-running). We chunk additional response tags into separate batches because Firestore caps a single batch at 500 writes; a PLC-shared assignment with hundreds of submissions across all peer teachers could otherwise blow the limit and reject the entire sync. Server-side filter: every response is initialized with `preSyncVersion: 0` at create time (see `useQuizSession.ts`) and the firestore rule pins creates to 0, so a `== 0` query returns exactly the rows that still need tagging. Equality (rather than `<`) ensures already-tagged responses keep the version at which they first fell behind — the chip on the results card needs that original snapshot, not the latest pre-sync version. It also avoids re-fetching/re-writing every previously-tagged response on every subsequent sync (write amplification).
- **quiz-presync-version-floor**: Floor the tag value at 1 so a response is never tagged with `0`. Canonical versions start at 1, so a synced assignment should always carry `syncedVersion >= 1` — but a future canonical-init change or a corrupt doc that lands with `syncedVersion: 0` would otherwise tag responses with `0`, the same value `where('preSyncVersion', '==', 0)` queries for. That would loop: every subsequent sync would re-fetch and re-tag the same rows forever. The floor turns a hypothetical bug into a no-op tag.
- **quiz-synced-group-leave**: Same rollback shape as the sync-join catch above: if we joined a synced group earlier, leave it before tearing down the local quiz copy. Without the leave call, a failed assignment-create would strand the importer as a phantom participant — exactly what the rollback is supposed to prevent.
- **synced-import-fail-closed**: Fail the sync import outright if the canonical doc is unreachable. Falling back to the inlined `shared.questions` would leave the importer with a sync-linked assignment whose local content was seeded from a (possibly stale) snapshot while `syncedVersion` claimed the canonical's current version — the assignment would render "Sync available" immediately after creation, confusing the importer. Better to surface the failure so they can retry or fall back to "Make a copy" in the picker.
- **quiz-share-metadata-patch**: Patch the local quiz metadata in place. We cannot use the canonical saveQuiz path here because it would re-publish the questions (and the canonical was just seeded with the same content — that would be a wasted version bump and a fresh listener fan-out). Direct merge keeps the linkage tight to the create-and-attach gesture.
- **quiz-session-delete-order**: Its own write, and it must land first: once the session goes, no rule can reach it.
- **quiz-resume-index**: A "natural" auto-end (useQuizSession.advanceQuestion end-of-quiz branch) leaves `currentQuestionIndex == totalQuestions`, which is out-of-bounds for `publicQuestions`. If we just flipped status back to 'paused', the next resume would jump to 'active' and every student would look up `publicQuestions[totalQuestions]` — undefined — and stall on the loading UI. Reset the index to a sensible resume point: -1 for teacher-paced sessions (teacher re-advances from the lobby) and 0 for student-paced sessions (students pick up from the start). A "manual stop" (deactivateAssignment) doesn't touch currentQuestionIndex, so we only reset when the index is actually out-of-bounds.
- **quiz-session-synthesis-billing**: R1: synthesize up front, billed to the teacher; the student fallback covers the assign-then-start race. Override-only flags added later go through `setAssignmentTargetsV1`, which re-triggers server-side.
- **quiz-translation-shuffle**: Translations ride the projection so locale strings share the English shuffle (§4.2). Bank-slot quizzes are never translated (D29).
- **assignment-target-sole-writer**: M17 individual-assignment targeting (spec §5 B3/A1). `targetStudents` is deliberately absent — `setAssignmentTargetsV1` is the sole writer of that field; the caller invokes it separately after this commits.
- **quiz-recording-privacy**: Recorded answers are a self-paced (student mode) feature: only there does a per-student submit exist to satisfy the Tennessen notice's promise. Strip the recording block for any other session mode, regardless of the media gate. Learning-target tags reach students only when the assignment opts in.
- **quiz-media-gate**: The fail-closed media gate lives here because `/quiz` mounts no AuthProvider: the teacher decides at assign time, and the decision travels on the session doc. Read via `useContext` rather than `useAuth()` so a provider-less caller denies instead of throwing.

## `hooks/useQuizDelete.ts`

- **quiz-delete-policy**: Quiz's delete policy: live assignments block a delete because the monitor and results need the library record.

## `hooks/useQuizDocumentImportSettings.ts`

- **paper-answer-sheets-fail-closed**: An unreadable doc must hide the feature, never strand it half-on.

## `hooks/useQuizPlcShare.ts`

- **plc-sidecar-drive-file-scope**: Peers cannot read the owner's drive.file sidecars, so seed the group doc with them at share time (plan §11 PR5).

## `hooks/useQuizSession.ts`

- **quiz-raised-hand-idle**: Deliberately no lastWriteAt stamp — a raised hand must not defer the idle auto-submit sweep (same convention as reportTabSwitch).
- **quiz-complete-idempotent**: Idempotent no-op: the doc was already finalized by an earlier completeQuiz call (other tab, retry, rapid double-click). We intentionally `return` instead of throwing — callers (handleSubmitAndAdvance, handleAutoSubmit, the auto-complete branch in handleAnswer) all `await onComplete()`, sometimes without a try/catch, so a thrown sentinel would surface as an unhandled rejection / wrong "submit failed" toast even though the submit actually succeeded earlier. Returning early mirrors `completeActivity` in `useVideoActivitySession`.
- **quiz-ledger-transaction-rollback**: Wrap submit in a transaction so the "already-completed?" check, the response status flip, and the cross-launch ledger increment are all atomic. Without the transaction, two concurrent submits (rapid double-click, two browser tabs) both read `status !== 'completed'`, both write `status: 'completed'`, and the `increment(1)` runs twice on both the response and the ledger — bypassing a 1-attempt cap. Score is computed from gradeAnswer() by the teacher/results view, not written by the student, to prevent client-side forgery. Ledger atomicity: the ledger write is intentionally NOT best-effort — if the rules deny the ledger update (e.g. a ledger-rule typo or schema drift) the entire transaction rolls back and the student's submit fails with a visible error. That's the right call: a silent "submit accepted but cap not recorded" would re-open the cross- launch bypass without any signal. Production rule changes against this collection MUST be deployed with care.
- **quiz-anon-ledger-fallback**: Resolve the cross-launch ledger doc ref (Phase 2). Only meaningful for non-anonymous (SSO/studentRole) joiners — anonymous PIN joiners' uids rotate per device, so their ledger entry would be useless. Phase 3 unifies the PIN flow onto the SSO uid space and this same code starts covering PIN joiners automatically. We read `isAnonymous` from the join-time ref (stamped post-PIN-bridge in `joinQuizSession`) rather than `auth.currentUser.isAnonymous`. A mid-session custom-token expiry could otherwise drop the SDK back to anonymous between join and submit, silently skipping the ledger write for a student who joined as a bridged SSO user.
- **recording-ack-whitelist**: Stamps the response-level Tennessen ack. Whitelisted in `firestore.rules` by #2737, so the acknowledgement is provable even when the student then refuses and no take is ever committed.
- **quiz-recording-takes**: Appends one committed recording take. Deliberately NOT part of `submitAnswer`: recordings append as siblings with an explicit `takeIndex`, every other answer type keeps replacing. `takeLimit` is advisory here — the archival callable is the authoritative gate. Runs inside a transaction, reading `answers` fresh rather than off the client-cached `myResponseRef` — the same rationale as `completeQuiz`'s transaction: two rapid commits (a retry after an ambiguous upload, a double-tap before the recorder UI disables) would otherwise both compute `takeIndex`/`answers` from the same stale snapshot, and the second `updateDoc` would overwrite the first take right out of the array — silently discarding a student's recorded answer.
- **quiz-draft-write-transaction**: Draft autosaves are the hot debounced-typing path (500ms per keystroke) AND what QuizStudentApp's beforeunload/visibilitychange flush relies on to avoid losing the last few keystrokes at tab close — both need updateDoc's fire-and-forget-friendly semantics. `runTransaction` cannot complete at all while offline (its `get()` requires a live round trip) and always costs a read-then-write pair instead of one write, which is strictly the wrong trade for this specific path. This narrowly reintroduces the cross-question race this file's other transactions close, but only for drafts racing each other — a dropped draft self-heals on the next tick, unlike a dropped explicit submit.
- **quiz-finished-status**: Don't downgrade a finalized response: if `completeQuiz` already flipped the doc to `'completed'`, a late autosave/draft write arriving here (visibility-hidden flush, beforeunload, retry on a quiz the student already finished) must not revert to `'in-progress'`. A draft reads the cached doc, which can predate a teacher's finalize, so it only ever moves `joined` forward.
- **quiz-history-snapshot-order**: #5 history snapshot decision — computed BEFORE the status-downgrade guard so a rejected downgrade attempt is still recorded as a forensic snapshot. Without this ordering, the downgrade branch of `shouldSnapshotHistory` was unreachable in production (`isUnsafeStatusDowngrade` returns early on the very condition the snapshot path wants to capture). Keeping it here means the recovery log records both completed and rejected overwrites.
- **quiz-iscorrect-forgery**: isCorrect is intentionally not written by the student to prevent client-side forgery. It is computed by the teacher's results view using gradeAnswer() against the full quiz data loaded from Drive. `status` distinguishes a debounced autosave draft (written-response only) from an explicit submit. The student's `alreadyAnswered` gate checks for `'submitted'` so a draft autosave doesn't masquerade as a final answer and prematurely fire the completion card.
- **quiz-response-class-id**: Backfill classPeriod on an existing SSO response that joined before this code shipped (or before the teacher retargeted), so the period filter and sheet column self-heal on rejoin without a separate migration. classId is intentionally NOT backfilled here: firestore.rules restricts student `update` `changedKeys()` to an allowlist (`answers, status, submittedAt, tabSwitchWarnings, completedAttempts, classPeriod, score`) — see `firestore.rules` quiz response rule. Including classId in the patch would be denied wholesale and would also block the classPeriod backfill. classId stays create-only; if the legacy response is missing it, the teacher-side enrichment in QuizResults can no longer use it as a fallback, but classPeriod (now written here) supersedes that fallback for every downstream surface.
- **quiz-presync-version**: Initialize `preSyncVersion: 0` on every response so `syncAssignmentToLatest` can use a server-side `where('preSyncVersion', '==', 0)` query to find responses that still need tagging — Firestore equality skips docs missing the field, so without this initialization the optimization would silently drop the very rows that need pre-sync tags. Fresh responses stay at 0; the results UI renders the pre-sync chip only when the value is > 0.
- **quiz-idle-server-timestamp**: Seed `lastWriteAt` at join so a student who joins but never answers still ages into the idle auto-submit query. Server-stamped (not Date.now()) so a Chromebook with a skewed clock can't (a) seed a past timestamp and get force-finalized on the next sweep, or (b) seed a future timestamp to evade auto-submit indefinitely.
- **quiz-response-pii**: No PII stored. `studentUid` field carries the auth uid; the doc key may differ (for PIN auth it's pin-based), so Firestore rules enforce ownership against the field, not the key. The `pin` field is omitted entirely for SSO `studentRole` joiners — the teacher's grading view resolves their name from `studentUid` via `getPseudonymsForAssignmentV1`. Anonymous picker arg wins over SSO snapshot when both exist (defensive — the SSO branch above gates on `!classPeriod`, so they shouldn't both be set in practice). Both paths land on the same `classPeriod` field so all downstream surfaces (period dropdown, export sheet) read uniformly.
- **quiz-open-timed-row-clock**: Per-period sessions: the join names one of the student's periods, an open one first, and seats the caller so the content rule can find their response.
- **quiz-attempt-ledger**: No response doc yet for this session, but the cross-launch ledger says the student is already at/past the cap. This is the SSO student who took an earlier launch of the same quiz, then opened the new launch from /my-assignments. Without this branch, the existing fall-through would create a fresh response for them and the per-session cap would let them submit once more. The ledger is the only state that survives the new launch, so we gate on it directly here.
- **quiz-open-timed-row-clock**: Backfill classPeriod on an in-flight response (e.g. student joined before periods were configured or reloaded after a change). Treat this as activity — refresh lastWriteAt so a long-running session doesn't trip the idle auto-submit on the next sweep just because of a backfill touch. An open timed row with no clock (a paper scan made it) starts it here, or its answers are refused.
- **idle-autosubmit-lastwrite**: Refresh so the idle auto-submit cron doesn't destroy the fresh attempt — without this, a rejoin >90 min after the prior submit gets finalized on the next sweep with zero answers.
- **quiz-score-zero-write**: `preSyncVersion: 0` resets the "pre-sync" stamp so the new attempt is treated as fresh — without this, a response tagged on the prior attempt (e.g. `preSyncVersion: 4`) would carry that chip onto a fresh attempt taken against post-sync content, AND the response would be invisible to future `where('preSyncVersion', '==', 0)` queries. The matching firestore rule below allows students to write only `0` to this field; `syncAssignmentToLatest` tags it later if/when another sync runs.
- **quiz-attempt-ledger-key**: Keyed by the session id (= assignmentId) so the cap is per assignment, not per quiz template — a fresh assignment of the same quiz has no ledger entry yet and is independently takeable.
- **quiz-attempt-limit-key**: Deterministic doc key: stable per-roster-student for PIN auth so the attempt limit can't be bypassed by clearing storage / switching device. studentRole users still key by their auth uid (stable per user already). The helper also handles the legacy-key fallback for anonymous students rejoining pre-deterministic-keying sessions.
- **quiz-paper-claim-retry**: Retry once on transient errors (cold start, brief network blip, function deploy mid-call). The lockout the user reported on tab pop-out happens when the new tab's bridge call fails with a transient error, falls through to the anonymous flow, and then can't claim the existing response doc keyed by the first tab's HMAC pseudonym. Retrying here covers the common case without adding a second user-visible failure mode. Non-retryable codes (not-found, invalid-argument, permission-denied) are deterministic — re-running won't change the answer, so we surface them on the first try.
- **quiz-pin-identity**: Contract: PIN is required iff the caller is an anonymous Firebase user. Anonymous joiners arrived via the public `/join` / `/quiz?code=…` URL with no other identity, so the PIN is what ties them to a roster row. Non-anonymous joiners (SSO `studentRole` from `/my-assignments`, plus dev auth-bypass) carry a stable uid in `auth.uid` — `computeResponseKey` keys their response doc by that uid, and Firestore rules are the source of truth for whether the uid is actually allowed to write.
- **quiz-sso-steering**: ClassLink-rostered sessions carry `classIds`; the join screen uses this to steer anonymous joiners to SSO (where identity = their own auth.uid) instead of the PIN+period path, which can fork a submission onto the wrong roster slot when the period is wrong.
- **quiz-readaloud-content-doc**: Read-aloud paths sit in their own small content doc, so a per-part patch never resends the questions.
- **quiz-media-gate**: The teacher-side media gate, carried on the session doc. `/quiz` mounts no AuthProvider, so this marker is the only thing that can authorise a take.
- **quiz-ledger-anonymity-snapshot**: Snapshot the join-time anonymity flag so `completeQuiz` can decide whether to write the cross-launch ledger using the value from the moment the student joined — not whatever `auth.currentUser` reports at submit time. Without this, a custom-token expiry mid-session that silently dropped the user back to anonymous (the SDK refresh path) would skip the ledger write even though the student joined as a bridged SSO user. `null` means "not yet joined".
- **quiz-draft-increment-race**: Decrement by 1, floored at 0. One more tab-switch re-locks them (zero grace warnings post-unlock — intentional). Read-modify-write race: if the student's hook fires `increment(1)` between our `getDoc` and `updateDoc` (a ~100ms window), the student's increment is silently lost. Accepted intentionally — the collision is rare, the stakes are low (one extra warning at most), and the lockout will re-fire on the very next event anyway since `currentWarnings + 1 >= threshold` still holds.
- **idle-autosubmit-lastwrite**: Refresh lastWriteAt so the idle auto-submit Cloud Function doesn't immediately re-finalize this freshly-unlocked attempt on its next sweep. Without this, an unlock done >90 min after the original submit would be silently undone within the hour.
- **quiz-ledger-rules**: Only delete the ledger when it exists (see the probe above) — a delete against a non-existent ledger doc is rejected by the rules and would roll back the whole batch.
- **quiz-archive-copy-slot**: Suffix the archive doc id with `archivedAt` so a student who rejoins (same deterministic responseKey) and is removed again doesn't collide with the prior archive. The archive rule only allows create — a colliding `set()` would be evaluated as update and rejected, breaking the entire removeStudent batch. Querying by `originalResponseKey` (a field on the archive doc) or by `archived_responses` collection-group + path filter recovers per-student history.
- **quiz-archive-copy-slot**: Archive the response before delete so partial answers survive the teacher's "remove" action. The deterministic key model means we can't soft-delete in place (the slot must be free for a fresh rejoin), so we stash a copy under `archived_responses` and then delete the live doc + ledger atomically. If `target` is still missing after the fallback fetch (doc already gone), skip the archive — there's nothing left to preserve.
- **quiz-ledger-delete-rule**: Probe the cross-launch ledger BEFORE opening the batch so we only enqueue its delete when it actually exists. A ledger doc is written ONLY for non-anonymous (SSO/studentRole) joiners that finalize via `completeQuiz` (see the `writeLedger` guard). Several common states therefore have NO ledger: anonymous PIN joiners, idle/force auto-submitted blanks (`autoSubmitted: true` — never ran the ledger transaction), joined-but-never-submitted stubs, and legacy pre-ledger responses. The ledger `delete` rule dereferences `resource.data.teacherUid` with no `resource == null` short-circuit, so a `batch.delete()` against a missing ledger is REJECTED and rolls back the entire archive+delete batch — which surfaces to the teacher as a "Missing or insufficient permissions" toast when removing such a student. Mirror `unlockStudentAttempt`'s probe-then-touch pattern. Skip the probe entirely for anonymous PIN joiners (`pin-…` keys): their uids rotate per device so they NEVER write a ledger, making the read a guaranteed miss — so we save the round-trip and just don't enqueue the delete. The other no-ledger cases (SSO idle auto-submit, joined-only, legacy) live in the SSO uid keyspace, so the existence probe still covers them.
- **quiz-history-occupancy-window**: Owner-scope the delete ONLY when (a) the key is a `pin-{period}-{pin}` key that two roster-mates can share, AND (b) we resolved the removed student's `joinedAt` to anchor their occupancy window. SSO `auth.uid` keys have one lifetime owner, and a missing `joinedAt` leaves us no window to honour — both fall back to the legacy whole-subcollection delete so single-occupant behavior is byte-for-byte unchanged. Mirrors the `responseKey.startsWith('pin-')` discriminator used for the ledger probe below.
- **quiz-response-key-determinism**: Clean up the answer-history subcollection BEFORE deleting the parent response. Firestore does not cascade subcollection deletes, so without this the snapshots orphan — and because the response key is deterministic (`auth.uid` for SSO, `pin-…` for anonymous), a removed student who rejoins lands on the same key and the history read rule (owner uid plus the session class gate) would let them read their own prior-attempt drafts. The teacher's archive preserves the final answers; the intermediate-draft history is intentionally discarded on removal. F7: anonymous PIN joiners share a `pin-{period}-{pin}` response doc (and its `/history`) with any roster-mate on the same normalized period+PIN. Nuking the whole subcollection would clobber a still-present classmate's recovery history. So we scope the delete to the removed student's own occupancy window — `[joinedAt - skew, removalTime + skew]` — using each history doc's server-stamped `snapshotAt`. `joinedAt` is immutable and stamped only when the response doc is (re)created after the key was freed, so a prior occupant's orphaned snapshots predate this occupant's `joinedAt` and fall outside the window, surviving. The history `create` rule pins the doc shape to exactly `[questionId, answer, answeredAt, status, snapshotAt]`, so we can't add an explicit owner marker without a rules change — the server timestamp is the cheapest robust discriminator available. For single-occupant (non-colliding) keys every snapshot was written during the one occupancy, so all of it falls inside the window and the behavior is identical to the prior whole-subcollection delete. Chunked at 450 to stay under the 500-op Firestore batch limit; these are independent of the atomic archive+delete batch below, so a partial failure just leaves a smaller orphan tail that a retry sweeps.
- **quiz-ledger-archive-on-delete**: Don't silently swallow permission/transport errors — they mean the archive write will ALSO fail (same auth/network), so proceeding with the delete-only batch silently destroys the student's partial work. Log + rethrow so the caller toasts the error and the teacher can retry, rather than discovering later that the archive doesn't exist.
- **quiz-ledger-archive-on-delete**: Look up the response in the snapshot-driven `responses` list to recover the studentUid + quizId we need for the ledger reset (Phase 2). If the snapshot listener hasn't propagated yet (teacher just opened the monitor), fall back to a direct `getDoc` so we still produce an archive — silently skipping the archive would defeat the data-preservation contract.
- **quiz-archive-batch-auth**: Auth must be present before we open the batch — the archive create rule requires `archivedBy == request.auth.uid`, so a mid-token-refresh null would cause the entire batch (including the delete) to roll back. Bail early with a clear error instead.
- **quiz-responses-read-rule**: Arm on `sessionId` alone. This effect previously also depended on `hasSession` (= !!session), which re-subscribed the responses listener when the session doc first loaded into state (and again if it later cleared) — tearing the Firestore subscription down and recreating it on session-state transitions. Listening to the responses subcollection only needs the sessionId: the teacher read rule resolves ownership via a server-side get() on the parent session doc, not from client-loaded session state, so the listener stays valid across the session's whole lifecycle. We intentionally keep listening even after the session ends so late student submissions still surface in the live monitor / results.
- **numeric-compare-zero-points**: For partial credit, the points formula does not penalise extra pairs — it rewards correct matches only. `isCorrect` must be consistent with that formula: a student who matches every prompt earns full credit and should be flagged correct, even if they also submitted surplus pairs. The previous code reused `strictCorrect` here, which left the semantically contradictory state isCorrect=false + pointsEarned=max when the student matched every prompt but included extra wrong pairs. `matched === total` is the direct form of "earned full credit" here: since `matched` is capped at `total`, it is equivalent to `pointsEarned >= max` whenever `max > 0`, but it also stays correct for a 0-point question (where `0 >= 0` would otherwise mark every answer correct) and avoids floating-point comparison entirely.
- **fib-duplicate-pairs**: Strict correctness: every prompt matched AND no extra _distinct_ prompts submitted. Compare against `seenLefts.size` (unique submitted left-terms), not the raw `givenPairs.length` — the raw count includes accidental duplicate pairs (e.g. "a:1|b:2|a:1"), which would otherwise force strictCorrect=false and award 0 points in non-partial mode even though every unique prompt was answered correctly. `seenLefts` is the same set the matching loop deduplicates against, so this stays consistent with how `matched` is counted while still rejecting genuinely extra prompts.
- **paper-written-hybrid-grade**: Hybrid paper quiz (`paper-written-hybrid`): a written question answered on the printed sheet is owed a grade until its scan lands or the teacher grades it, never a 0.
- **quiz-translation-matching-order**: The merge order must mirror `englishRight` exactly, or every translated right-hand label attaches to the wrong English definition.
- **quiz-public-question-leak**: Convert a full QuizQuestion (with correctAnswer) to a student-safe QuizPublicQuestion. Each shuffle permutation is computed ONCE and applied to the English array and to every locale's array, so locale strings ride alongside English in the same order. `translations` is pre-filtered to reviewed + hash-fresh locales; never spread a `QuestionTranslation` into a `localized` entry — that would re-expose `matchingDistractors` (§4.1, §4.2).

## `hooks/useQuizTranslationSettings.ts`

- **feature-settings-fail-closed**: An unreadable doc must not strand the teacher with zero languages.

## `hooks/useQuizTranslations.ts`

- **quiz-fib-blank-mismatch**: A FIB stem whose blank runs no longer match English would render a question the student cannot answer; refuse the save rather than persist it.
- **quiz-translation-save-order**: Saves run one at a time per locale, so an older payload can never land after a newer one.

## `hooks/useReconcileExpiredSubShares.test.ts`

- **sub-share-reap**: Bundled content and answer keys are read-gated by the parent's expiresAt, so a parent deleted without them leaves docs nothing will ever reap.
- **names-file-trash-scope**: A doc the teacher did not write must not steer their Drive token at other files.
- **sub-names-file**: The names file holds a class list and belongs to this share alone, so it goes with the share rather than sitting in the teacher's Drive.

## `hooks/useReconcileExpiredSubShares.ts`

- **sub-share-reap**: Keep the parent when a board subdoc delete failed — deleting it would orphan the surviving boards (the parent's expiresAt read-gates them, and nothing reaps subdocs of a deleted parent). Leave the whole share for next-session retry; the expireSubShares cloud function is the 7-day backstop.
- **sub-share-delete-order**: Collection shares carry sub-collections of frozen snapshots and bundled content. Deleting only the parent would orphan those sub-docs (they're read-gated by the parent's expiresAt, but never reaped). Delete them first so the parent delete leaves nothing behind. The parent collection id distinguishes a Collection doc (path `shared_collections/{id}`) from a single-board share.
- **sub-share-reap**: Safe to clean up the share doc — every grant is either revoked already or owned by another active share.
- **sub-names-file**: The names file belongs to this share alone, so it goes with it rather than sitting in the teacher's Drive holding a class list.
- **sub-share-drive-grant-surfaces**: Pull ALL of the host's substitute shares — both expired (candidates for cleanup) and active (so we know which permissionIds are still referenced and must NOT be revoked). Drive grants live on TWO surfaces: - single-board substitute shares: /shared_boards (keyed on `originalAuthor`), and - substitute Collection shares: /shared_collections (keyed on `hostUid`), with grants on the parent doc. A roster file granted via both surfaces shares ONE Drive permissionId (permissions.create is idempotent), so we must refcount across BOTH before revoking anything.

## `hooks/useResultsTabWarnings.ts`

- **results-tab-lockout-race**: Counts increments fired locally since the last snapshot landed. `increment(1)` is atomic server-side, so the count is always correct — but the LOCKOUT-flip decision (`nextCount >= threshold`) was reading `currentWarnings` alone, which lags one round-trip behind under rapid successive events. Three quick tab switches at warnings=1 / threshold=3 could all see `nextCount=2` and skip the lockout flag, so the student was effectively locked out one event late. Folding `pendingDelta` into the threshold check makes the lockout flip on the event that actually crosses the threshold, even when the snapshot hasn't returned yet.

## `hooks/useRosterGroupsIntegrationSettings.ts`

- **feature-settings-fail-closed**: An unreadable doc must hide the feature, never strand it half-on.

## `hooks/useRosters.ts`

- **roster-drive-whole-file-write**: A cold cache means "file contents unknown", not "empty". Carrying the empty defaults forward would upload a whole-file overwrite that deletes whichever fields the caller didn't pass (students on a groups-only write, groups/overrides on a students-only write), so hydrate from Drive first and abort if that fails.
- **roster-cache-failure**: Only cache on successful load. Legitimate empty rosters still get cached via this success path; transient failures (stale token, network blip) fall through to the catch below so the next snapshot / token refresh can retry.
- **roster-cache-failure**: Throw on failure so the caller can distinguish "genuinely empty roster" from "load failed — retry later". Silently returning [] here poisons the per-roster cache (see buildRosters) and blocks retries after a token refresh.
- **roster-pii-placement**: What the nightly ClassLink sync last changed. Written server-side and carried through read/prune/write untouched — it holds student names, so it lives here rather than on the PII-free Firestore roster doc.
- **roster-content-rev**: Every content save stamps a random `contentRev` on the roster doc after the Drive write. A tab that sees a stamp it didn't write drops its cached file, so it can't overwrite another device's edit with an old copy.
- **roster-create-needs-drive**: `addRoster` with students rejects and removes the new doc when Drive fails, because the names exist nowhere else.

## `hooks/useSchoologySeenSections.ts`

- **schoology-uid-snapshot-tag**: Tag the snapshot with the uid it belongs to so an account switch (uid A → B without a remount) can't briefly surface A's sections to B in the window before B's first snapshot lands — the render guard masks any non-matching uid (and signed-out), without a synchronous setState in the effect body.

## `hooks/useScreenRecord.ts`

- **screen-record-onstop-race**: Clear chunks AFTER the getDisplayMedia await so a rapid Stop→Start gives the previous onstop a full async turn to drain its chunks before they are wiped. Clearing before the await would race with a pending onstop microtask and silently discard the first recording.
- **screen-share-stop**: Guard: if the component unmounted while getDisplayMedia was awaiting, stop the acquired stream immediately — there is no longer an owner to stop it later, and the OS screen-share indicator would stay active.

## `hooks/useScreenshot.ts`

- **screenshot-font-embed**: Never let the library read web-font sheets itself: it writes every rule into the live page.

## `hooks/useSessionViewCount.ts`

- **session-view-count-cache**: Treat an old failed cache entry as a cache miss so the next mount retries; otherwise, a permission/network blip would pin the count to 0 for the rest of the session.

## `hooks/useShareContent.ts`

- **share-content-missing-state**: The teacher's copy of whatever this widget would otherwise load from its owner's account, bundled when the share was made. Returns 'off' outside the `/subs` portal, so a widget can branch on it without knowing anything about sub shares. 'missing' means the share was made without this item — the teacher was told at share time, and the widget should render empty rather than fall back to the viewer's own library.

## `hooks/useSharedCollection.ts`

- **substitute-share-expiry**: Host action: end a share now. Stamping the expiry in the past is what actually cuts the sub off — every read rule gates on it — and it hands the share to the existing expiry sweep, which revokes the Drive grants no other active share still references and deletes the docs. Deleting here instead would drop the grant records with them and leave a sub holding roster access. The caller runs the sweep straight after.
- **shared-collection-bump-order**: Last, because the sub watches this live and reloads on it: bumping it before the content is written serves them an empty widget they cannot retry out of.
- **shared-collection-report-not-throw**: Widget data the sub cannot reach in their own account. Reported, not thrown: a board that reaches the sub without its strokes still beats no share at all, and the caller shows the teacher what was missed.
- **shared-collection-write-order**: Write the parent doc FIRST. The subcollection rule reads parent.hostUid to authorize board writes; without an existing parent doc, board batches are denied by Firestore rules.
- **sub-share-grant-ordering**: Student names the board snapshots are scrubbed of, before the parent doc: the doc has to land with the file id and its grants together, or the sweep would have nothing to revoke.
- **shared-collection-write-order**: Host action: write the share metadata + every Board snapshot in a chunked writeBatch. Returns the new shareId. Write order: parent doc FIRST, then board sub-docs in chunked batches. The Firestore subcollection rule reads `parent.hostUid` to authorise board writes — without the parent doc the rule expression cannot evaluate and the write is denied. Auth-bypass (E2E) skips Firestore rules, which is why parent-last slipped through testing. If a board batch fails after the parent lands, `commitBoardBatches` attempts a best-effort cleanup of the parent doc and re-throws — the recipient should see "not-found" rather than a partial Collection. The pre-existing partial-load detection in importSharedCollection remains as a second line of defence for any stale state that escapes cleanup.
- **drive-file-scope**: `drive.file` is granted at login, so Drive needs no on-demand scope. Each widget family keeps its own Drive service, so the share builds both rather than inventing a third.
- **share-bundle-non-interactive**: The Google reads only the teacher's session can make. Non-interactive: a consent popup on top of the share dialog would interrupt the share, so a teacher who never granted Calendar gets a "couldn't be read" line on the share screen instead, and their own widget still offers the connect CTA.
- **sub-share-names-file**: The names the boards carry, plus each live Next Up queue and each open wall's approved posts, all of them student names and so bound for the named-subs file too.
- **sub-share-create-vs-update**: Only a failed CREATE leaves a share worth dropping; an update failure must leave the teacher's live share alone.
- **sub-share-push-failed-items**: An item this push could not read keeps its last good copy: deleting it would turn a network blip into an empty widget on the sub's screen.

## `hooks/useSpotifyAuth.ts`

- **spotify-cross-user-write**: Uid check #1: bail BEFORE the backend exchange if the user switched during consent. Calling exchange under user B's auth would store user A's refresh_token under `/users/B/private/spotifyAuth` — a cross-user credential write that the server can't detect.
- **spotify-token-cache-user-switch**: Uid switch (user A → user B in the same tab). Invalidate the global token cache before probing — otherwise user B's first getValidAccessToken() call returns user A's still-valid cached access_token. Clearing `inflight` here forces a fresh probe for B even if A's probe is still in flight.
- **spotify-shared-auth-singleton**: useSpotifyAuth — connection state + profile for the current user's Spotify account. Shared state model ------------------ The connection state lives in a module-level singleton so every `useSpotifyAuth` subscriber (e.g. the Music widget's settings panel AND its already-mounted front-face player) observes the same status. Without this, connecting from the settings panel wouldn't update the front-face player until it remounted. Per-uid cache invalidation -------------------------- The module-level access-token cache (in `utils/spotifyAuth.ts`) is keyed globally, not per uid. We explicitly clear it whenever Firebase's signed-in uid changes so user B can't inherit user A's still-valid Spotify session in the same browser tab. Uid races --------- Two paths are guarded against rapid sign-in switches: 1. `initializeForUid` reads `initializedForUid` after every await and bails if it changed. The in-flight init is keyed by uid so a new sign-in doesn't get back the previous user's probe promise. 2. `connect` captures the starting uid, opens the Spotify popup, then verifies the uid is still current BEFORE calling the backend exchange. Without that check the exchange would run under the new user's auth and persist the previous user's refresh_token under the wrong `/users/{uid}/private/spotifyAuth` path.

## `hooks/useSpotifyWebPlayback.ts`

- **spotify-orphan-device**: Same orphan-cleanup concern as the !connected path: player exists but isn't in playerRef yet.
- **spotify-orphan-device**: Disconnect the local player BEFORE failSdk: at this point playerRef.current is still null, so failSdk's disconnect helper would no-op and leak the orphan SDK device.
- **spotify-playback-error-nonfatal**: playback_error is transient (a single track/context failing to start, a momentary network blip) — it must NOT collapse the whole session to the iframe fallback. Warn only; the SDK stays usable for the next play.
- **spotify-stale-device-id**: Invalidate any in-flight registration poll before flipping the flag, so a poll that resolves between here and the next render can't overwrite sdkFailed=true with a stale setDeviceId.
- **spotify-device-poll-generation**: Generation counter bumped on every event that invalidates an in-flight device-registration poll: re-emit of `ready` (SDK reconnects with a new device_id), `not_ready` (device gone), or `failSdk` (any fatal listener). The poll closure captures the generation at start and bails on resolve if it has moved on — without this, a stale poll's `.then()` would resurrect a dead device_id over the current null/failed state.
- **spotify-sdk-hook-ownership**: useSpotifyWebPlayback — owns the Spotify Web Playback SDK connection. Why a hook (and why owned above the tabs) ----------------------------------------- The SDK creates a _playback device_ that Spotify routes audio to. That device must outlive any single tab: a teacher should be able to tap a track in the Library tab (before ever opening Now Playing) and have it play, and switching away from Now Playing must NOT stop the music. By mounting this hook in PersonalSpotifyBrowser (which stays mounted across tab switches) the device lives for the whole browse session. Previously the SDK lived inside PersonalSpotifyNowPlayingTab, so the device only existed while that tab was visible — tapping from Library did nothing (deviceId null) and leaving the tab disconnected playback. Inert when disabled ------------------- Free-tier accounts can't use the SDK at all (it requires Premium). Pass `enabled=false` to keep the hook fully inert: no script load, no device, `sdkFailed=false`. The caller renders the embed-iframe fallback instead.

## `hooks/useStorage.ts`

- **admin-assets-storage**: Admin-menu uploads: always write to Firebase Storage so global assets (backgrounds, weather images, stickers set by admins) are universally accessible.
- **storage-drive-trash**: Drive-hosted URLs: move to Drive trash (recoverable) rather than permanently deleting Parse the URL to check hostname exactly, preventing substring-spoofing attacks.
- **gl-drive-delete-scope**: Only a marked GL slide upload in the app's image folder is deleted, never an id named by imported content.
- **gl-media-firebase-storage**: Upload guided-learning AV media (video slides, screen recordings, and per-step audio/video files). Always writes to Firebase Storage (never Drive): `lh3.googleusercontent.com` Drive links only serve images, so a Drive-hosted MP4/MP3 can't stream in a `<video>`/`<audio>` tag. Reuses the `hotspot_images` path so existing storage rules cover it.

## `hooks/useStudentAssignments.ts`

- **student-assignments-status-query**: Expand a multi-value status filter into ONE plan per status value so each query can filter status server-side (`where('status','==',v)`), keeping reads bounded. A single status-less query (Firestore can't `in`-filter status alongside the class disjunctive clause) would stream every matching doc — including the unbounded pile of `ended` sessions that accumulate over a term — and discard the non-matching ones in memory: a read-cost regression on a school-district budget.
- **student-assignment-fetch-error**: A transient getDoc rejection is NOT the same as a confirmed-missing session (M17 C1 §F1): caching `null` on error would permanently hide a valid assignment the next time this pointer is seen, with no way to distinguish it from a real deletion. So a fetch error leaves the assignmentId unresolved (retried whenever this effect's deps next change, e.g. via the page's "Try again" retry) and only flips `pointerErrored` so the existing partial-failure banner/retry path surfaces it instead of silently dropping the row.
- **student-run-release**: A2 — release is per group, on a sibling doc this query never reads, so the run itself can never promise a score is waiting.

## `hooks/useStudentAuthBootstrap.ts`

- **student-auth-pin-token**: A PIN token this tab never proved is someone else's, so it must not auto-join.
- **student-auth-pin-token**: Auth is shared by every tab, so quiz and video never sign out here; the join step drops an unproven PIN token.

## `hooks/useStudentGrades.ts`

- **feature-settings-fail-closed**: A gate that can't be read stays off; it never breaks the page.

## `hooks/useStudentIdleTimeout.ts`

- **student-idle-stale-session**: A session left unused in a closed tab is stale on load; its last activity must not be overwritten first.
- **student-idle-signout-redirect**: Redirect after sign-out settles so the provider's bare login redirect can't replace ?reason=idle.
- **student-first-name-clear**: Always clear the cached first name before tearing down the session — same hygiene as the explicit `signOut()` and the claim-rejection path. Without this, a tab that idles out on a shared cart leaves the previous student's greeting in sessionStorage until the next successful login overwrites it.

## `hooks/useStudentProjectRun.ts`

- **project-grade-read-rule**: A2 — an unreleased grade fails the read rule rather than arriving and being hidden, so a permission error here is the expected quiet case, not a fault.

## `hooks/useStudentTurnIns.ts`

- **turnin-failed-read-unchecked**: A failed read leaves the row unchecked, never Missing; a later snapshot retries it.
- **student-turnin-cache-uid**: Keyed by uid so a sign-out never carries one student's reads into another's.

## `hooks/useSubControl.ts`

- **sub-control-authz**: Pauses, resumes or ends a run a substitute started, by calling `controlSubAssignmentV1` (plan §3.6). The substitute names only the run and what to do with it. Everything that decides whether they may — the teacher on the run, the share it came from, and whether their monitor window is still open — is read server-side off the session the launch stamped.

## `hooks/useSubLaunch.test.tsx`

- **sub-launch-study-kind**: The Study kind is the server's to write, so a sub cannot ask for the graded Check that publishes scores.

## `hooks/useSubLaunch.ts`

- **sub-launch-authz**: Starts an activity in the teacher's account on a substitute's behalf, by calling `launchSubAssignmentV1` (plan §3.6, D7). The substitute sends which shared item, on which shared board, for which of the share's rosters, plus how the run should behave. Everything students see, the class ids and the join code are built server-side from the bundled answer key and the teacher's own records, so nothing a caller gets wrong here can reach a student.

## `hooks/useSubLaunchAsTeacherSettings.ts`

- **sub-launch-fail-closed**: Hiding Launch is the safe failure: the callable checks the same switch itself, so an unreadable doc costs a button, not correctness.

## `hooks/useSubShareContentLoader.ts`

- **substitute-share-cache-keys**: The caches are keyed by share and version only. Walking to the next board and back must not re-read what this share already gave us, so `boardId` and `rosters` are folded in afterwards rather than becoming cache keys.
- **sub-share-content-cache-key**: Reads a share's bundled content, once per item per accepted version. A teacher's push rewrites these docs and bumps the share's contentVersion, which the sub accepts from the reload banner without the portal ever unmounting — so the cache has to be keyed by that version, not the share alone, or an already-loaded Drawing would keep showing pre-push strokes. A failed read caches as "nothing bundled": the widget then renders empty rather than falling back to the sub's own library, which is the whole point of bundling.

## `hooks/useSubstituteRosters.ts`

- **drive-file-picker-access**: `locked`: drive.file can't read another user's file until the sub opens it in the Picker. `partial`: some of the share's files loaded; the rest still need picking.

## `hooks/useSubstituteShares.ts`

- **substitute-building-defense**: Defense-in-depth: the shared_collections read rule has no building constraint, so any @orono user can fetch any unexpired substitute doc by id. A sub with a stale URL or hand-built navigation state could otherwise load a share from a different building. Reject when the doc's building doesn't match the directory the sub is viewing.
- **substitute-share-expiry-fallback**: Substitute shares always carry `expiresAt` (enforced by the create rule), so a missing value means a malformed/out-of-band doc — treat it as expired rather than letting it load indefinitely.
- **substitute-building-gate**: Non-nullable: the building gate is a security control, so the type forces every caller to supply a building rather than silently failing open on null. (shareId/boardId stay nullable — the hook early-returns on those.)
- **collection-share-one-shot-reads**: One-shot loader for a single Board inside a substitute-mode `/shared_collections/{shareId}` doc, shaped as a {@link SubstituteShareDoc} so it can be fed straight into `SubsDashboardProvider` / `SubBoardCanvas` — the exact same render pipeline a single-board substitute share uses. Unlike `useSubstituteShare`, this does NOT subscribe. Collection shares are frozen one-shot snapshots (see `useSharedCollection` — no onSnapshot), so a single `getDoc` pair (parent meta + the one board sub-doc) is the right read. The parent doc carries the share-level metadata (intendedMode, expiresAt, buildingId, hostDisplayName); the board sub-doc carries the frozen `Dashboard`. We splice them into the `SubstituteShareDoc` contract: - widgets / background / settings / etc. come from the board's Dashboard - expiresAt / buildingId / originalAuthor(+Name) come from the parent - `initialState` is seeded from the board's widgets so the sub's "Reset board" deep-clones from the same baseline. The parent is re-read on every board switch on purpose, not as an oversight to optimise away: it is where expiry, the building gate and boardIds membership are re-checked, so a share ended mid-class stops the sub at their next hop rather than at the next 60s tick.
- **substitute-building-gate**: Defense-in-depth cross-building gate (mirrors useSubstituteCollectionBoard). Fail closed: a missing/blank or mismatched buildingId yields the error state rather than loading.
- **substitute-auth-race**: Covers a stale-token race right after sign-in; clear the snapshot so callers see loading, not a stale list.
- **substitute-share-rules**: Live list of substitute shares in the given building. The `allow list` rule gates @orono callers on `intendedMode == 'substitute'`; the `expiresAt` range filter below narrows the result set but is invisible to rules.
- **substitute-share-initial-state**: Firestore-side shape of a substitute share doc. The persisted widgets array doubles as `initialState` at creation time — we trust the latter to deep-clone from on Reset and never mutate it.

## `hooks/useSyncedQuizGroups.ts`

- **synced-group-empty-preserved**: Removes the caller from the synced group. Empty groups are intentionally preserved — see syncedQuizGroups.ts for rationale.
- **synced-group-membership-via-cf**: Adds the caller to the synced group referenced by the given share id. The Cloud Function looks up `/shared_assignments/{shareId}.syncGroupId` and writes membership via the Admin SDK so client-side rules don't need to allow `participants` mutations.
- **synced-quiz-restore-stimuli**: Prefer the snapshot's stimuli; legacy snapshots (no field) keep the current canonical's so a restore never silently wipes attachments. Dangling pointers are sanitized on the next editor load/save.
- **firestore-undefined-fields**: Normalize a canonical quiz doc into the snapshot `content` payload — drops the `behavior` key entirely when absent so we never persist `undefined` (Firestore rejects it) and the schema-locked rule stays satisfied.
- **synced-version-snapshot-nonfatal**: Fire-and-forget the version snapshot AFTER the canonical commit so versioning never blocks (or fails) the publish. A snapshot/prune error is logged but swallowed — the canonical write already succeeded.
- **synced-translations-preserve**: Preserve-on-omit like `behavior`: a caller that never loaded the sidecars must not wipe the whole PLC's locales. An explicit empty map is the only way to clear.
- **synced-stimuli-deletefield**: deleteField clears the canonical entry when the publisher removed the quiz's last stimulus — leaving a stale array would resurrect deleted stimuli on every peer pull.
- **synced-quiz-participants-rule**: Note: we deliberately DO NOT touch `participants` from this client path. The Firestore rule on /synced_quizzes/{groupId} requires `request.resource.data.participants == resource.data.participants` on update so the rule can keep the membership write-gate simple (Cloud Functions are the only writer for `participants`). Any per-user attribution would need to land via a server function.
- **synced-quiz-save-order**: Checked before the version: a teacher removed from the group (e.g. after leaving the PLC) saves standalone.
- **synced-group-create-id-invariant**: Create the canonical doc for a brand-new synced group. Used by `shareAssignment` when the source quiz has no `syncGroupId` yet — the sharer is the sole initial participant. Returns the assigned `groupId`. The doc is written via `setDoc` (not `addDoc`) so the rule's `request.resource.data.id == groupId` invariant can be enforced.
- **synced-translations-trust-boundary**: Trust boundary for the group doc's translations map: peers write it, and the rule only checks that it is a map. Drop non-object locale payloads and coerce the rest before anything downstream reads them.
- **synced-translations-whole-map**: Turn a load result into the publish/create input fragment. Publishing is a whole-map replace, so only a complete load may be written: a partial one would drop the locales that failed this round. Anything short of complete omits the key and preserves whatever the canonical already carries.
- **synced-translations-never-fail-sync**: Load the owner's translation sidecars for the group doc. A locale whose sidecar fails to load, or that would push the doc past the byte ceiling, is omitted and logged — syncing content must never fail over a translation. Pass the rest of the doc as `docBase` so the budget accounts for it.
- **firestore-duplicate-snapshot-loading**: Track which group ids have resolved at least one snapshot in a Set rather than a decrementing counter. Firestore can deliver a cached snapshot followed by a server snapshot for the same doc in quick succession; a counter would decrement twice and exit loading prematurely (or even underflow). The Set is naturally idempotent on a doubled callback.
- **synced-quiz-dedupe-loading**: Stable identity for the id list so the effect only re-runs when the SET of ids changes, not when the parent re-renders with the same contents in a fresh array reference. Inside the effect we re-derive the id list from `idsKey` rather than closing over the prop so the effect's dependency list reflects what it actually consumes. Dedupe first — a repeated id would otherwise inflate `total` below and hang `loading` at `true` forever.

## `hooks/useSyncedVideoActivityGroups.ts`

- **firestore-undefined-fields**: Normalize a canonical VA doc into the snapshot `content` payload — drops the `behavior` key when absent so we never persist `undefined`.
- **synced-version-snapshot-nonfatal**: Fire-and-forget the version snapshot AFTER the canonical commit so versioning never blocks (or fails) the publish.
- **synced-save-order**: Checked before the version: a teacher removed from the group (e.g. after leaving the PLC) saves standalone.
- **synced-va-dedupe-loading**: Dedupe before sorting so `total` in the effect's `markResolved` counter matches the number of unique listeners we'll actually create. Otherwise a duplicate id would inflate `total` and the hook's `loading` flag would hang at `true` forever.
- **synced-listeners-design**: useSyncedVideoActivityGroups — counterpart to `useSyncedQuizGroups` for Video Activity. Bridges the canonical docs at `/synced_video_activities/{groupId}` and the teacher's UI. Architectural decisions mirror the Quiz hook: - Per-doc `onSnapshot` listeners (vs. an `in`-query) so list changes diff naturally and we don't hit the 30-id `in` cap. - Adjust-state-while-rendering when the id set changes — prunes the map of stale entries before the effect re-runs. - Transactional publish that asserts `expectedVersion` and bumps by exactly one. The Firestore rule mirrors the +1 invariant; concurrent losers retry against the new base version.

## `hooks/useTabAwayTracker.ts`

- **chrome-fullscreen-exit-order**: Chrome can deliver the fullscreen exit after the tab is visible again, so a fullscreen page confirms the return a frame later.
- **chrome-focus-blur-quirk**: Chrome fires no window blur for the URL bar or browser menus.
- **tab-away-pause-backdate**: A loss held back before a pause must never back-date a later exit.

## `hooks/useTabStrikePolicy.ts`

- **tab-strike-offline-rearm**: A failed submit (offline) must not leave detection armed-off.

## `hooks/useVideoActivity.ts`

- **video-activity-sync-linkage-update**: Use `updateDoc` with the single mutated field instead of a full `setDoc` overwrite. Spreading `existing` into a new doc body re-runs read-modify-write semantics, which would silently drop any field a concurrent write added between the `getDoc` above and this commit. The early-return guard above already handles the idempotent re-attach case.
- **video-duplicate-rollback**: Hand-rolled write (not via `saveActivity`) so we can observe the freshly-created Drive file id and roll it back on Firestore failure — `saveActivity` only surfaces the id on success and would leak an orphan Drive file otherwise. Mirrors the rollback path in `useQuiz.duplicateQuiz`. Preserves `folderId` AND `behavior` from the source, same rationale as `useQuiz.duplicateQuiz`. Reviewer flag from PR #1587.
- **video-behavior-preserve**: Apply the behavior published by the peer — members who pull a peer's edit also get their behavior settings so every participant stays in sync on both content and configuration. Fall back to the local behavior when the canonical doc carries none (e.g. a group minted before behavior was synced) so pulling content never silently wipes a member's own settings.
- **video-metadata-preserve**: Preserve folder assignment + synced linkage + behavior settings across saves so the editor can't accidentally drop them by re-writing the metadata. Mirrors `useQuiz.saveQuiz`.
- **synced-version-invariant**: Publish to canonical BEFORE writing the Drive replica. If publish throws (peer beat us → SyncedVideoActivityVersionConflictError, network blip), the Drive replica is unchanged and the editor can pull + retry. Once publish succeeds the version invariant guarantees no peer can land between us and the Drive write.
- **video-metadata-merge**: Preserve-on-omit: when the caller doesn't pass `behavior`, fall back to whatever is already on the metadata doc so we never silently drop a value that was set by a previous save (or pulled from a sync peer).
- **duplicate-activity-sync-linkage**: Duplicate an existing activity. Loads the source's JSON from Drive, mints a new id + Drive file, and writes a fresh metadata doc with a `(Copy)` suffix. The duplicate is standalone — sync linkage is not carried over.

## `hooks/useVideoActivityAssignments.ts`

- **va-answer-key-exposure**: Students never see a VA answer key, so keep it off the readable session and clear an older publish's copy.
- **protection-clear-on-republish**: Republishing without protection must not keep a stale one.
- **unbounded-read-paging**: Read responses in bounded pages (limit + documentId cursor) rather than one unbounded `getDocs` so a PLC-shared assignment with thousands of submissions can't pull the whole subcollection in a single read. Grading still visits every response — the page loop only changes how the reads are bounded, not the scoring math.
- **publish-state-shape**: Wipe visibility flags via deleteField on both docs (so the "unpublished" and "never published" states share a single shape on disk) and clear the revealed-answers map. Per-response `score` / `isCorrect` are left intact — student-side rendering gates on `session.scoreVisibility`, and re-publishing safely overwrites them.
- **shared-va-import-originator-fields**: 3) Create the local assignment, paused. Originator-only fields cleared: teacherName + periodName (which encode the original author's identity / single-class targeting). PLC linkage is kept only for a verified member of that PLC.
- **shared-va-import-order**: 1) Sync mode FIRST — join the synced group and pull the canonical content BEFORE we save the activity. This guarantees the local replica matches the live group at join time; the share doc's inlined content can be stale relative to the canonical (peers edit the canonical via the publish transaction; the share doc is a snapshot from the moment the originator clicked Share).
- **firestore-deletefield-not-null**: Use `deleteField()` rather than `null` — Firestore would otherwise persist a literal `null` and any reader using `'sync' in meta` (or serialization) would see a phantom field that no longer points anywhere.
- **unbounded-read-paging**: Delete all response documents first (batched). Read in bounded pages so a session with thousands of responses can't pull the whole subcollection into memory in a single unbounded read.
- **session-count-cache-invalidation**: Drop any cached view count so the Shared row re-issues the aggregation query on next mount; the cache is module-scoped and would otherwise hold the pre-Closed count forever.
- **stable-callback-ref-mirror**: Mirror status onto the PLC index entry when this assignment participates in a PLC. Fire-and-forget — the canonical batch commit above is the primary write; a mirror failure is logged by the helper and doesn't reject. The lookup goes through the ref mirror because `setStatus` is referenced by stable callbacks (`pauseAssignment` etc.) and we don't want to churn those callbacks every time `assignments` changes.
- **stale-pause-after-end**: A stale Pause or Resume must not reopen or re-pause a run that has ended.
- **sync-commit-nonblocking**: PLC dashboard index: when this VA assignment opts into PLC mode, record a snapshot under `plcs/{plcId}/assignment_index` so every teammate sees it on the PLC Dashboard's PLC Assignments tab alongside quiz entries. Fire-and-forget — the helper has its own try/catch and never rejects, so the canonical commit returns immediately. Mirrors the quiz path in `useQuizAssignments`.
- **plc-linkage-on-assignment**: PLC linkage must persist on the assignment doc so the status mutators (pause / resume / deactivate / reopen) can find the target PLC index entry to mirror onto. Mirrors the quiz path — `useQuizAssignments.createAssignment` spreads `settings.plc` onto its assignment doc the same way.
- **react-ref-mutation-in-render**: Live mirror of `assignments` so status mutators can look up a PLC linkage by id without re-creating the callback every render (which would churn downstream `useCallback` users). Mirrors the `assignmentsRef` pattern in `useQuizAssignments.ts`. Updated via `useEffect` (not inline in render) to avoid mutating a ref during the render phase (React Compiler / React 19 constraint).
- **plc-import-no-roster-keep**: The importer's own view of the live PLC; the share's sheet, name and roster are never kept.
- **score-visibility-gating**: Revoke published score visibility for an assignment. Clears `scoreVisibility` + `scorePublishedAt` on the assignment doc (via `deleteField()`) and wipes `revealedAnswers` on the mirrored session doc. Already-written per-response `score` / `isCorrect` fields are left intact — student-side rendering gates on `session.scoreVisibility`, and re-publishing safely overwrites them.

## `hooks/useVideoActivitySession.ts`

- **tab-switch-rethrow**: Re-throw (matching `useQuizSession.reportTabSwitch`) so the caller's catch handles it without silently advancing the local counter into a server-divergent state. Without this, a chain of failed writes would push the local count to ≥3 and trigger an auto-submit while the server still shows 0 warnings.
- **va-submit-transaction**: Wrap completion in a transaction so the "already-completed?" check, the response timestamp/counter writes, and the ledger increment are all atomic. Two concurrent completeActivity calls (rapid double-click, two browser tabs) would otherwise both write `completedAt` and double-increment both counters, bypassing the cap. If the doc is already completed, no-op (idempotent — VA student-side has no error toast for repeated completes). Ledger atomicity: same trade-off as `completeQuiz` — the ledger write is NOT best-effort. A ledger-rule failure rolls the whole transaction back so we never accept a submit without recording the attempt against the cross-launch cap.
- **va-stored-iscorrect**: Use a transaction so the duplicate-answer check and write are atomic, preventing race conditions where two rapid submits both pass the UI guard. A stored isCorrect is display-only: teacher views and Publish re-grade from the key.
- **va-seat-race**: The first content read can race the seat write; retry once seated.
- **va-legacy-uid-key-probe**: When a legacy doc was found we resume against its id (the student's auth.uid) rather than the deterministic key — the listener path keeps tracking the doc that actually has their answers. New writes always go to `effectiveResponseRef`.
- **va-transaction-first-write**: Initialize `completedAttempts` and `tabSwitchWarnings` to 0 so the Firestore rules' monotonic-growth check on update has a concrete prior value to compare against (otherwise `resource.data.completedAttempts` is missing on first write and `.size()`/comparison would throw). Mirrors the Quiz create-time initialization.
- **attempt-cap-ledger-branch**: No response doc for this session yet, but the ledger says the student is already at/past the cap. This is the SSO student who completed an earlier launch and has now opened a new launch — without this branch the create path below would give them a fresh response and the per-session counter would let them submit again. See the Quiz mirror in `useQuizSession.joinQuizSession`.
- **va-legacy-uid-key-probe**: Probe the deterministic key first. If nothing's there AND the caller is anonymous, also probe a legacy `auth.uid`-keyed doc (the pre-PR1 keying scheme) so an in-flight student rejoining after deploy resumes their existing response instead of starting a fresh one. SSO joiners are unaffected — their `auth.uid` is both the new key and the legacy key. The legacy probe is skipped when we already found the new doc, so the steady-state path stays one read.
- **pin-key-encoding**: Defense against the encoder's `'default'` fallback. The PIN segment is the per-student field, so any all-special-character input collapses to `'default'` and two such students in the same period collide on the same doc — a much more reachable shape than both-segments-default. Surface a user-facing error instead. (Period defaulting alone is harmless because there's only one period bucket per session.)
- **response-doc-key**: Compute the deterministic response-doc key. Anonymous joiners get `pin-{period}-{pin}` so the same PIN in different periods stays distinct and attempt limits survive a device wipe; SSO joiners get `auth.uid`. `computeResponseKey` is the canonical helper — shared with the Quiz student app.
- **assessment-pin-key-refused**: Assessment mode refuses the anonymous PIN key, whose self-picked period no rule can check.
- **pin-legacy-fallback**: The bridge is best-effort by design — falling through to the legacy anonymous PIN flow preserves PIN-only sessions and rosters whose pin_index hasn't been built yet. However we still want to LOUDLY surface unexpected failures so a misconfigured production (rules typo, function outage) doesn't silently re-open the duplicate- doc bypass. `not-found` and `unavailable` are the expected "fall through" codes; everything else gets logged at error level so it shows up in monitoring.
- **pin-sso-bridge-let**: `let` because the Phase 3 PIN→SSO bridge below may swap the signed-in user via `signInWithCustomToken`, after which we re-bind `currentUser` and `isAnonymous` to the new identity before the rest of the function reads them.
- **va-seats-rule**: `seats/{uid}` points the content rule at the caller's response (anonymous keys aren't the uid).
- **va-answer-key-server-grading**: Server-grades one answer; the key never reaches the student client.
- **va-response-keying**: Join a session and create the response document. Calling conventions mirror `useQuizSession.joinQuizSession`: - Anonymous PIN students: pass `pin` and `classPeriod`. Response doc is keyed `pin-{period}-{pin}` so the same PIN in different periods doesn't collide and attempt limits survive device resets. - SSO `studentRole` joiners: pass `pin = undefined`. The hook reads the auth UID and keys the response doc by it. `classPeriod` is derived from `session.classPeriodByClassId` if available. The student's name is no longer collected — Results UI uses `useAssignmentPseudonyms` for display.
- **tab-strike-instant-finalize**: `completedAt: null` is the canonical "not finished" signal for VA. Without this the student-side visibility handler bails out on `myResponse?.completedAt != null` and the instant-finalize-on-next-strike rule never engages.
- **attempt-ledger-probe-before-write**: Probe the ledger BEFORE writing so we don't blindly create a partial doc via `set(merge:true)` on a missing ledger entry (which would land without the required identity fields). For anonymous-PIN students or any student whose cross-launch ledger hasn't been touched yet there's simply nothing to refund. Keyed by the session id (= assignmentId), matching the student's write.
- **unthrottled-loading-state**: Throttle the snapshot-driven `setResponses` so a burst of submissions within RESPONSES_THROTTLE_MS collapses into a single render. Leading edge fires immediately; a trailing timer flushes the last snapshot in the window so the final state is never stale. `setLoading(false)` is intentionally left un-throttled so the monitor leaves its loading spinner on the first snapshot.
- **attempt-ledger-scope**: Top-level cross-launch attempt ledger for Video Activity. Mirrors the Quiz ledger — see `QUIZ_ATTEMPT_LEDGER_COLLECTION` in `useQuizSession.ts`. Scoped per (assignment, student): keyed by the session id (= assignmentId), NOT the activity template, so each assignment built from an activity is independently completable.

## `hooks/useWhiteboardRecording.ts`

- **whiteboard-recovery-take**: A recovered record becomes a take only when its log survived; audio alone can't replay.

## `hooks/useWidgetBuildingId.ts`

- **building-id-canonicalization**: Returns the effective building ID for a widget. Prefers `widget.buildingId` if it's still in the user's selected buildings, otherwise falls back to the user's primary building. Both the widget's stored `buildingId` and the user's `selectedBuildings` are normalized via {@link canonicalBuildingId} before comparison so legacy long-form IDs (e.g. `orono-high-school`) match their canonical short-form equivalents (`high`). Inside an override (the `/subs` portal) the share's building decides instead, because the viewer's own buildings say nothing about a board another teacher shared with them.

## `hooks/useWritingPiece.ts`

- **writing-paste-policy**: D13: dictated text is never held to the paste setting.
- **writing-paste-policy**: The edit log: plain text before and after each input; D8: a native paste or drop the page never approved is cancelled.
- **writing-unsent-copy**: D24: a copy this page can't send still shows to copy out; once closed it moves to unsent for good.
- **writing-yearly-deletion**: D21: a copy from before the yearly deletion never writes its log back.
- **writing-unsent-copy**: D24: the copy holds this exact text before it leaves, so a reload never sends older text over it.
- **writing-unsent-copy**: Ends this tab's hold; text the server never got becomes unsent first (D23, D24).
- **writing-unsent-copy**: D24: keeps text the server never got apart from the live copy, until the student dismisses it.

## `hooks/useWritingRecord.ts`

- **writing-chunk-ids**: The only chunk ids a save can write (0 to 9), so stray docs are never read.
