# Legacy Code & Cleanup — Scheduled Task Journal

_Audit model: claude-sonnet-4-6_
_Action model: claude-opus-4-6_
_Audit cadence: weekly — Sunday_
_Last audited: 2026-12-06_
_Last action: 2026-08-09 — Deleted the entire `scripts/tools/` directory (9 stale Python/Playwright dev-session scripts, zero references anywhere, including `fix_buttons.py` which auto-edited widget source). Resolves the source-modification-risk portion of the "scripts/tools/\*.py" MEDIUM; the root `scripts/*.js` audit portion remains Open (narrowed)._

_2026-12-06: Sunday Audit D2. 0 `console.log` in components/context/hooks/utils (non-test); 0 commented-out code blocks over 10 lines; `scripts/tools/` absent. `migrateLocalStorageToFirestore` still called at `context/DashboardContext.tsx:3376` (existing item stays Open). No generator of legacy `timer`/`stopwatch`/`workSymbols` type strings outside tests. Dead-export scan not re-run. 0 new issues._

_2026-11-29: Sunday Audit D2, against `origin/dev-paul` (`15eef0333`). 0 `console.log` in components/context/hooks/utils (non-test). 0 commented-out code blocks over 10 lines. `scripts/tools/` no longer exists. `migrateLocalStorageToFirestore` still called at `context/DashboardContext.tsx:3299` (existing MEDIUM stays Open). `utils/migration.ts` still converts legacy `timer`/`stopwatch`/`workSymbols` types; no generator of those type strings remains outside tests. Dead-export scan not re-run; existing LOW items stand. 0 new issues._

_2026-11-08: Sunday Audit D2. 0 `console.log` in components/context/hooks/utils; `migrateLocalStorageToFirestore` still called at `context/DashboardContext.tsx:3080`; no `scripts/tools/`; all 8 listed dead exports still have no production call sites; `imageProcessing.ts:111` console.warn still present. 0 new issues._

_2026-10-22: Thursday Audit D2 (light pass). 0 `console.log` calls in `components/`, `context/`, `hooks/`, `utils/`; `migrateLocalStorageToFirestore` still called at `context/DashboardContext.tsx:2831`. 0 new issues._

_2026-10-18: Sunday audit. `console.log(` in components/context/hooks/utils (non-test): 0. No commented-out code blocks >10 lines found. `migrateLocalStorageToFirestore` still called at `context/DashboardContext.tsx:2758` (open MEDIUM item stands). `scripts/tools/` no longer exists (consistent with Completed entry). All 8 listed dead exports (`markerFitsGrid`, `isNoteDocEmpty`, `buildPeriodFields`, `usePlcStandalonePresence`, `EMPTY_LEARNING_TARGET_LIST`, `isStandardTagId`, `dashboardNeedsProportionalMigration`, `useScaledFont`) still have no non-test importers; open items unchanged. 0 new issues._

_2026-10-11: Sunday light pass. `console.log(` in components/context/hooks/utils (non-test): 0 hits. `migrateLocalStorageToFirestore` is still called at `context/DashboardContext.tsx:2715`, so it is not dead. No `'stopwatch'`/`'workSymbols'` type strings generated outside migration/tests; `'timer'` hits are the live TimeTool mode and widget-builder block types. Commented-out-block and unused-export scans not re-run this cycle. 0 new issues._

_2026-11-01: Sunday Audit D2 (light pass). 0 `console.log` in components/context/hooks/utils; `migrateLocalStorageToFirestore` still called at `context/DashboardContext.tsx:2761` (open MEDIUM stands); `scripts/tools/` still absent; legacy `timer`/`stopwatch` type strings appear only in tests. A name-match dead-export scan of `hooks/` and `utils/` found 564 candidates, mostly test-only helpers and constants, too noisy to file; the existing dead-export Open items stand unchanged (`useScaledFont` and `usePlcStandalonePresence` still have no production imports). 0 new issues._

---

## In Progress

_Nothing currently in progress._

---

## Open

### [LOW] ~296 exports in utils/ and hooks/ referenced nowhere outside their own file
- **Detected:** 2026-11-15
- **File:** utils/, hooks/ (e.g. `utils/quizJoinCodes.ts`, `utils/paperSheetReader.ts`, `utils/paperPageMap.ts`)
- **Detail:** Word-match scan across components, context, hooks, utils, config, tests, scripts, extension found no outside reference. Many are likely used inside their own file, so the `export` keyword is the surplus.
- **Fix:** Drop `export` where the symbol is used only locally and delete symbols that are dead; verify with `pnpm type-check`.

_2026-10-04: Weekly D2 (Sunday). `migrateLocalStorageToFirestore` still invoked at `context/DashboardContext.tsx:2710` (existing MEDIUM stands). No `timer`/`stopwatch`/`workSymbols` type strings generated; 0 `console.log` calls in app code; no commented-out code runs over 10 lines; `scripts/tools/` stays deleted. All 8 previously-filed dead exports still have a single (definition-only) non-test reference. 0 new issues._

### LOW `utils/paperSheetMarker.ts:156` — `markerFitsGrid` dead export (test-only, no production call site)

- **Detected:** 2026-09-20
- **File:** utils/paperSheetMarker.ts:156
- **Detail:** `export function markerFitsGrid(): boolean { return TOTAL_BITS === MARKER_CELL_COUNT; }` is a compile-time invariant check ("True when the grid is sized to hold exactly one encoded payload") added this week as part of the paper-answer-sheets marker-encoding work. It has zero references anywhere outside its own file except `utils/paperSheetMarker.test.ts:9,26`, which calls it once as a sanity assertion — never wired into any production path. Same shape as the existing `videoActivityDriveService.ts` open item below (tested but never wired into a real code path).
- **Fix:** Either delete it (the invariant it checks is static — `TOTAL_BITS`/`MARKER_CELL_COUNT` are both compile-time constants, so a runtime assertion buys little), or move the check into a `console.assert`/dev-only guard at module load if the intent was to catch a future constant-mismatch regression, and drop the standalone exported function.

### LOW `utils/plcNoteCrdt.ts:59` — `isNoteDocEmpty` dead export (test-only, no production call site)

- **Detected:** 2026-09-20
- **File:** utils/plcNoteCrdt.ts:59
- **Detail:** `export function isNoteDocEmpty(doc: Y.Doc): boolean` (checks whether a PLC collaborative-note CRDT doc has empty title/body/action-items) has zero references within its own file, in `hooks/usePlcNoteCrdt.ts`, or anywhere else in production. Its only other reference is `tests/utils/plcNoteCrdt.test.ts:10,378,380`. Part of this week's new PLC collaborative-notes CRDT groundwork, so plausibly intended for an "is this note worth showing/saving" check that hasn't been wired into the notes UI/hook yet, rather than orphaned cruft.
- **Fix:** Either wire it into `usePlcNoteCrdt`/the notes list UI (e.g. to skip rendering/saving empty notes) or delete it if that behavior isn't planned.

