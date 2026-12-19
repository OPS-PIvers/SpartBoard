# Decisions recorded in the tests-misc code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 288 entries.

## `tests/DashboardContext_duplicateDashboard.test.tsx`

- **duplicate-status-reset**: isDefault is stripped by sanitizeBoardSnapshot then explicitly re-initialized to false — a duplicate must never inherit default status, and an explicit boolean keeps Firestore data consistent.
- **duplicate-board-linkage-strip**: CRITICAL: linkage fields stripped. The big one is `driveFileId` — inheriting it would PATCH the source's Drive file on save.
- **duplicate-optimistic-insert**: duplicateDashboard: optimistic insert, rollback-on-failure, and linkage-field sanitization. Three behaviors are pinned here because they regress silently: 1. The optimistic local insert renders the new "(Copy)" Board before `saveDashboard` resolves — that's the perceived-speed fix. If a refactor reverts to awaiting Firestore, the modal goes back to feeling slow. 2. On `saveDashboard` rejection the optimistic row is removed. Without this, a Drive/Firestore failure leaves a ghost row that disappears on the next snapshot and confuses the user. 3. `sanitizeBoardSnapshot` strips host-specific linkage fields (`driveFileId`, `linkedShareId`, `linkedShareRole`, `linkedShareHostName`, `linkedShareEnded`, `thumbnailUrl`, `sharedGroups`, `annotationOverlay`, `isDefault`, `isPinned`). The real bug being defended against: if `driveFileId` is inherited, `saveDashboard` PATCHes the SOURCE's Drive file with the duplicate's contents, silently corrupting the original.

## `tests/DashboardContext_importSharedCollection.test.tsx`

- **import-substitute-bail**: Substitute shares are view-only and cannot be imported — the path should bail before Phase 1 creates anything.
- **shared-collection-import-no-rollback**: CRITICAL: no rollback on partial success — the user keeps the boards that did import, and the Collection stays.

## `tests/DashboardContext_merge.test.tsx`

- **isPinned-write-path**: pinBoard does its own optimistic setDashboards + a direct, immediate updateDoc — isPinned has a dedicated write path and must never also flow through the debounced whole-document autosave, which would silently double-write the board on every pin/unpin.
- **merge-baseline-semantics**: The true prior baseline is "no globalStyle was ever synced from this device" (serializes to the string "null"). If the incoming snapshot's matching value had advanced it instead, a later save racing a genuinely different concurrent edit would treat this still-unsaved edit as unchanged and silently adopt the other edit instead.

## `tests/DashboardContext_removeWidgets.test.tsx`

- **cascade-delete-scope**: Regression: the cascade is scoped to blooms-detail specifically — a different widget type independently using a `parentWidgetId` config key for an unrelated purpose must never be silently cascade-deleted.

## `tests/DashboardContext_sharing.test.tsx`

- **sub-roster-drive-outage**: No grant resolved here (no named subs), so the caller's list stands rather than being narrowed away — a Drive outage must not rewrite the share's rosters.
- **sub-roster-clear**: A re-push re-derives the roster list from the boards as they stand now, so an empty list means "no board needs a roster any more" and has to reach Firestore as a clear, or the sub keeps a class list the teacher removed.
- **merge-baseline-refused-write**: The share refuses our write; that refused payload must not become the merge baseline.
- **mirror-merge-not-replace**: Teacher B's mirror lands. Their doc never saw 'mine', so a wholesale replace would erase it.
- **non-active-board-no-baseline-write**: BoardsModal shares any row, so the target need not be the active board — and a non-active board has no save baseline, so a whole document write would blind-overwrite its widgets. Seed a second, active board so `otherBoard` is genuinely non-active here.
- **detached-share-link-only-write**: Only the link bookkeeping is written back. A whole-document save would blind-overwrite a board this device may not have the latest copy of.
- **share-host-name-source**: The name comes from the host's account, never the share doc.

## `tests/ci.eslintConcurrencyMemory.test.ts`

- **ci-eslint-memory**: Regression test: type-aware ESLint concurrency must not be combined with a NODE_OPTIONS memory bump that assumes it applies per worker thread. Bug (introduced by #2864): CI enabled `eslint --concurrency=2` for the root app's type-aware lint pass while keeping `NODE_OPTIONS=--max-old-space-size=5120`, reasoning "2 workers fit the 16GB runner" — i.e. assuming each of the 2 worker threads gets its own 5120MB heap. They don't: node_modules/eslint/lib/eslint/eslint.js's `runWorkers()` spawns each lint worker as `new Worker(workerURL, { env: SHARE_ENV, workerData })` — no `resourceLimits` — so every worker gets Node's own default `maxOldGenerationSizeMb`, which the first test below proves is fixed independently of the parent process's `--max-old-space-size`/NODE_OPTIONS setting. eslint.config.js's own comment says the root app's type-aware TS program needs ~4.5GB. Any worker that touches it hits its real, unraised ceiling and gets killed ("Worker terminated due to reaching memory limit"), turning a lint job that reliably finished single-threaded into one that can intermittently OOM under concurrency — a reliability regression, not the speedup the change intended. Fix: don't pass --concurrency to the type-aware root lint pass. NODE_OPTIONS only ever helps the one (main-thread) process that actually holds the TS program; concurrency defeats it.

## `tests/ci.firebaseDeployRetry.test.ts`

- **firebase-rules-409-transient**: Regression test: the firebase deploy retry wrapper must treat the firebaserules `/releases` 409 as transient. Bug (2026-09-21): dev-paul deploys failed from 16:30Z onward, so the preview channel kept serving a three-hour-old bundle and a merged UI change (#3214) looked like it had never shipped. Every failure was the same line — `Request to https://firebaserules.googleapis.com/v1/projects/<id>/releases had HTTP Error: 409, Requested entity already exists` — and the wrapper classified it as a real error and exited without retrying. The "Deploy to Firebase Preview Channel" step runs after the backend deploy, so it was skipped on every one of those runs. The 409 is an echo, not a conflict: firebase-tools' `updateOrCreateRelease` PATCHes the existing release and, on any thrown error, falls back to POSTing a new one, which 409s precisely because the release exists. The swallowed PATCH failure is the real error. The assertions run the pattern through the script's own assignment lines and `grep -qiE`, so neither a quoting change nor a JS/ERE dialect difference can make the test pass where the deploy would fail.

## `tests/ci.firestoreRulesRelease.test.ts`

- **firebase-rules-release-updatemask**: v1 declares no updateMask query parameter on releases.patch, and an undeclared query parameter is itself a 400 — which is what the first attempt at this shipped.
- **rules-400-no-retry**: The 400 this script exists to avoid must surface immediately, not be retried.
- **rules-release-path**: Regression test: firestore.rules must reach the project through scripts/releaseFirestoreRules.mjs, not through `firebase deploy`. Bug (2026-09-21): from 16:42Z the Rules API began answering firebase-tools' release call with 400 INVALID_ARGUMENT. The CLI discards that error and POSTs a new release instead, which fails 409 ALREADY_EXISTS, so the only thing in the log was a 409 that looked like a harmless race. Thirteen consecutive deploys died there, and because the preview-channel step runs after the backend deploy, nothing reached the dev URL for four hours. The CLI sends the same request in 15.30.2, so there was no version to move to. The three calls now go through our own script, so the real status is printed. `updateMask` turned out not to be the answer, and the script walks the remaining request shapes instead. If `firestore:rules` ever goes back into the bundled `firebase deploy` targets while the CLI's release call is still refused, deploys break again in exactly the same silent way — hence this test.

## `tests/ci.functionDeleteCheck.test.ts`

- **function-delete-guard**: Guards function-delete-check.mjs: a deploy may never delete a function some codebase still exports, and after a deploy every live label must match functions/codebases.json.

## `tests/ci.functionsTestCoverage.test.ts`

- **ci-functions-tests-required**: Regression test: deploy workflows must run the functions test suite. Bug: `firebase-deploy.yml` (production) and `firebase-dev-deploy.yml` (dev preview) ran only `pnpm test` (root tests) in their test steps, skipping `pnpm -C functions test` entirely. Because the PR-validation workflow uses `pnpm run test:all` (which covers both root AND functions), broken functions tests could pass PR validation and still be deployed — they just happened not to break on any recently-merged PR. A direct push to `main` or a `workflow_dispatch` (which bypasses the PR flow completely) would deploy functions with broken tests immediately. Fix: each deploy workflow's test step must invoke `pnpm run test:all` (or otherwise ensure `pnpm -C functions run test` is executed) so functions regressions block deployment the same way they block PR merges. This test reads the YAML files as plain text and asserts the presence of the functions test invocation, providing a fast, hermetic CI-config guard that doesn't require running the workflows themselves.

## `tests/components/AssignmentArchiveCard.test.tsx`

- **widget-z-index-counter**: widget.z is a monotonically-increasing counter bumped by bringToFront on every focus/drag (see DashboardContext) — it is never reset, so it regularly exceeds small numbers over a dashboard's lifetime. The portalled menu must out-rank it using the shared Z_INDEX.popover constant, not a hardcoded value that only looks safe in isolation.

## `tests/components/ImportWizardDocument.test.tsx`

- **import-reader-not-text**: `accept` is only a hint, so a teacher can still pick a PDF there. It must reach the reader, never `file.text()`.

## `tests/components/admin/AdminCalendarFetcher.test.tsx`

- **calendar-fetcher-stable-ref**: Regression guard for Finding 2: the hourly interval effect must be set up exactly ONCE and must NOT be torn down / recreated when `ensureGoogleScope`'s identity changes (it's a useCallback whose deps include the Google token, so it churns on every ~50-min proactive token refresh). Listing it as a dependency reset the 1-hour timer before it ever fired, so the central calendar sync never ran. The fix reads it through a ref instead.

## `tests/components/admin/Organization/BuildingsView.gradeDefault.test.tsx`

- **building-grade-default**: Regression test: a new "High" (or "Middle"/"Other") building must not be saved with the "Grades served" field hardcoded to elementary's 'K-5'. `grades` drives grade-level widget filtering (buildingRecordToBuilding() in config/buildings.ts parses it, and only falls back to a Type-derived default when the string is unparseable). 'K-5' parses successfully to ['k-2', '3-5'], so an admin who creates a High school building without manually editing "Grades served" silently gets elementary-band widget filtering for that building instead of 9-12.

## `tests/components/admin/Organization/DomainsView.test.tsx`

- **domain-form-validation**: firestore.rules now rejects a non-normalized `domain`, so a shape the rule won't accept has to fail in the form rather than as permission-denied.
- **domain-lowercase**: Regression test: adding a sign-in domain must persist it lowercased. `resolveOrgIdForDomain` (functions/src/classlinkShared.ts) resolves a signed-in user's org via an EXACT Firestore string match on the `domain` field, always comparing against a lowercased candidate derived from the user's verified email/hd claim (functions/src/resolveOrgForUser.ts). If an admin types a domain with any uppercase letters in the "Add sign-in domain" form, the stored `domain` field never matches that lowercased candidate, and every real user on that domain silently fails to resolve to the organization — even though the admin panel shows the domain as added/verified. This mirrors the established "lowercase on write" pattern already used by every other admin email/domain input in this app (see BetaUsersPanel, GlobalPermissionsManager, BackgroundManager).

## `tests/components/admin/PlcRecoveryPanel.test.tsx`

- **plc-recovery-org-gating**: UI-gating + behavior tests for the admin PLC recovery panel (W4-T11). Pins the defense-in-depth gating that mirrors the rules layer: - hidden for non-admins, - hidden for admins with no resolved org, - lists ONLY same-org PLCs (cross-org PLCs and org-less legacy PLCs are never offered), plus the two recovery actions (reassign lead → adminReassignLead; dissolve → deletePlc), both confirm-gated.

## `tests/components/admin/TalkingToolConfigurationPanel.appearanceDefaults.test.tsx`

- **talking-tool-defaults-not-frozen**: Regression tests for the Appearance Defaults section: (1) the two labels must be programmatically associated with their controls (WCAG 1.3.1), and (2) touching only the colour/opacity controls must never force-write DEFAULT_TALKING_TOOL_CATEGORIES into a config that never had `categories` persisted — that would silently freeze the default stem library into Firestore as a side effect of an unrelated action.

## `tests/components/admin/TalkingToolConfigurationPanel.buildingDefaults.test.tsx`

- **widget-config-building-defaults-threading**: Regression test: the category/stem mutators must thread `buildingDefaults` through their `onChange` calls, since the parent (FeatureConfigurationPanel) replaces `config` wholesale rather than deep-merging it — a mutator that omits `buildingDefaults` silently wipes any building appearance defaults already set for this widget.

## `tests/components/admin/VideoActivityConfigurationModal.buildingCanonicalization.test.tsx`

- **building-id-canonicalize**: Regression guard: activity.buildings loaded from Firestore may still hold a legacy long-form building id (e.g. "orono-high-school") from before the Organization Buildings panel switched to short canonical ids ("high"). Toggling a building must canonicalize before comparing/writing, mirroring the fix already applied to AnalyticsManager's userList.buildings and the old setup wizard's selectedBuildings via config/buildings.ts's canonicalizeBuildingIds — otherwise the UI can never fully unassign a legacy-tagged building (see toggleBuilding in the component under test).

## `tests/components/announcements/AnnouncementOverlay.test.tsx`

- **announcement-role-resolve-gate**: The listener must fail closed during the loading window rather than open the (formerly unsafe) unscoped query. Once roleResolved flips to true the effect re-runs and subscribes with the correct scoped query.
- **announcement-orgid-null-query**: Regression (data leak): a bare where('isActive','==',true) scan has no orgId filter for Firestore to structurally enforce. Confirmed against the real Firestore emulator that this lets a foreign org's doc come back even though a direct getDoc() on that same doc is correctly denied by firestore.rules — list queries only get the isolation the rule promises when the query itself is scoped to the same field the rule branches on. where('orgId','==',null) is a real equality filter Firestore can prove safe.
- **announcement-composite-index**: isActive is checked client-side on PATH A to avoid needing a composite index (orgId + isActive would require one).
- **announcement-filter-window**: userTier resolves to 'internal' from the email domain immediately, so the listener is open and streams Orono's orgId:'orono' docs — but the membership snapshot hasn't landed yet, so useAuth().orgId is still null. The client filter must NOT hide the doc during this window, otherwise post-backfill an Orono user sees their announcement flicker off then on.
- **announcement-listener-scope**: A no-org ("free") teacher must NOT open the global listener at all. firestoreCallback stays null because the onSnapshot effect early-returns.

## `tests/components/common/AIGeneratorOverlay.escapePropagation.test.tsx`

- **escape-stoppropagation**: Regression test: AIGeneratorOverlay's Escape handler closed the AI generator panel, but never called stopPropagation(). The overlay is rendered as `children` inside the shared `Modal` primitive (via EditorModalShell, used by the Quiz/Video Activity/Mini App editors). Modal registers its own unconditional `window`-level Escape handler that calls the ancestor editor's onClose. Because AIGeneratorOverlay never stopped propagation, pressing Escape while focus was inside the "Draft with AI" panel (e.g. typing in the prompt textarea) bubbled past the overlay and ALSO triggered Modal's onClose — closing/discarding the entire editor instead of just dismissing the small AI panel. A second, more serious form of the same bug: the original fix attached its stopPropagation() call to a div-level `onKeyDown`, which only fires when focus is actually inside the overlay's DOM subtree. Nothing in AIGeneratorOverlay (or in the Video Activity editor's usage, which has no focusable field in the overlay body at all — just +/- stepper buttons the user doesn't need to touch) ever moves focus there, so the div-level handler could go its entire life without firing once. FIX: the handler is now a `document`-level `keydown` listener (mounted for the lifetime of `open`, independent of focus), matching the same fix already applied to ToolDockItem, RemoteControlMenu, ClassRosterMenu, OverflowMenu, ActiveClassChip, and ImportWizard's AI overlay for this exact bug class.

## `tests/components/common/DialogContainer.settingsExclude.test.tsx`

- **dialog-settings-panel-pointerdown**: Regression test: dialogs must not close an open widget SettingsPanel. BUG: DialogContainer portals its overlay onto document.body. SettingsPanel closes itself on any pointerdown outside its own subtree (and outside the widget), so pressing "Delete" in a confirm dialog that the settings panel had just opened closed the panel out from under the user — the schedule widget's settings window appeared to vanish (taking the user's in-progress edits with it, as far as they could tell) the moment they confirmed. FIX: the overlay carries `data-settings-exclude`, the opt-out marker SettingsPanel's click-outside handler checks with `target.closest()`.

