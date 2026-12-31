# Decisions recorded in the utils code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 546 entries.

## `utils/activityCompleteness.ts`

- **assign-blocker-vs-completeness**: Two levels of check. `…IncompleteReason` is the editor's nudge: everything that should be filled in before the work is worth handing out. `…Blocker` is the assign-time gate, and is deliberately narrower — only what leaves a student stuck or breaks auto-grading. Autosave means an unfinished draft is now a normal resting state, so assign can no longer assume completeness simply because something was saved.

## `utils/activityWallAssign.ts`

- **activity-wall-assign-order**: Saves one Assign: each per-class wall's session first, so students never land on a missing wall.

## `utils/adminBuildingConfig.ts`

- **building-defaults-dead-controls**: No `fontColor` default: the Appearance tab renders a fontColor picker, but GraphicOrganizer/Widget.tsx hardcodes node text colors and never reads config.fontColor (dead control, same as ConceptWeb).
- **building-defaults-dead-controls**: Only cardColor/cardOpacity are seeded — fontFamily/fontColor are currently dead controls at the user level (Widget.tsx never reads them), so seeding them would replicate the ConceptWeb anti-pattern.
- **widget-font-id-space**: The Note/Text widget consumes the prefixed `FONTS`-id space for fontFamily (via `getFontClass`, default `'global'`), so it is validated by `isWidgetFontFamily` like `stations`/`need-do-put-then` — not the bare `GlobalFontFamily` set. `bgColor` is a STICKY_NOTE_COLORS hex.
- **widget-font-id-space**: The prefixed `FONTS`-id value space written by the shared `TypographySettings` primitive (`'font-sans'`, `'font-mono'`, …). Distinct from the bare `GlobalFontFamily` set above: widgets that use `TypographySettings` (e.g. `stations`) store and consume these prefixed ids, decoded by `getFontClass()`. Derived from `FONTS` (minus the `'global'` sentinel, which is persisted as absence) so the validator stays in lockstep with the panel.

## `utils/ai.ts`

- **ai-model-config-fallback-flag**: Strip the transport flag so a caller that spreads / persists this object (the editor saves activities to Firestore) never round-trips `_modelConfigUsedFallback` into stored content.
- **ai-widget-grid-sanitize**: Only grid fields pass through, so a stray placement never skips the grid.
- **ai-transport-flag-stripping**: Strip the transport flag before handing the payload back to callers so it doesn't get serialized into Firestore by anything that spreads or persists the response object.
- **ai-model-config-fallback-flag**: Transport-only flag returned by the Cloud Function when admin model overrides couldn't be loaded from Firestore. `generateVideoActivity` passes it to `reportAiModelConfigFallback` (which fires a one-time toast) and then strips the property before returning, so callers never observe it on the resolved payload.
- **ai-model-config-fallback-flag**: Transport-only flag set by the Cloud Function when admin-configured Gemini model overrides couldn't be read from Firestore. The shared `callAI` helper reports it via `reportAiModelConfigFallback` and then deletes the property before returning, so callers never observe it on the resolved payload.

## `utils/ai_security.ts`

- **ai-layout-no-executable-code**: 1. Critical XSS prevention for widgets with HTML/Script capability AI is not intended to generate executable code via the layout tool.

## `utils/annotationSize.ts`

- **annotation-budget-two-ceilings**: Why a growing ink write was refused, or null when it is allowed. The two ceilings are distinct on purpose: the annotation layer has its own cap so ink can never crowd out the board, and the shared budget catches a board whose widgets already fill the document.
- **annotation-budget-scrubbed-measure**: Serialized size of the widgets that share the annotation layer's document. Measured scrubbed, because student PII never reaches the document we are budgeting — an unscrubbed roster would inflate the estimate.

## `utils/announcementWindow.ts`

- **announcement-badge-single-check**: The overlay's own check, so the badge never disagrees with what teachers see.

## `utils/answerTakeOrdering.ts`

- **answer-take-ordering**: True once prep expiry wrote a terminal marker and no take exists. A late take would outrank that marker in `selectRepresentativeAnswers`, so the recorder must refuse to arm and the commit path must refuse to write.
- **answer-take-index-no-reuse**: Next `takeIndex` for a question; 1-based, so the first take is take 1. Always `max(takeIndex) + 1` over EVERY entry, including takes that no longer count — reusing a dropped take's index would collide with its answer row.
- **answer-take-commit-rule**: Committed takes for one question. A take counts when the archive map says it was archived, whatever `uploadState` the client wrote; it is dropped only when the upload failed and no archive entry rescued it — the same rule `collectMediaSlots` and `selectPlaybackTake` apply.

## `utils/assignAvailability.ts`

- **assign-availability-unresolved-time**: A student with no time that resolves would never get in, so Assign waits.

## `utils/assignTargets.ts`

- **assign-targets-partial-class**: Partial-class students are decided by the picks, never by a stored target.

## `utils/assignToClassroom.ts`

- **classroom-attachment-order**: Persist the linked Classroom attachment(s) onto the SESSION doc first (load-bearing — the Results monitor reads them from the session, so the grade-push button appears even if the second write fails) then the assignment archive doc. Mirrors TeacherDiscoveryRoute's two-write pattern exactly. Writes BOTH the `classroomAttachments` array (Item D multi-course fan-out) AND the singular `classroomAttachment` (= the first link) so older readers and the in-iframe grader — which still read the singular — keep working unchanged.
- **classroom-owns-coursework**: Partner-first: SpartBoard created this courseWork, so it can set the FINAL (assignedGrade + returned) grade. This marks the attachment eligible for the Publish = Push final-grade path.

## `utils/assignmentExportShared.ts`

- **grade-state-placeholder**: An `awaiting-grade` slot's 0 is a placeholder, not a score. Render the cell as "Ungraded" (distinct from an unanswered question's blank) and flag the row total as provisional: it leaves the ungraded slot out.
- **assignment-export-excused-max**: Per-row, because an excused question leaves only that student's total.

## `utils/assignmentWindowEdit.ts`

- **assignment-window-baseline**: The window as saved, resolved the same way as the edit so unchanged fields are never rewritten.

## `utils/bankDrawRetry.ts`

- **bank-draw-retry-refusals**: True when the server refused this student's draw, which a retry or refresh can't fix.

## `utils/betaAccess.ts`

- **beta-exclude-precedence**: An exclude list beats every other rule, including admin and super admin.

## `utils/boardItemPicks.ts`

- **board-item-picks-never-throw**: Records the teacher's own picks for a share. Never throws; a missed pick only holds the copy back.

## `utils/boardLayout/geometry.ts`

- **board-layout-constants-mirror**: Mirrors utils/layoutMath.ts SNAP_LAYOUT_CONSTANTS and the fixed app chrome measured in docs/plans/shipped/AI_BOARDS.md.

## `utils/buildAssignmentRosterRows.ts`

- **assign-roster-removed-rows**: Removed-but-submitted rows (M17 §5 D3, Decision 17): a student removed from targeting still shows up here if they have submitted work, so the teacher never loses sight of a graded response. A removed ref with no submission simply never appears — it was never targeted from the student's perspective once the pointer doc was deleted. Class mode already renders every roster student, so a removed ref that is still on the roster would otherwise appear twice, the second time mislabelled "Removed".
- **assign-roster-skipped-status**: A skipped student never received the assignment, so they carry no status at all rather than a misleading "not started".
- **mini-app-pseudonym-join**: Mini-app submissions are keyed by `assignmentPseudonym`, not `studentUid` (useAssignmentPseudonyms.ts:5-13) — join through the pseudonym-keyed reverse map instead of the studentUid one for this kind only.

## `utils/bundleSubShareContent.ts`

- **sub-share-keys-answers**: The teacher's guided learning set, answers included: it lands in `keys/`, which only the subs this share names may read, and a sub covering the lesson needs to know what is right — the same call the Quiz and Video Activity slices make. Firestore holds only metadata, so the set itself comes from the teacher's Drive. A building set is read here, as the host, because a sub without a district member doc cannot read that collection.
- **sub-share-field-copy**: The teacher's video activity. Firestore holds only metadata, so the questions come from the JSON file in the teacher's own Drive, which is why this one needs a reader passed in. Copied field by field: the raw metadata carries the PLC sync linkage and the folder it sits in, and the raw Drive blob is whatever an older client wrote.
- **sub-share-field-copy**: The teacher's quiz, field by field. The raw doc carries the PLC linkage, sync state and bank slots pointing at banks the sub cannot read, and this one lands in `keys/`, so only what a sub reads off the screen travels.
- **sub-share-field-allowlist**: Field by field, not a spread: the raw doc carries `publicShareId`, a link anyone holding the share could then open, and `content/` is broadly readable.
- **sub-share-field-copy**: Then field by field, never the normalizer's own object: it spreads the raw doc, which carries the ClassLink class and roster ids the wall never draws, and `content/` is broadly readable. The student posts are not bundled at all — they are the students' own words.
- **sub-share-field-copy**: Field by field, not a spread: a group carries `memberUids` and work links the tracker never draws, and `content/` is broadly readable.
- **sub-share-field-allowlist**: Field by field, not a spread: the raw doc carries `betaUsers`, and `content/` is readable by any verified district account with the share.
- **sub-share-bundle-access**: Read as the teacher, who can read a beta-gated widget the sub cannot.
- **sub-share-bundle-access**: Page images are Storage download URLs, which carry their own token, so the sub can load them without a rule of their own.
- **sub-share-bundle-services**: What the teacher's client can reach and this module cannot. Firestore reads go through `db` directly; a Google API read needs a token only the signed-in teacher's session can mint, so the caller passes the reader in. Omitting one is not an error — the widgets that need it report a bundling failure, which the teacher sees on the share screen.
- **sub-share-bundling**: Collects, at share time, the widget data a substitute cannot reach. Runs on the teacher's own client, which is the only place that can read their `users/` tree. Anything that fails to read is reported rather than shipped empty, so the teacher finds out at share time instead of the sub finding out mid-lesson.

## `utils/cartridgeBankImport.ts`

- **cartridge-schoology-drops**: Why an empty bank was left out; Schoology drops these question types.

## `utils/chunkLoadError.ts`

- **chunk-reload-never-resolve**: Returns a Promise that never resolves or rejects. Used after kicking off a page reload so React keeps showing the Suspense fallback (rather than surfacing the original chunk error) for the brief moment before the reload tears the page down.
- **chunk-load-recovery**: Detects and recovers from "stale chunk" failures that occur when an open tab tries to lazy-load a JS chunk that no longer exists after a redeploy. Why: Vite emits hashed chunk filenames per build. After a deploy, the old tab's `index.html` references chunks that 404 — and Firebase Hosting's SPA rewrite (`** -> /index.html`) returns HTML for those URLs, so the browser fails the import with a MIME-type error. Without recovery, the React tree crashes to a blank screen. Recovery: on the first matching error in a session, force-reload the page once. A sessionStorage flag prevents reload loops if the failure is real (e.g. the chunk genuinely is broken on the server).

## `utils/classroomCourses.ts`

- **classroom-timeout-error-match**: AbortSignal.timeout rejects with a DOMException('TimeoutError') — which isn't an `Error` in every engine — so match either type.

## `utils/classroomGradePush.ts`

- **classroom-grade-push-buckets**: Build the result toast for a completed push. Two non-pushed buckets are surfaced SEPARATELY so a real failure is never disguised as a benign skip: - `skipped`: students who haven't opened the assignment in Classroom yet (no submission to grade against) — expected, no action needed. - `failed`: entries that errored upstream (token/network/lookup) — the teacher should retry. Reporting these as "not opened yet" would make a failed push look like a partial success.
- **classroom-final-grade-scope**: Invoke `pushClassroomFinalGradesForAssignment` — the FINAL-grade variant that powers "Publish = Push". Same request/response contract as the draft push, but `accessToken` must carry `classroom.coursework.students` (see `requestClassroomFinalGradeToken`): the CF sets the parent courseWork submission's `assignedGrade` and returns it (an official gradebook grade), rather than the add-on DRAFT `pointsEarned`. Runner-agnostic — quiz and VA share it unchanged.
- **classroom-grade-phantom-zero**: Skip responses we can't actually score (answer key not loaded / question-id drift) so a phantom 0 never reaches the gradebook.
- **classroom-grade-denominator**: The denominator is PER STUDENT: `questionPointsFor` drops a question this student was excused from, exactly as `getResponseScore` does.
- **classroom-grade-scaling-single-source**: Build the quiz grade payload for a Classroom push — the single source of truth shared by the dashboard monitor (QuizResults) and the in-iframe grader (TeacherReviewRoute) so their scaling can't drift. One entry per COMPLETED response with a resolvable pseudonym THAT CAN ACTUALLY BE SCORED. The current quiz total can drift from the Classroom denominator (`maxPoints`, frozen at attach time) if the quiz was edited after attaching, so each student's CORRECTNESS points are scaled onto `maxPoints`, then rounded and clamped to [0, maxPoints]. A non-finite earned score (e.g. a malformed question) is treated as 0 so NaN can never propagate into the payload (the CF would otherwise reject it). Responses `canScoreResponse` rejects (the answer key hasn't loaded, or a synced-quiz id drift means no answer maps to a loaded question) are EXCLUDED rather than pushed: `getEarnedPoints` would silently return 0 for them, and unlike the "—" placeholder the teacher views render, a phantom 0 written to the real Classroom gradebook is persistent and hard to notice/undo. Omitting a student is the safe default — better no grade than a wrong 0. A question the teacher EXCUSED for one student leaves that student's denominator (`questionPointsFor`), so an excused slot never counts against them in the gradebook — the same per-student denominator `getResponseScore` shows on the scoreboard. Responses still `isResponseAwaitingGrade` (an ungraded essay, or a rubric with criteria left unscored) are excluded for the same reason: the ungraded slot counts as 0 in `getEarnedPoints`, so pushing now would write a grade the teacher hasn't finished awarding. Re-push after grading to include them. Grades are intentionally correctness-based: `getEarnedPoints` is called with NO session, so speed/streak bonuses are excluded. A Classroom gradebook grade should reflect mastery, not answer speed — with bonuses folded in, `earned` can exceed the raw total and a fast-but-wrong student would clamp up to full marks. The live monitor still shows the gamified "pts" (getDisplayScore); only the pushed grade is correctness-based. Callers must still validate `maxPoints` (finite & > 0) and surface an actionable message — this helper assumes a valid denominator.

## `utils/collectionColor.ts`

- **collection-text-contrast**: WCAG-derived luminance cutoff for "prefer dark text over white". A background is dark enough for white text to clear 4.5:1 (AA normal text) only when its luminance is <= ~0.179. Using the naive 0.5 midpoint would pick white text for mid-tone hues like Amber, Sky, Teal — those then flunk AA on projectors and washed-out displays, which CLAUDE.md calls out as a hard requirement.

## `utils/collectionTemplateHydration.ts`

- **collection-template-no-io**: Pure data-shaping for a Collection template. No I/O — caller is responsible for the Firestore writes via the standard useCollections + DashboardContext actions. Each Board snapshot is given a fresh uuid; if the snapshot named a default Board, the new id of that Board is surfaced on the result so the caller can stamp it after the Collection write resolves. Why no I/O: the existing primitives in useCollections and DashboardContext already handle Firestore + permission gating + toast surfacing. Reusing them keeps the import flow consistent with everything else the user does (creating Collections / Boards manually, importing shared Collections, etc.).

## `utils/collectionsMigration.ts`

- **collections-migration-read-time**: Idempotent read-time normalization: seeds `collectionId: null` and `isPinned: false` on a Board that lacks those fields. Returns the migrated Board (or the original if no change was needed). This is a READ-TIME, IN-MEMORY normalization only — it does NOT write back to Firestore. Legacy Board docs in Firestore that pre-date the Collections feature will still be missing these fields until the document is otherwise saved (widget update, rename, etc.), at which point the full normalized shape will be persisted via the regular `saveDashboard` path. Practical implication: queries like `where('collectionId', '==', null)` will NOT match legacy docs (Firestore treats "missing field" and "null field" as distinct in equality comparisons). Code that needs to find unfoldered Boards should rely on the read-time normalized in-memory list rather than issuing such a query directly. The current usage in `useCollections.deleteCollection` queries by specific non-null `collectionId` values, which is unaffected by this caveat.

## `utils/connectionRosterView.ts`

- **connection-roster-waiting**: The board's widgets as the engine needs them: a class-roster Checklist gets its rows' student ids, in the order the widget shows. `waiting` holds class-roster Checklists in a Connection whose class isn't loaded yet; no step may act on them until it is.

## `utils/connectionSignals.ts`

- **connection-hand-actions-real-input**: Hand actions widgets report to the Connections runner; only real teacher input reports, never a Run's own writes.

## `utils/contentEditableBlocks.test.ts`

- **contenteditable-sanitizer-divs**: The naturally Chrome-produced DOM after a few Enter presses is all-<div>. The sanitizer would strip those (they aren't in `sanitizeQuizResponse`'s allowlist), losing paragraph structure on save. Normalization to <p> preserves it round-trip.
- **contenteditable-block-wrap**: A widget configured for a one-line bold headline must not gain a wrapping <div> — the extra line-box can shift baselines and break tight centered layouts the author intentionally created.

## `utils/contentEditableBlocks.ts`

- **contenteditable-p-preserved**: Coerce existing `<div>` blocks to `<p>` when the caller requested `<p>` mode (one-way coercion). The other direction (`<p>` → `<div>`) is intentionally NOT performed: legacy TextWidget content with `<p>` blocks should round-trip unchanged through default-mode normalization. Move children into the replacement so the user's caret — which sits inside a text node, not the container — follows along automatically.
- **contenteditable-list-prereq**: Like `normalizeEditorBlocks` but unconditional — wraps inline-only content too. Use before list operations: `toggleList` collects from `editor.children` (excludes text nodes), so loose top-level text must first be wrapped in a block or the command silently no-ops. Only moves nodes, never clones, so node identity is preserved. The user's selection (a live Range) may collapse to the editor when its startContainer's ancestor is reparented per the DOM spec; callers that need the post-wrap range should re-read it from `window. getSelection()` rather than relying on a saved Range object.
- **contenteditable-block-normalization**: Wrap runs of loose top-level text/inline nodes into the configured block tag, drop top-level `<br>` separators, and coerce mismatched paragraph-block tags (`<div>` ↔ `<p>`) to match the wrap tag. Mixed structures make drag-selection collapse at the boundary and break the list-insertion commands. After this pass every top-level child is either a `wrapTag` block (paragraph) or a non-paragraph block whose semantic tag was already correct (`<ul>`, `<h2>`, etc.). Whitespace-only top-level text nodes are dropped rather than wrapped — they'd otherwise become stray empty paragraphs on the next normalization pass. Only **moves** nodes (`appendChild`, `insertBefore`, `replaceChild`) — never clones — so any live `Range` references the caller is tracking (the user's caret, an active selection) survive per the DOM spec's node-relocation rules.

## `utils/contentEditableDragSelect.test.ts`

- **drag-select-touch-skip**: Chrome on Android — Chromium UA but touch primary input. Skipping here preserves virtual-keyboard / long-press selection handles.

## `utils/contentEditableDragSelect.ts`

