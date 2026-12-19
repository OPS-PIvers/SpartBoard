# Decisions recorded in the config code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 36 entries.

## `config/aiIntegrations.ts`

- **ai-integration-no-fallback**: Never switched to Gemini on its own; with no usable model the call fails.

## `config/buildings.ts`

- **building-grade-fallback**: Fallback grade levels derived from a BuildingRecord's type when the `grades` string is unparseable. 'other' defaults to every band (matching the seeded K-12 "Orono Community Education" building above) rather than an empty array — an empty `gradeLevels` hides every grade-gated widget in FeaturePermissionsManager's building filter, which is worse than showing everything for a building that doesn't fit a single grade band.
- **lunchcount-school-site-type**: Returns true when a building ID — canonical or legacy long-form — maps to a building that supports the LunchCount widget. Note: does NOT narrow to `LunchCountConfig['schoolSite']`, because the runtime value may be a canonical short ID (e.g. `schumann`) that is not in that literal union. Use {@link toLunchCountSchoolSite} to get a value that is safe to store in `LunchCountConfig['schoolSite']`.
- **lunchcount-school-site-ids**: Canonical (short) → LunchCount long-form ID map. `LunchCountConfig['schoolSite']` still uses the legacy long-form IDs (`schumann-elementary`, `orono-high-school`, ...) as Firestore doc keys for Nutrislice menu lookups. User profiles, however, store `selectedBuildings` in canonical short form (`schumann`, `high`, ...) after being normalized on load. Callers that need to translate a canonical building ID into a valid `schoolSite` value should go through this map.
- **building-keyed-record-proto**: Object.create(null) instead of {} so that a stored key like "**proto**" (however unlikely) doesn't walk the prototype chain or trigger the **proto** setter.
- **building-id-canonicalization**: Returns a new record whose keys have been normalized via {@link canonicalBuildingId}. Use when reading Firestore data that is keyed by building ID (e.g. `feature_permissions.*.config.dockDefaults`, `buildingDefaults`) so legacy stored keys (`orono-high-school`) resolve against canonical lookup IDs (`high`). If a legacy alias and its canonical key both exist, the canonical key wins regardless of iteration order; two aliases collapse last-wins.
- **building-id-canonicalization**: Returns the canonical (current) building ID for a stored ID. If the stored ID is already canonical or unknown, it is returned unchanged. All consumers that read building IDs from user profiles, member docs, or Firestore should pass values through this before lookup so legacy data continues to work.
- **building-id-aliases**: Legacy → canonical building ID alias map. Background: prior to the Organization Buildings admin panel shipping, the canonical IDs were the long forms below. User profiles, root user docs, and Feature Permissions all stored these. When the panel began writing short IDs (`high`, `intermediate`, etc.) to Firestore, the two ID spaces drifted apart: - Sidebar wrote `selectedBuildings: ['orono-high-school']` (legacy) - Org admin panel wrote `members.buildingIds: ['high']` (canonical) The two never matched, so feature-permission filtering, analytics labelling, grade-level inference, and the sidebar's own selected-state indicator all broke for affected users. The alias map lets every reader normalize legacy IDs to canonical IDs transparently. A one-off backfill script (`scripts/backfill-user-building-ids.js`) rewrites stored data to canonical IDs so the alias map can eventually be retired.

## `config/colors.test.ts`