## `tests/components/common/DraggableWindow.test.tsx`

- **keyboard-dispatch-priority**: Regression (#2430 review): DashboardView's global Escape handler always dispatches widget-keyboard-action — it can't see this component's local showConfirm state, so it must not skip the dispatch just because the widget is flipped. This exercises handleCustomKeyboard's priority chain.
- **escape-locked-widget**: Per-widget lock (widget.isLocked: true, isActiveBoardReadOnly: false): Escape is allowed to close the settings panel to prevent a UI trap where the settings panel cannot be dismissed after the widget is locked. Board-level read-only still blocks this write (see test 4 below).
- **alt-delete-single-owner**: DraggableWindow's onKeyDown must not trigger showConfirm for Alt+Delete. DashboardView's window-level handler owns this shortcut; calling it here too would enqueue a second confirm dialog.
- **react-stoppropagation-native-listeners**: Regression test for the double-confirm-dialog bug: DashboardView registers a window-level keydown handler for Alt+Delete that calls showConfirm to clear the board. DraggableWindow's React onKeyDown handler also called showConfirm for the same shortcut. Because React's e.stopPropagation() does not prevent window.addEventListener listeners from firing, pressing Alt+Delete on a focused widget triggered showConfirm twice — enqueuing two confirm dialogs back-to-back. The fix: remove the Alt+Delete branch from DraggableWindow.handleKeyDown. DashboardView owns this global shortcut; the per-widget React handler must not duplicate it.
- **widget-portal-scope**: The Pin button must NOT be inside [data-widget-portal]. The old bug put data-widget-portal on the entire pill container, which caused Escape in other window-level handlers (e.g. ActiveClassChip) to bail while the pill was visible even though focus was not in any text field.
- **widget-portal-marker**: The input must carry data-widget-portal so isEscapeFromWidgetInput in other components' window handlers recognises it as a protected text field.

## `tests/components/common/EditorModalShell.autosave.test.tsx`

- **editor-no-autosave-on-mount**: Autosave is driven by the draft moving, so a test that wants a write has to edit: mounting an editor on a record must never write it straight back.

## `tests/components/common/TypographySettings.test.tsx`

- **typography-global-sentinel**: Must NOT write the 'global' sentinel — that string is not a valid GlobalFontFamily value and must not be persisted to Firestore.
- **typography-global-sentinel**: Regression tests for TypographySettings. BUG: Clicking the "Inherit" (global) font button called updateConfig({ fontFamily: 'global' }) which wrote the literal sentinel string 'global' into the widget config. Several config types (CountdownConfig, BreathingConfig, ActivityWallConfig, etc.) type fontFamily as `GlobalFontFamily`, a union that does NOT include 'global'. Persisting 'global' to Firestore therefore violates the declared type contract. Additionally, a dead-code condition (!fontFamily && f.id === 'global') on the selected-button check was unreachable because the fontFamily destructuring default ('global') prevents fontFamily from ever being falsy. FIX: The onClick handler now writes `undefined` (clearing the override) when the user selects the "Inherit" (global) button, consistent with how other reset actions work (e.g. UniversalStyleSettings' font reset). The dead-code branch was removed from the selected-state condition.

## `tests/components/common/library/AssignmentArchiveCard.escapePropagation.test.tsx`

- **escape-stoppropagation**: Regression test: AssignmentArchiveCard's overflow menu (kebab → OverflowMenu) is portalled to document.body, outside any `.widget` DraggableWindow ancestor, but never listened for Escape at all. Pressing Escape while the menu is open left it open AND let the keydown bubble to DashboardView's global window-level Escape handler, which — finding no typing field and no `.widget` ancestor for the portal — falls back to targeting the topmost z-index widget and minimizes it. Net effect: dismissing this menu (used by the Quiz / Video Activity / Mini App in-progress and archive rows) with Escape could silently minimize an unrelated widget on the live board. FIX: the menu now listens for Escape while open, calls event.stopPropagation() before closing, matching the same fix already applied to ToolDockItem, RemoteControlMenu, ClassRosterMenu, OverflowMenu, and FolderPickerPopover for this exact bug class.

## `tests/components/common/library/FolderPickerPopover.escapePropagation.test.tsx`

- **escape-stoppropagation**: Regression test: FolderPickerPopover's Escape handler already called onClose(), but never called stopPropagation(). Because the popover is portalled to document.body (or rendered inline) outside any `.widget` DraggableWindow ancestor, the unhandled keydown continued bubbling up to DashboardView's global `window`-level Escape handler, which — finding no typing field and no `.widget` ancestor for the popover — falls back to targeting the topmost z-index widget and minimizes it. Net effect: dismissing this folder picker with Escape (used from the Quiz / Video Activity / Mini App / Guided Learning library managers) could also silently minimize an unrelated widget on the live board. FIX: the handler now calls event.stopPropagation() before invoking onClose(), matching the same fix already applied to ToolDockItem, RemoteControlMenu, ClassRosterMenu, OverflowMenu, and ActiveClassChip for this exact bug class.

## `tests/components/common/library/FolderTree.escapePropagation.test.tsx`

- **escape-stoppropagation**: Regression test: FolderRow's overflow-menu Escape handler (FolderTree.tsx) already called onOpenMenu(null) to dismiss the menu, but never called stopPropagation(). FolderSidebar/FolderTree is rendered inside the Quiz / Video Activity / Mini App / Guided Learning library managers, which live inside a `.widget` DraggableWindow. Because the handler didn't stop propagation, the unhandled keydown continued bubbling up to DashboardView's global `window`-level Escape handler, which — finding no typing field focused — dispatches a `widget-keyboard-action` targeting the focused/topmost widget, and DraggableWindow's handler for that event minimizes the widget. Net effect: dismissing a folder's actions menu with Escape could also silently minimize the whole widget on the live board. FIX: the handler now calls event.stopPropagation() before invoking onOpenMenu(null), matching the same fix already applied to ToolDockItem, RemoteControlMenu, ClassRosterMenu, OverflowMenu, ActiveClassChip, and FolderPickerPopover for this exact bug class.

## `tests/components/common/library/LibraryItemCard.escapePropagation.test.tsx`

- **escape-stoppropagation**: Regression test: LibraryItemCard's overflow menu (kebab → OverflowMenu) is portalled to document.body, outside any `.widget` DraggableWindow ancestor, but never listened for Escape at all. Pressing Escape while the menu is open left it open AND let the keydown bubble to DashboardView's global window-level Escape handler, which — finding no typing field and no `.widget` ancestor for the portal — falls back to targeting the topmost z-index widget and minimizes it. Net effect: dismissing this menu (used by the Quiz / Video Activity / Guided Learning / Mini App library managers) with Escape could silently minimize an unrelated widget on the live board. FIX: the menu now listens for Escape while open, calls event.stopPropagation() before closing, matching the same fix already applied to ToolDockItem, RemoteControlMenu, ClassRosterMenu, OverflowMenu, and FolderPickerPopover for this exact bug class.

## `tests/components/common/library/LibraryItemCard.portalResizeClose.test.tsx`

- **portal-geometry-walk**: Bug on baseline: the card's DOM ancestor chain (Modal portal -> body) never reaches hostRef.current, so `.closest()` finds nothing and no observer is ever created — this assertion fails before the fix.
- **portal-geometry-walk**: Regression test: the 2026-09-13 fix made LibraryItemCard's overflow menu close on the host widget's own geometry changes (Alt+M/Alt+R, live resize-drag) by walking up from the menu's own DOM node with `.closest('[data-draggable-window]')`. That walk only works when the card is a real DOM descendant of the widget. LibraryItemCard is also rendered inside library-browser Modals opened from a widget's front face (e.g. ActivityWall's WallLibraryModal) — Modal portals its content straight to document.body, so in the real DOM the card's ancestor chain never reaches `[data-draggable-window]` even though it does in the React tree. `.closest()` then finds nothing, the ResizeObserver guard silently no-ops, and the menu is stranded at stale coordinates on any host resize — the exact bug the 2026-09-13 fix was meant to close, just one portal deeper. FIX: thread the host element through WidgetHostContext (crosses portal boundaries, since React context follows the component tree, not the DOM tree) instead of relying solely on `.closest()`.

## `tests/components/guidedLearning/GuidedLearningStudentApp.overrideGate.test.tsx`

- **gl-student-pointer-doc-claim-gate**: M17 C3-gl regression coverage: the per-student pointer-doc override read must be gated on the `studentRole` custom claim. Anonymous/PIN joiners (the majority of GL traffic) never hold that claim, so the Firestore rule rejects the read — before the fix, every anonymous join fired a `getDoc` against `/student_assignments/{uid}/items/{sessionId}`, which failed permission-denied and was routed through `logError` on every ordinary join. SSO `studentRole` joiners are the only ones that should ever read the pointer doc.

## `tests/components/layout/AnnotationOverlay.test.tsx`

- **annotation-stamp-canvas**: The stamp written with the ink must be the canvas the ink was drawn into, not a rect the write path re-derives from `window`.

## `tests/components/layout/BoardActionsFab.test.tsx`

- **ink-layer-z-order**: Regression: the ink layer sits above the fixed chrome, so the FAB has to outrank it or Select mode leaves the zoom controls unclickable.
- **armed-tool-inert-container**: The dead pointer target had no visible affordance, so a click over the FAB just drew an ink dot and read as a broken control. aria-disabled on a generic div is ignored and pointer-events:none leaves the buttons keyboard-operable, so the container is marked inert instead.

## `tests/components/layout/BoardNavFab.test.tsx`

- **ink-layer-z-order**: Regression: the ink layer paints above the fixed chrome, so this FAB has to outrank it or Select mode leaves board navigation unclickable.

## `tests/components/layout/DashboardView.test.tsx`

- **ink-layer-stacking**: A maximized widget carries Z_INDEX.maximized, a bigger number than the ink layer's — but it is trapped inside the zoom surface's transform (its own stacking context), so the later sibling still paints above it.
- **toast-accessibility**: Toast accessibility: the ToastContainer must expose live-region roles so screen readers announce toasts (assertive for errors, polite otherwise) and provide an explicit Dismiss control so SR/keyboard users can close a toast before it auto-dismisses.

## `tests/components/layout/Dock.test.tsx`

- **ink-layer-z-order**: Regression: the ink layer sits above the fixed chrome, so the dock has to outrank it or Select mode leaves every dock button unclickable.
- **armed-tool-inert-container**: The dead pointer target had no visible affordance, so a click just drew an ink dot and read as a broken dock. aria-disabled on a generic div is ignored and pointer-events:none leaves the buttons keyboard-operable, so the container is marked inert instead.
- **paste-guard-typing-fields**: ── Regression: handlePaste guard missing 'SELECT' ──────────────────────── Bug: The isTypingField guard in handlePaste checked only INPUT and TEXTAREA (plus isContentEditable), but omitted SELECT. Every other keyboard/paste guard in the codebase includes SELECT: DashboardView.tsx – lines 1220-1222 SettingsPanel.tsx – lines 170-173 Consequence: pasting while a <select> element has focus fires the global paste handler, which tries to interpret clipboard text as a widget-creation command. Because SELECT elements receive paste events that bubble to window, this causes accidental widget creation or smart-paste modal display when the user is merely interacting with a dropdown. Fix: add 'SELECT' to the tagName array so the guard is consistent with the rest of the codebase.

## `tests/components/quiz/PublishedScoreReview.annotations.test.tsx`

- **annotations-ms-offsets**: INT-B5: audio timeline comments share the `annotations` field but index milliseconds into a take. Anchoring them here highlights arbitrary text.

## `tests/components/quiz/QuizStudentApp.excludedJoinGate.test.tsx`

- **quiz-excluded-student-join**: An SSO student the teacher skipped must never reach `joinQuizSession` — a response doc created before the pointer resolves is a skipped student enrolled in the assignment anyway.

## `tests/components/quiz/QuizStudentApp.multiAnswer.test.tsx`

- **firebase-auth-hydration-race**: QuizStudentApp awaits this before checking `currentUser` to avoid racing Firebase Auth's IndexedDB hydration. Tests control `currentUser` synchronously, so resolving immediately is correct.

## `tests/components/quiz/QuizStudentApp.override.test.tsx`

- **quiz-hidden-option-text-translation**: 'q2-incorrect-2' duplicates the correct answer's text — hiding by text would take the key down with it, so translation refuses it.

## `tests/components/quiz/QuizStudentApp.paperWritten.test.tsx`

- **firebase-auth-hydration-race**: QuizStudentApp awaits this before checking `currentUser` to avoid racing Firebase Auth's IndexedDB hydration. Tests control `currentUser` synchronously, so resolving immediately is correct.

## `tests/components/quiz/QuizStudentApp.publishedResults.test.tsx`

- **watermark-name-precedence**: The Classroom studentRole session has no displayName, so the add-on passes the roster/userinfo name down. The override must win over the auth displayName ("Test Student" from beforeEach) so the watermark identifies the actual student.
- **quiz-published-results-gate**: Coverage for the "published results on a still-active session" gate in QuizStudentApp (QuizJoinFlow). A Google Classroom attachment runs self-paced, so the session never transitions to 'ended' — without this gate a completed student is stranded on the "waiting for the teacher to end the quiz" screen and can never see a score the teacher already published. The gate (paraphrased): when status==='active' && myResponse is completed (or at the attempt cap), render PublishedScoreReview iff the teacher has published (scoreVisibility !== 'none') AND the response is actually completed; otherwise fall back to QuizSubmittedWaitScreen. Discriminators: PublishedScoreReview renders <h1>Your Results</h1>; QuizSubmittedWaitScreen renders <h1>Quiz Submitted!</h1>.

## `tests/components/quiz/QuizStudentApp.questionTimeout.test.tsx`

- **firebase-auth-hydration-race**: QuizStudentApp awaits this before checking `currentUser` to avoid racing Firebase Auth's IndexedDB hydration. Tests control `currentUser` synchronously, so resolving immediately is correct.

## `tests/components/quiz/QuizStudentApp.recordingGate.test.tsx`

- **quiz-media-gate-session-marker**: The media gate reaches `/quiz` — a route with no AuthProvider — only as `session.mediaResponseEnabled`. A question that still carries a `recording` block on a session without the marker must fall back to its ordinary answer UI rather than mounting capture.

## `tests/components/quiz/QuizStudentApp.sections.test.tsx`

- **firebase-auth-hydration-race**: QuizStudentApp awaits this before checking `currentUser` to avoid racing Firebase Auth's IndexedDB hydration. Tests control `currentUser` synchronously, so resolving immediately is correct.

## `tests/components/quiz/QuizStudentApp.selfPaced.test.tsx`

- **quiz-blank-submit-clobber**: Tap NEXT without typing. The cache has no entry for this question, so we must advance without writing — a blank explicit submit here would clobber a saved essay that simply hasn't echoed back yet.
- **quiz-answer-cache-touched**: StructuredQuestionInput remounts per question and its mount effect re-emits the seeded answer through onAnswerChange. If that no-op re-emit reached setCacheForCurrent it would mark the never-edited question touched, freezing out the seed-from-server refresh — so a later resync to a newer saved value would be ignored and the autosave would write the stale draft back over it. The re-emit guard skips it, keeping the question untouched and seed-tracked.
- **firebase-auth-hydration-race**: QuizStudentApp awaits this before checking `currentUser` to avoid racing Firebase Auth's IndexedDB hydration. Tests control `currentUser` synchronously, so resolving immediately is correct.
- **sso-response-doc-keyed-by-uid**: Component-level coverage for the self-paced (student-paced) quiz flow in QuizStudentApp. Covers the unified NEXT/SUBMIT button (post-04b4c8de), back-navigation, and the SSO listener-fast race that previously forced students to click NEXT twice. The race we pin down: SSO students' response doc is keyed by `auth.uid`, so the Firestore `onSnapshot` listener fires from the local optimistic write _before_ `setLocalIndex` advances inside `handleSubmitAndAdvance`. A naive state-reset block would briefly set `submitted=true` on the still- current question, swapping the button to the "NEXT QUESTION" timeout fallback (which only bumps the index — no save) and forcing a second tap. The fix: skip the `submitted` reset while a submit is in flight.

## `tests/components/quiz/QuizStudentApp.ssoAutoJoin.test.tsx`

- **firebase-auth-hydration-race**: The bug we are guarding against: signInAnonymously must NOT be called when an SSO user is about to hydrate from IndexedDB. If this assertion ever fails, the race has regressed and SSO students will see the PIN form again.

## `tests/components/quiz/QuizStudentApp.stopCheckpoint.test.tsx`

- **firebase-auth-hydration-race**: QuizStudentApp awaits this before checking `currentUser` to avoid racing Firebase Auth's IndexedDB hydration. Tests control `currentUser` synchronously, so resolving immediately is correct.

## `tests/components/quiz/QuizStudentApp.submitFailure.test.tsx`

- **firebase-auth-hydration-race**: QuizStudentApp awaits this before checking `currentUser` to avoid racing Firebase Auth's IndexedDB hydration. Tests control `currentUser` synchronously, so resolving immediately is correct.

## `tests/components/quiz/QuizStudentApp.wordLimit.test.tsx`

- **firebase-auth-hydration-race**: QuizStudentApp awaits this before checking `currentUser` to avoid racing Firebase Auth's IndexedDB hydration. Tests control `currentUser` synchronously, so resolving immediately is correct.

## `tests/components/quiz/ResponsePlaybackCard.test.tsx`

- **playback-terminal-copy**: INT-B7: the archive retries on its own, so the student copy must not say the recording is gone. Terminal wording belongs to `'lost'` only.

## `tests/components/quizImportAdapterReader.test.ts`

- **quiz-import-picture-scope**: Which pictures the review table is allowed to offer (D14). Once a teacher can link a picture to a question by id, a leftover set from an earlier read is not dead state — it can put an unrelated image from the teacher's Drive onto a question in a quiz that never had pictures at all.
- **quiz-import-answer-key-photo**: Losing a whole read because the key was a photo would be worse than creating the quiz with the answers the test itself printed.

## `tests/components/quizStudentAnswerRoundTrip.test.tsx`

- **quiz-answer-canonical-boundary**: The Spanish student picks the same slot, reads a Spanish label, and the boundary converts it back before anything reaches Firestore.

## `tests/components/subs/ReadOnlySticker.test.tsx`

- **sub-readonly-sticker**: The wrapper is what disables interactions — DraggableSticker itself does not honour `isActiveBoardReadOnly`, so the lock has to come from this wrapper. If a future change drops the inline style or moves it onto the child, subs would regain drag/resize on stickers.

## `tests/components/subs/SubCollectionBoardScreen.test.tsx`

- **sub-share-content-version**: Bundled content is cached per version, so the provider has to be told the new one or the sub keeps seeing pre-push drawings.
- **sub-board-reload-cancel**: The reload's read is cancelled when the sub navigates away, so leaving a pending accept alive would let it complete on a later visit and replace boards the sub has worked on in between.
- **sub-board-reseed-on-version-accept**: A network blip must not cost the sub their work: accepting a version whose read never arrived would re-key the board and reseed it from the frozen copy with nothing new to show.
- **sub-board-reread-preserve**: The provider keeps widgets per board, but the background, display settings and viewport size come from the share doc, so serving a fresh read to a board the sub has already worked in would re-dress it around their own work without them accepting anything.
- **sub-board-session-state**: The provider holds every board's session state, so dropping back to a full-screen spinner mid-walk would throw the sub's work away (plan D3).

## `tests/components/subs/SubsDashboardProvider.test.tsx`

- **sub-share-student-names**: Board snapshots reach Firestore scrubbed of student names, so the roster a widget shows comes from the share's Drive names file (plan §3.4).

## `tests/components/videoActivity/VideoActivityStudentApp.excludedJoinGate.test.tsx`

- **va-excluded-join-gate**: The VA SSO auto-join must wait for the pointer to resolve and must never join for a skipped student — otherwise the response doc is created before the render-time exclusion gate ever runs.

## `tests/components/widgets/CustomWidget/subShare.test.tsx`

- **sub-custom-widget-bundled-definition**: A substitute cannot read a beta-gated custom_widgets doc, so subscribing would render the widget empty; the bundled definition is what it must use.

## `tests/components/widgets/DrawingWidget/exportCanvas.test.ts`

- **drawing-export-image-cache**: Without the shared cache, `preloadImages` would allocate Image elements that get GC'd before the offscreen paint runs, and the export's offscreen renderImage call would see "still loading" and skip the image entirely.

## `tests/components/widgets/DrawingWidget/useCommandStack.test.ts`

- **command-stack-ref-undo**: Synchronous double undo — emulates Cmd+Z auto-repeat in one tick. Without the ref-based fix, both calls would share a stale closure `objects = [a,b,c]` and a stale closure `cmd = add C`, producing two onObjectsChange calls with the SAME reversed value [a,b] while past/future still chained correctly (past=[add A], future=[add C, add B]).

## `tests/components/widgets/DrawingWidget/useDrawingObjectsDoc.test.ts`

- **sub-share-drawing-storage**: Inside a sub share the strokes are the teacher's, bundled at share time, and the sub is a different signed-in user — so the ordinary path would read an empty canvas from the sub's own account and write their strokes there, where they outlive the share.

## `tests/components/widgets/DrawingWidget/useSubShareDrawingObjects.test.tsx`

- **sub-share-strokes-per-page**: Nothing the sub draws is persisted anywhere, so a single slot would drop their work the moment they flipped a page and came back to it.
- **sub-share-drawing-ownership**: The sub is a different signed-in user: their strokes would otherwise land in their own account, outlive the share and survive Reset.

## `tests/components/widgets/GuidedLearningEditor.escape.portal.test.tsx`

- **portal-escape-propagation**: Reproduces the real DraggableWindow nesting: the editor renders inside the widget settings panel, whose wrapper has an onKeyDown that closes the panel on Escape. createPortal preserves React-tree bubbling, so without e.stopPropagation() in the popover handler the Escape reaches this ancestor and closes the whole panel along with the popover.

## `tests/components/widgets/GuidedLearningManager.moveToFolder.test.tsx`

- **gl-folder-id-prefix**: Regression test: the row kebab's "Move to folder" picker hands the folder picker an unprefixed set id, so routing it through the drop handler (which requires a "personal:" prefix) silently dropped every move.

## `tests/components/widgets/GuidedLearningWidget.onAssign.test.tsx`

- **gl-cf-targeting-gate**: M17 §5 B3 — GuidedLearningWidget's real assign wiring (`performAssign`). Mirrors the VideoActivityWidget onAssign fix (origin/m17/b3-va, commit 45ad9a1c): the CF is called ONLY when `targetMode === 'students'` — a class-wide assignment, even with a Schedule window set, must make zero `setAssignmentTargetsV1` calls, since window fields already land on the session/assignment docs via `createSession`/`createAssignment`.

## `tests/components/widgets/MiniAppWidget.assign.composition.test.ts`

- **assign-targets-sole-writer**: Mirrors the exact keys the Widget writes onto the assignment doc via `createAssignment` (spec §2a: `setAssignmentTargetsV1` is the sole writer of the resolved `targetStudents` set).

## `tests/components/widgets/QuizAssignmentSettingsModal.test.tsx`

- **quiz-assignment-roster-targeting**: rosterIds: [] means "no classes selected" and must NOT fall through to name-matching periodNames — even when periodNames is non-empty (e.g. a legacy field left on a doc whose targeting was later cleared).

## `tests/components/widgets/QuizResults.regenerate.test.tsx`

- **plc-sheet-url-persist**: Recovery path: PLC's stale URL was cleared, a fresh sheet was created and shared, and the canonical URL was persisted to BOTH the PLC's /plcs/{id} doc (via onPlcSheetUrlReplaced) AND the assignment's /quiz_assignments/{id} doc (via onExportUrlSaved). The latter is the bug this test guards: without it, a reload rehydrates from the stale URL and the 404→regenerate cycle repeats forever.

## `tests/components/widgets/QuizResults.schemaMismatch.test.tsx`

- **quiz-export-recovery-no-persist**: Crucial: the recovery export must NOT persist via onExportUrlSaved. That callback writes to the assignment doc's PLC export URL; the recovery sheet is a personal Drive doc for manual merge and should not become the assignment's canonical export. Without this guard the next session rehydrates with the wrong URL and re-fires the recovery loop.

## `tests/components/widgets/QuizResults.soloReExport.test.tsx`

- **quiz-export-url-persistence-on-failure**: The previous-URL persistence callback must NOT fire on failure — otherwise the teacher's OPEN SHEET link would point at a sheet that never came to exist.
- **solo-export-drive-file-scope**: Solo export creates a NEW sheet → it must request the non-sensitive `drive.file` scope, NOT `spreadsheets`. This keeps the export off the sensitive-scope verification/100-user-cap path.

## `tests/components/widgets/QuizWidget.assign.composition.test.ts`

- **assign-targets-sole-writer**: Mirrors the exact keys the Widget writes onto the assignment doc (spec §2a: `setAssignmentTargetsV1` is the sole writer of the resolved `targetStudents` set).
- **due-date-local-end-of-day**: Use local end-of-day (matching dueInputsToEpoch output) so dueAtHasTime:true is paired with the correct epoch — a UTC midnight value here would be the exact combination splitDueAtToInputs misinterprets on read-back.

## `tests/components/widgets/RandomWidget.test.tsx`

- **random-widget-placeholder-font-sizing**: A roster with a 1-letter name has maxWordLength=1, but with no lastResult the formula must size the placeholder ("Ready?", 6 chars) based on PLACEHOLDER_LENGTH — NOT the roster max — otherwise a 1-letter roster would oversize the placeholder and overflow. round(75/6) = 13 → 'min(13cqw, 60cqh)'.

## `tests/components/widgets/ScreenCaptureModal.portal.test.tsx`

- **draggable-portal-escape**: DraggableWindow's title-edit input is portaled to document.body and has data-widget-portal="" directly on the <input> element — it is NOT inside [data-draggable-window] in the DOM. The guard must recognise it as a foreign portal and yield, rather than closing the modal.
- **widget-portal-escape-guard**: The portal div must carry data-widget-portal so that other components' isEscapeFromWidgetInput guards bail when focus is inside this modal.

## `tests/components/widgets/SpecialistSchedule/utils.test.ts`

- **specialist-schedule-time-fallback**: Regression for `||` vs `??`: with `??`, '' would be passed to parseTime and return -1, hiding the valid startTime fallback. With `||`, the empty-string endTime is skipped and startTime drives the result.

## `tests/components/widgets/VideoActivityWidget.onAssign.test.tsx`

- **va-config-assigned-activity**: The widget's config has to remember which activity it assigned, the way the Quiz widget's does: it is the only record of what this widget is showing once the modal closes, and a substitute share reads it.
- **va-assign-targets-sole-writer**: M17 §5 B3 — VideoActivityWidget's real `onAssign` wiring (not the pure-composition VideoActivityManager.assign.test.tsx). Exercises the actual handler passed to <VideoActivityManager onAssign={...}> for the canonical rules unified across the B3 PRs: - the client never writes `targetMode`/`targetStudents` to the assignment doc — `setAssignmentTargetsV1` is the sole writer - the CF is called ONLY when `targetMode === 'students'` — a class-wide assignment with a Schedule window makes zero CF calls - on CF failure, a clear "created but targeting failed" toast with a retry action is shown instead of the default success toast - on CF success, `targetSkippedCount` (a plain number) is persisted onto the teacher's own assignment doc

## `tests/config/googlePickerZIndex.test.ts`

- **google-picker-zindex**: The Google Picker mounts on <body> at its own z-index, so any modal layer raised above it strands the picker behind the modal's click-blocking backdrop.

## `tests/config/subLaunchAsTeacher.test.ts`

- **sub-launch-as-teacher-flag**: Anything but a literal `true` has to read as off: a half-written or malformed doc must not hand a substitute the teacher's account.

## `tests/context/AuthContext.canAccessFeatureAnonymousJoin.test.tsx`

- **feature-missing-doc-public**: missingDocPublic: true — until an admin creates a restricting doc, every teacher keeps the no-sign-in join link exactly as before.

## `tests/context/AuthContext.canAccessFeaturePersonalSpotify.test.tsx`

- **personal-spotify-default-off**: Default-off. Deploying without seeding the permission doc must leave teachers without the source toggle — protects misconfigured OAuth deployments from surfacing a broken Connect button.

## `tests/context/AuthContext.deactivation.test.tsx`

- **deactivation-sticky-lockout**: M1 full sign-in lockout: when the org-member snapshot reports `status === 'inactive'`, AuthContext latches the sticky `accessDeactivated` flag. The consumer (AuthenticatedApp) signs the user out and shows the DeactivatedScreen; these tests assert the AuthContext half of that contract: - inactive member → accessDeactivated flips true - active member → accessDeactivated stays false - signInWithGoogle → clears the sticky flag for a fresh attempt Mirrors the harness in AuthContext.membershipError.test.tsx.

## `tests/context/AuthContext.ensureGoogleScope.test.tsx`

- **google-scope-union-no-strip**: A later background refresh must request ONLY drive.file — the un-granted spreadsheets scope must NOT be in the request, or the union silent re-mint could fail and strip drive.file.
- **google-on-demand-scope-add-on-success**: The on-demand scope is never granted (silent denied, no interactive). With ADD-ON-SUCCESS-ONLY the scope is never added to onDemandScopesRef on a miss, so NO refresh path — neither the explicit one below nor any background startup/proactive refresh — can ever request it. DETERMINISM: this is the load-bearing property. We assert the invariant over EVERY captured refresh scope (the explicit `refreshGoogleToken(true)` PLUS any background poll-driven refresh that happens to fire): none may contain `spreadsheets`, all must contain `drive.file`. Because the source fix makes a missed scope literally unreachable by any refresh, the assertion holds no matter how the background refresh interleaves on CI — there is no timing window in which a poisoned scope could appear.
- **google-scope-union-no-strip**: Every GIS request made FROM the refresh onward must still carry BOTH scopes. Asserting over the post-grant slice (not just the LAST captured entry) is robust to the startup silent-refresh poll interleaving on CI timing — once the scope is granted the ref holds it, so EVERY subsequent refresh (explicit or background) re-mints the union, never a stripped drive.file-only token.
- **on-demand-scope-maintained-on-refresh**: 2. A proactive/startup refresh must MAINTAIN the on-demand scope rather than stripping it back to drive.file-only.
- **google-scope-union-no-strip**: The create-new Sheets paths (results export, templates) and the Picker import request `drive.file` — which every minted token already carries — so they must NEVER trigger a consent popup. Prove it: seed an existing, unexpired token and stub GIS to DENY every request. The ONLY way ensureGoogleScope can then return non-null is the login-scope early-return (any GIS roundtrip would be denied → null).
- **google-scope-union-no-strip**: CRITICAL (zero-prompt guarantee): the bare 'spreadsheets' key is normalized to the FULLY-QUALIFIED scope URL before reaching GIS, or the silent re-mint would never match an existing grant. CRITICAL (no-strip): the request is the UNION of drive.file + spreadsheets, NOT spreadsheets alone — a spreadsheets-only token would strip drive.file and break the Picker/Drive when persisted as the shared token.

## `tests/context/AuthContext.getAssignmentMode.test.tsx`

- **assignment-mode-unknown-value-default**: Simulate a future client writing a value this client doesn't know (e.g., a hypothetical 'review-only'). The default must be safe — the alternative would be silently muting submissions on a client that doesn't yet understand the new mode.
- **assignment-mode-fail-closed**: Tests `useAuth().getAssignmentMode(widget)` — the helper every consumer of the assignment-modes feature relies on. The contract is "fail closed to 'submissions'": legacy clients without a permission doc, or with a malformed config, must default to the safe-for-everyone behavior so an admin oversight never accidentally suppresses submissions.

## `tests/context/AuthContext.lastActiveThrottle.test.ts`

- **last-active-stamp-on-success**: Critical: check alone must NOT stamp — callers stamp only on success.

## `tests/context/AuthContext.offlineGrant.test.tsx`

- **offline-grant-consent-prompt**: A network blip must not prompt for consent — teachers who learn to dismiss this card will dismiss it when it finally matters.

## `tests/context/AuthContext.quizMonitorPrefs.test.tsx`

- **quiz-monitor-prefs-type-guard**: Without the type guard, any string would be assigned and then leak into the QuizLiveMonitor render path (which does a switch over 'percent' | 'count' | 'hidden' and would pick a no-op branch). The guard must drop unknown values and fall back to the default.

## `tests/context/AuthContext.userTier.test.tsx`

- **userTier-external-classification**: The decisive zero-change guard. A brand-new / not-yet-backfilled Orono teacher has no `members/{email}` doc yet, so membership resolves with orgId=null — but their email DOMAIN still derives userTier='internal'. The `userTier === 'free'` condition keeps them OUT of the external bucket, so their org surfaces are never hidden even before a member doc exists. Without that guard, orgId===null alone would wrongly classify them external and hide My PLCs / My Building(s) / etc. — a real regression.
- **userTier-gate-isExternalUser**: The org-resolver callable never settles, so `subscribeToMembership` is never reached and `membershipResolved` stays false — the in-flight loading window. An Orono member sits here briefly on every load, and `isExternalUser` must stay false the whole time so their org surfaces (My PLCs / My Building(s)) never blink off. `hasOrg` is also false here because `orgId` hasn't resolved yet — which is exactly why callers must prefer `isExternalUser` over `!hasOrg` to gate org-only UI. A promise that never settles — keeps the membership effect mid-resolve.
- **default-min-tier-missing-doc**: An admin-persisted doc with no `minTier` is authoritative and imposes no floor — the in-code `defaultMinTier` applies ONLY to the missing-doc path, so a real doc without minTier stays unrestricted even for free.
- **default-min-tier-missing-doc**: W5 / wide-distro Phase 3: Google-API-backed features carry an in-code `defaultMinTier: 'org'`, so the missing-doc path now denies free-tier users without an admin authoring a doc.

## `tests/context/CustomWidgetsContext.buildingCanonicalization.test.tsx`

- **building-id-canonicalization**: Regression guard: a custom widget doc's `buildings` array may still hold a legacy long-form building id (e.g. "orono-high-school") from before the short canonical id migration (see config/buildings.ts BUILDING_ID_ALIASES). The admin's WidgetMetaEditor already canonicalizes on write, but a doc saved before that existed (or never re-toggled) keeps the legacy id. selectedBuildings on the auth side is always canonical post-load, so comparing a raw legacy `buildings` entry against it directly never matches, and the widget silently disappears from every teacher's dashboard/dock in that building.

## `tests/context/StudentAuthContext.test.tsx`

- **student-claim-validation**: Tests for StudentAuthContext — claim-validation paths. The risky path is `extractStudentClaims`: a regression that accepts a token missing `classIds`, missing `studentRole`, or with a non-string `orgId` would silently bypass every Firestore-rules class-scoping test by giving the student access to their own pseudonym writes with no class scoping. These tests guard each rejection branch. The provider relies on `firebase/auth.onIdTokenChanged` for both initial sign-in and subsequent token-refresh re-validation, so we mock it here and capture the registered listener so individual tests can drive it.

## `tests/context/plcPresence.test.tsx`

- **plc-presence-section-ids**: A pre-Wave-4 client could still report the old section ids; the unified IA (Decision 4.5) collapses both onto `assessments`.

## `tests/guidedLearningNoHardcodedEnglish.test.ts`

- **tour-light-chrome-contrast**: Light-chrome cards and bars (TOUR_LIGHT_CHROME.md) are white, where slate-500/600 text passes AA.

## `tests/hooks/publishGrading.rescoreReveals.test.ts`

- **publish-grading-rescore-reveals**: A rescore reveals only what the teacher published, never verdicts or key fields a student planted (security PD2S, TkJFTZ).

## `tests/hooks/useAssignmentPseudonymsMulti.test.ts`

- **pseudonyms-partial-resolution**: Tests for `useAssignmentPseudonymsMulti` — partial-resolution behavior. The whole point of the recent hardening was that a single failing classId must NOT zero out the merged name map for the surviving classes. The `Promise.allSettled` + `.catch` chain is the only thing standing between "one revoked share" and "every student exported as 'Student'" — these tests lock that contract.

## `tests/hooks/useFlashcardAssignments.periodAccess.test.ts`

- **flashcard-period-access-doc-lifecycle**: Per-period Flashcards assignments: the cards move to content/cards in the create batch, and a delete removes that doc on its own before the session, since no rule can reach it after.

## `tests/hooks/useGuidedLearningAssignments.periodAccess.test.ts`

- **guided-learning-assignment-delete-order**: Per-period GL assignments: the hub mirror carries the gate, and a delete removes the content doc first, on its own, since no rule can reach it once the session is gone.

## `tests/hooks/useGuidedLearningAssignments.publishScoreDedup.test.ts`

- **guided-learning-step-first-wins-dedupe**: Distinct from the "duplicate answer" suite above: here `glData.steps` itself (the canonical set, not a response's `answers` array) carries the same step id twice with a DIFFERING correctAnswer — the shape of a Drive-sync/arrayUnion race on the set doc. `createSession` serves students the FIRST occurrence via `dedupeStepsById` (first-wins), so grading at publish time must resolve the same occurrence or it silently scores the student against a question they were never served. Mirrors the bug fixed for Quiz/VA in #3327 (`buildResponseGradingContext`).

## `tests/hooks/useMiniAppSession.test.ts`

- **assignment-targets-sole-writer**: M17 B3 — assignment-level schedule window. `individualTargeting` is written only by `setAssignmentTargetsV1` (spec §2a), never client-side.

## `tests/hooks/usePlcAssignmentIndex.test.ts`

- **plc-assignment-mirror-fire-and-forget**: Must NOT reject — the canonical pause/resume/deactivate calls never block on the mirror. A `not-found` here is benign (entry was deleted between the canonical write and this mirror), so logError + swallow is the correct posture.
- **plc-assignment-mirror-fire-and-forget**: Must NOT reject — the canonical fire-and-forget contract from useQuizAssignments.createAssignment relies on this. If this assertion ever fails, the assign action would block on the index write and slow down the user's "Assign" tap.
- **plc-parse-coerce-not-drop**: Garbage status string — must be coerced rather than dropping the row, so a corrupt write doesn't hide it from the dashboard. 'active' is the safe default (surfaces under In-progress so the owner notices).

## `tests/hooks/usePlcAssignments.test.ts`

- **plc-assignment-mirror-fire-and-forget**: The canonical assignment write in `useQuizAssignments.createAssignment` already committed by the time this helper is called. Rejecting here would surface as an unhandled-promise rejection because the call site uses `void writePlcAssignmentTemplate(...)`. The helper must log + swallow so the create flow stays fast.
- **plc-parse-coerce-not-drop**: Garbage mode — must be coerced rather than dropping the row, so a corrupt write doesn't hide it from Library.

## `tests/hooks/usePlcNotes.test.ts`

- **plc-notes-patch-only**: `title` must NOT appear — patch-only contract avoids reverting a teammate's concurrent title edit from stale local state.
- **plc-notes-versioned-write**: updateNote sends a SINGLE non-transactional updateDoc carrying `version: expectedVersion + 1` computed from the LOADED base (Decision 2.4) — deliberately NOT a transaction (which would re-read + recompute latest+1 on retry and silently overwrite a teammate). The rule rejects a stale base, and the client normalizes that rejection to PlcNoteVersionConflictError.

## `tests/hooks/usePlcQuizzes.test.ts`

- **plc-quiz-patch-identity-fields**: Identity / attribution fields must NOT appear in the patch — the rules pin them immutable, and the parser is the only thing that ever surfaces them locally.
- **firestore-undefined-omit**: --------------------------------------------------------------------------- usePlcQuizzes - run-settings write path (runSettingsFields) --------------------------------------------------------------------------- Writing `undefined` to Firestore throws, so the optional run-settings fields must be OMITTED when absent. `attemptLimit: null` (= unlimited) is meaningful and must survive. Exercised through shareQuizWithPlc / writePlcQuizEntry, which both spread runSettingsFields() into the doc.

## `tests/hooks/usePlcResources.test.ts`

- **plc-resources-listen-cap**: The unbounded admin curation listen is capped so it can't stream the entire collection. `orderBy('createdAt','desc')` keeps the truncation deterministic (the newest N).

## `tests/hooks/usePlcUnread.test.ts`

- **plc-unread-mention-scope**: Per-mention events are private notifications for the mentioned member only — counting them for everyone is the "per-event spam" Decision 2.3 forbids.

## `tests/hooks/usePlcs.test.ts`

- **plcs-org-admin-query-scope**: A non-super admin's rules branch requires isOrgMember(resource.data.orgId), which Firestore can only prove for a query filtered on orgId — the site-wide unfiltered listen above is authorized for a super admin only.
- **plc-resources-listen-cap**: The unbounded admin listen is capped so it can't stream the entire collection. F21: we do NOT `orderBy('name')` on the server (that would add an index dependency); the snapshot handler sorts by name client-side instead, so the query relies only on the automatic `__name__` index.
- **plcs-admin-unfiltered-query**: Admin-mode tests below need a caller isSuperAdminActor() accepts, since the unfiltered "browse every PLC" query is now only authorized for a genuine site-wide super admin (see the org-scoped admin describe block further down for the non-super building_admin variant).

## `tests/hooks/usePresetSubEmails.test.ts`

- **preset-sub-email-normalization**: Regression: consumers (ShareLinkCreatorModal, ShareCollectionLinkCreator Modal) each re-implemented trim().toLowerCase() at 4 separate call sites and repeatedly missed one of them across several review rounds — a space-padded or mixed-case Firestore preset would pass validation but leave a chip stuck "enabled" after being added, render with visible whitespace, or collide on its React key. Normalizing once here, at the single source every consumer reads from, makes every consumer trivially correct instead of needing the same fix copy-pasted in 4 places.

## `tests/hooks/usePreviewMode.test.ts`

- **preview-mode-strictmode-purity**: StrictMode double-invokes useState initializers in dev to surface accidental impurities. The hook's initializer is pure (a plain read); the side effect lives in useLayoutEffect, which is idempotent under re-fire. Both invariants must hold for the production behavior to survive StrictMode dev tooling.

## `tests/hooks/useProjectGrades.test.ts`

- **project-grades-member-overrides**: Per-member overrides live in their own docs, never on the grade every member reads.

## `tests/hooks/useQuizAssignments.publishLocalizedFib.test.ts`

- **quiz-localized-fib-grading-locale**: The teacher-side override is what names the served locale; the response's own `locale` field is client-asserted and must never widen grading.

## `tests/hooks/useQuizAssignments.publishProtection.test.ts`

- **quiz-protection-wipe-on-republish**: Older publish callers won't supply protection. Re-publishing without protection must wipe any prior protection settings rather than silently leaving the stale values in place. `deleteField()` is the Firestore sentinel that removes a field; we test for the test-only marker the firebase/firestore mock returns.
- **quiz-protection-session-mirror**: The student app only reads the session doc, so the protection settings MUST mirror onto the session — otherwise watermark + tab-warning configuration is invisible to students. The teacher's archive view reads the assignment doc, so it lives there too.

## `tests/hooks/useQuizAssignments.publishScoreDedup.test.ts`

- **quiz-take-index-precedence**: Take 1 is wrong but must win because takeIndex outranks correctness, even though take 0 (correct) appears second in the array.

## `tests/hooks/useQuizAssignments.publishSubsetDenominator.test.ts`

- **quiz-served-subset-denominator**: The live map no longer has the student — only the response doc's served-subset snapshot proves what they were actually asked.

## `tests/hooks/useQuizAssignments.test.ts`

- **quiz-tennessen-notice-strip**: Recorded answers are a self-paced feature: a teacher-paced session has no per-student submit, so the Tennessen notice's "cannot be submitted" promise would be false there. Strip the block regardless of the gate.
- **quiz-question-dedup**: Drive-sync duplication or arrayUnion races can write the same question id twice into `quiz.questions` (see quizMaxPoints.test.ts). Without a dedup guard here, the duplicate is shown to the student TWICE and totalQuestions over-counts it, unlike every other question-consuming path in this codebase (quizMaxPoints, buildQuizClassroomGradeEntries, the publish-score path below) which already dedupes by id.
- **quiz-sheet-url-trusted-prefix**: --------------------------------------------------------------------------- createAssignment — PLC dashboard index side effect --------------------------------------------------------------------------- When the new assignment opts into PLC mode (`settings.plc` is present), `createAssignment` writes a snapshot under `plcs/{plcId}/assignment_index` so every PLC member sees the assignment on the PLC Dashboard's Completed Assignments tab. These tests pin the contract: - The write fires only when `settings.plc` is set (no PLC linkage = no index churn for solo assignments). - The payload carries the assignment id (matches the source doc), the per-assignment Google Sheets URL (which the security rule validates against the trusted docs.google.com/spreadsheets prefix), and a snapshot of the owner's identity from `auth.currentUser`. We mock `writePlcAssignmentIndexEntry` rather than hitting Firestore so the assertions describe the integration boundary, not the helper's internals. The helper itself is tested separately in `tests/hooks/usePlcAssignmentIndex.test.ts`.
- **quiz-publication-fields-both-required**: `scorePublishedAt` must mirror onto the session doc — the student's `parsePublicationFields` rule requires BOTH fields, and the student listener only sees the session doc. Skipping this mirror leaves every student stuck on "Not graded".
- **quiz-media-marker-session-source**: The assignment doc predates the mediaResponseEnabled mirror entirely (undefined, not false) — the session doc is the only place recording history survives, so it must be consulted before the marker is wiped.
- **quiz-media-marker-delete**: Deleting the marker here hid the grader, withheld the score and denied playback for takes the student already committed.
- **firestore-undefined-delete-field**: Firestore is initialized with `ignoreUndefinedProperties: true`, so a raw `{ plc: undefined }` patch would be silently dropped on the wire and the existing `plc` field would stay on the doc. The hook must translate explicit-undefined into the deleteField() sentinel.
- **plc-share-import-linkage-security**: Security #16: the linkage comes from the importer's live PLC, never the share's sheet or roster.
- **quiz-batch-update-order**: Order invariant: every response-doc batch.update must precede the session-doc batch.update. If a refactor reverses the order, a cron tick between the flip and the refresh would force- finalize the very students the refresh is meant to protect.

## `tests/hooks/useQuizSession.gradeAnswer.test.ts`

- **written-answer-empty-markup**: A bare .trim() would read the markup as an attempt and block the whole response from the gradebook push forever.

## `tests/hooks/useQuizSession.test.ts`

- **quiz-tab-switch-unlock-decrement**: The teacher unlock is deliberately a _decrement_, not a full reset: a single additional tab-switch post-unlock should re-lock the student. Stub the response read so the hook sees prior warnings.
- **quiz-ledger-delete-rule-null**: Regression: removeStudent batch-deleted the cross-launch ledger UNCONDITIONALLY. SSO students who were idle auto-submitted, joined but never submitted, or anonymous PIN joiners have NO ledger doc — and the ledger delete rule null-derefs `resource.data.teacherUid` on a missing doc, rolling back the WHOLE batch ("Missing or insufficient permissions"). The hook must probe the ledger and only enqueue its delete when it exists.
- **quiz-history-sweep-on-remove**: Firestore does not cascade subcollection deletes, so removeStudent must sweep `responses/{key}/history/*` itself — otherwise the snapshots orphan and a rejoined student under the same deterministic key could read their prior-attempt drafts.
- **quiz-draft-never-restates-status**: The cached doc can predate a teacher's finalize, so a draft never restates status.
- **quiz-submit-transaction-offline**: Draft autosaves are the hot debounced-typing path and the beforeunload/visibilitychange flush's last resort — both need updateDoc's single-round-trip, offline-tolerant write rather than runTransaction's mandatory read-then-write, which cannot complete at all while offline. Only explicit submits use the transaction.
- **quiz-student-update-allowlist**: Existing in-flight response (joined before the fix) lacks classPeriod; on rejoin we patch ONLY classPeriod. classId stays unchanged because the student-update rule's `changedKeys.hasOnly` allowlist (firestore.rules:936) does not include classId — a patch that touched classId would be denied wholesale.
- **quiz-class-period-refuse-to-guess**: Two-way overlap: targeting/claim mismatch the teacher should fix. We refuse to guess rather than writing a wrong period to the sheet.
- **quiz-attempt-ledger-session-key**: Regression for the per-assignment ledger fix: the cross-launch attempt ledger was keyed `${quizId}__${uid}`, which capped a student across EVERY assignment built from the same library quiz. It must key by the session id (= assignmentId) so each assignment from a quiz template is independently takeable.
- **quiz-sso-student-response-key**: ─── SSO `studentRole` branch ─────────────────────────────────────────────── Students arriving from /my-assignments are signed in via custom token (non-anonymous Firebase user with `claims.studentRole === true`). The hook keys the response doc by `auth.uid` and omits the `pin` field — the teacher's grading view resolves their name via getPseudonymsForAssignmentV1.
- **quiz-join-permission-denied-only**: Companion guard: for SSO/studentRole users (non-anonymous), a permission-denied on the deterministic probe means a legitimate class-gate denial — it must propagate (fail fast) instead of being swallowed and falling through to a doomed setDoc.
- **quiz-join-permission-denied-only**: Symmetric blast-radius guard for the deterministic probe: only permission-denied is swallowed. Any other Firestore failure must still propagate so it isn't silently treated as "no doc, write a new one".
- **quiz-legacy-key-permission-denied-swallow**: Regression: PR #1441. Same shape as the legacy-key permission-denied case below, but for the FIRST getDoc — the deterministic pin-based probe. A doc may already exist at `pin-{period}-{pin}` written by a different anon UID (real PIN+period collision across two students, OR same student rejoining from a fresh browser session under a rotated anon UID). The response read rule denies because `request.auth.uid != resource.data.studentUid`; the fix swallows the denial so the join falls through to the legacy probe / setDoc path. Without this, the rejection propagated as an "Uncaught (in promise) FirebaseError: Missing or insufficient permissions." in the browser.
- **quiz-legacy-status-downgrade-guard**: Legacy submitted-equivalents (status omitted) must be recoverable when a draft write would overwrite them — same protection as the explicit `status: 'submitted'` case above.
- **quiz-back-nav-submitted-downgrade**: The back-nav race silently writes the same text back as a draft over a previously-submitted entry — the 'submitted' fact is being destroyed and must be recoverable.
- **quiz-legacy-status-downgrade-guard**: Legacy entry — predates the draft flag, `status` omitted. Treated as submitted everywhere via `isAnswerSubmitted`, so a downgrade attempt on it must still snapshot.
- **quiz-legacy-status-downgrade-guard**: Legacy docs without a `status` field are treated as submitted by `isAnswerSubmitted`. The downgrade guard must match — without it, a back-nav race on a legacy entry would silently flip the doc to `status: 'draft'` and drop it from the teacher's "Finished" view.
- **quiz-back-nav-submitted-downgrade**: The back-nav listener-lag race: cache holds the just-submitted value, `submitted` state briefly flips false, and the autosave would otherwise rewrite the entry as a draft.
- **quiz-session-public-no-correct-answer**: Never leaks correctAnswer alongside the rubric.
- **quiz-distractors-not-exposed**: Distractors must NOT appear as a separate field — exposing them in the student-readable session doc would let a student pop devtools and read off exactly which entries are wrong.

## `tests/hooks/useRosters.test.ts`

- **roster-cache-rollback-clobber**: A later save writes the whole file from the cache. Rolling back to the pre-call cache would drop g2 here — the clobber this path exists to stop.
- **roster-cache-no-driveid-blanking**: addRoster and updateRoster both cache real students without a driveFileId when Drive is unavailable. Treating that as "empty" would blank the roster out.
- **roster-pii-free-firestore**: The nightly ClassLink sync records what it added/removed in the roster's Drive file (names can't go on the PII-free Firestore doc). A teacher edit must carry that block through instead of silently erasing it.

## `tests/hooks/useScreenRecord.test.ts`

- **screen-record-chunk-ordering**: Regression test for the chunksRef timing fix: chunksRef.current = [] must live AFTER the getDisplayMedia await so a rapid Stop→Start cannot wipe pending chunk data before recorder1's onstop has a chance to consume it.
- **screen-record-starting-guard**: Without the isStartingRef guard, two calls that overlap during the getDisplayMedia await both see mediaRecorderRef.current === null and both proceed, showing two permission dialogs and corrupting chunksRef.

## `tests/hooks/useShareContent.test.tsx`

- **share-content-substitute-library-off**: A widget pointing at nothing yet reads 'off' from useShareContent inside a share too, so only this can keep it off the substitute's own library.
- **share-content-missing-vs-off**: 'missing' has to be distinguishable from 'off', or a widget would fall back to the viewer's own library and show the sub someone else's work.

## `tests/hooks/useSharedCollection.test.ts`

- **drive-grant-ledger**: A grant the update no longer resolves is still a live Drive permission, and only the ledger tells the expiry sweep to take it back.
- **shared-bundle-retention**: A board dropped from the collection takes its content with it, or the sub keeps seeing a drawing from a board that is no longer shared.
- **share-content-version-ordering**: The sub watches contentVersion live and reloads on it, and a bundled read that lands early caches "nothing bundled" with no retry anywhere, so the bump has to be the last thing the push writes.
- **shared-bundle-retention**: A blip on re-read must not regress a widget that worked on the last push: the sub would see an empty canvas where strokes used to be.
- **shared-collection-key-placement**: Same rule for a video activity, whose questions carry their keys too.
- **shared-collection-key-placement**: A quiz is an answer key, so it must land in keys/, which the rules keep to the subs the share names, and never in the broadly readable content/.
- **google-token-passing**: The bundler cannot mint a Google token; this hook is where the teacher's own one is passed in, so the wiring is only provable from here.
- **share-drawing-strokes-bundled**: A Drawing's strokes live in the teacher's own account, so a sub signed in as themselves sees an empty canvas unless the strokes travel with the share.
- **share-revoke-file-id**: The share doc is what the sweep reads to revoke, so a write that failed must leave no file id behind.
- **sub-share-student-names-drive**: Board snapshots reach Firestore scrubbed of student names, so the names a sub needs travel in a Drive file only the named subs can read (plan §3.4).

## `tests/hooks/useSpotifyWebPlayback.test.ts`

- **spotify-device-generation-guard**: Now poll-A (stale) finally resolves true. The generation bump from the second 'ready' must make it bail; otherwise the dead device-A would overwrite device-B and subsequent /play calls would 404.
- **spotify-device-generation-guard**: Now the racing poll finally resolves "registered". The bumped poll generation must make the .then() callback bail — otherwise it would resurrect device-A over the now-correct null state.
- **spotify-orphan-player-disconnect**: Crucially, the orphan SDK player must be disconnected too — otherwise it keeps a Spotify Connect device slot and can steal playback from the embed-iframe fallback when it eventually registers late.
- **spotify-sdk-fallback**: Registration never confirmed → caller is told the SDK is unusable so it can swap in the embed iframe instead of leaving play permanently broken.

## `tests/hooks/useStudentAssignments.fanout.test.tsx`

- **student-assignments-getdoc-caching**: Never cached as confirmed-missing: the row stays absent while errored (not yet resolved), but the failure is visible via hasErrors, and a full-screen wipe is NOT warranted since this is the pointer channel.
- **student-assignments-getdoc-caching**: F1: a transient getDoc REJECTION must never be cached the same way as a confirmed-missing session — it should surface as a (retryable) error, not silently and permanently hide the assignment.

## `tests/hooks/useStudentAssignments.listenerCount.test.tsx`

- **student-assignments-status-listeners**: Guards the bounded per-status listener plan (optimization item F8 + its code-review fix). A multi-value status filter (quiz's active channel = `['waiting', 'active']`) fans out into one `onSnapshot` per status value so each query can filter `status` SERVER-SIDE (`where('status','==',v)`). This keeps Firestore reads bounded: the alternative — a single status-less query — would stream the class's entire session history (incl. the unbounded pile of `ended` sessions that accumulate over a term) and discard the non-matching statuses in memory, a read-cost regression on a school-district budget. Listener counts for the current `KIND_CONFIG`: quiz active 3 statuses×2 shapes + ended 1×2 shapes = 8 video-activity active 2 statuses×2 shapes + ended 1×2 shapes = 6 guided-learning active 1×2 shapes (no ended channel) = 2 mini-app active 1×1 shape + ended 1×1 shape = 2 activity-wall active 1×2 shapes (no ended channel) = 2 flashcards active 1×1 shape + ended 1×1 shape = 2 projects active 1×1 shape (no ended channel) = 1 writing active 1×1 shape + ended 1×1 shape = 2 total = 25

## `tests/hooks/useStudentAssignments.viewOnly.test.tsx`

- **gl-assignment-mode-field-name**: The trap: this doc has play-mode 'view-only' (which is NOT a real GuidedLearningMode value, but a refactor that accidentally collapses the two fields would mishandle this). The filter must check `assignmentMode`, not `mode`, for GL.
- **guided-learning-session-mode-field**: Pins the view-only filter behavior in `useStudentAssignments`. View-only sessions are shared links, not assignments — they must never appear on a student's `/my-assignments` page. The filter checks BOTH the `mode` field (Quiz, Video Activity, Mini App) and `assignmentMode` (Guided Learning), because GL's session doc already has `mode` for play-mode and uses `assignmentMode` for the assignment-mode value (documented in `types.ts`). The asymmetry is the regression-prone part: a refactor that consolidates to a single field name will silently break GL filtering unless this test catches it.

## `tests/hooks/useSubShareContentLoader.test.ts`

- **sub-share-denied-vs-error**: A network blip is not "this share is not yours": the widget should say the key is missing, and a reload can still find it.
- **sub-share-log-transient-errors**: Every viewer the share does not name hits this on every key, so it is not something to page through error monitoring for.
- **sub-share-content-cache-key**: The sub accepts a reload without the portal unmounting, so a cache keyed on the share alone would keep serving the teacher's pre-push strokes.

## `tests/hooks/useSubstituteRosters.test.ts`

- **sub-share-names-unlock**: The student names scrubbed out of the board snapshots ride the same unlock as the class lists (plan §3.4).

## `tests/hooks/useSubstituteShares.test.ts`

- **sub-share-version-denied**: An unreadable share is the ended-share path, which the expiry check owns; reporting a version here would be a lie.
- **substitute-shares-retry-budget**: Regression: retryCountRef must reset when buildingId changes, not just on a successful snapshot — otherwise a building with partial retries "poisons" the next building's listener with a depleted retry budget.
- **sub-share-log-transient-errors**: Transient reconnects are expected — don't log them as errors (would trip error-dashboard rate limits).
- **substitute-shares-list-rule**: A list rule is evaluated against the query, not its documents, so an expiring share can no longer deny this listener (see firestore.rules). The retry now covers a transient denial — e.g. a stale ID token right after sign-in — recovering transparently instead of parking the directory listing in a hard error state.

## `tests/hooks/useSyncedQuizGroups.test.ts`

- **synced-quiz-stimuli-replace**: A stale array would resurrect deleted stimuli on every peer pull, the same way it would for question stimuli.

## `tests/hooks/useSyncedQuizGroups.translations.test.ts`

- **plc-translation-sidecar-omission**: PLC translation transport (plan §11 PR5): the group doc carries whole sidecars, loaded from the owner's Drive at publish time. A locale whose sidecar fails to load is omitted — syncing content never fails over it. Mocking mirrors useSyncedQuizGroups.test.ts.

## `tests/hooks/useVideoActivityAssignments.test.ts`

- **video-activity-answeredat-grading**: answeredAt is student-written, so it never picks the graded entry.
- **share-sheet-url-retention**: Security #16: the share's sheet URL is never kept.

## `tests/hooks/useWidgetBuildingId.test.tsx`

- **sub-widget-building-id**: A sub belongs to none of the teacher's buildings, so their own list would point a schedule or soundboard at the wrong school — or at nothing.

## `tests/hostingFramingHeaders.test.ts`

- **hosting-header-merge-order**: Every matching rule applies in file order and a later rule replaces the same key, as on the live site.

## `tests/i18n/backgroundsLocales.test.ts`

- **locale-loanword-keys**: --------------------------------------------------------------------------- FR typeVideo — not a loanword; FR uses "Vidéo" (with accent). Excluded from TRANSLATABLE_KEYS above because DE/ES treat it as a loanword, but FR must have a specific guard so this can't silently regress to "Video". ---------------------------------------------------------------------------

## `tests/lmsGradePush.static.test.ts`

- **lms-grade-push-final-score-path**: AB-389: every LMS grade push uses the server's final-score path, so a new push surface can't build its own grades.

## `tests/paperChoiceOrderReaders.static.test.ts`

- **paper-answer-reword-compat**: Fallback for answers scanned before a rewording.

## `tests/perf/dashboardPerf.test.tsx`

- **widget-shell-context-split**: Context-split contract (deterministic render-count facts, not durations): a single-widget mutation parent-drives renders of ONLY the affected shell(s). An untouched shell appearing in a scenario's per-widget diff means something re-introduced a board-wide subscription (or broke widget identity preservation) — exactly the regression this ruler exists to catch.
- **dashboard-context-stable-value**: ONE stable value object, mirroring the real AuthContext where the callbacks are useCallbacks and the value is memoized. A fresh object per call would hand DashboardContext an unstable `saveWidgetConfig`, making `updateWidget` (deps: [saveWidgetConfig]) churn identity every provider render and pierce every shell's memo() — a mock artifact, not production behavior — which would mask the per-shell render metric below.

## `tests/serverMirrorParity.test.ts`

- **server-client-mirror-parity**: Server code can't import the client, so each mirror here is checked against its client original.

## `tests/setup.ts`

- **test-tz-setup**: TZ pinning for deterministic Date formatting lives in ./setTz.ts, which is loaded as the first setupFile in vitest.config.ts. It must be a separate file because ESM import statements in this file would be hoisted above any top-level TZ assignment here.

## `tests/storageStaffMemberStatus.static.test.ts`

- **storage-rules-emulator-limits**: Storage districtStaffMember(): only an `active` or `invited` non-student member counts as staff. The emulator cannot resolve storage's firestore.get() member lookup, so the status gate is pinned by source.

## `tests/supportNotesNoShare.static.test.ts`

- **support-notes-sharing**: A note file is never shared (CASELOAD_REDESIGN.md C15, C16): readers get the text through a function.

## `tests/utils/activityCompleteness.test.ts`

- **assign-gates-narrow**: The assign gates are deliberately narrower than the editor's notice: they block only what leaves a student stuck, not everything still unpolished.

## `tests/utils/adminBuildingConfig.test.ts`

- **font-family-id-mismatch**: 'sans' is a valid GlobalFontFamily value but NOT a FONTS id; the TypographySettings-backed stations widget expects 'font-sans'.

## `tests/utils/ai.test.ts`

- **ai-transport-flag-stripping**: Pins the doc claim that the flag is transport-only and not observable on the resolved value. Without stripping, a caller that spreads the result into a Firestore write would persist the flag. `httpsCallable` has a complex return type (callable function with a `.stream()` method); the tests only exercise the call signature so cast the mock impl through `unknown` to satisfy the type checker.

## `tests/utils/assignmentExportShared.test.ts`

- **excused-denominator**: INT-B2: an excused question leaves only THAT student's denominator, so the exported percentage is computed over the questions that remain.
- **legacy-response-compat**: No `unresponded` field anywhere — matches every Firestore document written today. Must behave exactly as before this brief.
- **blank-answer-is-answered**: A written-response question the student submitted blank, or a pure-audio response whose content lives in artifacts[] — both store answer: '' while being genuinely answered.
- **duplicate-answer-first-wins**: Regression: Firestore arrayUnion races / Drive-sync double-writes can produce duplicate answer entries for the same questionId. The original `new Map(r.answers.map(...))` constructor kept the LAST duplicate, but `getEarnedPoints` (used for the published score) kept the FIRST (by chronological sort). When the last duplicate is wrong and the first is correct, the exported score would be 0% even though the student's published score is 100%. Fix: discard every answer after the first occurrence per questionId, matching the "first-wins" semantics of the scoring path.

## `tests/utils/bundleSubShareContent.test.ts`

- **sub-share-content-visibility**: `content/` is readable by any verified district account holding the share, and `publicShareId` is a link they could then open.
- **sub-share-bundle-content-privacy**: `content/` is readable by any verified district account holding the share, so nothing the tracker does not draw may travel with it.
- **sub-share-run-id**: D13 — the run id is derived from the pair, never stored in config.

## `tests/utils/classroomGradePush.test.ts`

- **excused-denominator-lms**: INT-B: the denominator is per student. A recording question the teacher excused is worth 0 of 0 on the scoreboard; the LMS push must agree, or an excused slot silently halves the grade it writes to Google Classroom.
- **classroom-no-gamification**: A session as the 3rd arg would re-enable gamification bonuses; the builder must omit it so the gradebook grade reflects mastery, not answer speed.
- **classroom-phantom-grade**: A completed response whose answers map to no loaded question (synced-quiz id drift, or answer key not loaded) scores a phantom 0 via getEarnedPoints. It must be OMITTED from the push — not written as 0/maxPoints to the real Classroom gradebook, where it is persistent and hard to notice/undo.
- **classroom-grade-push-awaiting**: M12 3-G: responses still owed a teacher grade (ungraded essay, or a rubric with criteria left unscored) are dropped too — their earned score counts the ungraded slot as 0, so pushing now writes an unfinished grade.

## `tests/utils/dashboardPII.test.ts`

- **dashboard-pii-scrub**: lastResult holds the picked name / shuffle order / groups — the same roster names as `remainingStudents` (both are written together from one roster partition), so it must be scrubbed from Firestore alongside it.

## `tests/utils/dashboardSanitize.test.ts`

- **board-ink-persistence**: Decision (PR #2820 review round 2): ink persists with its own Board, but a duplicate, template, or Collection share is a copy of the DESIGN. The recipient starts clean rather than inheriting the author's markup.

## `tests/utils/domHelpers.test.ts`

- **escape-vs-enter-widget**: isEscapeFromWidgetInput must only block Escape — not Enter — even for text inputs in DraggableWindows. If it returns true for Enter, then DialogContainer's Enter-to-confirm handler is silently dropped whenever focus is inside a widget input when the dialog appears.

## `tests/utils/guidedLearningPublicStep.test.ts`

- **guided-learning-public-step-parity**: The same cases the server projection runs (functions/src/guidedLearningPublicStep.ts). A substitute launching a shared guided activity gets its session built there, so the two must agree.

## `tests/utils/migrateProportionalLayout.test.ts`

- **proportional-nan-guard**: NaN and Infinity are `typeof === 'number'`, so the typeof guards above would not catch them. They must be re-migrated rather than propagating corrupted values into the layout calculation.
- **proportional-negative-coords**: A widget dragged past the top/left edge can have legitimately negative pixel coordinates. If those leaked into xProp/yProp, a plain `> 1.5` check would miss them (since -150 > 1.5 is false). Math.abs() catches both signs.

## `tests/utils/paperBatchPlanParity.test.ts`

- **paper-batch-plan-parity**: The delegated print path plans the batch on the server (D16) while the self-print path plans it in the browser, and `functions/` cannot import the client util. Both copies must seat a stack identically — otherwise a scan decodes against a different seat map than the paper carries.

## `tests/utils/paperLetterOrder.test.ts`

- **paper-letter-order**: A scan is only right when bubble N means the option the student read as letter N. Every print mode must agree on that across the client planner, the server planner and the import read-back.

## `tests/utils/paperQuestionFill.test.ts`

- **paper-fill-no-overwrite**: Filling a read document onto the rows of a paper stub (D17). A stub row already exists and may already hold a teacher's own work, so a fill that overreaches is worse than one that does nothing: it can turn a question the teacher wrote into whatever the reader made of a blurry scan.

## `tests/utils/plcActivity.test.ts`

- **plc-activity-fire-and-forget**: Fire-and-forget: the canonical write must never fail because of this.
- **plc-mention-target-type**: The listener filter and unread derivation both key off these exact strings — a drift here would silently break mention privacy.

## `tests/utils/plcNoteCrdt.test.ts`

- **plc-note-crdt-chunking**: One update per burst is the cheap path, but the yUpdates rule rejects a payload over 200,000 chars — and by the time that write fails the publisher has already drained its buffer, so the paste would live on in the local doc and the mirrored `body` while never reaching a teammate. Long inserts are therefore chunked across transactions.

## `tests/utils/quizCode.test.ts`

- **quiz-code-parity**: Pins the CLIENT quiz-code canonicalization. These cases are kept IDENTICAL to the functions suite (`functions/src/quizCode.test.ts`) on purpose: the two `normalizeQuizCode` copies (client `utils/quizCode.ts` + functions `functions/src/quizCode.ts`) must agree byte-for-byte, or `pinLoginV1` would resolve a different `quiz_sessions` doc than the client stored. A change to either normalizer that breaks parity fails one suite.

## `tests/utils/quizDocumentImport/answerKey.test.ts`

- **answer-key-block-ambiguity**: The answer-key block (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D2). A key entry is written exactly like a numbered question whose text is a single letter, so the risk runs both ways: miss the key and every question needs an answer typed in, mistake a question for the key and real questions vanish from the import. Both directions are covered here.

## `tests/utils/quizDocumentImport/cartridgeReader.test.ts`

- **cartridge-cc-profile**: Schoology writes no `question_type` at all: a Common Cartridge states the type as a `cc_profile`. These items are shaped after a real export.

## `tests/utils/quizDocumentImport/driveStimulusUploader.test.ts`

- **drive-stimulus-public**: undefined domain is what forces type:'anyone'; a domain grant would lock out anonymous students.

## `tests/utils/quizDocumentImport/keyFile.test.ts`

- **answer-key-all-or-nothing**: The separate answer key file (D8). A key that quietly half-applied would be worse than none: the teacher would assign a test whose key is wrong on the questions the match missed, and find out from a student's marked paper. So every mismatch is a note on the row it belongs to.

## `tests/utils/quizDocumentImport/rasterPicture.test.ts`

- **picture-type-from-bytes**: Imported pictures take their type from their bytes. An SVG or HTML file typed as itself and opened from a blob URL runs script in the app's origin, so only PNG, JPEG, GIF and WebP bytes may become a picture.

## `tests/utils/quizDriveService.test.ts`

- **sheet-rebuild-preserve-peers**: Existing sheet has 3 rows: 1 owned by Teacher A (caller) and 2 owned by peer teachers. The naïve rebuild would delete all 3 and write only the owner's local responses, destroying peers' data.

## `tests/utils/quizNeedsKey.test.ts`

- **quiz-needs-key-contract**: The `needsKey` contract (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D5–D7): a document import may create a question without an answer, and everything downstream must agree on which questions those are.

## `tests/utils/reducedMotion.test.ts`

- **reduced-motion-scope**: Loading spinners (.animate-spin, e.g. Loader2) are an essential in-progress affordance, so they keep spinning under reduced-motion. Match exact classes — `.animate-spin-slow` contains `.animate-spin` as a substring, so a naive `toContain` check would be misleading.

## `tests/utils/shortLinkValidation.test.ts`

- **random-code-no-math-random**: Stub a crypto-like object exposing only getRandomValues. The function must still honor the contract — no falling back to Math.random — for callers in environments without `crypto.randomUUID` (some older WebViews).
- **short-link-validation-security**: Unit coverage for the short-link validation helpers. These pure functions back security-sensitive surfaces (the public /r/:code resolver hands the validated destination straight to window.location.replace, and the slug list shadows real SPA routes), so the rules they enforce — scheme allowlist, reserved-slug rejection, length bounds, and the "result is exactly `length` characters" contract of `generateRandomCode` — are worth asserting directly.

## `tests/utils/spotifyAuthScopes.test.ts`

- **spotify-scopes-sync**: Scope list is consumed by both the auth-URL builder (frontend) and the token-exchange validator (backend, kept in sync via REQUIRED_SPOTIFY_SCOPES). If the two drift, partial-consent enforcement breaks silently.

## `tests/utils/subShareNames.test.ts`

- **sub-share-names-file**: A wall post is a student's own words and name, so it travels in the names file too, and only the wall's definition goes in the share's content.
- **sub-share-names-file**: A Next Up queue is a list of student names, so it travels in the names file rather than in the share's broadly readable content (plan §3.4).

## `tests/utils/videoActivityGrading.test.ts`

- **blank-correct-answer-guard**: A blank `correctAnswer` is a misconfigured question. Without the guard, an empty student submission would normalize to '' and grade as correct, awarding undeserved points.