- **contenteditable-chromium-drag**: Suppress Chromium's default drag-selection algorithm — the one that clamps to the anchor text node's block — so our own setBaseAndExtent on mousemove isn't re-clamped on the next pointer tick. Also blocks the automatic focus shift and caret placement, so both are re-done manually below.
- **drag-select-label-clicks**: Don't intercept clicks on interactive descendants (links, form controls). preventDefault would suppress their default actions and break expected behavior like following a link. `label` is included because clicking a <label> should activate its associated form control (focus an input, toggle a checkbox, etc.) — intercepting would swallow that behavior.
- **drag-select-modifier-clicks**: Shift-click extends an existing selection — Chrome handles that path correctly. Same for modifier-clicks (rect-select on Mac, column-select on Windows): leave them to the browser.
- **drag-select-touch-detection**: Skip on touch primary input. `maxTouchPoints > 0` would over-fire on laptops with touchscreens; `pointer: coarse` is the actual signal for touch-first devices (phones, tablets).
- **drag-select-chromium-forks**: Every Chromium fork carries "Chrome/" in the UA. We don't exclude Edge/Opera/etc. — they're all Blink and share the same bug.
- **drag-select-chromium-only**: True for Chromium-based browsers (Chrome, Edge, Opera, Brave, Arc, Vivaldi, …) on non-touch devices. Only those need the preventDefault-driven workaround for the drag-select clamp bug; on Firefox/Safari/mobile the native selection path works correctly and suppressing it can break virtual-keyboard / touch-selection affordances.
- **chromium-drag-select-clamp**: Chromium contenteditable bug workaround: drag-selection clamps to the anchor text node's block when mousedown lands on text, refusing to extend across block boundaries. (Padding-area clicks work fine — the anchor falls on the container instead.) Firefox and Safari extend correctly across blocks and do not need this workaround. Bubble-phase `setBaseAndExtent` overrides get re-clamped by Chromium on the next pointer tick, so the only reliable fix is to suppress Chromium's default drag-selection algorithm by calling `e.preventDefault()` on mousedown. That also blocks the automatic focus shift and caret placement, so both are re-done manually: `editor.focus({ preventScroll: true })` + an empty range at the click point. The `preventDefault` + manual focus path is gated to non-touch Chromium because: - Firefox/Safari don't have the bug, so suppressing native behavior only opens us up to regressions from the polyfill path. - On touch, `mousedown` is synthesized from the tap chain; `preventDefault` there can suppress the virtual keyboard, long-press selection handles, and tap-to-caret on Android WebView. The native touch-selection path doesn't suffer the block-clamping bug, so let the browser handle it. The `anchor`/`isDragging` state machine still runs everywhere so `setBaseAndExtent` on `mousemove` continues to extend the selection — it just doesn't need to fight a non-existent re-clamp in non-Chromium / touch. Multi-click gestures (`detail >= 2`), shift-click range extension, and modifier-clicks bypass the enhancer entirely. Click events still fire normally (preventDefault on mousedown doesn't suppress click), so links and form controls inside the editor still respond.

## `utils/contentEditableLists.ts`

- **contenteditable-selection-offsets**: Save the start/end of a Range as character offsets into the editor's plain text. Text content is invariant across list-toggle mutations (only block structure changes), so these offsets resolve to the same caret positions after the mutation.
- **contenteditable-live-range**: Replace each `<li>` in `blocks` with a paragraph of `paragraphTag`, inserting the paragraphs where the original list was. Removes the empty list when all its items have been unwrapped. Each `<li>`'s children are moved into the new paragraph (never cloned) so any live Range references the caller is tracking — the user's caret, an active selection — survive per the DOM spec.
- **contenteditable-live-range**: Replace each selected paragraph/li with an `<li>` and group them under a single new `<ul>`/`<ol>` inserted in place of the original blocks. Children of each block are moved (never cloned) so live Range references — including the user's caret — survive per the DOM spec. In-place insertion preserves document order even when the selection is a subset of `<li>`s inside an existing list with unselected siblings: the source list is split at the first selected `<li>` so the new list lands between the unselected before/after siblings.
- **contenteditable-list-toggle**: Custom list-toggle implementation for contenteditable editors. Replaces `document.execCommand('insertUnorderedList' | 'insertOrderedList')`, which has long-standing Chrome bugs when the selection spans multiple block-level elements: - The command often only converts the cursor's current paragraph to a list item, leaving sibling blocks as bare paragraphs. - Inline formatting around the selection (bold, italic) can be dropped or duplicated in unpredictable ways. - Toggling off a list with a mixed selection sometimes splits the list into two halves with the middle items orphaned. This module operates on the DOM directly: `toggleList(editor, 'ul')` walks the editor's top-level children, picks every block (paragraph or existing `<li>`) the selection overlaps, and either: - **wraps** them all into a single new `<ul>`/`<ol>` (each block becomes an `<li>`), OR - **unwraps** them back to paragraphs of the configured tag if every selected block is already an `<li>` of the target type. Selection is preserved across the mutation by saving and restoring the start/end positions as character offsets into the editor's plain text (text content doesn't change, only block structure does).

## `utils/copyElementImage.ts`

- **safari-clipboard-gesture**: The promise goes straight in, so Safari still counts the click that started the copy.
- **copy-image-font-embed**: Never let the library read web-font sheets itself: it writes every rule into the live page.

## `utils/course/contract.ts`

- **class-page-per-teacher**: `class_pages/{classId}/teachers/{teacherUid}`: one per teacher, so co-teachers never overwrite each other (D22).
- **course-family-link-immutable**: D13, D14: the family link; `shareId` never changes once minted.

## `utils/course/deckSharing.ts`

- **deck-sharing-order**: Public access goes first, so a failed add never leaves the deck public.

## `utils/csvImport.ts`

- **csv-invite-building-resolution**: All-or-nothing building resolution: one unresolved token invalidates the whole row. Partial success was considered but rejected — a silently dropped building would be easy to miss in a UI toast and would land users in the wrong building with no breadcrumbs.

## `utils/dashboardPII.ts`

- **lunch-notes-backup**: True when a Lunch Count on the board lists a sent class whose notes this copy lacks, so a backup must not drop Drive's.
- **lunch-notes-scrub-skip**: Lunch report notes are retyped on a resend, so they never block a save without Drive either.

## `utils/dashboardSanitize.ts`

- **sub-share-snapshot**: Snapshot for a substitute share. Same scrub as `sanitizeBoardForRecipient`, but keeps the host's pen annotations and share groups: a sub is looking at the teacher's own board for the day, not starting from its design (docs/plans/shipped/SUB_SHARE_COLLECTIONS.md D4).
- **board-recipient-pii-scrub**: `sanitizeBoardSnapshot` plus the widget-config PII scrub, for snapshots that leave the host's account (Collection shares, Board and Collection templates). `sanitizeBoardSnapshot` only touches Board-level fields, so on its own it let custom-list student names reach `/shared_collections`. Host-owned copies (duplicate Board / duplicate Collection) keep their names and must not use this.
- **board-snapshot-recipient-strip**: Strip host-specific fields from a Dashboard before snapshotting into any recipient-facing artifact (Collection share, Collection template, Board template). The recipient is starting fresh — they must not inherit anything that names the host, points at the host's Storage / Drive, or replays the host's live-session state. Stripped: - `linkedShareId` / `linkedShareRole` / `linkedShareHostName` / `linkedShareEnded`: live single-Board share linkage. Inheriting these would falsely mark the recipient as a collaborator on the host's original share. - `driveFileId`: points at the HOST's Drive file. A recipient writing updates through this id would push to the host's Drive. - `thumbnailUrl`: signed URL into the host's Storage bucket. Expires and isn't reachable under the recipient's auth — let it regenerate on first save. - `sharedGroups`: per-host share permissions; not transferable. - `annotationOverlay`: the host's pencil markup. It DOES persist with the host's own Board, but it is the host's annotation of their lesson — a duplicate, template, or Collection share starts from the design, not from someone else's marked-up copy. Locked in dashboardSanitize.test.ts. - `isDefault`: host's "open this on sign-in" flag. Snapshots must not silently change which Board the recipient lands on. - `isPinned`: host's pin in the FAB popover. Snapshots should not surprise the recipient with new pinned Boards. - `updatedAt`: timestamp from the host's last edit. Recipient's copy should stamp this on first own edit, not lie about provenance. - `collectionId`: host's local Collection id. Consumers reassign at instantiation time — keeping it would be stale data. - `claudeEditedAt` / `claudeAction` / `claudeUnseen`: Claude's marks on the host's board; a copy would show the host's "Made with Claude" badge. - `triggerClaims`: which device acted on the host's widget triggers. Preserved: - `viewportWidth` / `viewportHeight` — layout hints for proportional widget scaling on load. Recipient benefits from seeing the original composition's intended viewport. - `connections`, minus any Sequence Run in progress. - `globalStyle`, `settings`, `libraryOrder`, `widgets`, `background`, `name`, `id`, `createdAt`, `order` — the Board's design itself.

## `utils/dashboardSaveMerge.test.ts`

- **dashboard-save-merge-ink**: Board ink is persistent state, so an autosave that did not touch it must not revert strokes another device drew.

## `utils/dashboardSaveMerge.ts`