- **color-accessible-name-fallback**: Regression: white is appended to WIDGET_PALETTE by some consumers (e.g. MusicWidget's textColors) but isn't a STANDARD_COLORS member, so it must be explicitly present here or the `?? c` fallback used by consumers exposes the raw hex string as an accessible name.

## `config/constants.ts`

- **classroom-assign-oauth-scope**: Gates the dashboard "Assign to Google Classroom" entry point (the teacher-initiated / partner-first flow: SpartBoard creates the courseWork + its own add-on attachment, unlocking due-date sync). ENABLED 2026-06-05, after the safety interlocks cleared: the `classroom.coursework.students` restricted scope was declared on the Google Workspace Marketplace listing + OAuth consent screen, and the prod OAuth client (`759666600376-hdc7…`) confirmed still Trusted in Admin → API Controls. Those are the guards against the org-wide "Account Restricted" sign-in outage (see knowledge_oauth_marketplace_scope_block); the new scope is requested only when a teacher actually uses this button (incremental consent). The feature only functions on prod — add-on launches don't reach the dev preview origin.

## `config/devProject.ts`

- **dev-drive-folder**: Dev files live in their own Drive folder so dev can never write a prod file (utils/devDriveWriteGuard.ts).

## `config/districtPackages.ts`

- **package-default-full**: An id missing from the tables is treated as Full, so a new key never opens to a smaller package.

## `config/featureDefaults.ts`

- **widget-default-min-tier**: In-code default minimum tier per widget, applied by `canAccessWidget(...)` when NO `feature_permissions/{widgetType}` doc exists yet (docs/wide-distro-plan.md Phase 3). Mirrors `FeatureDefault.defaultMinTier` but for the widget gate: a Google-API-backed widget defaults to `'org'` so external/free-tier users (basic OAuth scopes, no Google integration) are denied while org + internal pass — without an admin needing to hand-author a permission doc. The Dock / widget library already hide widgets where `canAccessWidget` is false, so the affordance disappears cleanly rather than erroring. Only widgets that actually need a tier floor are listed; an absent entry means "no floor" (the historical public-by-default behavior for widgets with no permission doc). Once an admin persists a `feature_permissions/{widgetType}` doc, that doc's own `minTier` is authoritative and this default no longer applies (matching the doc-wins precedence of the feature path). - `calendar` (label "Events") renders Google Calendar events via `GoogleCalendarService` — a Google-API surface, so org-and-up only.
- **quiz-media-response-gate**: Student audio responses. Fail-closed on purpose: no permission record means denied, matching `isQuizMediaResponseGranted` in `functions/src/quizMediaArchive.ts`. Read it through `canAccessQuizMediaResponse`, never `canAccessFeature`.
- **google-api-tier-floor**: Google-API-backed (assign quizzes/video activities to Google Classroom + push grades). Default-public keeps the historical missing-doc convention for the accessLevel, but a default tier floor of `org` denies external/free-tier users (basic scopes only) while org + internal pass (docs/wide-distro-plan.md Phase 3: free tier "excludes all Google-API features"). An admin can still tighten to `internal` via a persisted doc; that doc's own `minTier` then takes over. The `canAccessFeature ('google-classroom')`-gated affordances (VideoActivity assign + results, quiz Classroom push) hide cleanly.
- **google-api-tier-floor**: Google-API-backed (attaches Google Drive files as AI context). Default tier floor of `org` denies external/free-tier users — they have only the basic OAuth scopes and no Drive integration — while org + internal pass (docs/wide-distro-plan.md Phase 3: free tier "excludes all Google-API features"). The `useFeaturePermission`-gated affordances hide cleanly.
- **feature-defaults-record**: Required defaults for every global feature. The `Record<GlobalFeature, FeatureDefault>` (NOT `Partial`) is load-bearing: TypeScript will reject any new `GlobalFeature` union member that doesn't declare its defaults here. Keep this honest — don't add features to the union without adding a corresponding entry, even if the entry is just the "all public, all on" baseline.
- **default-min-tier**: Default minimum tier applied by `canAccessFeature(...)` when NO permission doc exists (docs/wide-distro-plan.md Phase 3). This is the in-code default for the wide-distribution Google-API gate: an external/free-tier user is denied while org + internal pass, without needing a hand-authored admin doc. Undefined ⇒ no tier floor (the historical baseline; every feature written before the tier model behaves exactly as before). Note: this default ONLY applies to the missing-doc path. Once an admin persists a `global_permissions/{featureId}` doc, that doc's own `minTier` field (which may be unset) is authoritative — the admin can loosen or tighten it, and an explicitly-unset `minTier` on a real doc means "no floor", matching the pre-tier back-compat contract. Admins always bypass tier checks (same as accessLevel), so this never affects an admin's own access.
- **feature-missing-doc-default**: When TRUE, `canAccessFeature(...)` returns true when no permission doc exists (default-public — the historical baseline). When FALSE, returns false (default-off). Use FALSE for features that depend on external configuration (OAuth secrets, redirect URIs, API keys) and would surface a broken UX if the code defaulted to enabled without an explicit admin opt-in. `personal-spotify` is the current example: shipping the code is not the same as shipping the OAuth setup.

## `config/firebase.ts`

- **view-as-session-storage**: A view-as tab keeps its session in memory so the admin's signed-in tabs are never replaced (D4).
- **google-oauth-path-b-scopes**: Google OAuth scopes the app requests at sign-in and when SILENTLY refreshing the shared access token. Path B (docs/wide-distro-plan.md): the login request asks ONLY for the unrestricted `drive.file` scope — which needs no Google verification — so the app can ship to external/unverified users without a consent-screen warning. The two "sensitive" scopes formerly listed here (`spreadsheets`, `calendar.readonly`) are now acquired ON DEMAND the first time a user touches Sheets/Calendar, via `AuthContext.ensureGoogleScope` (GIS token client). For every existing user who already granted them, the on-demand acquisition is a SILENT re-mint (no popup) and their experience is unchanged; for a never-granted user it surfaces a one-time consent on first use. IMPORTANT: dropping a scope from this REQUEST does NOT drop it from an existing GRANT. A user who previously consented to Sheets/Calendar keeps that grant; the narrowed login simply stops asking new users for it up front. Deliberately excludes restricted scopes (e.g. drive.readonly): the Google Picker grants per-file access under drive.file via PickerBuilder.setAppId, so broad Drive read access is never needed. NOTE: a token minted from a single grant carries ALL scopes that grant authorized, regardless of which subset is named in any one request. So a silent re-mint here returns a token that already includes Sheets/Calendar for users who granted them — see `ensureGoogleScope`.
- **auth-bypass-localhost-only**: Authentication bypass flag. Controlled via the Vite environment variable `VITE_AUTH_BYPASS`. IMPORTANT SECURITY WARNING: - This must only ever be used in development or automated testing. - It must NEVER be enabled in production, as it bypasses normal auth. Defense-in-depth: the bypass is honored ONLY when the app is served from a localhost origin (local `pnpm dev` and the Playwright E2E `vite preview` server, both on localhost:3000). On ANY deployed origin — spartboard.web.app, *.firebaseapp.com, dev-preview channels — it is force-disabled at runtime, regardless of how the bundle was built. So even if a production bundle is accidentally built with VITE_AUTH_BYPASS=true and shipped via a manual `firebase deploy`, the deployed app can never authenticate as the mock user. This is a runtime ORIGIN check rather than `import.meta.env.PROD` on purpose: the E2E suite runs a _production_ build (`vite build && vite preview`) on localhost and legitimately needs the bypass, so a `!PROD` guard would break it. Origin distinguishes "served locally for dev/test" from "deployed".

## `config/instructionalIcons.test.ts`

- **instructional-icon-name-test**: TypeScript can't catch a bad name here (plain `string[]`); consumers silently return null, so the option just vanishes — this test is the only safety net.

## `config/mountedBoardCache.ts`

- **mounted-board-cache-reserve**: Maximum number of Boards mounted at any moment. This is the TOTAL cap — pinned Boards (live-session hosts) and LRU Boards share this budget. Pinned slots reduce the LRU window correspondingly. There is a safety floor: at least one slot is always reserved for the active Board even if all other slots are pinned. Default 2: enough to make "switch to look up something, switch back" preserve drawing/timer/video state on the originating Board. Higher values risk audio-context fights, webcam contention, and unbounded Firestore subscriptions in hidden Boards' widgets.

## `config/organization.ts`

- **operator-org-client-gates**: The one org `firestore.rules` can reach by fixed path — see isMemberSuperAdmin() and notDeactivated() there. Rules cannot enumerate orgs, so a `super_admin` member doc in any other org grants nothing server-side; client gates that mirror those rules must compare against this id rather than trusting roleId alone.

## `config/professionalLearningDelivery.ts`

- **pl-delivery-server-mirror**: Professional Learning delivery (docs/plans/PROFESSIONAL_LEARNING.md L13): Required assignments, progress and what a learner sees. assignmentReaches mirrors functions/src/plProgressLogic.ts, which enforces it.

## `config/professionalLearningReports.ts`

- **district-report-privacy**: The district report as sheet tabs; every row is a count, never a person.

## `config/pronunciationGroups.ts`

- **pronunciation-recognizer-tolerance**: Always correct, never shown, missed or forgiven (§4.2). S11 may add pairs only with Paul's yes.

## `config/pronunciationSoundNames.ts`

- **speak-no-ipa-for-students**: Plain names, example words and hints for every sound Speak can mark (plan §4.5, F10); students never see IPA.

## `config/quizRecordingDefaults.ts`

- **quiz-recording-legacy-roundtrip**: Coerces a stored/authored block into a usable one. Returns `undefined` for absent input so a legacy question stays legacy — never synthesise a block. The rebuilt object drops the authoring-only `priorTimeLimit` by design.

## `config/subLaunchAsTeacher.ts`

- **sub-launch-cross-user-write**: Let a named substitute start a quiz, video activity, guided activity or flashcard set in the teacher's own account, so the results land with the teacher (plan D7, D14). Ships OFF in both projects: it is the one part of substitute sharing where a Cloud Function writes on another user's behalf, and flipping it back is the kill switch.

## `config/timeTool.ts`

- **timetool-duration-clamp**: Upper bound for a timer duration, in seconds — matches the admin panel's `999` min + `59` s input ceiling. Shared by the panel (input clamp) and the validator (extraction clamp) so a value can't be stored that the panel would then re-display as a different, clamped number.

## `config/tools.ts`

- **tools-catalog-not-exhaustive**: TOOLS is the Dock-facing catalog of user-selectable widgets. It is intentionally NOT exhaustive over the `WidgetType` union — several `WidgetType`s are registered in `WIDGET_COMPONENTS`, `widgetDefaults.ts`, etc., but are deliberately excluded here because they cannot be added directly from the Dock: - `catalyst-instruction`, `catalyst-visual` — companion sub-widgets spawned programmatically by the `catalyst` widget. - `blooms-detail` — read-only companion widget spawned by the `blooms-taxonomy` widget. - `mathTool` — individual math-tool instance spawned by the `mathTools` palette (the palette itself IS in the Dock). - `custom-widget` — created via the Custom Widget system, surfaced in the Dock through `CustomWidgetsContext`, not through this catalog. - `onboarding` — one-time system widget that is added automatically for new users; never user-selectable. - `sticker` — handled via a hard-coded branch in `WidgetRenderer.tsx`; spawned by the `stickers` (StickerBook) widget. If you add a new `WidgetType` that is meant to be user-selectable, add an entry below. If it is programmatically spawned, add it to the list above instead of this array so future maintainers know it was an intentional omission.

## `config/tourAnchors.ts`

- **tour-pii-blur**: Stable live-tour anchors; tests/tourAnchors.test.ts fails if a key stops being rendered. Separately, `data-pii` marks student faces, photos and free-form work, which tour recordings always blur.

## `config/widgetEnvelopes.ts`

- **blooms-pyramid-min-size**: min(w,h) must stay above ~240 so the pyramid's cqmin clamp() floors never bind.

## `config/widgetGradeLevels.ts`

- **grade-override-empty-means-none**: Returns true when a widget should be visible to a user whose buildings resolve to `userGradeLevels`. Empty `userGradeLevels` means "no building filter" — all widgets match. The admin override in `featurePermissions[].gradeLevels` only narrows visibility when it is non-empty. An empty array is treated as "no override" so an accidental deselect-all in Feature Permissions cannot hide a widget from every user with a non-empty grade set.