_2026-09-27 audit notes (Sunday, weekly D2): This repo's journal narrative history was seeded via a single backfill commit, so the 2026-09-20 entry's cited `9513cee..HEAD` no longer resolves as an ancestor of current HEAD (`9513cee` exists as an object but is on a divergent timeline). Used judgment instead: the current 214-commit visible history begins at `ba042ef` ("Let a substitute start a shared flashcard set") and already contains the Flashcards, Projects, and Handwritten Paper Answers (waves 0 through 4D, the "Paper-Answer-Sheets/OCR" work the 2026-09-20 note describes as already covered) work baked in, ending at `f84a56f` ("Promotion review fixes: crop access, server flag check, replace clears device attempt state") — the wrap-up commit for that paper-answers feature. Audited forward from there: `f84a56f..HEAD` (19815fb), 18 commits — Unit Overview widget plan, a Saturday/Friday audit pair, a widget-registry `satisfies` typing fix, GL Studio D3 Settings Labels callout-color radiogroup, an auth building-id canonicalization fix + 8 admin-panel companions, a folder-move-toast fix, a schema test timeout budget, nightly-debugger/plan-sweep docs moves, and the live-tour-anchors + gl-author feature trio (Live-tour anchors across the app, gl-author schema coverage, GL AI prompt update). Re-verified both current Open LOW items still reproduce exactly as described: `markerFitsGrid` (drifted to `utils/paperSheetMarker.ts:171`, still test-only) and `isNoteDocEmpty` (`utils/plcNoteCrdt.ts:59`, still test-only). Re-verified every item in the "mentioned as still-open" carry list via direct grep — all 9 unchanged: `migrateLocalStorageToFirestore` still called unconditionally at `context/DashboardContext.tsx:2653`; `utils/periodCompat.ts:28` `buildPeriodFields` still zero call sites; `hooks/useScaledFont.ts` still dead (only the stale `ScheduleWidget.test.tsx` mock references it); `utils/imageProcessing.ts:109` console.warn-on-success still present; `utils/migrateProportionalLayout.ts` `dashboardNeedsProportionalMigration` still dead; `hooks/usePlcPresence.ts` `usePlcStandalonePresence` still dead; `utils/learningTargets.ts` `EMPTY_LEARNING_TARGET_LIST` still dead; `utils/standardsCatalog.ts` `isStandardTagId` still dead; `utils/videoActivityDriveService.ts` still only referenced from its own test. Checked all `utils/`/`hooks/`/`components/`/`context/` diffs in the 18-commit range for genuinely new non-test source files: only three — `components/widgets/GuidedLearning/components/ImportDestinationPicker.tsx`, `components/widgets/GuidedLearning/components/studio/tourFieldKeys.ts` (`hasFieldSchema`, `fieldKeysForWidgetType`), `components/widgets/GuidedLearning/utils/generatedStep.ts` (`cleanGeneratedStep`) — all three confirmed wired into production call sites (`GuidedLearning/Widget.tsx`, `StudioTourControls.tsx`, `utils/ai.ts` respectively). Root `scripts/*.js`/`.mjs` had zero new files this cycle, only six 1-line unrelated diffs (`backfill-plc-sessions.mjs`, `backfill-project-work-links.mjs`, `backfill-quiz-join-codes.mjs`, `checkRulesSize.mjs`, `dev-seed/copy-config-from-prod.mjs`, `migrate-internal-tool-permissions.mjs`); `scripts/tools/` confirmed still absent. Zero new `console.log()` in components/context/hooks/utils (repo-wide grep, and diff-scoped grep of the 18-commit range both empty). Commented-out-code sweep of the 18-commit diff (code-token-density filter on added `//` lines) surfaced ~30 candidates, all legitimate architecture/rationale prose citing `docs/plans/shipped/*.md` design decisions (Roster Groups D17-D23, Quiz Read-Aloud §3/§4/§6, PLC Norming Flags, Guided Learning Studio P2-4, etc.) — zero actual disabled-code blocks. **Net this cycle: 0 new issues, 0 resolved.**_

_2026-09-20 audit notes (Sunday, weekly D2): Read the full journal plus diffed `9513cee..HEAD` for `utils/`/`hooks/`/`components/`/`context/` since the 2026-09-13 audit (130 commits — a very active week shipping Flashcards, Projects, and Paper Answer Sheets/OCR, plus quiz-translation increments). Checked every named export in all 60 net-new (non-test) `utils/`+`hooks/` files for outside-file/outside-own-test references; found two genuinely dead ones (above), both test-only. All previously tracked items re-verified still reproducing, none resolved: `migrateLocalStorageToFirestore` still called unconditionally at `context/DashboardContext.tsx:2547` (line drifted from :2529, same guard logic); `utils/periodCompat.ts:28` `buildPeriodFields` still zero call sites; root `scripts/*.js` bucket unchanged (two new one-shot scripts this week — `backfill-quiz-join-codes.mjs`, `build-standards.mjs` — fit the existing pattern, not wired into CI, no new item; `checkRulesSize.mjs`/`stripRulesComments.mjs`/`mergeVitestReports.mjs` are new but all wired into `package.json`/CI, ongoing not legacy); `hooks/useScaledFont.ts` still dead; `utils/imageProcessing.ts:109` console.warn-on-success still present; `utils/migrateProportionalLayout.ts` `dashboardNeedsProportionalMigration` still dead; `hooks/usePlcPresence.ts` `usePlcStandalonePresence` still dead; `utils/learningTargets.ts` `EMPTY_LEARNING_TARGET_LIST` still dead; `utils/standardsCatalog.ts` `isStandardTagId` still dead; `utils/videoActivityDriveService.ts` still only referenced from its own test. `scripts/tools/` confirmed still absent. Legacy type strings `'timer'`/`'stopwatch'`/`'workSymbols'` confirmed to appear only in `utils/migration.ts`. Zero `console.log()` found in components/, context/, hooks/, utils/. Commented-out-code sweep (91 raw candidates from a code-likeness heuristic, none in newly added files) — all manually-inspected survivors are legitimate architecture/rationale prose, zero real disabled-code blocks. **Net this cycle: 2 new LOW issues, 0 resolved.**_

_2026-09-13 audit notes (Sunday, weekly D2): Re-verified all 8 existing Open items still present, none resolved (`migrateLocalStorageToFirestore` still called, now at `context/DashboardContext.tsx:2529`, line drifted from upstream churn but the same guard logic; `utils/periodCompat.ts` `buildPeriodFields`, `hooks/useScaledFont.ts`, `utils/imageProcessing.ts:109` console.warn-on-success, `utils/migrateProportionalLayout.ts` `dashboardNeedsProportionalMigration`, `hooks/usePlcPresence.ts` `usePlcStandalonePresence`, `utils/videoActivityDriveService.ts` all unchanged). Legacy type strings 'timer'/'stopwatch'/'workSymbols' confirmed to appear only in `utils/migration.ts` — all other hits are `TimeToolMode`/`ScheduleItem.mode` config values. `scripts/tools/` confirmed still absent. Zero `console.log()` found anywhere in components/, context/, hooks/, utils/. Commented-out code sweep (code-token-density-filtered) found zero actual disabled-code blocks — the two raw candidates that survived filtering (`components/quiz/WrittenResponseEditor.tsx:190-200`, `components/widgets/QuizWidget/components/QuizResults.tsx:1286-1304`) are legitimate prose/rationale comments. Root `scripts/*.js` LOW bucket gains two more file names since last audit — `scripts/backfill-plc-sessions.mjs` (one-time PLC-linkage backfill for existing quiz sessions, has `--apply`/dry-run flags) and `scripts/init-settings-drawer-flag.js` (one-time feature-flag seeding for the settings-drawer rollout) — both fit the existing bucket's pattern (self-documented one-shot ops scripts, not wired into `package.json`/CI), so no new item, just noting the addition. Sampled 24 utils/hooks files added/touched 2026-09-06→09-12 (the newest surface area not yet swept — learning-targets/standards/question-bank feature work) for dead exports: found two genuinely new zero-reference exports, both added below. 2 new LOW issues, 0 resolved this cycle._