- **dashboard-save-merge-fields**: Same rule as the four above: a field this device hasn't touched since its last save takes the server value. A field missing from the baseline keeps local, so an older baseline can never discard an edit.
- **dashboard-field-serialize-key-stable**: `undefined` and `null` must serialize alike so an absent field isn't a change. Key-stable, or a Firestore-echoed object (whose map keys come back alphabetized) reads as a local edit and clobbers a genuine remote one — the same bug class fixed in PR #2843 and #2876 for the sibling comparisons in DashboardContext.tsx.
- **dashboard-save-merge-fields**: Written by a claim transaction; a stale autosave must not undo a claim.
- **dashboard-save-merge-fields**: Written by the connector; a stale autosave must not drop them.
- **dashboard-save-merge-fields**: Board-level fields the merge resolves against the baseline, on top of `widgets`/`background`/`name`/`libraryOrder`/`settings`, which have their own baseline entries because the snapshot merge shares them. Several of these are written by targeted `updateDoc` calls (pinBoard, moveBoardToCollection) or by the reorder batch, so a stale autosave would otherwise revert them. Deliberately absent, and last-write-wins from the local copy: `viewportWidth` and `viewportHeight` (device-local — each device records its own, and adopting another's would mis-scale the proportional layout); and the immutable `id`/`createdAt` plus the write's own `updatedAt`.
- **save-baseline-scrub**: The last state this device knew the server to hold, used to tell its own edits apart from another device's. Widgets here must be PII-scrubbed the same way the saved document is, or every un-versioned widget carrying a roster would read as locally changed on every save.

## `utils/deleteDrawingPageSubcollection.ts`

- **drawing-subcollection-delete-order**: Parent page-meta doc last — its existence signals "children are present" for any future reader that uses it as a marker.
- **drawing-page-cleanup**: Phase 2 PR 2.6 — best-effort cleanup of a DrawingWidget page's Firestore subcollection when the page is deleted from the dashboard. Without this, `useDrawingPages.removePage` would only remove the page from the denormalized `pages[]` cache on the dashboard doc, leaving the page-meta doc and all of its child object docs orphaned at /users/{uid}/dashboards/{dashboardId}/drawings/{widgetId}/pages/{pageId} /users/{uid}/dashboards/{dashboardId}/drawings/{widgetId}/pages/{pageId}/objects/* Pseudo-atomicity: child object docs are batch-deleted FIRST in chunks of 450 ops, then the parent page-meta doc is removed. If a chunk commit fails midway, the parent still exists, so a re-run can resume — re-running the same id-set is idempotent (deleting an already-deleted doc is a no-op in Firestore). Errors are surfaced to the caller via the returned Promise; the DrawingWidget reports them through its standard error-toast path.

## `utils/deleteSketch.ts`

- **sketch-delete-order**: Picture first, so a failed doc delete never leaves a picture with no Sketch.

## `utils/devDriveWriteGuard.ts`

- **dev-drive-write-guard**: Sheets, Docs and Slides create files outside the dev folder, so dev marks them. Only dev writes this, and dev can't write prod files.
- **dev-drive-write-guard**: Dev only: Google file writes may touch only files under the dev Drive folder or made in this tab, never a prod file.

## `utils/districtClassId.ts`

- **district-class-id-prefix**: LMS ids already carry their source and are globally unique; never qualify them.

## `utils/districtLibraryOrigin.ts`

- **district-sync-removals**: The removed-questions warning before Sync to latest: District library copies only, and never when bank draws are involved, whose served ids never match the canonical's fixed questions.
- **district-library-origin**: Marker fields to write with quiz metadata; the origin only grows, so removing library questions never clears it.
- **district-library-origin**: District library origin marker (QUIZ_MCA_PRACTICE.md M27-M30): library content stays read-only when linked and never goes on a share link.

## `utils/districtLibraryPackageReader.ts`

- **district-package-zip-budget**: One budget for every JSON file, so a zip bomb can't exhaust memory before validation.

## `utils/districtLibraryPublish.ts`

- **district-package-owned-fields**: The header fields an upload owns; status, targeting, syncGroupId and createdAt belong to the item and are never touched.
- **district-picture-folder-retry**: One picture folder per upload attempt, so a retry never overwrites pictures a live session already loads.

## `utils/domHelpers.ts`

- **escape-key-widget-portal**: Escape from inside a portaled widget dialog belongs to the dialog. Enter and other keys are NOT blocked so system dialogs (AlertDialog etc.) can still receive Enter-to-confirm while a widget portal is open.

## `utils/driveAppFolder.ts`

- **drive-file-id-validate**: True for a string shaped like a Drive file id, so it can't reach another API path.

## `utils/driveAuthErrors.ts`

- **drive-auth-error-latch**: Real sign-out transition. `null → null` mounts (the steady state when the user has no Drive auth) do NOT reset the latch — that would unsuppress the toast on every consumer mount.
- **drive-reconnect-latch**: Re-arm the latch only when a _new_ token arrives. Multiple `useGoogleDrive` consumers all run an effect on mount, and they all see the same current token; resetting unconditionally would clear the latch each time a consumer mounted, defeating the de-dupe. Comparing against `lastSeenToken` makes the reset fire exactly once per real token rotation. Sign-out transition (`A → null`) also resets the latch so a subsequent sign-in with the same cached token (rare but possible: re-entering an unexpired session) re-arms the toast for that session's first stale episode. Note: we only reset on an actual transition (`lastSeenToken` was non-null) — a `null → null` mount from any of the ~20 consumers that read `googleAccessToken` would otherwise reset the latch and let the next failed Drive call re-fire the reconnect toast. Side effect: any `token !== lastSeenToken` transition (including the initial null → token at sign-in, and subsequent tokenA → tokenB rotations) fans out a "drive-reconnected" notification so widgets whose effects don't naturally observe `googleAccessToken` can subscribe via `subscribeDriveReconnected` and re-run their loaders. Unchanged-token replays from multiple consumers mounting and sign-out (token → null) do NOT fire — only real rotations do. Firing on null → token is the critical path the toast "Connect" button depends on: widgets that failed to load while disconnected need the signal to retry.
- **drive-auth-toast-latch**: Inspect any caught/thrown value. If it looks like a Drive auth failure, fire the toast (subject to the de-dupe latch). Returns `true` iff the input was classified as an auth error. The latch is set only AFTER a successful dispatch. If no handler is registered yet (e.g. an early Drive call before `DashboardProvider`'s effect runs), we leave the latch open so the next report — once a handler exists — actually surfaces a toast. This avoids the race where a pre-handler error would otherwise silence every subsequent toast in the same stale-token episode.

## `utils/duplicatedWidgetConfig.ts`

- **duplicate-widget-config-isolation**: A copy gets its own Next Up queue, never the original's Drive file.

## `utils/firestorePaging.ts`

- **firestore-paging-pagesize**: Guard the exported API: a 0 / negative / NaN pageSize makes `limit()` invalid and `pageSnap.docs.length < pageSize` never true, so the loop would never terminate. Fail fast on misuse rather than spin forever.
- **firestore-paged-reads**: Default page size for the bounded read of a Firestore (sub)collection. The naive unbounded `getDocs(collection(...))` pulls every doc in one round-trip — a PLC-shared assignment with thousands of responses could read the whole subcollection at once. Paging with `limit()` + a `documentId()` cursor caps each round-trip at this many reads while still visiting every doc. Ordering by `documentId()` needs no composite index and gives a stable cursor.

## `utils/flashcardImageUrls.ts`

- **flashcard-image-drive-only**: Only a Drive file link is a card picture, so a pasted link can't load from anywhere.

## `utils/flashcardQuizShape.ts`

- **flashcard-grading-logged-result**: Grades a card from the student's logged result, never by re-matching text.

## `utils/flashcardSchedule.ts`

- **flashcard-round-queue-filters**: Builds the due-card queue and skips empty rounds without blocking practice. Filters are applied before the due-round jump so hidden cards never pull the learner into an otherwise empty future round.

## `utils/focus/allowlist.ts`

- **focus-allowlist-path-decode**: Both sides come from URL.pathname, so percent-encoding already agrees; never decode (that would widen a prefix).

## `utils/focus/contract.ts`

- **focus-live-host-privacy**: F4: current domain while the live-site switch is on, else null. Never logged.
- **focus-sub-monitor-shares**: The share each stamped sub opened with; rules read only while it is live and names them (AB-97).
- **focus-ttl-field**: F11 TTL field on both collection groups; `sessions/{id}/students` docs share the group and never use this name.

## `utils/gettingStartedProgress.ts`

- **getting-started-first-run**: Marks a brand-new account once, when the app makes its first board (D3); never a veteran's.
- **getting-started-progress-storage**: Per-teacher progress, readable across devices because a tour's `runs/{uid}` is write-only (D13).

## `utils/globalPermissionsErrors.ts`

- **global-permissions-error-dispatch**: Module-level dispatch for "global_permissions snapshot failed" errors. Modeled on `utils/driveAuthErrors.ts`. The toast is owned by `DashboardProvider` (which consumes the dashboard toast queue), while the failing snapshot lives in `AuthProvider`. Because Dashboard wraps Auth (Dashboard is _inside_ Auth in the provider tree), Auth can't call into Dashboard directly — but a singleton dispatch is fine: the provider that owns the toast queue registers itself once, and the provider that detects the failure dispatches through this seam. The latch ensures we surface the error ONCE per session — the snapshot retries internally, and a constant stream of toasts would be more confusing than useful. If the underlying Firestore problem gets resolved (network back, rules deployed, etc.), the user can refresh; we don't try to auto-clear the latch. @see context/AuthContext.tsx — the dispatch site (snapshot error callback for `global_permissions`). @see context/DashboardContext.tsx — registers the toast handler.

## `utils/googleCalendarService.ts`

- **calendar-sync-admin-token**: True for a calendar id the sync may read with an admin's token: never `primary` or the admin's own calendar.

## `utils/googleDriveService.ts`

- **quiz-docx-export-format**: Fetch a test document as bytes the quiz document reader can open. A Google Doc has no bytes of its own, so it is exported as .docx rather than the plain text `exportFileText` produces: the reader needs the Word XML to see which answer a teacher marked in bold (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D4). A PDF or an uploaded .docx already has bytes and is downloaded as-is.
- **drive-link-permission-no-fallback**: Adds a reader permission for everyone in `domain` with the link, or for anyone with the link; never falls back between them.
- **drive-backup-privacy**: An inherited grant can't be removed here; stop the write without a reconnect prompt.
- **drive-backup-privacy**: Revokes the domain/anyone reader grant the old board share put on a backup; throws rather than write names to a shared file.
- **drive-stuck-shared-backups**: A backup that can't be made private is skipped, not looked up again by name.
- **drive-app-folder-probe**: Read-only probe: does the user already have an APP_NAME folder in their Drive root? Used at sign-in to distinguish a returning user (existing Drive data) from a genuinely new user, so the setup wizard isn't re-shown on a new device. Resolves to false on Drive errors so a Drive outage never blocks sign-in.
- **drive-403-classification**: Only a rate-limit 403 is transient; every other 403 means the grant can't be changed and stays stuck.
- **drive-stuck-shared-backups**: Backups whose broad grant Drive won't let this account remove (inherited); skipped for the rest of the page load.

## `utils/googleOAuthRefresh.ts`

- **refresh-error-message-coupling**: Prefer structured `details.reason` over string-sniffing the message. A server-side message rephrasing would otherwise silently downgrade `needs-consent` to `error` and the user would loop on the Firebase popup instead of being re-routed through the auth-code flow.
- **google-refresh-token-server-only**: Ask the backend for a fresh access_token. The backend uses the stored refresh_token internally — never round-trips it to the client.
- **gis-sync-throw-wrap**: The Promise executor and the `requestCode()` call below can both throw synchronously (older @types/google.accounts versions, an unloaded `oauth2` namespace, popup-blocker policy violations, etc.). A throw from the executor would reject the Promise and propagate up through the `await`, bypassing the discriminated `AuthCodeOutcome` contract and starving the caller's fallback chain. Wrap both seams so any synchronous throw resolves cleanly into a `{ kind: 'error' }` outcome.
- **oauth-extra-scopes**: On-demand scopes (fully-qualified URLs) acquired this session via `ensureGoogleScope`. The code flow is what captures a fresh refresh_token, so the captured grant must include these or the backend refresh would only ever reissue a `drive.file`-only token — re-stripping Sheets/Calendar after every backend refresh. Unioned with `GOOGLE_OAUTH_SCOPES` and de-duped below. Existing Orono users already consented, so `prompt:'consent'` here still succeeds; the union just keeps the grant from shrinking.
- **refresh-error-details**: Extract a `RefreshErrorDetails` payload from a Firebase callable error if the server provided one. Returns null otherwise. Reading structured `details` is preferable to sniffing the message string, which is brittle across server-side message changes.
- **gis-load-race**: GIS script loads asynchronously; if a refresh is requested before the script settles we'd otherwise throw. Poll briefly so a transient load race doesn't escalate to the Firebase popup fallback.
- **gis-popup-redirect**: The redirect_uri Google uses internally for `ux_mode: 'popup'` is its own `postmessage` endpoint — there is no external redirect URL to configure in the Cloud Console. The function callable receives `redirectUri: 'postmessage'` literally; Google's token endpoint accepts that as a sentinel for the popup variant.
- **refresh-error-details-sync**: Server-side `RefreshErrorDetails` payload. Kept in sync with the type of the same name in `functions/src/googleOAuth.ts`. A drift here breaks the needs-consent UX silently, so the test suite locks the literal values.
- **google-refresh-token-server-only**: Client-side glue for the server-side Google refresh-token flow. Three operations sit behind this module: 1. `requestAndExchangeAuthCode` — drives the GIS code client to capture a one-time authorization code, then calls the `exchangeGoogleAuthCode` Cloud Function to swap it for tokens. The refresh_token never reaches the browser; only a fresh access_token comes back. 2. `refreshAccessTokenViaBackend` — asks the backend for a fresh access_token using the stored refresh_token. Returns a discriminated outcome so callers can decide whether to escalate to the code flow, retry, or fall back to the Firebase popup. 3. `revokeBackendRefreshToken` — drops the stored token (both on Google's side and in our private Firestore path). All three are no-ops in `isAuthBypass` mode.

## `utils/googleSession.ts`

- **google-session-guard**: Google-session guard for teacher surfaces rendered inside cross-origin iframes (the Schoology LTI deep-link picker / grader, the Google Classroom add-on discovery route). Why this exists: inside a cross-origin iframe, Firebase Auth uses partitioned storage, and `onAuthStateChanged` restores ANY Firebase session left in that partition — including a leftover `studentRole` custom-token user from a prior student launch in the SAME partition. Those teacher surfaces only function as the teacher's own Google account (they list/load the teacher's Drive-backed quiz library), so a bare `!!user` check is wrong: it treats a student/anonymous session as "signed in", silently operating under the wrong uid (an empty library) and never offering the Google sign-in the teacher actually needs. Anonymous and custom-token sessions carry an empty `providerData`; only an interactive Google sign-in adds a `google.com` provider entry. Gate on that.

## `utils/gradeDraft.ts`

- **grade-draft-annotations**: A note tagged to a rubric strand says something even with no text; dropping it here would silently discard the teacher's tag.
- **grade-draft-maximum**: A save that leaves the score as it was keeps the maximum that score recorded, or records none if it had none. Stamping the current maximum would stop a retried rubric save from scaling it.

## `utils/scaleScore.ts`

- **scaled-score-source**: `scaledFrom` holds the score and maximum before the first scaling, so an undone rubric edit returns the exact score instead of rounding twice. It is used only while it still gives the saved score, because an older tab can change the score and leave it behind.
- **paper-score-own-maximum**: A paper score scales only from its own `max`, never the typed score's `pointsMax`, which can be from another total. The import writes `bubbled` beside it, and `max` counts only while the two still give the saved paper score. A paper score without them stays as it is, except when it equals a grade that is scaling from its own recorded maximum: the two are the same score, so it moves with the grade and records both fields.

## `utils/gradebook/gradebookCore.ts`

- **gradebook-push-plan**: D22 push payload from final scores: raw or override only; a flag value such as Missing = 0 never pushes.
- **gradebook-push-excluded**: Excused or otherwise excluded: never sent, not even a 0.
- **gradebook-awaiting-grade**: Awaiting a teacher grade: left out so a partial score never lands (RR-06).
- **gradebook-key-privacy**: One uppercase letter; never P (privacy shortcut).
- **gradebook-paper-no-auto-late**: Quiz: scanned from a printed group copy, so never auto Late or Missing.
- **gradebook-awaiting-grade**: RR-06 grade state: awaiting-grade is never shown or pushed as 0.
- **gradebook-core-mirror**: Gradebook shared core (docs/plans/shipped/GRADEBOOK.md D9-D17). Mirrored byte-for-byte below the marker in functions/src/gradebookCore.ts. ---- shared body ----

## `utils/gradebook/liveRawScores.ts`

- **turn-in-trust**: The server's turn-in time when its stamp vouches for this submission, else the claim, never earlier than the stamp.
- **turn-in-slack**: A vouched claim this close to the server's time stands, so an honest turn-in's commit lag never moves it.

## `utils/groupEmailAlerts.ts`

- **group-email-alerts-no-students**: Docs for every group with an enabled reminder that also emails; never carries students.

## `utils/groupSchedulePrint.dst.test.ts`

- **dst-test-timezone**: A Date that reads and writes wall-clock time in America/Chicago, since worker threads cannot change TZ.

## `utils/guidedLearningFileRelease.ts`

- **guided-learning-file-release-open**: A malformed id can't be checked, so it counts as open.

## `utils/guidedLearningMedia.ts`

- **guided-learning-thumbnail**: Pick a thumbnail-safe URL for a set: the first slide whose kind is `'image'`. `<img>` tags can't render a video URL, so video-first sets would otherwise show a broken library card.
- **guided-learning-empty-mime**: Some OSes hand over screen recordings with an empty MIME type — fall back to the extension so drag-dropped .mov/.mp4 files still work.

## `utils/guidedLearningPublicStep.ts`

- **guided-learning-public-step**: Playback fields only; `tour` is teacher-only and never mirrored.

## `utils/helpCenterItems.ts`

- **help-center-personal-move**: Removed only after the copy is saved, and kept while students still work on it.
- **help-center-personal-move**: Personal sets live in Drive, which teachers can't read, so the set moves into a building copy.
- **help-center-filing-order**: Filed before the flag, so a failed filing never leaves a set that no screen lists.
- **help-center-filing-order**: Fails before anything is written when the author can't file items.

## `utils/helpEmbed.test.ts`

- **help-embed-sandbox**: A youtube classification earns allow-same-origin in helpIframeSandbox, so a substring match here would hand that to an attacker-owned host.

## `utils/helpEmbed.ts`

- **help-iframe-sandbox**: 'other' and 'pdf' can be any admin-entered host: never pair allow-same-origin with allow-scripts there.
- **help-embed-host-match**: Exact host or a true subdomain. `includes` would accept youtube.com.evil.com, which helpIframeSandbox below then trusts with allow-same-origin.

## `utils/imageWorker.ts`

- **image-trim-alpha-byte**: Check if alpha channel is non-zero. In little-endian, alpha is the most significant byte (0xAA_BB_GG_RR), so isolate it with >>> 24 — checking the whole word (`!== 0`) is wrong whenever a transparent pixel still carries non-zero RGB (e.g. removeBackgroundFloodFill below zeroes only the alpha byte), which would count it as opaque.

## `utils/imeComposing.ts`

- **ime-safari-keydown**: Safari fires the IME-confirming keydown after compositionend, with keyCode 229.

## `utils/import/contract.ts`

- **import-untrusted-images**: Untrusted https pictures; copied through `fetchImportImage`, never shown as is.
- **import-untrusted-images**: Untrusted https picture from the prompt; copied through `fetchImportImage`, never shown as is.
- **import-block-firestore-shape**: Plain text only, never HTML; a table's rows are maps because Firestore has no nested arrays.

## `utils/import/pageImages.ts`

- **pptx-empty-mime-drive**: An empty type (some drag sources) would reach Drive as octet-stream, which it won't convert.

## `utils/import/sendBlockList.ts`

- **send-block-fail-closed**: True when Send is refused on `url`; a URL that isn't http(s) is never sent, so it counts as blocked.

## `utils/inputSignals.ts`

- **input-signals-dictation**: Speech to text changed an answer box; `chars` were dictated in. Never counted as typed, unkeyed or pasted.

## `utils/lastActiveThrottle.ts`

- **last-active-write-throttle**: Stamps localStorage to record that a `lastActive` write just succeeded. Call this only after the Firestore write resolves — calling before (or unconditionally) silently extends the staleness window by up to an hour on any transient write failure. Silently no-ops when storage is unavailable or the write throws (quota exceeded, private mode). Not returning a value here keeps call sites short and reflects that a failed stamp just means the next reload will re-check via {@link canWriteLastActive} and (harmlessly) try again.
- **last-active-clock-skew**: A future-dated stamp (clock skew) must not block writes.
- **last-active-write-throttle**: Throttles the per-member `lastActive` self-write to once per hour per browser. Without this, every full reload re-arms the in-memory ref and writes again, which (across hundreds of teachers reloading several times daily) funnels thousands of writes/day through one document and inflates rules `get()` cost.

## `utils/legacyConnections.ts`

- **connections-loop-partners**: Pickers that the first Timer triggers and that also start it back; found up front so widget order can't split the loop in two.
- **legacy-connections-migration**: The old toggles already converted, so one whose partner widget arrives later still converts.

## `utils/linkedCollectionImport.ts`

- **linked-collection-trust**: Trust rule: a listed share is only imported when its own doc names this link and mode.

## `utils/linkedCollectionSync.ts`

- **linked-collection-deleted-ids**: Includes deleted ids: someone removed it for everyone, so it isn't listed again.

## `utils/localDate.ts`

- **due-at-legacy-disambiguation**: Split a `dueAt` epoch (ms) into the `YYYY-MM-DD` + `HH:MM` strings a date/time picker pair binds to. `hasTime` disambiguates the two value shapes — it CANNOT be inferred from the epoch, because a real evening pick collides with a legacy date-only value (e.g. 7pm CDT / 6pm CST both land on exactly UTC midnight): - `hasTime` true: the epoch encodes a chosen LOCAL datetime (date+time picker → combineDateAndTime), so we read LOCAL components and they round-trip exactly. - `hasTime` false/absent: a date-only value (legacy bare `<input type="date">` or other create paths) stored as UTC midnight — surface the intended UTC calendar date + the default end-of-day time, never the local-shifted prior evening. Returns an empty `date` (and the default `time`) when there is no due date.
- **local-date-not-utc**: Returns today's date in the teacher's local timezone as an ISO-style `YYYY-MM-DD` string. Uses local getters (not UTC) because school days cross UTC midnight mid-session in most US timezones — a teacher marking a student absent at 2pm CT on March 5 should see the mark clear at local midnight, not at 7pm CT when UTC rolls over.

## `utils/ltiCourseLinks.ts`

- **lti-course-link-trust**: ltiCourseLinks — client seam for the Schoology side of Item D ("unify class ↔ LMS course"): the callable wrappers for the linking CFs. Schoology has no "list my courses" API, so a section can only be linked AFTER SpartBoard has seen it via an LTI launch. Every call therefore carries the `sessionId` (+ `kind`) the teacher saw the section in — the server's trust anchor (it verifies the caller owns that session and that the session actually saw `contextId`). No OAuth token is involved (unlike Google Classroom): the launch + session ownership IS the proof. Per-class link state is read from the roster's mirrored `ltiContextId` (set on link). Linking a class replaces its other section links server-side, and the owner can remove a link with `unlinkLtiSection`.

## `utils/ltiGradePush.ts`

- **lti-push-error-classes**: Map a thrown callable error to a teacher-facing message. `failed-precondition` (the assignment isn't linked to Schoology) and `permission-denied` (not the owning teacher) are NOT connectivity problems — retrying won't help — so the server's actionable message is surfaced verbatim. Everything else (network, `unavailable`, timeouts, unknown) gets the generic retry copy. The Firebase callable SDK prefixes codes with `functions/`, so we match on the suffix.
- **lti-push-skip-bucket**: Split a push result into pushed / skipped / failed. A not-ok entry whose reason is `LTI_PUSH_SKIP_REASON` is a benign skip (student hasn't opened the assignment in Schoology yet); every other not-ok entry is a real failure to retry. Deriving skipped from total−pushed−failed would mislabel every never-launched student as a failure, so we count it explicitly.
- **lti-skip-reason-sync**: The grade-push CF's benign "skip" reason: the student hasn't opened the assignment in Schoology yet, so there is no AGS line item to score against. `ltiPushGradesForAssignmentV1` returns this verbatim; the bucketing below matches on it to separate skips from real failures. MUST stay in sync with the server literal in `functions/src/lti/serviceEndpoints.ts`.

## `utils/ltiRosterMirrors.ts`

- **lti-roster-mirror-no-clear**: One set of mirror writes for several links: linked rosters are set, never cleared.

## `utils/mediaGrading.ts`

- **media-grading-primary-replace**: Fold a question's media slots into the auto-graded result for its text answer. A media primary slot REPLACES the auto result (a recording answer's text slot is legitimately empty, so the auto path would score a silent 0); an addendum slot ADDS to it, clamped so the question can never exceed its own `points`. Returns `base` untouched for any question with no `recording`.
- **media-grading-no-promote**: A partial rubric save is `awaiting-grade` in `base`; a grade existing on the slot must not promote it to `scored`.
- **media-grading-whiteboard-take**: The picture's own audio and log belong to the whiteboard take, never a take of their own.

## `utils/meetingRecording/segmentQueue.ts`

- **meeting-segment-queue-validate**: Drops anything malformed so a foreign or old record never reaches an upload.

## `utils/migrateDrawingConfig.ts`

- **drawing-nextz-linear**: Return the next z-index to use when appending a new object. Matches the "last-drawn-on-top" rule: max(z) + 1, or 0 for an empty list. Performance: O(n) over the full object list. Intentional — classroom-scale widgets cap out around 500-1000 objects and this is microseconds even at the upper bound; keeping the implementation a plain loop avoids any incremental-tracking footgun.
- **drawing-config-invariant**: Wrap legacy single-page content into one page. Always produce at least one page so the widget never has to render against an empty array.
- **drawing-config-sanitize**: Step 1: build the page list. PR 2.5: every page gets a `background` field. Defaults to the widget-level `background` (if set on `raw`) and finally to `'blank'`. We materialise the field at migration time so consumers (renderer, settings UI, export pipeline) can read a guaranteed value without per-call fallback chains. The widget-level default is sanitized against the allowlist so a corrupt import (e.g. hand-edited JSON with `background: 'foo'`) can't leak an invalid value through the migration.
- **drawing-config-invariant**: The migration guarantees these are non-optional after running — every call site that destructures one of them off the result is reading a definite value, not `undefined`. Tightening the type captures the full post-migration invariant so consumers don't have to handle impossible undefined cases.

## `utils/migrateDrawingToSubcollection.ts`

- **drawing-pages-denormalized-cache**: Denormalized cache: keep pages[] (id + background) on the dashboard doc so the page list is readable without an extra round trip, but drop the `objects[]` arrays since the subcollection is now the source of truth. Default a missing `background` to `'blank'` so the cache always carries a usable value (matches `migrateDrawingConfig`'s default at the synchronous-migration site).
- **drawing-subcollection-migration**: Full overwrite (no `{ merge: true }`) is intentional — object docs are written by id, so a retry after partial failure rewrites the same id with the same payload. setDoc is idempotent in that case and re-running cannot duplicate data.
- **drawing-subcollection-migration**: Build the flat write queue. Each entry is a (ref, payload) pair so we can chunk uniformly. Pseudo-atomicity across batches: queue ALL object (child) writes BEFORE any page-meta (parent) writes. If a chunk commit fails partway through, the parent doc(s) for that page never landed, so a subsequent reader that uses the parent's existence as a "children are persisted" signal won't observe a half-migrated page. The setDoc / batch.set calls are idempotent on retry.
- **drawing-subcollection-migration**: Phase 2 PR 2.6 — relocate `DrawingConfig.pages[].objects[]` from the dashboard document into the page-nested subcollection at /users/{uid}/dashboards/{dashboardId}/drawings/{widgetId}/pages/{pageId} /users/{uid}/dashboards/{dashboardId}/drawings/{widgetId}/pages/{pageId}/objects/{objectId} - One-way migration. Sets `subcollectionMigrated: true` on the config so subsequent loads skip the work. Idempotent: a second call with the flag already set is a no-op. - Page-metadata (currently just `{ background }`) is written to the parent `/pages/{pageId}` doc; objects go to the inner `/objects` collection. - The dashboard doc keeps `pages[]` as a _denormalized cache_ — id + background only. `objects[]` is dropped post-migration so subsequent reads do not have to ship the full canvas down with every dashboard snapshot. This is the one-release backward-compat window the spec calls out; older clients can still read page id + background but will see empty `objects[]` until they pick up the subcollection hook. - Writes are chunked into batches of {@link FIRESTORE_BATCH_OP_LIMIT} (currently 450, leaving headroom under Firestore's 500-op hard cap) so widgets with >450 objects don't trip the per-batch limit. Page-metadata writes interleave with object writes in the same batch stream — they count against the same 450-op budget. - Partial failure: if a batch commit throws, the function rethrows WITHOUT setting `subcollectionMigrated`. The next load will retry the migration from scratch. `setDoc` is idempotent (the same object id overwrites cleanly), so re-running cannot duplicate data. Invariant: callers MUST run {@link migrateDrawingConfig} on the input config BEFORE calling this function. That synchronous migration handles legacy → paged conversion and sanitises `background` against the `VALID_BACKGROUNDS` allowlist, so the page-meta + denormalized-cache write sites below can write `p.background` directly. The kicker in `context/DashboardContext.tsx` enforces this; do not call this function directly with raw `widget.config`.

## `utils/migrateProportionalLayout.ts`

- **proportional-layout-repair**: Targeted repair: if the four proportional fields are already valid and migration was triggered solely by a corrupt aspectRatio, preserve the existing canonical proportions and only re-derive the aspectRatio. Recomputing proportions from pixel values here would risk layout drift — when the saved viewport is missing/untrusted we fall back to REFERENCE_VIEWPORT, producing wrong proportions for a widget that was originally authored on a different-sized viewport. The range check mirrors widgetNeedsProportionalMigration exactly. A finite-only check is insufficient — e.g. xProp=300 is finite but is a pixel value, not a proportion; without the range guard the function would early-return without correcting the bad position fields. xProp/yProp use Math.abs (negative positions are legitimate for widgets dragged off-edge), while wProp/hProp require a strictly-positive proportion (0 < v <= 1.5) so a corrupt pixel dimension (e.g. -400) or a non-positive value (0 / -0.5) is treated as invalid rather than passing `Math.abs <= 1.5`. Destructure first so downstream comparisons see `number`, not `number | undefined`, satisfying TypeScript's control-flow analysis.
- **proportional-layout-abs**: Defensive: any proportional field that is non-finite (NaN / Infinity) or out of the valid proportion range means the proportional fields were never populated correctly — re-derive from the pixel x/y/w/h. xProp / yProp use Math.abs because widgets dragged past the viewport edge can legitimately have a negative pixel coordinate (so -150 must still flag as "not a proportion") — a valid position proportion is just |v| <= 1.5. wProp / hProp must be _strictly positive_ (0 < v <= 1.5): a width/height proportion can never be zero or negative. A strict lower bound catches both a corrupt pixel-valued dimension (e.g. 400 or -400) AND a small non-positive value (e.g. 0 or -0.5) that a `Math.abs(v) <= 1.5` check would let pass, permanently stranding the widget with an invalid size.

## `utils/migration.ts`

- **dual-write-order**: Step N+1: re-apply the copy first (self-healing), then drop the old key.
- **font-class-prefix**: Prefixed FONTS id — TimeToolWidget.getFontClass() returns this verbatim as a Tailwind class, so a bare 'sans' would be an invalid no-op class; 'font-sans' applies the intended sans font.

## `utils/miniAppGrading.ts`

- **miniapp-submit-default**: Whether the app's code can send results to SpartBoard; leans to yes so a working app is never locked.
- **functions-local-type-mirrors**: Local mirrors of the root types.ts shapes; functions cannot import root code.

## `utils/miniAppHelper.ts`

- **miniapp-storage-shim**: Gives the app in-memory localStorage and sessionStorage, which the sandboxed frame otherwise refuses.

## `utils/miniAppHtmlFile.ts`

- **miniapp-html-cache**: Each file id is one immutable version, so a saved copy never goes stale; only the newest few are kept.

## `utils/miniAppResults.ts`

- **miniapp-results-rule**: A missing doc reads as refused, since the rule checks its studentUid.

## `utils/miniAppShare.ts`

- **miniapp-share-key**: One batch: a results app never lands without its key.
- **miniapp-share-key**: A failed key read throws so a results app is never shared without its key.

## `utils/miniAppSubmitCheck.ts`

- **miniapp-submit-flag**: Whether a Mini App can collect submissions: saved on the app so the library and assign stepper never parse HTML on render.

## `utils/notebookPages.ts`

- **notebook-page-counter**: 1-based position of `page` among the visible pages. A hidden page (opened deliberately from the jump menu) reports the position of the last visible page before it, so the counter never jumps backwards mid-deck.
- **notebook-hidden-pages**: The hidden set the Viewer should actually honour. If every page is hidden we honour none, so the teacher never faces a blank viewer.

## `utils/notebookParser.test.ts`

- **notebook-svg-mime**: Without this MIME tag the blob inherits JSZip's application/octet-stream default, the upload to Storage is served back as octet-stream, and every imported page shows a broken-image icon.

## `utils/notebookParser.ts`

- **notebook-svg-mime**: JSZip's async('blob') returns application/octet-stream regardless of file content. Re-wrap with the SVG mime type so the page renders when served back from Storage via <img src>; without it the browser refuses to render the response and every page shows a broken-image icon.

## `utils/notebookSvgEdit.ts`

- **notebook-text-lines**: Write edited text back into a text object, one line per leaf run, preserving each run's position/font. Content is never lost, but the line _count_ is bounded by the original run count: each SMART run is an absolutely-positioned tspan, so we can't synthesize new positioned lines. Typing fewer lines clears the surplus runs; typing MORE lines appends the overflow (space-joined) to the last run rather than dropping it. Best for in-place edits (fix a word, change a number) that keep the original line structure. Edited runs shed their fixed-width hints so longer text extends naturally instead of overlapping (SVG `<text>` has no automatic line wrapping).
- **notebook-svg-length-hints**: Drop the `textLength`/`lengthAdjust` hints on a run (and its ancestor tspans up to the text root). SMART pins each run to its original measured width with these; once the text changes, that width no longer fits, so the browser crams the new glyphs into the old width and they overlap. Removing the hints lets the edited run render at its natural width.
- **notebook-svg-sanitize**: Sanitize an untrusted page SVG before inlining it into the DOM. SMART files are user-uploaded, so a malicious one could embed <script>, event handlers, <foreignObject>, page-wide <style> rules or remote resources. Geometry, text, presentation styles and inlined `data:` images survive.

## `utils/notebookUpload.ts`

- **notebook-upload-cleanup**: Uploads a parsed notebook's pages and assets to Storage and writes its Firestore doc. Shared by the SmartNotebook library import and the board drop target. On failure any blob already uploaded is deleted, so a failed import never leaks orphaned storage (quota cost).

## `utils/olfConverter.ts`

- **olf-mojibake-repair**: Some `.olf` writers emit UTF-8 bytes that were already decoded as latin1, so "Ausdrücke" arrives as "AusdrÃ¼cke". Repair only when the string both looks like mojibake and round-trips cleanly; otherwise leave it alone.
- **olf-tolerant-read**: ViewSonic myViewBoard `.olf` -> SpartBoard `.spartnb` converter. An `.olf` is a zip holding a single `content.json` describing pages, their elements (textareas, shapes, pen strokes, images) and backgrounds, plus the image files those elements reference. There is no public spec, so every read is tolerant: anything unrecognised is counted in `skipped` and never throws. Output is the same bundle shape the SMART converter emits (`pages/{i}.svg` + `manifest.json`), so the parser, upload, viewer and editor all work unchanged.

## `utils/orgSubscriptionKey.ts`

- **org-subscription-key-colon**: Extract the `orgId` component back out of a key built by `orgSubscriptionKey`. Uses indexOf/slice rather than `split(':')` so an orgId that ever contained a colon can't be truncated.

## `utils/paperBatchStore.ts`

- **paper-batch-delete-best-effort**: Drop every batch belonging to a deleted quiz (plan Q29 — batches outlive the stack of paper, but not the quiz). Best-effort: a failure here must never block the quiz delete the teacher actually asked for.

## `utils/paperBlankChoices.ts`

- **paper-blank-steady-shuffle**: The same shuffle on every print, so the bank never lists the answers in blank order.

## `utils/paperCropStore.ts`

- **paper-crop-create-only**: Set on a resumed review: the object may already exist, and the create-only rule then denies it.

## `utils/paperPageFetch.ts`

- **paper-print-ready-page**: Same-size JPEG of a kept page for printing, so marks still line up; the original when it can't encode.

## `utils/paperPageMap.ts`

- **paper-rule-line-grey**: Rule line weight; it spans y - weight to y. Printed at the letter grey so the reader's cut drops it.

## `utils/paperQuestionOcr.ts`

- **paper-ocr-ascending**: Walk the text line by line. A numbered line opens a question; further lines extend it until the next number or an option line. Numbers must ascend so a stray "2." inside a sentence cannot restart the count.

## `utils/paperQuestionRegions.ts`

- **paper-region-pad**: Above and below, less: two-column rows sit 8 mm apart and the next row must not creep in.

## `utils/paperReprint.ts`

- **paper-reprint-missing-questions**: Whether any saved stack printed a question the quiz no longer has, so a library fallback would grade or print other questions.

## `utils/paperRewordSync.ts`

- **paper-reword-sync-limits**: The callable's limits; one oversized question must not fail the whole sync.

## `utils/paperRubricPage.ts`

- **rubric-page-single-source**: Rubric pages on paper tests (docs/plans/shipped/QUIZ_PAPER_RUBRIC_PAGES.md D2-D6). The planner, printer and reader all take positions from here, so they cannot drift.

## `utils/paperRubricPagePrint.ts`

- **rubric-reprint-no-marks**: One landscape rubric page; reprints leave off the corner marks and page code so they never scan back in.

## `utils/paperScanRaster.ts`

- **scan-raster-one-page**: Turns a scanned file (PDF or image) into RGBA pages for `paperSheetReader`. Browser-only: pdf.js and canvas. Pages are yielded one at a time and the caller must finish with a page before asking for the next, so a 150-sheet stack never holds more than one rasterized page in memory (plan Q4).

## `utils/paperScanSheetPrint.ts`

- **paper-scan-patch-anti-reimport**: White patches over the marker grid and the four registration squares, so the print can't be imported (K20).

## `utils/paperScoreRow.ts`

- **score-row-single-source**: Score bubbles under a written box (docs/plans/shipped/QUIZ_PAPER_SCORE_BUBBLES.md D2-D5). The planner, printer and reader all take positions from here, so they cannot drift.

## `utils/paperSheetLayout.ts`

- **paper-bubble-grey-floor**: Safety floor, from rendered-scan measurement (PR #3199). Unit tests pin the margin, not this boundary.
- **paper-sheet-corner-window**: Corner areas the reader searches for registration marks; nothing printed may enter them. Mirrors `READER_THRESHOLDS.registrationSearchFraction`, pinned by test.
- **paper-sheet-stimulus-band**: Right-half band a single-column sheet prints stimuli in (docs/plans/shipped/QUIZ_PAPER_SHEET_STIMULI.md D3). `paperSheetLayout.test.ts` proves it clears the left column, the header, the marker grid, the reader's corner search windows and the footer, so moving any of those fails the test.
- **paper-sheet-layout-single-source**: Geometry for printed paper answer sheets, in millimetres from the page's top-left corner. Single source of truth: the printer draws from these numbers and the scan reader recovers bubble positions from them, so the two halves can never drift. See docs/plans/shipped/QUIZ_PAPER_ANSWER_SHEETS.md §4-§5.

## `utils/paperSheetMarker.ts`

- **paper-marker-decode-fail-loud**: Decode grid cells back to a payload, or null if the sheet is unreadable. Tries the page as fed and rotated 180°, because a scanner stack routinely contains upside-down sheets. The magic prefix plus the CRC mean at most one orientation can verify, so an unreadable marker fails loudly into the review queue rather than decoding as the wrong student (plan Q18).
- **paper-batch-tag**: Stable 20-bit digest of a batch UUID (FNV-1a, folded). The reader only has to confirm a sheet belongs to the batch being imported, never to identify a batch globally, so a short tag keeps the grid small.
- **paper-page-map-flag**: Set on pages laid out by a v2 page map; the reader must not fall back to arithmetic.
- **paper-marker-opaque-payload**: Bit-grid marker printed on every paper answer sheet (plan Q6/Q7/Q12). A custom grid rather than a QR code: the same pixel sampling that reads bubbles reads these cells, so no encoder, decoder or third-party call is needed. The payload is deliberately opaque — a batch tag, a seat and a page, never a student, roster or quiz id.

## `utils/paperSheetPdfPage.ts`

- **paper-pdf-render-once**: One page of a PDF, turned into a PNG the answer sheet can print (docs/plans/shipped/QUIZ_PAPER_SHEET_STIMULI.md D7). Rendering happens here, once, when the teacher picks the page, so printing never loads pdf.js: by the time a sheet goes out, the stimulus is an ordinary image in their Drive.

## `utils/paperSheetPlan.ts`

- **paper-stub-quiz-choices**: Build the quiz behind a paper-only test (plan Q30). Every question is a valid MC question from birth — placeholder text and a placeholder key — so nothing downstream has to special-case a stub. The choices are the bubble letters themselves, which is what lets the bubbled ANSWER KEY sheet overwrite `correctAnswer` with the letter a teacher filled in, with no translation step.
- **paper-bank-slots-excluded**: Split a quiz into the rows a sheet can carry and the questions it cannot. Bank slots are excluded alongside the non-MC types: a slot draws a different question per student, so one shared answer key could not grade the stack.
- **paper-group-order-seed**: The lettered order a grouped question prints in: seeded by its options, so every print letters it alike. An ordering question never prints already in order.
- **paper-choice-order-seed**: The lettered order a question's options print in on the test paper. Seeded by the option set alone, so every print of a question (any batch, any teammate's copy) letters it the same way and any test paper matches any sheet; the correct answer is still not always A. True/False keeps True first, as students expect.

## `utils/paperSheetPrint.ts`

- **paper-reprint-no-marker**: Every page of one student's sheet, each self-identifying (plan Q12). A `fill` redraws a graded response and leaves off the marker grid and registration squares, so a reprint can never be scanned back in (D23).
- **paper-key-sheet-band**: The key never carries handwriting, so its boxes print as a band nobody writes in (D16).
- **paper-number-cell-fixed**: The label shrinks and clips inside the fixed number cell so bubbles never move.
- **paper-print-no-wait**: A template is drawn, not fetched, so it never waits on anything (D9).

## `utils/paperSheetReader.ts`

- **paper-image-box-blank-check**: A custom image box is never blank-checked: the printed image would read as ink anyway.
- **paper-written-ink-speck**: Handwriting found in a box, in mm² (D22). Printed rule, grid and axis lines and the box edge are masked; a sample counts only with an inked neighbour, so scanner specks never add up to an answer.
- **paper-columns-from-batch**: Answer columns the batch was printed with; absent = 2. It comes from the batch rather than the quiz, because a teacher can add or remove sheet stimuli after a stack is already on desks (D2).

## `utils/paperSheetStimulusImages.ts`

- **paper-stimulus-prefetch**: Turns a quiz's paper sheet stimuli into `<img>` sources the print document can draw (docs/plans/shipped/QUIZ_PAPER_SHEET_STIMULI.md D16). Nothing waits for the network inside the print window: every image is resolved here first, and a stimulus that cannot be fetched is named back to the caller so the teacher is told rather than handed a sheet with a hole in it. Pure apart from its injected dependencies, so the failure paths are testable without a browser or a Drive token.

## `utils/paperSheetStimulusLayout.ts`

- **paper-stimuli-off-end**: Stimuli pinned to a page the test no longer has (D11). The print modal flags these and they are not printed, rather than silently moving to a page the teacher did not choose.

## `utils/paperSheetStimulusSharing.ts`

- **paper-stimulus-sharing**: Whether a quiz's sheet images can be opened by a PLC teammate, and the ask that changes that (docs/plans/shipped/QUIZ_PAPER_SHEET_STIMULI.md D6). Sheet images are uploaded unshared, because `drive.file` lets the owner read their own file with their own token and nobody else read it at all. A teammate printing the owner's stack therefore gets an empty box until the owner says the image may be opened by anyone with the link. Pure apart from its injected Drive calls, so the decision is testable without a token.

## `utils/paperSheetVersions.ts`

- **paper-version-key-answers**: Always set, so a version's key never falls back to the first version's answers.

## `utils/paperWritten.ts`

- **paper-transcript-pending-no-zero**: A pending transcript, or a crop imported without one, is awaiting grade, never a 0.

## `utils/periodAccess.ts`

- **period-access-mirror**: Mirrors the `periodOpen || studentLetIn` rule, without the rules' clock-skew grace.

## `utils/permissionPrompt.ts`

- **focus-away-attribution**: A request made while focus is already away can't be the reason it left.
- **permission-prompt-grace-cap**: Grace already spent on this page, so repeated requests can't add up to more than the cap.

## `utils/pickerPanel.ts`

- **date-picker-chromium-icon**: Chromium opens its own calendar only from the field's icon; Firefox and Safari keep theirs.

## `utils/pieceStyle.ts`

- **piece-style-injection**: Never load a resource or add a second declaration from a stored value.

## `utils/pinLoginScope.ts`

- **pin-login-scope**: Apps other than quiz and video never PIN-bridge, so a leftover pinLoginV1 token there goes back to anonymous.
- **pin-login-claims**: Best effort: if the claims can't be read, rules still decide what the token reaches.

## `utils/plc.ts`

- **plc-teammate-self-drop**: Return every active PLC member email except the caller's own. Prefers the canonical `members` map; falls back to the legacy arrays for un-migrated PLCs. Used by the assignment-create flow (the caller already owns the sheet so they don't need a separate writer permission grant). The caller's email is dropped both by uid and by value (in case it appears under an aliased uid).
- **plc-timestamp-normalize**: Convert a value that may be a Firestore `Timestamp`, a legacy numeric millis value, or `undefined`/`null` into milliseconds since epoch. All PLC writes use `serverTimestamp()`, so on read a field can come back as a `Timestamp` (`.toMillis()`), but during the back-compat rollout legacy docs still carry plain `number`s. Every PLC parser routes timestamp fields through this helper so both shapes are tolerated. Returns `0` for anything unrecognized (e.g. a pending server timestamp that hasn't resolved yet).
- **plc-members-single-source**: PLC helpers shared across the Quiz widget, the invite hook, the results recovery path, and the PLC workspace provider. Centralized to avoid the membership/email logic drifting out of sync — every call site needs to enumerate the PLC's members the same way (read the canonical `members` map, fall back to the legacy arrays for un-migrated PLCs, skip self where relevant, lowercase + de-dup) before acting on the list.

## `utils/plcActionItemView.ts`

- **plc-action-item-sort**: Sort a (possibly filtered) list. `'manual'` returns the array untouched — that stored order is what drag-and-drop writes. Every other sort is a view over it and falls back to stored order for ties, so equal rows never shuffle.

## `utils/plcActionItems.ts`

- **plc-todo-import-idempotent**: Note payload for a to-do import; item ids reuse todo ids so reruns merge.

## `utils/plcActivity.ts`

- **plc-activity-non-blocking**: Append one event to `plcs/{plcId}/activity`. Fire-and-forget: resolves once the write settles (or is swallowed) and NEVER rejects — a transient failure is logged, not surfaced. Optional target fields are omitted entirely when absent so the schema-locked rule (`keys().hasOnly`) accepts the minimal doc.
- **plc-unread-mentions**: Pure unread-count derivation (Decision 2.2, §3.4): the number of activity events whose `createdAt` is strictly after the member's `lastSeenAt` cursor. Extracted so `usePlcUnread` and its unit test share one definition. Per-mention `comment_added` events addressed to OTHER members are excluded (Decision 2.3, "no per-event spam"): a comment with N mentions writes N private mention events, and counting them would inflate EVERY member's badge. The general comment event still counts once for everyone; a mention addressed to `selfUid` still counts for that member. Pass the current uid as `selfUid` (omit / `null` when signed out → all mention events are treated as foreign and excluded). `lastSeenAt == null` (no cursor yet — the member has never opened the PLC) counts every (non-foreign-mention) event as unread. Events with `createdAt === 0` (an unresolved pending serverTimestamp) are treated as NOT-yet-after any cursor, so a freshly written local event doesn't briefly inflate the badge before the server timestamp resolves.
- **plc-activity-parse**: Parse one activity doc into a `PlcActivityEvent`, or `null` if it is malformed (missing required fields or an out-of-union `type`). The doc `id` is authoritative (the rules pin `data.id == eventId`). `createdAt` is `serverTimestamp()`-backed; `tsToMillis` tolerates the resolved Timestamp, legacy plain millis, and an unresolved pending sentinel (→ `0`). Optional target fields are carried through only when they are strings.
- **plc-activity-types-lockstep**: The closed set of activity types, used to drop a malformed/legacy doc whose `type` is outside the union (mirrors the rules' `type in [...]` pin). Kept in lockstep with `PlcActivityType` in `types.ts`.
- **plc-mention-privacy**: Is `event` a per-mention notification addressed to someone OTHER than `uid`? Per-mention `comment_added` events are private notifications for the mentioned member only — they must be hidden from every other viewer's feed and excluded from every other viewer's unread badge (Decision 2.3, "no per-event spam"). A general comment event (or a mention addressed to `uid` themselves) returns `false` (it is surfaced normally). `uid === null` (signed-out) treats every mention event as "not mine" → hidden.
- **plc-activity-non-blocking**: Fire-and-forget writer for the PLC activity log (Decision 2.2, §3.4). `writePlcActivityEvent(plcId, event)` appends a materialized event to `plcs/{plcId}/activity` and is intentionally NON-BLOCKING: it mirrors the `writePlcAssignmentIndexEntry` / `notifyPlcWriteFailure` posture — the canonical write (creating a note, holding a meeting, soft-deleting an item) must never block on, or fail because of, the activity-log append. The helper therefore: - never throws into the caller (every failure is caught + `logError`'d), and - returns `Promise<void>` so a caller MAY `void writePlcActivityEvent(...)` without an unhandled rejection escaping. plcTeamItemsV1 allocates the doc id and stamps `createdAt`; the listener parser resolves it to millis via `tsToMillis`. `actorUid` MUST be the caller's own uid — the server rejects a forged actor — so callers pass the signed-in uid.

## `utils/plcDataOverview.ts`

- **plc-data-team-level-only**: Counts only: how many teachers ran it, never which.
- **plc-data-null-not-zero**: `pending` until scores are published; `correctPercent` is then null, never 0.
- **plc-data-team-level-only**: Pure view-models for the PLC Data overview (TEAMS_REDESIGN T16–T19); team-level only, never per class or teacher.

## `utils/plcDirectorySubscriptionKey.ts`

- **plc-directory-scope-key**: Scope-change logic for `usePlcBuildingDirectory`, which — unlike the single-`orgId` family in `orgSubscriptionKey.ts` — scopes its Firestore query on TWO independent inputs: `orgId` AND `buildingId` (the latter live-derived from `useAuth().selectedBuildings` / `buildingIds`, both of which can change mid-session — a user picking a different building in the Sidebar, or a live `onSnapshot` on the member doc when an org admin edits the user's building assignment while they have the PLC hub open). A clear gated only on `!shouldSubscribe` misses staying subscribed while either scope value changes on its own, leaving the previous org/building's directory entries rendered under the new scope until the next snapshot lands. Same bug class `orgSubscriptionKey.ts` fixed for the single-orgId hooks (useOrgBuildings #2276, generalized to 6 more siblings in #2374) — `usePlcBuildingDirectory` predates that fix and was never ported.

## `utils/plcLinkage.ts`

- **plc-linkage-no-sheet**: Shared builder for the `PlcLinkage` sub-object attached to an assignment when the teacher opts into "Share results with <PLC>". Used by the QuizWidget assign flow, the Classroom add-on, the LTI picker and the PLC page so every call site builds the same shape. Pooled results never depend on a Google Sheet (docs/plans/shipped/PLC_ASSESSMENT_DATA.md D2), so no sheet is created here; the Results screen offers the export on demand.

## `utils/plcNoteCaret.ts`

- **plc-note-caret-relative-position**: Caret preservation across remote edits. Re-rendering a textarea from a `Y.Text` resets the caret to the end, which is what made the old editor feel like it was fighting you whenever a teammate typed. A relative position is anchored to the character itself rather than to an offset, so it survives insertions and deletions made anywhere else in the document — including ones that shift everything after them. Capture BEFORE applying a remote update, restore after.

## `utils/plcNoteCrdt.ts`

- **plc-note-crdt-seed**: Seed an empty doc from a note's existing Firestore fields. Seeding is NOT idempotent across clients — two clients seeding the same note concurrently would each insert the text and converge on a doubled body. The transport must elect a single seeder (a create-if-absent write of the initial snapshot) before calling this.
- **plc-note-action-items-crdt**: Reconcile the action-item array against `next`, keyed by item id. Patching the matched maps in place rather than replacing the array keeps two teachers ticking off different items from clobbering each other. Appends land at the end, then a final pass reorders the array to match `next` so a drag reorder survives the round trip.
- **crdt-reorder-clone**: Move maps until the array order matches `targetIds`. Yjs has no move operation, so an out-of-place item is deleted and re-inserted as a clone. That loses a concurrent remote field edit to the moved item, which is the price of the alternative being worse: without this a teammate's drag would leave the order untouched and silently snap back.
- **plc-note-update-payload-cap**: A paste bigger than one chunk is split across transactions so each emits an update that clears the payload ceiling on its own. Merging the whole paste into one update would get it rejected by the rule, and the publisher has already dropped it from its buffer by then.
- **plc-note-crdt-splice**: Replace a `Y.Text`'s contents with `next` as a minimal splice. Diffing to one delete + one insert (rather than clearing and re-inserting) is what makes concurrent typing merge: an edit at the end of the body leaves a teammate's edit at the top untouched. Indices are UTF-16 code units, matching both `Y.Text` and JS strings, so the boundaries are pulled back off a split surrogate pair to avoid tearing an emoji in half.
- **crdt-insert-byte-budget**: Largest run of text inserted in one transaction, measured in UTF-8 bytes. Yjs encodes text as UTF-8 before the payload is base64-encoded, so a budget in UTF-16 code units silently under-counts every non-Latin script: 64,000 CJK characters are one UTF-16 unit each but three UTF-8 bytes each, and encode to ~256,000 base64 chars — over the ceiling. Budgeting bytes keeps a Cyrillic or CJK paste as publishable as an ASCII one.
- **plc-note-update-payload-cap**: Payload ceiling for one `yUpdates` doc, mirroring the rule's `request.resource.data.u.size() <= 200000`. The client must stay under it: a rejected update is gone from the publish buffer by the time the write fails, so the local doc would keep the text while every teammate silently lost it.
- **plc-note-crdt-doc-shape**: CRDT document shape for a PLC note. A note's editable content lives in one `Y.Doc` — `title` and `body` as `Y.Text`, `actionItems` as a `Y.Array` of `Y.Map`. Concurrent edits merge structurally, so the optimistic-version precondition that used to surface a conflict toast has nothing left to guard: two teachers typing in the same note converge instead of racing. The Firestore `PlcNote.body`/`title`/`actionItems` fields stay populated as a read-only mirror of this doc, so search snippets, action-item rollups, markdown preview, trash/restore and the OLF converter keep reading what they always read. This module is pure — no Firestore, no React. The transport lives in `hooks/usePlcNoteCrdt`.

## `utils/plcPath.ts`

- **spa-navigate-event**: Custom event the SPA dispatches after a `history.pushState`/`replaceState` so the manual pathname router in `App.tsx` re-renders (a programmatic `pushState` does NOT fire `popstate`). Browser back/forward still fire the native `popstate`; the router listens for both.
- **plc-deep-link-aliases**: Validate against the router-accepted token set (canonical ids + legacy aliases), then collapse aliases to their canonical section. `quizzes` and `videoActivities` therefore both resolve to `assessments` so old deep links never 404.

## `utils/plcSyncPull.ts`

- **plc-sync-pull-conflict-rule**: plcSyncPull — the §5.2 "auto-pull when safe, prompt on conflict" decision. The PLC synced-content model (quizzes + video activities) keeps a local Drive replica (`QuizMetadata` / `VideoActivityMetadata`) carrying a `sync.lastSyncedVersion` — the canonical `version` this replica was last reconciled with — alongside a live canonical group whose `version` is bumped on every peer publish. Decision 5.2 (PRD §5.2) replaces the old purely-manual `pullSyncedQuizContent` trigger with an automatic pull whenever it is _safe_ to overwrite the local replica, falling back to a conflict prompt when the teacher has local edits that the auto-pull would silently clobber: - Canonical NOT ahead (`canonicalVersion <= lastSyncedVersion`) → `up-to-date` (nothing to pull). - Canonical ahead AND the local replica has NO unsaved edits → `auto-pull` (safe to overwrite; do it without asking). - Canonical ahead AND the local replica HAS unsaved edits → `conflict` (do NOT overwrite — surface "keep yours / pull theirs"). This rule is identical for quizzes and video activities, so it lives here as one pure, unit-tested function consumed by both card paths. It performs no I/O and holds no React state — callers feed it the already-known local + canonical version state and act on the verdict.

## `utils/plcWriteNotifications.ts`

- **plc-fire-and-forget-writes**: Cross-layer signal for fire-and-forget PLC sync writes that fail. The PLC helpers (`writePlcAssignmentTemplate`, `writePlcAssignmentIndexEntry`, `mirrorPlcAssignmentStatus`) are called from data-layer hooks that intentionally don't `await` — the canonical assignment commit must not block on PLC sync. The helpers log+swallow so an unhandled rejection doesn't escape, but until now nothing told the user their share didn't land. The data layer dispatches a `spartboard:plc-write-failed` CustomEvent; a UI-layer listener (mounted high in the teacher app — see `DashboardView`) surfaces a toast. This keeps the helpers free of UI dependencies and gives us a single seam for future routing (e.g. open a retry dialog from the toast action).

## `utils/pointerWindowSync.ts`

- **pointer-window-override-clear**: An override left with nothing the server keeps is cleared outright, so its old close can't win.
- **pointer-window-sync-failure**: A failed pointer sync must not stop Open from letting the class in.

## `utils/pollQuestions.ts`

- **poll-legacy-mirror-inert**: Write `questions` as canonical and drop the legacy keys from the patch. `updateWidget` merges config shallowly, so a stored legacy mirror can survive this — it stays inert because `getPollQuestions` always prefers `questions`. Clamps the presentation cursor when the list shrinks.

## `utils/printHtmlDocument.ts`

- **print-window-open-before-fetch**: A failed decode still prints: the modal has already blocked a stimulus it could not fetch, so the alternative here is a dialog that never opens.
- **print-afterprint-timeout**: Set before print(): Chrome fires onafterprint whether the teacher printed or cancelled. The timeout covers browsers that do not fire it at all.
- **print-thead-tfoot-margins**: Chrome repeats a table's thead and tfoot on every printed page, which gives each page its top and bottom margin once `@page` has none.

## `utils/projectRunWrites.ts`

- **project-run-sync-delete-field**: D12/D13 — the run holds a snapshot of the project, so editing a launched project has to push title, steps and rubric onto it. updateDoc cannot clear a key by omitting it, so anything the teacher removed is deleteField()ed.
- **project-work-links-legacy-seed**: D40 — adds to `private/work`; `legacySeed` carries the old group-doc links across on the first write.
- **project-event-log-best-effort**: D24 — a failed log entry must never roll back the change it describes.

## `utils/pronunciation/ctcDecode.ts`

- **pronunciation-ctc-own-decode**: Greedy CTC decode for the pinned wav2vec2 phoneme model (S1: own argmax + collapse, never pipeline()).

## `utils/pronunciation/hearIpa.ts`

- **safari-audio-unlock**: A short silent WAV, played inside the click so Safari lets the later play() through.

## `utils/pronunciation/modelCache.ts`

- **model-cache-streaming**: Streams straight into Cache Storage so the 240 MB is never held twice.
- **model-cache-verified-marker**: Written only after the bytes pass the size and md5 check, so a half-verified entry is never trusted.

## `utils/pronunciation/score.ts`

- **pronunciation-alignment-backtrace**: Backtrace checks each step against dp because free insertions break plain Levenshtein's greedy match; A8 order: match, substitution, omission, insertion.
- **pronunciation-empty-reference**: A13: must surface; an empty reference would otherwise pass a whole class.
- **pronunciation-internal-score**: A6: internal only and may exceed 1; never shown to a teacher.

## `utils/pronunciation/stress.ts`

- **pronunciation-stress-null**: Full pass; every unreadable outcome is null so the caller omits `stress` (S5), never an empty detected value.

## `utils/pronunciation/tokenizeIpa.ts`

- **pronunciation-ipa-alphabet**: espeak IPA → the model's 392-token alphabet (#2383): validates, never passes unknown text through.

## `utils/pronunciation/verdict.ts`

- **pronunciation-unclear-cutoff-guard**: A bad cut-off would read every take as unclear, which costs no attempt and never ends.
- **pronunciation-accuracy-not-verdict**: 0-100 segment score with tolerated pairs counted correct; progress only, never the verdict.

## `utils/pronunciation/wordFixes.ts`

- **pronunciation-word-fixes-accents**: Stress carries over as voice readings do, so a fix never switches stress judging off.
- **pronunciation-word-fixes-accents**: Only accents the card already reads, so a fix never replaces its own reading or letter marks.

## `utils/proportionalLayout.ts`

- **proportional-reference-viewport**: Reference viewport used to convert pixel-based widget defaults into proportional storage. Picking a fixed reference (rather than the user's current viewport) means a widget added on a 1366×768 laptop and one added on a 1920×1080 projector get identical proportional bounds.

## `utils/publishGradePush.ts`

- **classroom-draft-grade-push**: The attachments are pre-filtered to partner-first + flag-on, with a valid grade scale (defensive re-check below). A student-initiated attachment is never here — its courseWork isn't SpartBoard's to set assignedGrade on, so the manual draft "Push grades" button remains its path.
- **publish-grade-push-nonfatal**: Chain the LMS grade push(es) after a successful publish. Never throws — every failure is surfaced as a toast so the (already-committed) publish stands.
- **classroom-final-push-gate**: Classroom-specific permission-denied copy. The final push is gated on the Google Classroom course link (who assigned it), NOT the ClassLink roster link, so the generic `PUSH_PERMISSION_DENIED_MESSAGE` ("link to ClassLink") would be the wrong remediation here.

## `utils/questionBanks.ts`

- **quiz-served-draw-persistence**: Draw one attempt's question ids (decision 8, 27): fixed ids in session order with each slot's `count` pool ids spliced at `position`, shuffled among themselves. Never call twice for the same attempt — persist the result on the response and reuse it.

## `utils/quizAnswerImages.ts`

- **quiz-answer-key-leak**: Sorted by label so the list never gives away the key order.
- **quiz-answer-label-charset**: No 0/O, 1/I/L, 5/S or 8/B, so a label read off a printout can't be misread.

## `utils/quizAssignBankDraw.ts`

- **quiz-frozen-assign-key**: Frozen at assign only: a reworded question is a different question, so its new key can't grade old answers.
- **quiz-frozen-presented-choices**: What the student saw as choices; a key edit that changes these can't regrade old answers.
- **quiz-assign-frozen-copy**: A copy of a fixed quiz as assigned, so a later edit can't re-score it.

## `utils/quizAuthoringAdvisory.ts`

- **quiz-advisory-district-gate**: The district video gate has no client-readable signal, so that advisory class is deliberately absent rather than faked.
- **quiz-advisory-non-blocking**: The quiz editor's live advisory: warn-but-permit lines derived from the questions as they are authored. Never blocks a save, never joins the save-error path, and returns an empty list for every quiz that predates media responses.

## `utils/quizBehavior.ts`

- **quiz-behavior-frozen-default**: Frozen because `getQuizBehavior` hands this same reference back when a quiz has no behavior; freezing turns any accidental in-place mutation into a loud error instead of silently corrupting every other quiz's default.

## `utils/quizBlankTypes.ts`

- **quiz-public-question-no-key**: Student-facing blank fields for the public question; the key itself never travels.

## `utils/quizCalculated.ts`

- **quiz-calc-float-tolerance**: A hair of slack so an answer typed at the shown rounding is never refused by float noise.
- **quiz-calc-deterministic-draw**: A student's numbers for one question, from the session id, the student's key and the question id. Uses only the ranges, so students and the server get the same numbers. Never draws 0 unless the range is only 0.

## `utils/quizCode.ts`

- **quiz-join-code-normalize**: Quiz join-code canonicalization. Teacher session creation, student join, in-session review, and the Google Classroom add-on routes (teacher + student) all run a raw code through THIS one function before querying `quiz_sessions` by `code`. Funneling every path through the same normalization guarantees a given code resolves to the SAME session everywhere — a lowercase, spaced, or hyphenated entry still matches the stored uppercase-alphanumeric code. Drift between any two of these call sites would let a teacher and a student (or the dashboard monitor and the in-iframe grader) silently resolve different sessions for the same code.

## `utils/quizCompleteness.test.ts`

- **quiz-completeness-legacy-docs**: Legacy shape: every production document written before this field existed has no `unresponded` key anywhere, so presence must still mean answered and absence must still mean unanswered.

## `utils/quizCompleteness.ts`

- **quiz-open-question-submit**: True when the student could still act on the question: nothing committed and nothing closed it. A slot the prep timer closed, or one a dead microphone marked `capture-unavailable`, is resolved rather than open — the student cannot fill it, so it must never be counted against them at submit.
- **quiz-completeness-recording-slot**: A recording take whose artifacts all failed to upload never reaches the teacher, so it fills no slot — the same rule `countCommittedTakes` applies, including its treatment of an empty `artifacts` array as nothing committed. Legacy answers carry no `artifacts` key at all and are unaffected.

## `utils/quizDocumentImport/aiReader.ts`

- **quiz-import-key-precedence**: The key printed at the back of the document, read the plain way. The model often leaves a test-bank answer section unmatched, and a letter-to-choice lookup is exactly what code does better, so the key found here wins. An ExamView document gets the plain reader's type, matching and points steps (E17).
- **quiz-import-figure-failure**: Crops the figures the reader pointed at and links them to their questions (D13). A question whose picture could not be cropped keeps its text; the teacher is told which, because a diagram question without its diagram is unanswerable and they need to know to add it.
- **quiz-import-docx-image-graft**: Puts a Word file's pictures back on the AI's questions. The model reads the document as text and never sees the picture ids, so the browser reader supplies the anchoring and the two are matched by question number — without this, turning AI access on would lose the pictures that import today.
- **quiz-import-reader-parity**: The AI reader's client half (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D1, D3). The Cloud Function does the reading; this maps what comes back onto the same `ExtractedQuiz` the browser reader produces, so the review table and the create step never learn which reader ran.

## `utils/quizDocumentImport/attachImages.ts`

- **quiz-import-image-upload-atomic**: Upload the pictures the surviving questions use and point those questions at them. A picture two questions share is uploaded once and linked twice (D14). Questions the teacher unticked in the review table are already gone from `quiz`, so their pictures are never uploaded. Throws if any upload fails, having first removed the ones that succeeded — a half-attached quiz is worse than none, and the teacher can retry.
- **document-import-upload-at-save**: Turns the pictures a Word test carried into quiz stimuli (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D13, D14). Between the read and the save, a question's `stimulusIds` hold the reader's own image ids. This swaps them for the ids of real uploaded stimuli, and it runs at save rather than at read so a teacher who backs out of the wizard leaves nothing behind in their Drive.

## `utils/quizDocumentImport/cartridgeReader.ts`

- **quiz-import-html-parse**: A parsed document never runs scripts or loads pictures, so the HTML is only read.
- **quiz-import-svg-script**: Types a linked picture may arrive as; SVG is left out because it can carry script.
- **cartridge-path-decode**: A stray `%` in an export's path must not throw the whole import away.

## `utils/quizDocumentImport/docxReader.ts`

- **docx-read-xml-not-text**: Reads a .docx (and so a Google Doc, which Drive exports as one — D4) into lines and pictures, per docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D2 and D13. A Word file is a zip: `word/document.xml` holds the text, `word/media/*` the pictures, and `word/_rels/document.xml.rels` ties an image reference in the text back to its file. Reading the XML rather than a flattened text export is what keeps bold, underline and highlight — which is how a teacher marks the right answer in a Word test — and what anchors a picture to the paragraph it sits in.

## `utils/quizDocumentImport/driveStimulusUploader.ts`

- **drive-stimulus-share-cleanup**: The Drive half of importing a test document's pictures (D13). Separate from `attachDocumentImages` so the two-step store — upload, then share — can be tested without a Drive. Getting a file into Drive and failing to share it leaves a picture no student could open, so that case cleans up after itself rather than counting as an upload.

## `utils/quizDocumentImport/examViewTestReader.ts`

- **safari-filereader**: `FileReader` rather than `Blob.arrayBuffer`, which older Safari does not have.

## `utils/quizDocumentImport/fileKind.ts`

- **heic-decode**: An iPhone photo, which browsers other than Safari can't draw until decoded.

## `utils/quizDocumentImport/index.ts`

- **quiz-import-no-throw-partial**: Read one document. Warnings describe what the teacher will need to fix in the review table; nothing here throws on a partial read, because half a quiz they can finish beats an error they can't act on.
- **quiz-import-reader-parity**: The browser reader: a PDF, Word file, rich text file, LMS export or exported Google Doc in, an `ExtractedQuiz` out (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D1, D2, D11, D18). The AI reader (PR 2) returns the same shape, so the review table and the create step never learn which one ran.

## `utils/quizDocumentImport/keyFile.ts`

- **quiz-key-applied-before-finish**: The optional answer key file picked beside the test (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D8). Letters only mean something while the options still carry the letters the document printed, so the key is applied to the `ExtractedQuiz` and not to the finished quiz, where A–F has already become answer-plus-distractors. Nothing here throws. A key that does not line up with the test — an answer for a question that isn't there, a letter with no such choice — is a row note for the review table, because the teacher can see both documents and the reader cannot.

## `utils/quizDocumentImport/keyStandards.ts`

- **quiz-standards-exact-match**: Exact normalized code matches only; a code sets share needs `profile` to settle it, and anything else is listed, never guessed.

## `utils/quizDocumentImport/mergeKey.ts`

- **quiz-key-merge-no-silent-drop**: One key-merge step for both readers and both key sources (docs/plans/shipped/QUIZ_IMPORT_RELIABILITY.md R10–R13). A key matches by section, item and part when both the test and the key print sections; otherwise by item number when the test's numbers are unique, and by position when they restart. Nothing the key says is dropped quietly: an entry with no question, an answer that doesn't fit, a rubric the importer can't carry, each becomes a row note or a quiz note.

## `utils/quizDocumentImport/parseQuestions.ts`

- **quiz-import-extract-not-invent**: Turns a document's lines into questions (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D2, D12; QUIZ_IMPORT_RELIABILITY.md R5–R9, R23, R25). Extract, never invent: a stem is what the document printed, options are kept as written with no minimum count, and a question the reader cannot type becomes free-response carrying a warning rather than a guess.

## `utils/quizDocumentImport/pdfFigures.ts`

- **quiz-import-partial-failure**: One figure that won't crop must not cost the teacher the whole read.

## `utils/quizDocumentImport/plainVersions.ts`

- **plain-section-unique-labels**: Two sections can't share a label, or groups and rubrics couldn't tell them apart.

## `utils/quizDocumentImport/rasterPicture.ts`

- **own-key-lookup**: Looks up only the table's own keys, so `constructor` and friends never match.
- **import-picture-type-sniff**: Picture types an import may keep; SVG, HTML and XML can run script, so a picture's bytes decide its type, never its name.

## `utils/quizDocumentImport/remoteImageFetcher.ts`

- **import-remote-image-cors**: Copies an LMS export's linked picture through `fetchImportImage`, since browsers can't read most image hosts.

## `utils/quizDocumentImport/rtfPictures.ts`

- **quiz-import-partial-failure**: A damaged picture costs its own question a warning, never the whole read.

## `utils/quizDocumentImport/rtfReader.ts`

- **safari-filereader**: `FileReader` rather than `Blob.text`, which older Safari does not have.
- **rtf-keep-marks**: Reads an .rtf into lines, per docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D2. RTF is plain text with the formatting written inline, so unlike a PDF there is nothing to guess about where a paragraph ends — and unlike a Word file there is no zip to open. What matters is keeping bold, underline and highlight, because that is how a teacher marks the right answer, and throwing away the groups that hold fonts, colours and pictures rather than letting their contents fall into the text.

## `utils/quizDocumentImport/rubricImport.ts`

- **rubric-import-teacher-comments**: A SpartBoard rubric from printed rows; Teacher Comments never reach here (V3).

## `utils/quizDocumentImport/savedQuizKey.ts`

- **saved-quiz-key-no-overwrite**: Filling answers from a key into a quiz that is already saved (docs/plans/shipped/QUIZ_IMPORT_RELIABILITY.md R17, R26). Only questions still marked `needsKey` are filled. On those, every option sits in `incorrectAnswers` in printed order (see `toQuizData`), so letter n is `incorrectAnswers[n]`. A question that already has an answer is never overwritten; it is listed as skipped, as is a letter the question has no choice for, so the review can say exactly what didn't go in.

## `utils/quizDriveService.ts`

- **va-template-timestamp-format**: Force column A (Timestamp) to plain-text format. Sheets' default auto-format treats "01:30" as a duration value and strips the leading zero on display (and can further mutate the value on CSV export), confusing teachers building the template. Plain-text preserves exactly what the user typed.
- **drive-share-silent-reject**: Low-level helper: grant a single `writer` permission on a Drive file by email, used by `createPlcSheetAndShare`. `sendNotificationEmail=false` because the sheet URL is surfaced inside SpartBoard — a separate Drive-generated email would be noise. Drive rejects the argument silently when the caller lacks the scope, so we still rely on the response check below to detect failure.
- **quiz-drive-header-validation**: Read row 1 (header row) to (a) detect whether the sheet is empty and (b) if not, validate that its existing schema matches what we're about to append. Without this guard, dropping or reordering a column in the export would silently shift every subsequent column on PLC sheets created with an older schema — wrong student names, wrong PINs, wrong answers — with no API error.
- **drive-upload-content-type**: Step 1: clear the entire range. `values:clear` is range-scoped, so we use the bare tab name to wipe every row including headers — we re-write them in step 2. Body-less POST: use `authHeaders` (no Content-Type) rather than `jsonHeaders`, because some proxies and strict API implementations reject a Content-Type: application/json declaration on a request with no body.
- **plc-sheet-peer-rows**: Clear-and-rewrite a PLC sheet with the owner teacher's responses, preserving every peer teacher's rows in their original cell format. Used by the Re-export Sheet button when there's no append-delta — lets the owner force a clean rebuild of THEIR contribution to the sheet without destroying peers' data. The owner reconciliation: rows whose Teacher column matches the `teacherName` option (after the same trim/fallback rules as `buildResultsSheetData`) are dropped from the sheet and re-emitted from `responses`. All other rows are preserved verbatim. Why this matters: client-side `responses` is the current teacher's Firestore session only — PLC peers' responses live in their own `quiz_sessions/{sessionId}` documents and are not visible here. A naïve rebuild that wrote only the local responses would silently destroy every peer's data.
- **quiz-drive-name-collision**: Embed a stable quiz ID prefix so two quizzes with the same title never fall back to the same Drive file.
- **dev-synced-drive-file-copy**: On dev, a file synced from the live site can't be written, so the save makes a dev copy and the caller repoints to it.

## `utils/quizFibAnswers.ts`

- **fib-served-locale-trust**: The locale the TEACHER served this student, never the client-asserted `response.locale` — a student could otherwise claim a locale to widen the accepted answer set. Undefined when no override names one.
- **fib-served-language-write-once**: Write-once served-language record the CF never clears; survives a de-target.
- **fib-translation-freshness**: Mirrors the publish gate: only a reviewed AND fresh sidecar entry is snapshotted, so a stale or unreviewed translation is never graded against.
- **fib-answers-snapshot-location**: Translated FIB answer keys (PR4). Snapshotted onto the teacher-owned assignment doc at assign time — never onto the world-readable session doc and never into the Drive quiz body, which would invalidate the source hash.

## `utils/quizHandRaise.test.ts`

- **hand-raise-tenant-gate**: No building resolved: the default applies, never another tenant's gate.

## `utils/quizHandRaise.ts`

- **hand-raise-building-union**: The building set for the gate: the UNION of org-membership buildings and the teacher's Profile filter. A union means adding a permissive building can never remove a `force-off`, and clearing `selectedBuildings` in Profile cannot dodge a membership building's gate.

## `utils/quizHiddenOptions.test.ts`

- **hidden-options-text-key**: A distractor whose text duplicates the key — hiding it by text would take the correct answer down with it.

## `utils/quizHiddenOptions.ts`

- **hidden-options-key-safety**: Rewrite every `hiddenOptionIdsByQuestion` entry from structured option ids to option texts. Refuses to hide an option whose text equals the question's correct answer (a duplicate-text distractor would take the key down with it), drops unresolvable ids, and dedupes. Questions left with nothing to hide are removed; overrides left with no hidden options drop the field.
- **hidden-options-no-answer-leak**: Teacher-side translation of the B2 override editor's structured MC option ids into the literal option TEXT the student side matches on (M17 §5 C3). The B2 editor (`QuizManager.toOverrideEditorQuestions`) labels options `{questionId}-correct` / `{questionId}-incorrect-{i}` so the UI can mark the key. Those ids must never reach `/student_assignments` — an id encoding `-correct` on a student-readable pointer doc is an answer-key leak. The teacher client holds the full quiz body at save time, so it resolves each id to its option text here and the pointer doc carries text only.

## `utils/quizJoinCodes.ts`

- **quiz-join-code-owner**: Every session the code's owner holds under this code. A code can carry more than one of that teacher's sessions (an ended one plus a live one), so callers pick. Pointers written by anyone else are ignored, so a colliding session never wins. `normCode` must already be through `normalizeQuizCode`. A `teacherUid` that is not the code's owner (a Schoology link names the teacher who added it) matches nothing.
- **quiz-join-code-pointer-batch**: Register a session under its join code, in the caller's batch so the pointer and the session commit together — a session whose pointer never landed would be unjoinable.
- **quiz-join-code-pointer-cap**: Cap on pointers read per code — a code accumulates one per session that used it, and each one costs a `get`. Sessions past the cap become unreachable BY CODE once the legacy query goes away, so this is set well above the handful a recycled code realistically collects rather than at the cost floor.
- **quiz-join-code-pointers**: Quiz join-code -> session lookup. `quiz_join_codes/{code}` is the code's owner record (create-if-absent, so a code has one owner); join resolves a code only to that owner's sessions. The PIN join resolves a 6-char code to a session. It used to do that with `where('code','==',code)` against `quiz_sessions`, which forces that collection to answer `list` to every authed caller: a list rule is evaluated against the query with an empty resource and cannot prove a filter on `code` was supplied, so no rule can tell the join apart from a bare enumeration of every teacher's sessions. Pointer docs at `quiz_join_codes/{code}/sessions/{sessionId}` move the code into the document path, where knowing it is provable by construction. Every join path goes through `findQuizSessionsByCode` so they resolve a code the same way. See docs/plans/shipped/QUIZ_JOIN_CODE_LOOKUP.md for the rollout.

## `utils/quizLocalizedArrays.ts`

- **quiz-localized-order-stability**: Re-apply the order a live session already served to a freshly projected question, so a PLC re-sync never invalidates answers students already picked (plan §11 PR5). A field whose English values changed keeps its fresh shuffle.

## `utils/quizLocalizedDisplay.ts`

- **localized-display-no-grade**: Display-only overlay of a locale's strings onto a public question (§4.6). Returns a render-only clone whose arrays ARE the localized ones — never pass it to `toDisplayAnswer`/`toCanonicalAnswer`, which need the English question.

## `utils/quizMaxPoints.ts`

- **quiz-question-dedupe**: Drop duplicate question ids, keeping the first occurrence. The same Drive-sync/arrayUnion race documented above can hand a raw `questions` array to session-creation code (not just point-summing code); callers that derive BOTH a question count and a question list (e.g. `totalQuestions` + `publicQuestions`) must dedupe once up front so the two can never drift out of sync with each other.
- **quiz-max-points-parity**: The gradebook denominator for a quiz: the sum of per-question points (each question defaults to 1 point), or 100 when the quiz has no scorable points to sum. This single value is frozen into an LMS line item's `scoreMaximum` when a quiz is ATTACHED and is also the denominator a later grade PUSH scales onto, so the attach and push surfaces MUST compute it identically — otherwise a quiz attached as N points could be pushed against a different denominator and post the wrong fraction. Sharing one helper makes that drift impossible (it previously lived as an inline `reduce(...) || 100` copied per surface). Deduplicates by question id — Drive-sync or arrayUnion races can write the same question id twice. Without the guard the denominator is inflated (e.g. 4 instead of 2) while `buildQuizClassroomGradeEntries` (which already deduplicates via its own `seenIds` Set) stays correct, producing a line item `scoreMaximum` that is larger than the actual point total a student can ever earn. A student who answers every question correctly then pushes a grade of `(earned / currentTotal) * inflatedMaxPoints`, which rounds to LESS than `inflatedMaxPoints` in the gradebook — they can never achieve a perfect score. Mirrors the identical fence in `videoActivityMaxPoints` (#2000) and `buildContributionDoc` (#1777).

## `utils/quizMediaAccess.ts`

- **quiz-media-fail-closed**: Fail-closed gate for student media responses: the ONLY thing that differs from every other feature is the missing-record default, which denies here and is public in `canAccessFeature`. Everything else delegates to `resolvePermissionAccess`, so `minTier` and `buildings` are honoured exactly as `isQuizMediaResponseGranted` honours them server-side.

## `utils/quizMediaPlayback.ts`

- **quiz-media-playback-no-share**: Teacher-side playback of an archived take. The archived file lives in the grading teacher's OWN Drive, so this is the same owner-authenticated `alt=media` fetch the soundboard already uses — no share link is minted, no file is made public, and no new callable is introduced.

## `utils/quizMediaUpload.ts`

- **quiz-media-retry-policy**: Only a gone session or response can never succeed; a missing object keeps the local copy.
- **quiz-media-upload-order**: One in-order chain per (session, student): take n must not race take n+1.
- **media-recorder-mime**: Record whatever `MediaRecorder` natively produced; never hardcode a type.

## `utils/quizNeedsKey.ts`

- **quiz-needs-key-single-source**: The single answer to "is this question still missing its key?" (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D5–D7). Import validation, the editor's save, the library badge and the Assign/live/PLC gates all read it here so they cannot drift into disagreeing about which quizzes are incomplete.

## `utils/quizOverrideServing.ts`

- **quiz-localized-whole-question-fallback**: Whole-question fallback (§4.6): a translated stem over English options is worse than English.

## `utils/quizParts.ts`

- **part-grant-key-pin**: The key a one-student part grant is stored under: the auth uid, never the PIN-bearing response key.

## `utils/quizResponseKey.ts`

- **quiz-response-key-encoding**: Normalize a string for use as a segment inside a Firestore response doc id. Roster period names and pins are teacher-defined free text and can contain `/`, whitespace, or other characters that would either split the doc path or break the `pin-{period}-{pin}` parse contract enforced by `firestore.rules`. We collapse everything non-alphanumeric to `_` and lowercase the result so the encoding is stable across the client and the rules predicate (`^pin-[a-z0-9_]+-[a-z0-9_]+$`). Empty / all-separator inputs fall back to `'default'` rather than producing a zero-length segment that would collapse the doc path. Exported so firestore rules tests can assert the same mapping.

## `utils/quizReviewMarksStore.ts`

- **review-marks-session-only**: Mark for review state kept in this tab's sessionStorage only, so a reload keeps it and teachers never see it (M24).

## `utils/quizSections.ts`

- **quiz-strip-tags-loop**: Repeats until stable so a tag split by another tag can't survive one pass.
- **quiz-sections-frozen-ids**: Quiz sections and "answer any N of these M" (docs/plans/shipped/QUIZ_EXAMVIEW_IMPORT.md E12–E14). A section owns the order entries after it; a session freezes that into question ids so the player and scoring never need the quiz's `order`.

## `utils/quizSessionPhase.ts`

- **quiz-session-frozen-id-key-safety**: The question the class sees at `index`: matched by the session's frozen id, so a reordered library quiz never reveals another question's key.

## `utils/quizShareContent.ts`

- **quiz-share-bank-unbound**: A bank that was not inlined stays unbound, so it never resolves to someone else's bank.
- **quiz-share-district-content**: District library content never goes on a share link (QUIZ_MCA_PRACTICE.md M30).

## `utils/quizShuffle.test.ts`

- **quiz-shuffle-seed-derivation**: The same base seed should produce different orders when used as a question-order seed vs. when used directly by seededShuffle — otherwise the option shuffle on question 0 would be a deterministic function of the question-order shuffle, leaking structure.

## `utils/quizShuffle.ts`

- **quiz-shuffle-seed-derivation**: Re-shuffle a public question's display fields per student. The seed is combined with the question id so every question shuffles independently (otherwise two students with adjacent seeds could end up with correlated orders across questions).

## `utils/quizStudentPhase.ts`

- **quiz-attempt-cap-no-questions**: Active from here. A capped attempt never sees questions, even if its status was reset.

## `utils/quizTeacherSubmit.ts`

- **quiz-submit-mirror**: The response update that turns in a student's saved work, used by Submit for student and the teacher's End and mirrored by functions/src/quizFinalize.ts: drafts become submitted, unreached questions are marked abandoned on sessions that understand them, and a blank attempt uses no slot. Returns null when the response is already turned in.

## `utils/quizTranslationHash.ts`

- **translation-hash-positional**: Positional, normalized, filtered. Nothing here may sort the choice arrays: swapping the key with a distractor MUST read stale (plan §9.1).
- **quiz-translation-hash-stable**: Recursive key-sorted JSON so a rubric's property order cannot change the hash.

## `utils/quizTranslationNormalize.ts`

- **translation-sidecar-trust**: Trust boundary for a translation sidecar (plan §3.3). The file lives in the teacher's Drive, so it can be hand-edited, truncated or written by an older build: coerce it into a `QuizTranslation` rather than casting.

## `utils/quizTranslationPublish.ts`

- **session-size-budget**: Bytes `session.readAloud` will add after the publish write. The manifest is written by the server outside this budget, so reserve it here or the session fits at publish time and blows the 1 MiB limit once audio is prepared.

## `utils/recordingOutbox.ts`

- **recording-outbox-local-retention**: Committed recordings kept on the device until SpartBoard has them, so Submit or a closed tab can't lose one.

## `utils/reloadBlockers.ts`

- **reload-check-fail-closed**: A check that throws can't vouch for its state, so it blocks.

## `utils/reloadSafety.ts`

- **reload-embed-visible**: Embeds can play video we can't see, so a visible page with one only reloads when hidden.
- **reload-retry-window**: One forced reload per minimum build per tab within this window, so a stale CDN can't loop it.

## `utils/resolveAssignmentTargets.ts`

- **session-targets-derived-as-unit**: Bundle of targeting fields that flow together onto an assignment + session doc. Always derived as a unit by `deriveSessionTargetsFromRosters` — the four fields (`rosterIds`, `classIds`, `periodNames`, and the `classPeriodByClassId` map) are not independent inputs even though they ride separate Firestore fields. Use this type wherever a function takes or produces them together so callers can't accidentally pass a hand-rolled bundle that violates the joint-derivation invariant (e.g., a `classPeriodByClassId` whose keys don't appear in `classIds`).
- **assignment-target-precedence**: M17 individual-student targeting (spec §2a). Purely passed through — does NOT participate in the class-resolution precedence below. A `targetMode: 'students'` assignment still carries `rosterIds`/`classIds` for provenance/display; per-student delivery is handled separately by the `/student_assignments` fan-out (see `StudentAssignmentPointer`).

## `utils/responseArtifacts.ts`

- **playback-take-mirror**: The take a grade is about: the teacher's `gradedTakeIndex` when one is pinned, else the highest `takeIndex` — which is what scoring reads. Mirrors `selectPlaybackTake` in `functions/src/getQuizArtifactPlaybackUrl.ts`; the server resolves it again and is the authority.
- **quiz-artifact-take-authority**: Does this artifact count as a real take? The server-owned archive map is authoritative: an archived entry counts whatever the client wrote, and a failed upload is dropped only when no archive entry rescued it.

## `utils/richTextPlainText.ts`

- **rich-text-single-pass-decode**: Decodes HTML entities in one pass, so `&amp;lt;` becomes `&lt;`, never `<`.

## `utils/rosterDefaultOverrides.ts`

- **roster-override-empty**: Returns the map with `studentId`'s standing override replaced. An override with nothing set is removed entirely — `applyDefaultOverride` treats any present entry as an accommodation, so an empty object must never be stored.

## `utils/rosterGroups.test.ts`

- **roster-group-pool-null**: Pool resolution for saved class groups (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D22). `null` is load-bearing: every caller reads it as "no pool, use the whole class". Returning an empty Set instead would hide the entire roster, which is the failure mode assumption 4 rules out for a deleted group.

## `utils/rosterPins.ts`

- **roster-pin-assignment**: Assigns PINs to students that don't have one yet: random 6-digit PINs for ClassLink-linked students, zero-padded sequential PINs for everyone else. A linked student's short PIN (the old 01, 02, … defaults) is replaced too, and moves to `formerPins`, which is never handed out again. Never hands out a fallback PIN that collides with any PIN already present in the roster (manually entered or previously assigned) — position-based fallbacks (`String(i + 1).padStart(2, '0')`) skip over any value already taken and keep advancing until they find a free one. Without this, a teacher who hand-sets a PIN like "05" while leaving an earlier student's PIN blank would silently get two students sharing "05", which breaks the PIN-based student login/SSO bridge (see `syncRosterPinIndex` in `hooks/useRosters.ts`). Read paths pass `randomForLinked: false` so an unsaved fill stays the same on every load. Returns a new array — does not mutate the input.
- **roster-former-pins**: Swaps in a new PIN and keeps the old one so past responses still resolve to this student.
- **roster-linked-pin-entropy**: A random 6-digit PIN; ClassLink-linked PINs sign a student in, so they must not be guessable.

## `utils/rosterRestrictions.ts`

- **roster-restriction-symmetry**: Enforces the bidirectional invariant on student restriction lists and strips references to student IDs that no longer exist in the roster. Invariant: for any two students A and B, `B ∈ A.restrictedStudentIds` if and only if `A ∈ B.restrictedStudentIds`. Any asymmetry produced by partial edits, imports, or bugs is resolved by _union_ — if either side claims the restriction, both do. This is the safe direction: a teacher who set a restriction expects it to stick. Also drops self-references and duplicates. Returns a new array; input is not mutated. Idempotent.

## `utils/rubricExamples.ts`

- **rubric-examples-mirror**: Scoring-guide example responses are teacher-only. Mirrored byte-for-byte below the marker in functions/src/rubricExamples.ts. ---- shared body ----

## `utils/rubricStrandTags.ts`

- **rubric-strand-tags-no-score**: Rubric strand tags on a written-answer annotation — the pure part, kept out of the component file so the chips stay fast-refreshable. A tag is an evidence link only: it marks a passage (or an audio timestamp) as evidence for a rubric strand and never scores anything.

## `utils/runClassroomGradePush.ts`

- **classroom-push-per-course-failure**: Fan the SAME payload out to EVERY linked course, reusing the one token minted above. Per-course failures are collected (logged with their courseId), NOT thrown — a 403 on one course can't abort the rest — and the counts are aggregated into a single result. Each student resolves a submission only in the course they actually launched, so sending every course the full payload is safe (the others skip them). Only if EVERY course fails do we surface the failure — discriminating on whether ANY course was permission-denied (not just the last error) so a mix of a permission-denied course + a network-failed course still shows the actionable "link this course to ClassLink" remediation.
- **classroom-push-single-token**: The Classroom attachments to push to — ONE per linked course (Item D multi-course fan-out). Must be non-empty (callers run their maxPoints / eligibility guards first). The token is minted ONCE and the SAME grade payload is sent to each course, so the teacher sees a single consent popup, not one per course; a per-course failure is collected, never fatal to the others. The in-iframe grader (one open courseWork) simply passes a single-element array.

## `utils/schoolProfile.ts`

- **chrome-ios-no-extensions**: Desktop Chrome by its user agent; Chrome on iPhone and iPad can't run extensions.

## `utils/schoologyToolColumns.ts`

- **schoology-missing-grades**: Scores plus Missing for targeted students with no submission (D12). Any lookup failure sends the scores alone, so nobody is marked Missing by mistake.
- **schoology-uncategorized-column**: A new column, or one Schoology hides because it sits in no category.

## `utils/security.ts`

- **sanitize-allowed-attrs**: No `style`, `color`, `class`, `href`, `src` — formatting comes only from the semantic tags above.
- **quiz-response-sanitize**: Stricter sanitizer for student-authored quiz responses. `WrittenResponseEditor` uses `document.execCommand` (the only path Phase 1 chose to avoid pulling TipTap into the bundle), and browsers inject inconsistent wrappers — e.g. Safari/older Chromium can emit `<font color="red">` or `<span style="font-weight:bold">` when the user toggles bold, and a determined student could programmatically insert styled HTML via the contenteditable surface. This profile strips ALL formatting wrappers (`font`, `span`, `div`, `style`, `color`, `class`, etc.) and keeps only the small set of semantic tags needed for legitimate essay formatting: bold, italic, underline, line/paragraph breaks, and lists. The teacher's grader uses the same profile when rendering the response so a stale pre-sanitization payload from an older client also can't leak styled content into the teacher's view. Links (`<a>`), images, and external URIs are intentionally absent — Phase 1 student responses are plain prose, not publishable documents.
- **sanitize-profile-student**: Robust HTML sanitizer to prevent XSS. Uses DOMPurify to remove dangerous tags and attributes. This profile is the legacy TextWidget profile — it allows `<font>`, `<span>`, `<div>`, `<img>`, `<a>` and inline `style`/`color` attributes so the rich-text TextWidget can paste styled content. Do NOT use this for student-authored content where styling can leak teacher intent or where the document size matters (essay responses). Use `sanitizeQuizResponse` instead for student-written quiz answers.

## `utils/selfHostedAssets.ts`

- **self-hosted-assets**: Paths served by `scripts/selfHostedAssetsPlugin.ts`; OCR and background removal must never default to a public CDN.

## `utils/serverTime.ts`

- **server-time-best-effort**: Defensive try/catch: `db` can be a test double (or unconfigured) in environments that never call the real Firestore SDK — this sync is a best-effort clock-skew guard, never a hard dependency, so a synchronous SDK error here must never take down the caller.
- **server-time-offset**: Best-effort server-clock offset (spec M17 §3a-D: window comparisons must use server-offset time, not raw `Date.now()`). SpartBoard has no Realtime Database (`.info/serverTimeOffset` isn't available), so this uses the Firestore `serverTimestamp()` round-trip pattern: write a per-user scratch doc with a `serverTimestamp()` field, then diff the server-resolved value against local `Date.now()` once the write round-trips. The offset is approximate (network latency isn't isolated — we split the round trip evenly) but sufficient as a clock-skew guard; it is NOT used for anything security-sensitive (server-side `closeAt` enforcement lives in firestore.rules and doesn't trust the client clock either way).

## `utils/sessionClassFilter.ts`

- **session-class-filter-mirror**: Hides work from classes a teacher removed from an assignment; the docs stay and return if the class is re-added. Mirrored in functions/src/sessionClassFilter.ts.

## `utils/shareImportPeek.ts`

- **share-sharer-trust**: Resolves the sharer from org staff records or the importer's PLC rosters; never from the share doc.
- **share-original-author-trust**: Rule-enforced equal to the creator's uid, so trustworthy.

## `utils/sharedBoardItems.ts`

- **shared-board-seed**: False under `share-content-safeguards`: a share's widgets are collaborator-writable, so never seeded from.

## `utils/sharedBoardMerge.ts`

- **shared-merge-version**: A merged config the share lacks gets a newer version, or the mirror never sends it.
- **shared-merge-null-run**: Kept as this device had it, `run: null` included, so an idle Sequence never reads as changed.

## `utils/shortLinkValidation.ts`

- **short-link-code-randomness**: Generate a random short code from cryptographically strong randomness. Uses `crypto.randomUUID()` when available and falls back to `crypto.getRandomValues()` — never `Math.random()`, which is predictable and unsuitable for code generation in a security-sensitive context (short codes are public URLs that map to admin-curated destinations).
- **short-link-destination-scheme**: Validate a destination URL. Requires an absolute http(s) URL — relative paths and `javascript:` / `data:` / `file:` schemes are rejected so the resolver can hand the value straight to `window.location.replace()`.
- **short-link-reserved-slugs**: Codes that would collide with existing top-level SPA routes (or are otherwise reserved for future routes). The shortener resolver lives at `/r/:code`, but a typo like `/r` or `/r/admin` should never be silently reachable, and shortlinks themselves should never alias real product paths.

## `utils/shortLinksApi.ts`

- **short-link-click-rule**: Atomic counter bump used by the resolver. Allowed for anonymous users by the security rule because it touches only `clicks` (strictly +1) and `lastClickedAt`. Failure here is swallowed at the call site so a counter glitch never blocks the redirect itself.

## `utils/sketchPicture.ts`

- **sketch-font-snapshot**: Never let the library read web-font sheets itself: it writes every rule into the live page.

## `utils/slug.ts`

- **slug-normalization**: Shared slug / doc-id derivation used by the Organization admin hooks (useOrganizations, useOrgBuildings, useOrgDomains). Centralizing the logic keeps id-gen consistent across sibling collections so a single `organizations/{orgId}/...` path never mixes differently-normalized ids. `slugify()` produces a URL-friendly, Firestore-safe id from free-form input. `slugOrFallback()` wraps it with a UUID fallback for inputs that contain no alphanumerics (e.g. "¿¿¿") so callers always get a valid id.

## `utils/smartNotebook.ts`

- **smart-svg-namespace**: SMART page SVGs omit the root `xmlns` declaration. They render inline inside SMART, but a standalone SVG loaded via an <img> tag (how the Viewer displays pages) will NOT render without the SVG namespace. Inject it (and xlink, if used) into the opening <svg> tag when missing. Idempotent.
- **smart-notebook-sync-triple**: Shared building blocks for reading SMART Notebook (.notebook) archives. Used by both the import parser (utils/notebookParser.ts) and the in-app client-side converter (utils/notebookConverter.ts), and mirrored by the Python desktop tool (scripts/smart2spart/smart2spart.py). Keep the three in sync — they all depend on the same SMART format quirks.

## `utils/speechToText/browserEngine.ts`

- **speech-unspoken-punctuation**: Chrome 151+: the browser adds punctuation nobody spoke.

## `utils/speechToText/hybridEngine.ts`

- **dictation-limits-no-spend**: A phrase the caller dropped is never sent, so it spends none of the student's limits.

## `utils/speechToText/types.ts`

- **dictation-no-store**: `transcribeSpeechV1` request: one short clip of speech, never stored (D8, D11).

## `utils/spotifyAuth.ts`

- **spotify-device-registration**: Polls `GET /v1/me/player/devices` until the given device id appears in the caller's Spotify Connect device list, or until `isCancelled()` returns true. The Web Playback SDK's `ready` event fires the instant the local device object exists — but Spotify Connect's server-side registration lags by 1-3 seconds. Calling `play?device_id=` (or `transfer`) before registration completes returns 404 "Device not found"; the existing transfer-then-retry self-heal can't recover when the underlying device hasn't propagated because transfer 404s for the same reason. Polling the devices endpoint until the id is visible is the canonical fix. Returns true once the device appears, false on timeout or cancellation.
- **spotify-html-200**: Spotify edge/CDN occasionally serves a 200 + HTML error page during incidents (and captive portals do the same). Wrap json() so a parse failure doesn't reject the whole helper — `waitForDeviceRegistration` would then escape past the hook's .then() as an unhandled rejection.
- **spotify-device-transfer**: Activate a Web Playback SDK device in Spotify Connect by transferring playback to it. A freshly-`ready` SDK device is registered locally but is often not yet a valid REST `play?device_id=` target — `PUT /me/player` with the device id makes Spotify treat it as the active device. We pass `play: false` so this only activates without forcing a resume; the caller issues the real `play` (with the desired context/tracks) right after. Error policy ------------ - 403 → throw 'spotify-premium-required'. The transfer endpoint returns 403 for non-Premium accounts; if we surface the raw status, togglePlay's exact-string fallback misses it and the UI never swaps to the embed iframe. The 403 here means the same thing as a 403 on the play endpoint. - Other non-2xx (transient 5xx, 429, 401, 404) → return silently. The caller (`putWithDeviceActivation`) will still retry the original PUT after the activation wait, and the retry's own error message is more actionable than a generic "transfer returned X." Pre-PR this helper swallowed all responses; preserving that recovery path for transient errors avoids breaking flows that historically self-healed.
- **spotify-null-items**: Spotify's search API is known to return literal `null` entries inside `items[]` — most often in `playlists.items` for deleted/private playlists, but it has been observed in tracks/albums too. Type all three as nullable and skip null entries at the call site.
- **spotify-disconnect-revoke**: Disconnects the current user's Spotify integration. Returns `{ ok: false, message }` when the backend revoke fails — the caller must surface this rather than silently flipping the UI to a disconnected state, otherwise the stored refresh_token survives on the server and the next page load silently reconnects. The local cache is cleared in both branches: even on backend failure the client-side credential is gone, which limits exposure if the user hits disconnect because they no longer trust this browser.
- **spotify-token-result**: Verbose result of {@link getValidAccessToken}. Distinguishing `transient` from `needs-consent` matters: a 500 from the refresh callable or a Spotify outage is `transient` (the stored refresh token is still valid, the user is still "connected"), whereas `needs-consent` means the stored grant is gone and the user must re-auth. Callers that conflate these into "no token = disconnected" will push teachers into a re-consent flow during any backend hiccup.
- **spotify-cache-generation**: Bumped every time the cache is cleared (sign-out, uid switch, disconnect). Any in-flight refresh started before the bump must check the generation before writing to the cache — otherwise a refresh request issued for user A could resolve after user A's session ended and repopulate the token cache with a stale credential.
- **spotify-token-uid**: Send the PKCE code to the backend for token exchange. Stores the refresh_token under the calling user's `/users/{uid}/private/spotifyAuth`. IMPORTANT: the server keys the stored token off the current Firebase `request.auth.uid` — never call this without first confirming the uid hasn't switched since the popup opened, or you'll write user A's Spotify refresh_token under user B's path.
- **spotify-stale-session-prompt**: Force Spotify to show the consent dialog on every connect attempt (default behavior auto-redirects if the user previously consented). Without this, a stale cached session at accounts.spotify.com — e.g. from a prior connect attempt on a different/wrong account — silently re-consents the same wrong account every time the user clicks Connect, making the "Try again" loop in PersonalSpotifyPanel impossible to escape from inside the app. With show_dialog=true the user at least sees which account is about to be connected and can back out / log out of Spotify itself.
- **spotify-uid-recheck**: Open the Spotify OAuth popup and wait for the callback. Split from {@link exchangeSpotifyCode} so the caller can re-check the Firebase uid between the popup and the backend exchange. Without that check, a uid switch mid-popup could store user A's refresh token under user B's Firestore path (server uses `req.auth.uid`).

## `utils/spotifyPlaybackSdk.ts`

- **spotify-sdk-loader-fanout**: Spotify Web Playback SDK loader + minimal type surface. The SDK script (`https://sdk.scdn.co/spotify-player.js`) must be loaded once per page. It calls `window.onSpotifyWebPlaybackSDKReady` exactly once when ready; we fan that out to multiple pending callbacks so a dashboard with two music widgets doesn't trample its own initialization. The SDK only works in browsers that support EME (Encrypted Media Extensions) — i.e. Chrome / Edge / Firefox / Safari on desktop, but NOT iOS Safari. Callers should fall back to the embed iframe when `window.Spotify` never arrives. Failure modes ------------- The loader reports failures via the optional `onError` callback: - `script-load-failed` — `<script>` emitted an `error` event (CDN blocked, CSP violation, network down). - `timeout` — neither `error` nor `onSpotifyWebPlaybackSDKReady` fired within `SDK_LOAD_TIMEOUT_MS`. Without this, pending callbacks would sit forever and widgets would render a permanently disabled play button instead of falling back to the embed.

## `utils/stimulusAnnotations.ts`

- **stimulus-annotations-local-only**: Student highlights and notes on passage and PDF text; kept on the device, never sent to the server.

## `utils/studentAccess.ts`

- **student-access-mirror**: The one answer to "can this student work right now?" for every assignment kind. Mirrored byte-for-byte below the marker in functions/src/studentAccess.ts; both are checked against functions/src/studentAccess.cases.json. ---- shared body ----

## `utils/studentJoinRouting.ts`

- **student-join-routing**: Activity Wall submission pages: `/activity-wall/{sessionId}` only. The gallery sub-route is public and never a post-login destination.
- **next-param-open-redirect**: Pure routing helpers for the student quiz-join flow. Deliberately free of Firebase / DOM / React imports so they can be unit tested in isolation and reused by both the login page and the join flow.

## `utils/studentTargetRef.ts`

- **student-target-diff**: Un-skipping: the student left the exclusion list without joining the override set, so nothing else would clear their marker pointer. Deleting it is exactly "no overrides, no pointer"; a student who kept an override is already in `add` and gets the marker rewritten away there.
- **student-target-diff**: A newly skipped student is suppressed, not de-targeted: `excludedTargets` carries them, and a `remove` would destroy their stored override.
- **student-target-diff**: Diff a previous `AssignTargetingValue` against the current one and produce the exact CF input (spec §5 B3 / F2 fix). The CF's merge contract preserves an ABSENT key and clears only on an explicit `null` — so every B3 consumer MUST build its `setAssignmentTargetsV1` payload through this helper rather than hand-rolling the diff, or a cleared override/window silently survives on the pointer doc as a stale 504/IEP accommodation. `previous` is `undefined` for a first save (every current student is an `add`, every current override is emitted).
- **student-target-skip-marker**: `targetMode` stays 'class': the class channel keeps delivering to everyone, including students with no SSO identity. A skip is expressed as an exclusion marker on that student's own pointer doc instead.
- **pointer-doc-orphan**: Refs the stored snapshot already carries survive even when the roster no longer lists the student, so a re-edit never orphans their pointer doc.
- **assignment-snapshot-targets**: Snapshot the checked classes into per-student targets at assign time (later roster edits never touch an existing assignment). Class mode keeps `targetMode: 'class'` so the class channel still delivers to everyone — pointer docs only carry accommodations. A skip is the one case that needs individual delivery, since the class channel cannot hide a single student.

## `utils/studentWindow.ts`

- **student-window-mirror**: One student's close and due date, shared by the student apps and the gradebook. Mirrored byte-for-byte below the marker in functions/src/studentWindow.ts. ---- shared body ----

## `utils/subLaunchRunSettings.ts`

- **sub-launch-self-paced**: Self-paced, unlike the teacher's own default. A substitute cannot pace a question-by-question session through material they have not taught, and a teacher-paced session nobody advances leaves the class on a waiting screen.

## `utils/subShareContent.ts`

- **sub-share-content-split**: Where a sub share keeps the data its widgets cannot reach. A board snapshot only carries widget config. Anything a widget loads from the teacher's own `users/` tree or Drive — a Drawing's strokes, a notebook, a Next Up queue — is bundled at share time into `content/`, and answer keys and full activity copies into `keys/`, which is read-gated to the subs the share names. Both are reaped with the parent when the share ends.

## `utils/subShareDriveGrants.ts`

- **sub-share-drive-refcount**: Granting a sub read access to the roster files a share needs. Drive's `permissions.create` is idempotent — the same (file, email) returns the SAME permissionId — so an existing grant is reused rather than duplicated. That is what lets the expiry sweep refcount a permission across overlapping shares instead of revoking one another share still depends on. Failures are collected rather than thrown: a share whose roster grant partly failed is still worth creating, and the caller tells the teacher which subs missed out.

## `utils/subShareNames.ts`

- **sub-share-names-file**: Only the queue fields travel, never anything else a file carries.
- **sub-share-wall-post-fields**: Copies each post field by field. The raw doc carries the uploader's uid and the archive plumbing, and neither belongs in a file the sub can read.
- **sub-share-names-file**: Adds each open Activity Wall's approved posts to the names file. A post is a student's own words and name, so it goes here rather than into the share's `content/`, which carries the wall's definition alone. A wall whose posts cannot be read is named back to the caller and left out: the sub gets the wall with no posts on it, as they do today.
- **sub-share-names-file**: Adds each live Next Up queue to the names file. The queue is a list of student names, so it goes here rather than into the share's `content/`, which any verified district account holding the link can read. A queue that cannot be read is named back to the caller and left out: the sub gets the board with an empty queue, as they do today.
- **sub-share-names-file**: The per-share names file (plan §3.4). Board snapshots reach `/shared_collections` scrubbed of student names, and `content/` is readable by any verified district account holding the link, so neither can carry a roster a teacher typed into a widget. The names travel the same way a teacher's own board carries them: a Drive file, readable only by the substitutes named on the share.

## `utils/subShareWallPosts.ts`

- **sub-wall-storage-path**: content is never resolved as a Storage path; only the rules-checked storagePath is.
- **sub-share-wall-media-urls**: Reads an Activity Wall's approved posts off the teacher's own session, for the per-share names file (plan §3.4). A post is a student's own words, name and uid, so it travels in the names file rather than in the share's broadly readable `content/`. Uploads live in Storage under a path only the teacher and the uploader can read, so each is resolved to a download URL here, on the teacher's client, the way the notebook bundle resolves its page images.

## `utils/superAdmin.test.ts`

- **super-admin-role-id**: isMemberSuperAdmin() in firestore.rules reads organizations/orono/members by fixed path, so this roleId buys nothing server-side.

## `utils/superAdmin.ts`

- **super-admin-check**: Client mirror of `firestore.rules` isSuperAdmin(): an operator-org member doc with `roleId === 'super_admin'`. Any UI that gates on super-admin status must use this, or it offers writes the rules will refuse. `memberOrgId` is required because isMemberSuperAdmin() reads `organizations/orono/members/{email}` by fixed path — a `super_admin` roleId in any other org is meaningless server-side.

## `utils/supportStaff/contract.ts`

- **support-notes-no-text-in-firestore**: `support_notes/{autoId}`: functions write it and clients never read it. No note text, title or name (C15).
- **support-audit-detail-no-pii**: Short machine detail (changed setting keys, question id); never names or free text.
- **support-notes-no-text-in-firestore**: C15: one pointer per Support note or reply. The text is a file in the writer's Drive, never here.

## `utils/supportStaff/notes.ts`

- **support-note-delete-order**: Deletes the pointer first, so a Drive hiccup never leaves a note pointing at nothing.
- **support-notes-no-text-in-firestore**: Client calls for Support notes (CASELOAD_REDESIGN.md C13 to C17). The text goes to the writer's Drive, never to Firestore.

## `utils/testClassAccess.ts`

- **test-classes-rule-mirror**: Whether the actor can read `/organizations/{orgId}/testClasses`. Mirrors the role gate Firestore rules enforce. Kept in one place so the sidebar hook and the ClassLink import dialog stay in lock-step with the rule.

## `utils/unpackMeasure.ts`

- **unpack-measure-em**: These read against the element's own font size; textSize must not, or the probe would always match.

## `utils/unpackPicture.ts`

- **jpeg-alpha-black**: True when every pixel is solid, so a JPEG (which has no see-through) can't turn clear parts black.

## `utils/urlHelpers.ts`

- **published-url-match-order**: Published to web. Must come first: the /d/{id} patterns below would read the literal "e" as the file ID and build a dead embed.
- **url-framing-allowlist**: Google Drive file links (drive.google.com/file/d/{id}/...) Substring-matched on purpose: the result is a hardcoded drive.google.com origin, so a spoofed host cannot be framed and google.com/url?q= wrappers (the shape Classroom and Gmail hand teachers) still convert.
- **google-redirect-unwrap**: Only unwrap Google targets: those are the ones the branches below can convert, and it keeps this from becoming an open framing redirect.
- **google-redirect-unwrap**: Classroom, Gmail and Docs hand teachers a google.com/url?q=… redirect wrapper instead of the link itself, and google.com refuses to be framed.

## `utils/videoActivityBehavior.ts`

- **va-behavior-frozen-default**: Frozen because `getVideoActivityBehavior` hands this same reference back when an activity has no behavior; freezing turns any accidental in-place mutation into a loud error instead of silently corrupting the shared default.

## `utils/videoActivityGrading.ts`

- **va-false-zero-score**: Whether a Video Activity response can be meaningfully scored against the given question set — the VA mirror of `quizScoreboard.canScoreResponse`. Guards the same "false 0" failure mode. `computeVideoActivityScorePct` grades each answer against `questions[].correctAnswer`, so when the question set is the wrong one (or absent) it silently yields 0: every `answers.find` misses a loaded question and contributes nothing. That 0 then renders as a real "0%", which reads as a student who failed rather than a scoring artifact. Two cases produce it: 1. **Question set not loaded** — `questions` is empty. The teacher Results view scores against `session.questions`; before that hydrates from Firestore (or if it arrives empty) EVERY completed response scores 0, so the monitor shows a "0%" class average as if everyone failed. 2. **Question-id drift** — a completed response's answers reference no question in the loaded set (e.g. a PLC-synced activity whose question IDs were regenerated after the student submitted). Grading skips all of them and the response scores 0 despite real answers. Callers should render a pending / "—" indicator (not a score) when this returns false, exclude these responses from the class average / aggregate, and keep them out of any Google Classroom gradebook push rather than seating them at a phantom 0. A response with zero answers is treated as scoreable: its 0 is a genuine "didn't answer", not a missing-key artifact, so the caller can still show 0.
- **va-duplicate-question-ids**: Drop duplicate question ids, keeping the first occurrence. Mirrors `dedupeQuestionsById` in `utils/quizMaxPoints.ts`. The same Drive-sync/ arrayUnion race documented above can hand a raw `questions` array to session-creation code, not just point-summing code — callers building the student-facing session (which derives both a question count and a question list from the same array) must dedupe once up front so the two can never drift out of sync with each other.
- **schoology-scoremax-frozen**: The gradebook denominator for a video activity: the sum of per-question points (each question defaults to 1 point), or 100 when the activity has no scorable points to sum. The VA mirror of `quizMaxPoints`. This single value is frozen into the Schoology line item's `scoreMaximum` when a VA is ATTACHED (the deep-link picker) and is also the denominator the later grade PUSH (VA Results) scales onto, so attach and push MUST compute it identically — otherwise a VA attached as N points could be pushed against a different denominator and post the wrong fraction. Sharing one helper makes that drift impossible (it previously lived as an inline `reduce(...) || 100` copied across the picker and the Results view). Deduplicates by question id — Drive-sync or arrayUnion races can write the same question id twice. Without the guard the denominator is inflated (e.g. 4 instead of 2) while `computeVideoActivityScorePct` (which already deduplicates via a Set<string>) stays correct, producing a fraction > 1 that rounds to a wrong LMS grade. Mirrors the dedup fence in `computeVideoActivityScorePct` so the numerator and denominator stay on the same counting basis.
- **va-score-duplicate-answers**: Convenience: compute a student's percentage score across all questions. Uses points-aware totals so a 5-point MA question counts more than a 1-point MC. Returns 0 when there are no questions. Unmarked short answers are left out. `answers` may contain duplicates per question (e.g. arrayUnion races); we credit only the first answer per question id to avoid inflation.
- **va-blank-submission-grading**: Same misconfigured-question guard as MC: an FIB with no canonical answer + no variants would otherwise mark a blank submission correct.
- **va-empty-answer-grading**: Misconfigured-question guard: an MC with no `correctAnswer` set is a stub (un-authored or AI-generated placeholder). Without this guard, a student who submits an empty string would grade as correct because `normalize('') === normalize('')`. Fail closed instead.
- **grading-excused-awaiting**: Excused counts as awaiting, as in Quiz, so it never reaches a gradebook.
- **va-normalize-quiz-strict**: VA-specific answer normalization. Applies Quiz's whitespace + case pass AND additionally strips combining diacritical marks (NFD + remove `\u0300-\u036f`), so that `café` and `cafe`, `naïve` and `naive`, or `résumé` and `resume` all compare as equivalent. This is a deliberate VA-only forgiveness — Quiz's own grading stays strict to keep Matching pair-equality behavior unchanged.
- **va-single-grader**: Single shared grader for Video Activity questions. All three call-sites (student-side QuestionOverlay, post-completion summary in VideoActivityStudentApp, teacher Results) MUST route correctness checks through this module. Bypassing it via raw `answer === correctAnswer` comparison silently drifts pre-PR2a logic and creates student/gradebook discrepancies — see PR1b/PR2 alignment plan for the regression history. Wire format per question type: - MC : correctAnswer = "the right option text" - FIB : correctAnswer = "canonical answer"; acceptableVariants?: string[] - MA : correctAnswer = "opt1|opt2|opt3" (correct selections, |-encoded) - SA : no key; the teacher marks it (`response.grading[questionId]`) For MA, the student client packages selections as `selected.sort().join('|')` before submission so the grader's set-compare is deterministic against any checkbox order.

## `utils/videoActivityNormalize.ts`

- **va-session-normalize-spread**: Normalize a raw Firestore `video_activity_sessions` document into a fully-typed `VideoActivitySession`. Spreads the source data first so ALL optional fields (classIds, classId, sessionOptions, ltiAttachment, revealedAnswers, mode, periodNames, rosterIds, classPeriodByClassId, sync, ltiNrps, etc.) are preserved. Required fields are then overridden with normalized/defaulted values. Previously this logic lived as an unexported constant inside the hook; extracting it here makes it unit-testable without mocking Firestore.

## `utils/videoActivityState.ts`

- **va-self-paced-pause-vs-end**: Self-paced runs need the assignment status to tell Pause from End; null for a status VA never writes.

## `utils/viewAsApprove.ts`

- **view-as-approve-preserve-config**: Their stored config should hold no PII, but never drop any it does hold.

## `utils/viewAsSession.ts`

- **view-as-strictmode-ready**: Runs once per page load, so StrictMode's double effect never sends a second ready.

## `utils/viewAsTab.ts`

- **view-as-storage-isolation**: Gives the tab its own empty storage so it never reads or clears the admin's tokens and settings.
- **student-preview-write-guard**: D15 client guard for the student apps: a preview never joins, answers or posts.
- **view-as-background-writes**: D6: boot and background writes never run in a view-as tab, even unlocked.

## `utils/widgetConfigPersistence.ts`

- **widget-config-preset-keep**: A preset library the teacher saved on purpose — keep it, elsewhere. Presets already in the new field win: they are the newer copy.
- **widget-presets-storage**: Keys holding an explicit "save as preset" library, which teachers opt into and expect to be account-wide. These live in the separate `savedWidgetPresets` profile field, never in `savedWidgetConfigs`.
- **widget-config-appearance-allowlist**: Top-level config keys that persist per-user as appearance defaults. Everything else is per-board. This list is CLOSED. A new widget config key is per-board automatically and needs no registration here — that is the default and it is the safe one. Only add a key if it is purely visual and carries no lesson content, student names, or teacher-authored text. Matching is top-level only: never add a key that lives nested inside a content array (per-card colors, custom-widget block styles) — those travel with their content.

## `utils/widgetMergeFields.ts`

- **widget-merge-configversion**: `configVersion` is deliberately absent from both groups: it travels with `config` in the merge, never on its own.
- **widget-merge-field-parity**: Field groups shared by both widget merge paths: the live `onSnapshot` merge in DashboardContext and the save-transaction merge in dashboardSaveMerge. They live here so a new WidgetData field can only be tracked by both or neither — a field listed on one side alone would silently never accept a remote edit through the other.

## `utils/widgetSettingsDefaults.ts`

- **profile-deep-merge-null**: Unset keys go as null: the profile write deep-merges, so a missing key would keep its old value.
- **settings-default-excluded-keys**: Live data and links to other widgets on one board; a saved default never carries them.
- **settings-default-size-cap**: Largest saved default, so one huge config can't break every later preset save.
- **widget-settings-never-saved**: Notices, navigation, student names and class-group links: never account-wide.

## `utils/widgetShareLinks.ts`

- **widget-share-link-keying**: The student link each on-board widget shows now, kept in memory so a following QR stays current without writes. Keyed by widget id, then by publisher, so a copy of the widget (student view, announcement) can't clear the board's link.

## `utils/writingDeviceCopy.ts`

- **writing-device-copy-baseline**: Each save first stores its text here, so a later save means the server has text this copy never saw.
- **writing-device-copy-restore**: D24 on page load: send the copy only while its tab still holds the open piece and no newer save landed; never overwrite newer text.

## `utils/writingGraderShape.ts`

- **writing-grader-own-copies**: Only the student's own copies are owed a grade, never another student's deeper steps.

## `utils/writingLog.ts`

- **writing-log-size-budget**: Drop the edit that broke the budget so one huge paste can't bloat the response doc.
- **writing-log-surrogate-pairs**: Never split an emoji: Firestore refuses half of a surrogate pair.

## `utils/writingMonitor.ts`

- **writing-monitor-clock-skew**: The student's clock can be off, so it never reads as later than now.

## `utils/writtenAnnotations.ts`

- **highlight-classes-lockstep**: The four `<mark>` background classes shipped by `highlightClass`. Tailwind already finds them in this file; index.css also lists them in an `@source inline` as a guarantee, kept in lockstep by tests/indexCssHighlightSource.test.ts.
- **annotation-offset-parity**: Deterministically project a sanitized HTML string to plaintext. Mirrors the walker in `renderAnnotatedSnapshot`: each `<br>` and each block-level container contributes exactly one newline character. The result MUST match the offsets the renderer computes; both sides use `walkPlaintext` so they can never drift apart. Returns '' in non-DOM environments (e.g. SSR). Callers in JSX shouldn't hit that path, but the guard keeps unit tests / Node usage safe.
- **written-annotation-offsets**: Phase 2 utilities for the written-response annotation system. The teacher annotates a frozen sanitized-HTML snapshot of the student's answer. Annotations are stored as plaintext offsets into the snapshot's `textContent` projection — NOT against the student's live answer doc — so highlights stay anchored even if the student later edits after a teacher-initiated unlock. One walker drives both directions of the offset math: - `htmlToPlainText` is the canonical "what does this HTML look like as plaintext for annotation offsets" function. - `renderAnnotatedSnapshot` walks the SAME parsed DOM in the SAME order, splitting text nodes at annotation boundaries and emitting a React tree with `<mark>` wraps. Block-level tags (`<p>`, `<li>`, `<br>`) contribute a single `\n` to the plaintext so the offsets agree with what a teacher visually perceives when selecting across paragraph boundaries.

## `utils/youtube.ts`

- **youtube-api-load-failure**: The failed script tag stays in <head>, so later callers would otherwise wait forever.

## `utils/youtubeSearch.ts`

- **youtube-search-quota**: YouTube Data API v3 search wrapper. Used by the Video Activity Creator's "discover" step to let teachers search for videos by keyword and pick one. Search-on-Enter only — no keystroke debounce — because each `search.list` call costs 100 quota units and the default daily cap is 10k = 100 queries/day district-wide. One unit per intentional query keeps a busy day under quota. The API key (`VITE_YOUTUBE_API_KEY`) MUST be referrer-restricted in the Google Cloud Console to the production + preview origins. Without that restriction, a leaked key is an open quota tap.