_2026-09-06 audit notes (Sunday): Re-verified all 8 existing Open items still present, none resolved: `migrateLocalStorageToFirestore` still called at `context/DashboardContext.tsx:2495` (guarded by `migrationStartedForUidRef`, line drifted from :2046 by upstream churn) — still not safely auto-fixable, needs production-data judgment; `utils/periodCompat.ts:28` `buildPeriodFields` still zero call sites; root `scripts/*.js` (~14 one-shot backfill/setup scripts) unchanged; `hooks/useScaledFont.ts` still dead (stale `vi.mock` still at `components/widgets/ScheduleWidget.test.tsx:65-66`); `utils/imageProcessing.ts:109` `console.warn` still fires on the success path; `utils/migrateProportionalLayout.ts:61` `dashboardNeedsProportionalMigration` still dead; `hooks/usePlcPresence.ts:125` `usePlcStandalonePresence` still dead; `utils/videoActivityDriveService.ts:66` `buildVideoActivityResultsSheetData` still only referenced from its own test file. `scripts/tools/` confirmed still absent. Zero `console.log()` found anywhere in components/, context/, hooks/, utils/. Legacy type strings 'timer'/'stopwatch'/'workSymbols' confirmed to appear only in `utils/migration.ts` — all other hits are legitimate `TimeToolMode`/`ScheduleItem.mode` config-value checks, not the retired `WidgetType` strings. Focused fresh-eyes effort (per `git log --oneline -30 -- utils/ hooks/ scripts/`) on the ~26 most-recently-touched files (notebook-converter/OLF-import and help-center/activity-wall features): `olfConverter.ts`, `notebookConverter.ts`, `notebookImport.ts`, `notebookSvgEdit.ts`, `notebookPlacedAssets.ts`, `helpEmbed.ts`, `helpCenterNormalize.ts`, `activityWallLinks.ts`, `activityWallNormalize.ts`, `activityWallWordCloud.ts`, `useHelpResources.ts`, `useActivityWallLibrary.ts` — a few exports (`repairEncoding`, `parseRtf`, `splitArgb`, `matrixToSvg`) initially looked unreferenced outside their own file and its test, but all four are called internally by `convertOlfToBundle` within the same file and exported only to support direct unit-testing — not dead code. Scanned the same file set plus `PageEditor.tsx`/`PageCanvas.tsx` for commented-out code blocks >10 lines: none found. Ran a repo-wide heuristic scan for `//`-comment runs >12 lines and spot-checked the largest hits (`AnnouncementOverlay.tsx:368-412`, `RandomWidget.tsx:1427-1457`, `useQuizSession.ts:1123-1154`, `useQuizAssignments.ts:1754-1783`) — all legitimate long-form rationale/architecture prose (Firestore security-rule reasoning, font-sizing math, subcollection-cleanup edge cases), not commented-out code. 0 new issues found, 0 resolved this cycle._

_2026-08-30 audit notes (Sunday): Re-verified all existing Open items — none resolved, none newly stale (`useScaledFont.ts`, `videoActivityDriveService.ts`, `utils/periodCompat.ts` buildPeriodFields, `utils/migrateProportionalLayout.ts` dashboardNeedsProportionalMigration, `hooks/usePlcPresence.ts` usePlcStandalonePresence, `utils/imageProcessing.ts:109` console.warn-on-success, `migrateLocalStorageToFirestore`, root `scripts/*.js`, `scripts/tools/` still absent — all unchanged since 2026-08-23). Full re-scan of `migration.ts` legacy type strings 'timer'/'stopwatch'/'workSymbols' (only in migration.ts; all other hits are `TimeToolMode`/`ScheduleItem.mode` config values), `migrateLocalStorageToFirestore` (still only called at `DashboardContext.tsx:2096`), commented-out code (heuristic scan across components/context/hooks/utils surfaced 7 long comment-block candidates — all 7 manually inspected and confirmed to be legitimate prose/rationale documentation, not commented-out code), and console.log() (zero, repo-wide grep of the four directories). Scoped a dead-export check to the 6 new utils/hooks files added since last audit (`hooks/usePlcRubrics.ts`, `hooks/useRubrics.ts`, `utils/quizSearchText.ts`, `utils/quizStimuli.ts`, `utils/rubricCsv.ts`, `utils/rubricPoints.ts`) — all exported hooks/functions are actively imported in production (PlcRubricLibraryBody, DeepLinkShareImporter, RubricBuilderPanel, usePlcTrash, etc.); a few type-only exports (`ShareRubricWithPlcInput`, `ShareRubricOutcome`, `UseRubricsResult`) are used only within their own defining file, matching the existing "internal-only, not worth flagging" precedent rather than genuine dead code. No new issues found this cycle._

_2026-08-23 audit notes (Sunday): Re-verified all existing Open items — none resolved, none newly stale. Full re-scan of migration.ts legacy type strings, `scripts/tools/` (still absent), commented-out code (ran a code-likeness-filtered scan across ~650 raw candidate comment blocks in components/context/hooks/utils — all 9 blocks that survived the filter were legitimate JSDoc/prose, zero actual commented-out code), and console.log() (zero). Ran a systematic dead-export sweep across all `utils/`/`hooks/` named exports (615 exports checked via per-name repo-wide reference counts) — found two genuinely new dead exports with zero references anywhere outside their own definition line, both added below. Also scanned `scripts/` root: several files not previously itemized by name (`setup-organization.js`, `lti-keygen.mjs`, `org-seed.example.json`, `recount-org-members.test.ts`) are self-documented ops/companion scripts in the same bucket as the existing "root scripts/\*.js" LOW item — no new item needed. `scripts/spikes/` (7 subdirectories of speech/pronunciation research code) initially looked out-of-domain for a classroom dashboard repo, but is confirmed active, tracked R&D (referenced in `docs/multilingual-pronunciation-engine.md` / `-spec.md`, tied to GitHub issue #2331, most recent commit "D4: unify cross-directory import" on this branch) — not a legacy-cleanup candidate._

_2026-08-16 audit notes (Sunday): Note — corrected this journal's cadence label from "weekly — Thursday" to "weekly — Sunday" to match its actual audit history (see matching note in admin-settings-alignment.md). No new items found this cycle — see the Clean section below for verification detail._

_2026-08-09 action notes (Sunday): The single highest-priority Open item across today's reading list (ConceptWeb `fontColor` MEDIUM in admin-settings-alignment D1) was found already resolved by commit 37ceb18f (2026-08-07) — moved to Completed there, no code needed. The next-highest genuinely-open MEDIUM was in this journal. Of this journal's two MEDIUMs, `migrateLocalStorageToFirestore` (document order first) is NOT safely actionable unattended — its fix requires auditing production Firestore/user-activity data to confirm the localStorage migration window has closed, or designing a Firestore-flag short-circuit that changes sign-in/migration behavior; both need runtime data and human judgment, so it stays Open. The `scripts/tools/*.py` MEDIUM was the highest-priority safely-actionable item: deleted the whole `scripts/tools/` directory (9 stale dev-session Python/Playwright scripts, `grep` confirmed zero references in package.json / .github/workflows / any .js/.ts/.mjs/.md source, and one script — `fix_buttons.py` — auto-edits `components/widgets/Breathing/BreathingWidget.tsx`, a standing source-modification hazard). Deleting `.py` files does not affect the TS build/lint/tests; `pnpm type-check` and `pnpm lint` re-run clean. The item's root `scripts/*.js` portion was split off into a narrowed LOW Open item (those are Firestore migration/backfill scripts that may still be operationally needed — unsafe to bulk-delete unattended). Moved the `scripts/tools/` portion to Completed. PR to dev-paul via the rolling scheduled-tasks PR (#2414)._

### MEDIUM `migrateLocalStorageToFirestore` still invoked on every sign-in — dead overhead if migration window has closed

- **Detected:** 2026-07-12
- **File:** `utils/migration.ts:148` (export), `context/DashboardContext.tsx:2046` (call site)
- **Detail:** `migrateLocalStorageToFirestore()` is called unconditionally on every authenticated sign-in in `DashboardContext.tsx`. The function short-circuits immediately when `localStorage.getItem('classroom_dashboards')` is `null`, making it a no-op for the vast majority of users — but the call still runs on every sign-in. If the localStorage-to-Firestore migration window has definitively closed (no active users retain pre-Firestore dashboard data), this is live dead overhead in the hot sign-in path. Prior audits noted "still needed" without assessing whether the migration window has closed. The `timer`/`stopwatch`/`workSymbols` branches in `migrateWidget()` are related but separate (they guard against old Firestore-stored widget types, not localStorage data).
- **Fix:** Audit Firestore data or user activity logs to determine whether any `classroom_dashboards` localStorage keys remain in the wild. If migration is complete, remove the `migrateLocalStorageToFirestore()` call from `DashboardContext.tsx` and delete or archive the export. If uncertainty remains, add a short-circuit at the call site gated on a Firestore document flag to skip the localStorage check after the user has migrated at least once.

### LOW `utils/periodCompat.ts` — `buildPeriodFields` export with no production call site

- **Detected:** 2026-07-26
- **File:** utils/periodCompat.ts (export `buildPeriodFields`)
- **Detail:** `utils/periodCompat.ts` exports `buildPeriodFields` — a helper that constructs period-compatibility field structures. A search of `components/`, `hooks/`, `utils/` (excluding the file itself) finds zero production imports. The file also has no test file of its own. It may be a compatibility shim that was never wired in, or was made redundant by a refactor that didn't clean it up.
- **Fix:** Verify no production import exists (confirmed by audit), then delete the export or the file. Run `pnpm type-check` and `pnpm lint` to verify clean.

### LOW root `scripts/*.js` — historical one-shot backfill/setup scripts sharing the stale-artifact pattern

- **Detected:** 2026-07-26 (split out 2026-08-09 from the resolved `scripts/tools/*.py` MEDIUM)
- **File:** root `scripts/` (e.g. `backfill-feature-permission-building-keys.js`, `backfill-user-building-ids.js`, `backfill-user-dock-items.js`, `configure-invite-emails-flag.js`, `diagnose-building-ids.js`, `fix-empty-feature-permission-gradelevels.js`, `graduate-org-admin-writes-flag.js`, `init-global-perms.js`, `inspect-org-buildings.js`, `migrateAnnouncements.js`, `migratePlcContributions.js`, `recount-org-members.js`, `add-test-class.js`)
- **Detail:** The root `scripts/` directory contains ~14 one-shot backfill/migration/setup `.js` scripts beyond the wired CI helpers (`generate-version.js`, `draft-changelog-entry.js`, `checkTestCounts.mjs` — all referenced in `package.json`; `setup-admins.js` referenced in docs). They share the stale-artifact pattern but, unlike the deleted `scripts/tools/*.py`, they do **not** modify source files in the working tree — they operate against Firestore. Several (org/building/PLC backfills, `graduate-org-admin-writes-flag.js`, `configure-invite-emails-flag.js`) are plausibly still operationally useful for onboarding new orgs or running one-time data migrations, so bulk deletion is unsafe for an unattended pass. Severity downgraded to LOW accordingly.
- **Fix:** Requires human/operational judgment: for each root `scripts/*.js` that is not a wired CI helper, confirm the corresponding data migration/backfill has definitively completed (no orgs still need it) before deleting, or relocate finished one-shots to an archived/`legacy/` subfolder. Do NOT bulk-delete unattended. Wired helpers to preserve: `generate-version.js`, `draft-changelog-entry.js`, `checkTestCounts.mjs`, `setup-admins.js`.
- **2026-08-09 note:** The higher-risk `scripts/tools/*.py` portion of the original MEDIUM (9 dev-session Playwright/debug scripts, one auto-editing `BreathingWidget.tsx`) was deleted this run — see Completed.

### LOW `hooks/useScaledFont.ts` — dead hook with no production imports

- **Detected:** 2026-05-17
- **File:** hooks/useScaledFont.ts
- **Detail:** `useScaledFont` was introduced in PR #1213 (Expectations Widget Enhancements). It calculates a font size based on widget width/height using the CSS `transform: scale()` era approach. The project subsequently adopted CSS container queries (`cqmin`/`cqw`/`cqh` units) as the standard scaling mechanism, and `useScaledFont` was never called from any production file. Zero imports found in components/, context/, hooks/, utils/ (only the file's own exports exist). The file has a JSDoc block and looks legitimate but is dead code. Confirmed 2026-07-12: `ScheduleWidget.test.tsx:57` still mocks it (`vi.mock('@/hooks/useScaledFont')`) even though the production import is gone — the test mock is also dead.
- **Fix:** Delete `hooks/useScaledFont.ts` and remove the `vi.mock('@/hooks/useScaledFont')` from `ScheduleWidget.test.tsx`. Run `pnpm type-check` and `pnpm lint` to verify clean.

### LOW `utils/imageProcessing.ts:109` — `console.warn` fires on successful completion

- **Detected:** 2026-07-12
- **File:** utils/imageProcessing.ts:109
- **Detail:** `console.warn('Background removal complete: ${key}')` is called when AI background removal reaches 100% (`current === total`). The comment above it reads "Final progress log." This is a debug trace left from development — `console.warn` is inappropriate for a success condition and will appear in production browser consoles. All other `console.warn`/`console.error` calls in the codebase are legitimate error-reporting paths; this is the sole misuse.
- **Fix:** Delete line 109 (silent success is correct; the caller handles the resolved promise). If observability is desired, replace with a structured logger or a non-warn approach.

### LOW `utils/migrateProportionalLayout.ts:61` — `dashboardNeedsProportionalMigration` dead export

- **Detected:** 2026-08-23
- **File:** utils/migrateProportionalLayout.ts:61
- **Detail:** `dashboardNeedsProportionalMigration` (`(d: Dashboard): boolean => d.widgets.some(widgetNeedsProportionalMigration)`) is exported but has zero references anywhere in the codebase outside its own definition line — not imported by `context/DashboardContext.tsx` (which imports the sibling `migrateDashboardWidgets` and `hydrateWidgetPixels` from the same file, and imports `widgetNeedsProportionalMigration` from `utils/proportionalLayout.ts` directly for its own per-widget checks), not covered by `tests/utils/migrateProportionalLayout.test.ts` (which tests `widgetNeedsProportionalMigration` and other siblings but not this function), and not referenced in any component/hook/util. It appears to be a dashboard-level convenience wrapper around the actively-used `widgetNeedsProportionalMigration` that was never wired into a call site.
- **Fix:** Delete the `dashboardNeedsProportionalMigration` export (lines 61-62). Run `pnpm type-check` and `pnpm lint` to verify clean.

### LOW `hooks/usePlcPresence.ts:125` — `usePlcStandalonePresence` dead hook export

- **Detected:** 2026-08-23
- **File:** hooks/usePlcPresence.ts:125
- **Detail:** `usePlcStandalonePresence(plcId)` is a full React hook (Firestore `onSnapshot` listener + `useState`/`useEffect`) exported and documented in the file's header JSDoc as "a standalone listener for a non-provider host that needs raw presence without mounting a whole `PlcProvider`." It has zero call sites anywhere in the codebase — every current PLC presence consumer goes through `PlcProvider` (`context/PlcContext.tsx`) and its selectors (`usePlcPresence()` / `usePlcWhoIsHere()` in `context/usePlcContext.ts`) instead. The only other occurrences of the name are the JSDoc mention and a self-referential `logError` scope string inside the function's own body. This looks like deliberately-built escape-hatch infrastructure for an anticipated non-provider host that was never built, rather than accidental cruft — but it is currently dead code (an unused Firestore subscription).
- **Fix:** If no non-provider PLC host is planned, delete `usePlcStandalonePresence` (and its now-unused imports, e.g. `useEffect`/`useState`/`onSnapshot` if nothing else in the file needs them) along with its JSDoc mention. If a non-provider host is genuinely planned soon, leave in place but note the intended call site here so it doesn't get flagged as dead again. Run `pnpm type-check` and `pnpm lint` to verify clean.

### LOW `utils/learningTargets.ts` — `EMPTY_LEARNING_TARGET_LIST` dead export

- **Detected:** 2026-09-13
- **File:** utils/learningTargets.ts:44
- **Detail:** `EMPTY_LEARNING_TARGET_LIST` is exported but has zero references anywhere in the repo, including within its own defining file beyond the declaration. Added 2026-09-11 (commit `cdddbbf`/`7646ef0`, the CSV-import-template-for-learning-targets work).
- **Fix:** Delete the export, or wire it in wherever an empty `LearningTargetList` sentinel is currently constructed inline instead.

### LOW `utils/standardsCatalog.ts` — `isStandardTagId` dead export

- **Detected:** 2026-09-13
- **File:** utils/standardsCatalog.ts:84
- **Detail:** `isStandardTagId` is an exported predicate with zero references anywhere, including within its own file. Added 2026-09-11 (commit `cdddbbf`).
- **Fix:** Delete, or use it in place of any inline tag-id-shape check that duplicates its logic (e.g. wherever `STANDARD_TAG_MARKER` is checked manually).

### LOW `utils/videoActivityDriveService.ts` — export added 2026-05-08 with no production call site

- **Detected:** 2026-05-17
- **File:** utils/videoActivityDriveService.ts (added in commit 97afb1d5, PR #1558)
- **Detail:** This file exports `buildVideoActivityResultsSheetData` — a wrapper that builds Google Sheets export data for Video Activity results using VA's grader (`gradeVideoActivityAnswer`). The intent per the JSDoc is to fix a bug where Quiz's grader returned 0 points for MA (Multiple Answer) question types in VA exports. A test file (`tests/utils/videoActivityDriveService.test.ts`) exists for this function. However, `buildVideoActivityResultsSheetData` is never imported in any production file (components/, hooks/, utils/ excluding the file itself). The file also re-exports `formatExportPoints` from `assignmentExportShared.ts`, but that re-export is also unused in production. The underlying bug this file was meant to fix (MA answers scored as 0 in VA Drive exports) may still exist.
- **Fix:** (a) Wire up the existing function: find the Video Activity export-to-Drive call site (likely in `components/widgets/VideoActivityWidget/components/VideoActivityManager.tsx` or a hook) and import `buildVideoActivityResultsSheetData` from this file instead of building export data inline; or (b) if the VA Drive export feature has been removed or deferred, delete the file and its test.

---

## Clean (no issues found)

Migration code + dead exports + console.log audit (2026-08-23, re-verified):

- Old type strings 'timer', 'stopwatch': Only in `utils/migration.ts:71-80` — correct. All other 'timer'/'stopwatch' occurrences in components/ (TimeTool, Schedule, Calendar, SpecialistSchedule, InstructionalRoutines, RemoteTimerControl, NextUp, CustomWidget, WidgetBuilder) and `utils/adminBuildingConfig.ts` are `TimeToolMode`/`ScheduleItem.mode` config values, not legacy `WidgetType` strings.
- Old type string 'workSymbols': Only in `utils/migration.ts:99` — correct.
- `migrateLocalStorageToFirestore()`: Still actively called in `context/DashboardContext.tsx:2045`. Existing MEDIUM open item still valid.
- `scripts/tools/`: Confirmed still absent (`ls scripts/tools` → no such directory).
- `scripts/` root: New files present since last audit (`recount-org-members.js` + its new `recount-org-members.test.ts`, `setup-organization.js`, `lti-keygen.mjs`, `org-seed.example.json`, `prerender-legal.tsx`, `smart2spart/`, `spikes/`). `prerender-legal.tsx` is wired into `vite.prerender.config.ts` + the `build` script (ongoing). `smart2spart/` is a documented, tested, standalone teacher-facing SMART Notebook → `.spartnb` converter CLI (companion to but distinct from the in-app `/convert` route) — ongoing. `spikes/` is active R&D tracked by GitHub issue #2331 and `docs/multilingual-pronunciation-engine*.md` — not legacy. `setup-organization.js`/`lti-keygen.mjs`/`org-seed.example.json` are self-documented one-shot ops scripts in the same bucket as the existing "root scripts/\*.js" LOW item — no new item needed.
- Commented-out code: Ran a code-likeness-filtered scan (615-line raw pattern scan narrowed to 9 candidates via a code-vs-prose heuristic) across components/, context/, hooks/, utils/ — all 9 survivors manually inspected and confirmed to be legitimate JSDoc/prose documentation (including code-example blocks in JSDoc), not commented-out code. Zero actual commented-out code blocks found.
- console.log(): Zero in components/, context/, hooks/, utils/ (grep confirmed).
- Dead exports: Systematic sweep of all 615 named `export const`/`export function`/`export class` declarations in `utils/`+`hooks/` (excluding `.test.ts`) via repo-wide per-name reference counts. 17 exports had zero references in other files; 15 of those are constants/helpers still used multiple times within their own defining file (just unnecessarily marked `export` — not dead code, low-value to flag). Two are genuinely zero-reference-anywhere dead code — see new LOW open items for `dashboardNeedsProportionalMigration` and `usePlcStandalonePresence`.
- `useScaledFont.ts`: Still dead (no production import found; `components/widgets/ScheduleWidget.test.tsx:65` still carries the stale `vi.mock`). Existing LOW open item still valid.
- `videoActivityDriveService.ts`: Still no production imports (only `tests/utils/videoActivityDriveService.test.ts` imports it). Existing LOW open item still valid.
- `utils/imageProcessing.ts:109`: `console.warn('Background removal complete: ...')` on success still present, unchanged. Existing LOW open item still valid.
- `utils/periodCompat.ts` — `buildPeriodFields`: Still no production imports (grep confirmed zero call sites outside the file itself). Existing LOW open item still valid.

Migration code + dead exports + console.log audit (2026-08-16, re-verified):

- Old type strings 'timer', 'stopwatch': Only in `utils/migration.ts:71-80` — correct.
- Old type string 'workSymbols': Only in `utils/migration.ts:93` — correct.
- `migrateLocalStorageToFirestore()`: Still actively called in `context/DashboardContext.tsx:2046`. Existing MEDIUM open item still valid.
- New dev-paul commits since 2026-08-09 (~50 commits): a11y SettingsLabel/radio-semantics retrofits across shared settings primitives and TimeTool/MusicWidget/SpecialistSchedule/DrawingWidget Settings.tsx; css-scaling fixes (MathTools, Onboarding, EmbedWidget); PLC activity-log test coverage; dependency bump (axios CVE fix); SSRF fix in LTI Schoology fetch calls; ActivityWall empty-state unification; nightly docs runs. None introduce new utility files with dead exports, commented-out code blocks, or console.log calls.
- Commented-out code: Zero in components/, context/, hooks/, utils/.
- console.log(): Zero in components/, context/, hooks/, utils/ (grep confirmed).
- `useScaledFont.ts`: Still dead (no production import found; `components/widgets/ScheduleWidget.test.tsx` still carries the stale `vi.mock`). Existing LOW open item still valid.
- `videoActivityDriveService.ts`: Still no production imports (not re-verified this cycle; no commits touched it).
- `scripts/tools/`: Confirmed still deleted (`ls scripts/tools` → no such directory).
- `utils/imageProcessing.ts:109`: Not re-verified this cycle; no commits touched the file.
- `utils/periodCompat.ts` — `buildPeriodFields`: Still no production imports (grep confirmed zero call sites outside the file itself).

Migration code + dead exports + console.log audit (2026-08-09, re-verified):

- Old type strings 'timer', 'stopwatch': Only in `utils/migration.ts:71-80` — correct.
- Old type string 'workSymbols': Only in `utils/migration.ts:93` — correct.
- `migrateLocalStorageToFirestore()`: Still actively called in `context/DashboardContext.tsx:2046`. Existing MEDIUM open item still valid.
- New dev-paul commits since 2026-08-02: fix(pr-2412) case-insensitive dedup for preset sub emails (components/admin/PresetSubEmailsManager.tsx — 4-line change; no new utility files, no dead exports); docs(rich-response) series (docs only); fix: address PR review (modal Escape guard, domain trim, beta-user dedup — admin components; no new utility files); fix(plc) clear stale directory entries on scope change (hooks/usePlcBuildingDirectory.ts + new utils/plcDirectorySubscriptionKey.ts — new utility confirmed actively imported: `hooks/usePlcBuildingDirectory.ts:12` imports `shouldClearPlcDirectoryOnScopeChange` from it; live, not dead).
- Commented-out code: Zero in new commits (usePlcBuildingDirectory.ts has inline explanatory comments only — not commented-out code blocks).
- console.log(): Zero in components/, context/, hooks/, utils/.
- `useScaledFont.ts`: Still dead (no production import found). Existing LOW open item still valid.
- `videoActivityDriveService.ts`: Still no production imports. Existing LOW open item still valid.
- `scripts/tools/`: Still present with 9 Python/Playwright scripts. Existing MEDIUM open item still valid.
- `utils/imageProcessing.ts:109`: `console.warn` on success still present. Existing LOW open item still valid.
- `utils/periodCompat.ts` — `buildPeriodFields`: Still no production imports (`resolvePeriodNames` is imported at `hooks/useQuizSession.ts:49` but `buildPeriodFields` is not). Existing LOW open item still valid.

Migration code + dead exports + console.log audit (2026-08-02, re-verified):

- Old type strings 'timer', 'stopwatch': Only in `utils/migration.ts:71-80` — correct.
- Old type string 'workSymbols': Only in `utils/migration.ts:93` — correct.
- `migrateLocalStorageToFirestore()`: Still actively called in `context/DashboardContext.tsx:2046`. Existing MEDIUM open item still valid.
- New dev-paul commits since 2026-07-26: docs(admin) DashboardProvider note (4cacab05 — docs only); fix(schedule) events below list + keep settings open (0bda0ed1 — Schedule/Settings.tsx; new `isBuildingSyncEnabled` toggle is a live config field, not a dead export); docs commits — all UI/logic/docs with no new utility files introduced.
- Commented-out code: Zero in components/, context/, hooks/, utils/.
- console.log(): Zero in components/, context/, hooks/, utils/.
- `useScaledFont.ts`: Still dead. Existing LOW open item still valid.
- `videoActivityDriveService.ts`: Still no production imports. Existing LOW open item still valid.
- `scripts/tools/`: Still present with 9 Python/Playwright scripts. Existing MEDIUM open item still valid.
- `utils/imageProcessing.ts:109`: `console.warn` on success still present. Existing LOW open item still valid.
- `utils/periodCompat.ts` — `buildPeriodFields`: Still no production imports (`resolvePeriodNames` is imported at `hooks/useQuizSession.ts:49` but `buildPeriodFields` is not). Existing LOW open item still valid.

Migration code + dead exports + console.log audit (2026-07-26, re-verified):

- Old type strings 'timer', 'stopwatch': Only in `utils/migration.ts:71-80` — correct.
- Old type string 'workSymbols': Only in `utils/migration.ts:93` — correct.
- `migrateLocalStorageToFirestore()`: Still actively called in `context/DashboardContext.tsx:2046`. Still needed. Existing MEDIUM open item still valid.
- New dev-paul commits since 2026-07-19: fix(Countdown), fix(FolderTree), fix(i18n), fix(gcPlcOrphans), fix(NextUp auto-expiry), fix(dock Escape leak), fix(auth InviteAcceptance), fix(functions expireActivityWallShares), PR #2272 review fixes — all UI/logic/fixes; no new utility files introduced; no new dead exports, commented-out code, or console.log calls.
- Commented-out code: Zero in components/, context/, hooks/, utils/.
- console.log(): Zero in components/, context/, hooks/, utils/.
- `useScaledFont.ts`: Still dead. Existing LOW open item still valid.
- `videoActivityDriveService.ts`: Still no production imports. Existing LOW open item still valid.
- `scripts/tools/`: Still present with 9 Python/Playwright scripts. Existing MEDIUM open item still valid (supplement note added about root scripts/ .js files).
- `utils/imageProcessing.ts:109`: `console.warn` on success still present. Existing LOW open item still valid.
- NEW: `utils/periodCompat.ts` exports `buildPeriodFields` — zero production imports found in components/, hooks/, utils/ (excluding the file itself). See new LOW open item.
- NEW: `scripts/` root directory contains ~10 one-shot backfill/utility `.js` scripts beyond the CI helpers. These are stale dev-session artifacts distinct from `scripts/tools/`. See supplement note on existing MEDIUM open item.

Migration code + dead exports + console.log audit (2026-07-19, re-verified):

- Old type strings 'timer', 'stopwatch': Only in `utils/migration.ts:71-80` — correct.
- Old type string 'workSymbols': Only in `utils/migration.ts:93` — correct.
- `migrateLocalStorageToFirestore()`: Still actively called in `context/DashboardContext.tsx:2046`. Still needed. Existing MEDIUM open item still valid.
- New dev-paul commits since 2026-07-12: fix(Countdown), fix(FolderTree), fix(i18n), fix(gcPlcOrphans), plus docs — all UI/logic/docs; no new utility files introduced; no new dead exports, commented-out code, or console.log calls.
- Commented-out code: Zero in components/, context/, hooks/, utils/. One line in a test file (`ScheduleWidget.test.tsx:57` — stale `vi.mock('@/hooks/useScaledFont')`, already tracked as part of the useScaledFont LOW open item).
- console.log(): Zero in components/, context/, hooks/, utils/.
- `useScaledFont.ts`: Still dead. Existing LOW open item still valid.
- `videoActivityDriveService.ts`: Still no production imports. Existing LOW open item still valid.
- `scripts/tools/`: Still present with 9 Python/Playwright scripts. Existing MEDIUM open item still valid.
- `utils/imageProcessing.ts:109`: `console.warn` on success still present. Existing LOW open item still valid.

Migration code + dead exports + console.log audit (2026-07-05, re-verified):

- Old type strings 'timer', 'stopwatch': Only in `utils/migration.ts:71-80` — correct.
- Old type string 'workSymbols': Only in `utils/migration.ts:93` — correct.
- `migrateLocalStorageToFirestore()`: Still actively called in `context/DashboardContext.tsx`. Still needed.
- New dev-paul commits since 2026-06-28: fix(analytics), pr-review batch, fix(widgets) local-time date helpers, fix(layout) isLocked gaps, fix(functions), fix(state) — all docs/UI/logic; no new utility files introduced; no new dead exports, commented-out code, or console.log calls.
- NEW: `scripts/checkTestCounts.mjs` (added by fix(test): add CI guard for silently-omitted Vitest test suites (#2139)) — classified as ONGOING CI HELPER, not a legacy issue. Has accompanying `scripts/checkTestCounts.test.ts` and `scripts/test-count-baseline.json`. Wired as `pnpm test:counts` in package.json. Not yet in `.github/workflows/` CI pipelines. Status: new tooling in adoption phase, no action needed.
- `useScaledFont.ts`: Still dead. Existing LOW open item still valid.
- `videoActivityDriveService.ts`: Still no production imports. Existing LOW open item still valid.
- `scripts/tools/`: Still present with 9 Python/Playwright scripts. Existing LOW open item still valid.

Migration code + dead exports + console.log audit (2026-06-28, re-verified):

- Old type strings 'timer', 'stopwatch': Only in `utils/migration.ts:71-80` — correct.
- Old type string 'workSymbols': Only in `utils/migration.ts:93` — correct.
- `migrateLocalStorageToFirestore()`: Still actively called in `context/DashboardContext.tsx`. Still needed.
- New commits since 2026-06-21: fix(activity-wall) empty-state heading scale, audit(saturday) journal updates, upstream: refactor(rules), review fixes #2076, rules/auth hardening #2081, fix(ci), fix(lint). All are rules/CI/docs/UI-only; no new utility files introduced.
- Commented-out code: None found. New commits contain no commented-out blocks.
- console.log(): Zero in components/, context/, hooks/, utils/.
- `useScaledFont.ts`: Still dead — `ScheduleWidget.test.tsx` mocks it but no production component imports it. Existing LOW open item still valid.
- `videoActivityDriveService.ts`: Still no production imports. Existing LOW open item still valid.
- `scripts/tools/`: Still present with 9 Python/Playwright scripts. Existing LOW open item still valid.

Migration code + dead exports + console.log audit (2026-06-21, re-verified):

- Old type strings 'timer', 'stopwatch': Only in `utils/migration.ts:71-80` — correct.
- Old type string 'workSymbols': Only in `utils/migration.ts:93` — correct.
- `migrateLocalStorageToFirestore()`: Still actively called in `context/DashboardContext.tsx`. Still needed.
- New commits since 2026-06-14: fix(widgets/expectations) use shared Toggle, audit(saturday) journal updates, ecbd1384 (Toggle fix) — all docs/UI-only; no new utility files introduced.
- Commented-out code: None found. New commits contain no commented-out blocks.
- console.log(): Zero in components/, context/, hooks/, utils/.
- `useScaledFont.ts`: Still dead — `ScheduleWidget.test.tsx` mocks it but no production component imports it. Existing LOW open item still valid.
- `videoActivityDriveService.ts`: Still no production imports. Existing LOW open item still valid.
- `scripts/tools/`: Still present with 9 Python/Playwright scripts. Existing LOW open item still valid.

Migration code + dead exports + console.log audit (2026-06-14, re-verified after dev-paul rebase):

- Old type strings 'timer', 'stopwatch': Only in `utils/migration.ts:71-80` and as `TimeToolMode` values in components — correct.
- Old type string 'workSymbols': Only in `utils/migration.ts:93` — correct.
- `migrateLocalStorageToFirestore()`: Still actively called in `context/DashboardContext.tsx:2042`. Still needed.
- New dev-paul commits merged since 2026-06-07: Remote v2 series (components/remote/controls/ + MobileRemoteView.tsx + useRemoteConnection.ts), wide-distro (utils/userTier.ts + config/featureDefaults.ts), fix(state) utils/activityWallNormalize.ts. All new utilities confirmed actively imported in production code: `userTier.ts` imported by `context/AuthContext.tsx`; `activityWallNormalize.ts` imported by `hooks/useActivityWallLibrary.ts`; all `components/remote/controls/` files imported by `RemoteWidgetCard.tsx`; `useRemoteConnection.ts` imported by `MobileRemoteView.tsx`. Clean.
- Commented-out code: None in new commits. `components/remote/` files have inline explanatory comments only — not commented-out code.
- console.log(): Zero in components/, context/, hooks/, utils/.
- `useScaledFont.ts`: Still dead — `ScheduleWidget.test.tsx` mocks it but no production component imports it. Existing LOW open item still valid.
- `videoActivityDriveService.ts`: Still no production imports. Existing LOW open item still valid.
- `scripts/tools/`: Still present with 9 Python/Playwright scripts. Existing LOW open item still valid.

Migration code + dead exports + console.log audit (2026-06-07, re-verified after dev-paul merge):

- Old type strings 'timer', 'stopwatch': Only in `utils/migration.ts:71-80` — correct.
- Old type string 'workSymbols': Only in `utils/migration.ts:93` — correct.
- `migrateLocalStorageToFirestore()`: Still actively called in `context/DashboardContext.tsx`. Still needed.
- New dev-paul commits merged (docs/unifier, D3/D4 refactors, WorkSymbols empty state, classroom Phase 2 with 13 new files): All new utilities (localDate.ts, classroomCourseLinks.ts, classroomAttachments.ts, publishGradePush.ts, ltiCourseLinks.ts, classroomGradePush.ts) confirmed imported in production code. No new dead exports introduced.
- Commented-out code: None found in new commits.
- console.log(): Zero in components/, context/, hooks/, utils/.
- `useScaledFont.ts`: Still dead — only mocked in `ScheduleWidget.test.tsx:34`. Stale mock. Existing LOW open item still valid.
- `videoActivityDriveService.ts`: Still no production imports. Existing LOW open item still valid.
- `scripts/tools/`: Still present with 9 Python/Playwright scripts. Existing LOW open item still valid.

Migration code + dead exports + console.log audit (2026-05-31, re-verified):

- Old type strings 'timer', 'stopwatch': Only in `utils/migration.ts:71-80` — correct. TimeTool uses 'timer'/'stopwatch' as `TimeToolMode` enum values, not legacy WidgetType strings.
- Old type string 'workSymbols': Only in `utils/migration.ts:93` — correct.
- `migrateLocalStorageToFirestore()`: Still actively called in `context/DashboardContext.tsx:2027`. Still needed.
- New commits since 2026-05-24 (classroom-addon, SmartNotebook fixes, Spotify fixes): No new utility files added to this branch (classroom-addon utils like `classroomGradePush.ts` exist only in dev-paul, not merged here). No new commented-out code blocks. console.log(): Zero in components/, context/, hooks/, utils/.
- `useScaledFont.ts`: Still dead — `ScheduleWidget.test.tsx:34` mocks it (`vi.mock('../../hooks/useScaledFont')`) but no production component imports it. The mock is stale (the test may no longer need it).
- `videoActivityDriveService.ts`: Still no production imports in components/, hooks/, utils/ (excluding the file itself and its test).
- `scripts/tools/`: Still present with 9 Python/Playwright scripts. Open item still valid.

Migration code + dead exports + console.log audit (2026-05-24, re-verified):

- Old type strings 'timer', 'stopwatch': Only referenced in `utils/migration.ts:71-80` — correct. Not generated elsewhere.
- Old type string 'workSymbols': Only referenced in `utils/migration.ts:93` — correct.
- `migrateLocalStorageToFirestore()`: Actively called in `context/DashboardContext.tsx:1971`. Still needed.
- New utils since 2026-05-17: `quizBehavior.ts`, `videoActivityBehavior.ts`, `notebookPlacedAssets.ts` — all imported from production code (plc components, notebook hooks). Clean.
- Commented-out code: None found in new commits (feat(plc), feat(notebook)).
- console.log(): Zero in components/, context/, hooks/, utils/.

Migration code audit (2026-05-17, re-verified):

- Old type strings 'timer', 'stopwatch': Only referenced in `utils/migration.ts:71-80` — correct. Not generated anywhere else.
- Old type string 'workSymbols': Only referenced in `utils/migration.ts:93` — correct.
- `migrateLocalStorageToFirestore()`: Actively called in `context/DashboardContext.tsx:1928`. Still needed.
- Commented-out code: None found. All detected blocks are legitimate JSDoc.
- console.log(): Zero in components/, context/, hooks/, utils/.

Migration code audit (2026-05-03):

- Old type strings 'timer', 'stopwatch': Only referenced in `utils/migration.ts` migrateWidget() handler — correct. `utils/migration.ts:71-80` transforms to 'time-tool'. Confirmed still clean; 'timer'/'stopwatch' strings found in TimeTool components are `TimeToolMode` values, not legacy WidgetType strings.
- Old type string 'workSymbols': Only referenced in `utils/migration.ts:93` — transforms to 'expectations'. Zero usage elsewhere.
- `migrateLocalStorageToFirestore()`: Actively called in `context/DashboardContext.tsx:1168` with proper guard. Still needed.

Commented-out code (2026-05-03): No blocks of actual commented-out code found. Blocks detected by pattern scan were legitimate JSDoc documentation comments. Clean.

Dead exports (2026-05-03): No new abandoned exports found. New utils file `quizSyncMigration.ts` is actively imported by two hooks. Clean.

console.log() calls (2026-05-03): Zero `console.log()` calls in components/, context/, hooks/, utils/. `console.error()` calls in admin UI are legitimate error handlers. Clean.

---

## Completed

### MEDIUM scripts/tools/\*.py — 9 stale dev-session scripts including one that writes to source files

- **Detected:** 2026-04-16 (severity upgraded 2026-07-12)
- **Completed:** 2026-08-09
- **File:** scripts/tools/ (verify_routines_manager.py, verify_dock_icons.py, verify_routines.py, verify_lunch_count.py, refactor_manager.py, fix_buttons.py, inspect_buttons.py, debug_admin_settings.py, debug_landing.py)
- **Detail:** The `scripts/tools/` directory held 9 Python/Playwright dev-session scripts, none wired into any CI pipeline. `fix_buttons.py` directly wrote to `components/widgets/Breathing/BreathingWidget.tsx` — a standing safety/confusion risk if accidentally re-run — and `refactor_manager.py` read from a `FeaturePermissionsManager.tsx.bak` backup that no longer exists. Severity had been upgraded to MEDIUM because a script that mutates source files in the working tree is a hazard.
- **Resolution:** Deleted the entire `scripts/tools/` directory via `git rm -r scripts/tools/`. Pre-deletion verification: `grep -rn "scripts/tools"` and per-filename greps across `package.json`, `functions/package.json`, `.github/workflows/`, and all `.js`/`.ts`/`.mjs`/`.md` sources returned zero references (only this journal mentioned them). Deleting `.py` files does not touch the TypeScript build, ESLint, or the test suites; `pnpm type-check` and `pnpm lint` remain clean. Ongoing E2E coverage is provided by `tests/e2e/` (Playwright + `pnpm test:e2e`), unaffected.
- **Scope note:** Only the `scripts/tools/*.py` portion of the original combined item is resolved here. The root `scripts/*.js` one-shot backfill/migration scripts (a distinct, lower-risk set that operates against Firestore and may still be operationally needed) were split into a separate narrowed LOW Open item rather than bulk-deleted unattended.

_No other completed items yet._
