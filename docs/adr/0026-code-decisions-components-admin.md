# Decisions recorded in the components-admin code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 166 entries.

## `components/admin/ActivityWallConfigurationPanel.test.tsx`

- **building-id-canonicalization**: Saved config is canonically keyed ('schumann'); the org's building doc resolves to the legacy id.
- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id — see config/buildings.ts's BUILDING_ID_ALIASES.

## `components/admin/AdminCalendarFetcher.tsx`

- **building-id-canonicalization**: The canonical entry is the one admins save; a legacy alias only fills in when it is missing.
- **admin-calendar-sync-transaction**: Re-read the live doc in a transaction so admin edits made during the sync survive and removed buildings are not recreated.
- **admin-calendar-consent**: Never this admin's own calendar: it would be read with their token.
- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.
- **admin-calendar-consent**: Re-acquire the token each sync cycle so an expired GIS token (~1h TTL — exactly this effect's interval) never reaches the Calendar API. Silent only (background effect, no gesture); null → not connected, stay idle. Read through the ref so the interval effect stays stable across token refreshes (see the ref declaration above) yet still calls the freshest `ensureGoogleScope`.
- **admin-calendar-token-presence**: Flip only on a null<->non-null change. A same-presence token-VALUE refresh (the proactive ~50-min loop re-mints the token) keeps the same calendarToken, so the hourly sync interval below (which deps on calendarToken) isn't torn down and reset before it can fire. fetchAll re-acquires a fresh token per cycle via ensureGoogleScopeRef, so a stale value here is harmless — calendarToken is only a "connected" gate.
- **admin-calendar-consent**: Silently probe for a calendar token whenever an admin with calendar config is present. Non-interactive: never opens a popup from this headless effect. All setState happens asynchronously (inside the awaited IIFE / null-reset branch is also async), never synchronously in the effect body.
- **admin-calendar-sync-interval**: `ensureGoogleScope` is a useCallback whose identity changes on EVERY token refresh (its deps include `googleAccessToken`, which the proactive ~50-min refresh loop rewrites). If the hourly interval effect below listed it as a dependency, that identity churn would tear down + recreate the effect (clearInterval) and reset the 1-hour timer before it ever fired — so the central calendar sync would NEVER run. Hold the latest callback in a ref and read it inside `fetchAll` so the interval can be set up exactly once and stay stable across token refreshes. The ref always sees the freshest `ensureGoogleScope` (and thus the freshest token) at call time.
- **admin-calendar-consent**: Path B: the central background sync needs the `calendar.readonly` scope, which is NOT requested at login. We acquire it SILENTLY here (this is a background effect with no user gesture — a popup would be blocked and is never appropriate). Admins who already granted it (e.g. via "Sync All Now") sync exactly as before; admins who haven't granted it resolve to null and the background sync simply stays idle until they seed consent from the gesture-driven "Sync All Now" button in CalendarConfigurationModal.

## `components/admin/AdminSettings.tsx`

- **draggable-window-propagation**: Close modal on Escape key press. Guard: if Escape originates from an input inside a DraggableWindow and reaches this listener (e.g. the widget's own handler stopped React propagation before DraggableWindow could call stopImmediatePropagation), don't close — the user was cancelling an inline edit, not dismissing this panel.

## `components/admin/AdminWeatherFetcher.tsx`

- **weather-null-temperature**: Station sensor reports no temperature; never store null (shows as 0°).
- **weather-proxy-cors**: Use our own Cloud Function proxy to avoid CORS issues entirely

## `components/admin/Analytics/AnalyticsManager.tsx`

- **analytics-effect-deps**: The tab bar is rendered both inside the data-backed view and in the links-only early return below, so it lives here as a single source of truth. It depends only on `tabs`/`selectedTab`/`setSelectedTab` — never on the analytics snapshot.
- **building-id-canonicalization**: Aggregate raw stored building IDs by their canonical form so legacy long-form IDs (e.g. `orono-high-school`) collapse onto the same dropdown entry as their canonical short form (`high`). The dropdown value is the canonical ID, which is what the filter comparisons above expect after they normalize each user's `buildings` entry.
- **analytics-error-classification**: 503 is the server's signal for "this org has no snapshot yet — wait for the next scheduled refresh." This is a benign state for a freshly-onboarded org; render a calm "scheduled refresh is on its way" notice instead of the red error banner. We accept the status alone because the body parse can fail (intermediary truncation, gzip error) and we'd rather misclassify a malformed 503 as cold-start than as a fatal error — the recompute scheduler will resolve either way and the UI is non-destructive.
- **analytics-snapshot-cache**: "Updated 4h ago · Next update at 5:00 AM" badge that replaces the previous manual Refresh button. Analytics are now computed once daily by a Cloud Scheduler job; a client-driven recompute would defeat the cache and reopen the unbounded-Firestore-reads cost path. The badge makes the cached nature of the data legible to the admin so they don't wonder why a recent change isn't reflected yet. `meta` is optional because page-load races and the `not-yet-computed` cold start can both arrive at the badge before the server has any snapshot to report on. In those cases the badge stays hidden — the surrounding error banner already carries the "Analytics ready at 5:00 AM Central" copy.

## `components/admin/Analytics/LinksPanel.tsx`

- **link-destination-validation**: Use the normalized URL validateDestination already computed (.url) for the href, not the raw prop, so the link target matches exactly what passed validation. The visible text/title still shows the stored value.
- **link-destination-validation**: Renders a destination as a real link only when it passes validation. A malformed/non-http(s) destination (e.g. an Admin-SDK write) renders as plain text instead of an inert <a> — an hrefless anchor still looks like a link and is announced as one by screen readers, which is misleading. The security decision (protocol allowlist) lives in `validateDestination`, so it is single-source. The render shell here is intentionally NOT shared with `DestinationCell` in LinkShortenerManager.tsx: that one uses a different truncation/layout structure (inline-flex + inner truncate span + icon) that doesn't collapse behind one component without restructuring this table's truncation DOM. If you change the validate→link/span/rel pattern, update BOTH this and DestinationCell to keep them in sync.

## `components/admin/Announcements/EmbedConfigEditor.tsx`

- **embed-url-blur**: Shorten the embeddable form (same as applyUrl/onBlur), not the raw input — otherwise clicking before blurring would capture a YouTube watch URL (which YouTube blocks from embedding) and the /r/code redirect would render a blank iframe.

## `components/admin/Announcements/Widget.tsx`

- **announcement-org-stamping**: Multi-tenant isolation: stamp the creating admin's org on new docs only (Orono admins resolve to 'orono'). On EDIT we PRESERVE the doc's existing orgId verbatim and never fall back to the editing admin's org: stamping a LEGACY (no-orgId, globally-visible) doc with the admin's org would silently hide a formerly-global announcement from every non-org user (the rules read gates an org-stamped doc behind isOrgMember(orgId)). A null/absent orgId is written as undefined (omitted) so the legacy/global visibility path still applies, never an explicit null. Backfilling legacy docs is a deliberate ops task, not a side effect of an unrelated edit.
- **announcement-legacy-schedules**: Preserve legacy time-only schedules: leave the date empty when the announcement was created before the date field existed. The overlay falls back to a daily-recurring HH:MM compare in that case. Defaulting here would silently convert the legacy schedule to a one-shot.
- **building-id-canonicalization**: targetBuildings may hold a legacy long-form id that would never match building.id's canonical form.
- **announcements-query-rules**: Subscribe to announcements collection. A site-wide super admin gets the whole collection unfiltered — the rules' isSuperAdmin() read branch is resource-independent. Any other admin (e.g. an org-scoped building_admin) MUST instead get a where('orgId','==', orgId) query: unlike plcs, this collection's read rule also has an "any authed user" branch for legacy/ global docs, so Firestore does NOT reject an unfiltered query for a non-super admin outright — it actually returns every doc, including a foreign org's (see tests/rules/announcementCrossOrgAdmin.test.ts's LEAK case). The where() filter is the only thing that excludes it. Mirrors hooks/usePlcs.ts's asAdmin mode. An admin with no org at all can't build a query the rules will ever authorize for their own docs, so the listener stays closed for them (same as usePlcs).

## `components/admin/BackgroundManager/index.tsx`

- **building-id-canonicalization**: buildingIds may hold a legacy long-form id that would never match building.id's canonical form.

## `components/admin/BetaUsersPanel.test.tsx`

- **beta-email-lowercase**: Every other "add beta user" call site in the app (GlobalPermissionsManager, BackgroundManager) lowercases the email before persisting it, because downstream consumers (Firestore array-contains queries in CustomWidgetsContext/useBackgrounds, case-sensitive `.includes()` checks in Cloud Functions) rely on betaUsers arrays being stored lowercase. This panel was the one outlier that stored whatever case the admin typed.

## `components/admin/BloomsTaxonomyConfigurationModal.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/BreathingConfigurationPanel.test.tsx`

- **building-id-canonicalization**: Saved config is canonically keyed ('schumann'), but this org's building doc still resolves to the legacy long-form id.
- **building-id-canonicalization**: The panel reads its building list from useAdminBuildings(), which for a real org can hand back a legacy long-form building doc id (e.g. `schumann-elementary`) when that org's building record predates the short-id migration — see config/buildings.ts's BUILDING_ID_ALIASES.

## `components/admin/BreathingConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/CalendarConfigurationModal.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.
- **admin-calendar-consent**: Never this admin's own calendar: it would be read with their account.
- **admin-calendar-consent**: Acquire the calendar.readonly scope on demand (Path B). This is the gesture that SEEDS consent for never-granted admins — interactive, so a consent popup is allowed; silent (no popup) for already-granted admins. Once granted, the persisted token also unblocks the background AdminCalendarFetcher. Null → user declined / no access.
- **calendar-scope-silent-probe**: Silent calendar-scope probe while the modal is open. NON-interactive — no popup from this effect. Already-granted admins flip to connected; others stay disconnected and use the gesture-driven sync/reconnect buttons.
- **save-after-failed-read**: Never offer defaults after a failed read: Save would overwrite the real doc.

## `components/admin/ChecklistConfigurationPanel.test.tsx`

- **building-id-canonicalization**: Saved config is canonically keyed ('schumann'), but this org's building doc still resolves to the legacy long-form id.
- **building-id-canonicalization**: The panel reads its building list from useAdminBuildings(), which for a real org can hand back a legacy long-form building doc id (e.g. `schumann-elementary`) when that org's building record predates the short-id migration — see config/buildings.ts's BUILDING_ID_ALIASES.

## `components/admin/ChecklistConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/ClassesConfigurationPanel.test.tsx`

- **building-id-canonicalization**: Saved config is keyed canonically ('schumann') but the building doc still resolves to the legacy long-form id.
- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id — see config/buildings.ts's BUILDING_ID_ALIASES.

## `components/admin/ClassesConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/ClockConfigurationPanel.test.tsx`

- **building-id-canonicalization**: Saved config is canonically keyed ('schumann'), but this org's building doc still resolves to the legacy long-form id.
- **building-id-canonicalization**: The panel reads its building list from useAdminBuildings(), which for a real org can hand back a legacy long-form building doc id (e.g. `schumann-elementary`) when that org's building record predates the short-id migration — see config/buildings.ts's BUILDING_ID_ALIASES.

## `components/admin/ClockConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/ConceptWebConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/CountdownConfigurationPanel.test.tsx`

- **building-id-canonicalization**: Saved config is canonically keyed ('schumann'), but this org's building doc still resolves to the legacy long-form id.
- **building-id-canonicalization**: The panel reads its building list from useAdminBuildings(), which for a real org can hand back a legacy long-form building doc id (e.g. `schumann-elementary`) when that org's building record predates the short-id migration — see config/buildings.ts's BUILDING_ID_ALIASES.

## `components/admin/CountdownConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can hand back a legacy long-form id (e.g. `orono-high-school`) when an org's building doc predates the short-id migration, so buildingDefaults reads/writes must key off the canonical id.

## `components/admin/DashboardTemplatesManager.tsx`

- **building-id-canonicalization**: targetBuildings may hold a legacy long-form id that would never match building.id's canonical form.

## `components/admin/DiceConfigurationPanel.test.tsx`

- **building-id-canonicalization**: Saved config is canonically keyed ('schumann'), but this org's building doc still resolves to the legacy long-form id.
- **building-id-canonicalization**: The panel reads its building list from useAdminBuildings(), which for a real org can hand back a legacy long-form building doc id (e.g. `schumann-elementary`) when that org's building record predates the short-id migration — see config/buildings.ts's BUILDING_ID_ALIASES.

## `components/admin/DiceConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/District/DistrictSwitchesPanel.tsx`

- **district-switches-save-race**: Switches wait for the saved lists, so a tap never saves over lists it hasn't read.

## `components/admin/DistrictLibrary/DistrictLibraryFolderView.tsx`

- **district-library-selection**: Selection belongs to the open place, so a move never takes rows the admin can't see.

## `components/admin/DockDefaultsPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key dockDefaults off the canonical id.

## `components/admin/DrawingConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/EmbedConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/ExpectationsConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key `buildings` off the canonical id.

## `components/admin/FeaturePermissionsManager.tsx`

- **empty-override-reset**: When toggling "ALL" off, reset to the widget's configured default rather than writing an empty array. An empty override is ambiguous and the Dock filter would hide the widget from every user whose buildings resolve to a non-empty grade set.
- **empty-override-reset**: If deselecting the last level would leave an empty array, fall back to the widget's configured default instead. An empty override is read as "no override" by matchesUserBuilding, so writing [] here would silently reset to the default anyway — writing the default explicitly keeps the UI state consistent with the persisted state and mirrors toggleAllGradeLevels.
- **firestore-no-undefined-fields**: Firestore rejects explicit `undefined` values; "no minimum tier" is modeled as an absent field, so strip it before persisting.

## `components/admin/FlashcardsSpeakWordsToCheck.tsx`

- **chrome-voices-async**: Chrome fills the voice list in after load, so Hear it re-checks when it changes.

## `components/admin/GraphicOrganizerConfigurationModal.test.tsx`

- **building-id-canonicalization**: Saved config is canonically keyed ('schumann'), but this org's building doc still resolves to the legacy long-form id.
- **building-id-canonicalization**: The panel reads its building list from useAdminBuildings(), which for a real org can hand back a legacy long-form building doc id (e.g. `orono-high-school`) when that org's building record predates the short-id migration (see canonicalBuildingId in config/buildings.ts).

## `components/admin/GraphicOrganizerConfigurationModal.tsx`

- **building-id-canonicalization**: useAdminBuildings() can hand back a legacy long-form id (e.g. `orono-high-school`) when an org's building doc predates the short-id migration, so buildings/buildingDefaults reads and writes below must key off the canonical id, not the raw selection.

## `components/admin/HelpCenter/HelpCenterManager.tsx`

- **help-center-order-merged-sequence**: Order values are shared with read-only items from other scopes, so the new numbers come from the merged category sequence, not the own-items index.
- **help-item-orgid**: orgId is fixed once written, so a scope change recreates the item and drops the old one.

## `components/admin/HelpCenter/helpCenterAdmin.ts`

- **help-item-orgid**: orgId can't change on update, so a scope change recreates the item under a new id.
- **help-item-rules-fields**: Updates never carry openCount, orgId or createdBy: the rules reject those.

## `components/admin/HexColorField.tsx`

- **native-color-swatch**: Normalise a stored hex colour to the 6-digit lowercase form that the native colour swatch requires. The text field and the server validator also accept 3-digit (`#abc`) and 8-digit alpha (`#aabbccdd`) hex, but the swatch silently renders those as black — so expand shortform and drop the alpha byte before handing the value to the swatch. `fallback` is always a valid 6-digit colour supplied by the panel.

## `components/admin/HotspotImageConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/MaterialsConfigurationPanel.test.tsx`

- **vitest-thenable-mock**: CRITICAL: never auto-stub `then`. A function-valued `then` makes this mocked module look like a thenable, so vitest's `await import(...)` tries to chain on it and never resolves — the worker hangs forever (this was the real cause of the "flaky 5s timeout" actually being an infinite stall). Symbols already fall through to `undefined` below.

## `components/admin/MaterialsConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/MiniAppLibraryModal.tsx`

- **building-id-canonicalization**: app.buildings may hold a legacy long-form id that would never match building.id's canonical form.

## `components/admin/MusicManager.tsx`

- **building-id-canonicalization**: buildingIds may hold a legacy long-form id that would never match building.id's canonical form.

## `components/admin/NeedDoPutThenConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/NextUpConfigurationPanel.test.tsx`

- **building-id-canonicalization**: Saved config is canonically keyed ('schumann'), but this org's building doc still resolves to the legacy long-form id.
- **building-id-canonicalization**: The panel reads its building list from useAdminBuildings(), which for a real org can hand back a legacy long-form building doc id (e.g. `schumann-elementary`) when that org's building record predates the short-id migration — see config/buildings.ts's BUILDING_ID_ALIASES.

## `components/admin/NextUpConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/NoteConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/NumberLineConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/Organization/OrganizationPanel.tsx`

- **org-delete-inflight**: A delete already sent to the server cannot be called back, so dismissing mid-flight would hide its outcome. Cancelling the preflight is harmless and stays allowed.
- **org-user-delete-server-recheck**: Step 2: the irreversible pass. The CF re-runs its own blocker scan, so a dependency added between preflight and confirm still refuses the delete.
- **org-archive-assert**: `archiveOrg` is scoped to the hook's active orgId, so the caller's id should always match. Assert it so a stale row in the view can't silently archive the wrong org.
- **secret-url-handling**: When the org's email queue is disabled, the reset-password CF returns the minted URL so the admin can deliver it manually. We surface it in a modal (sensitive — never logged, never toasted, never persisted). The URL itself lives in a ref rather than state so it doesn't appear in component-state snapshots (React DevTools state panel, error-boundary breadcrumbs, future session-replay tooling). Email-as-state is fine — it's not the credential.
- **org-super-admin-role-fold**: `superAdmin` already folds the operator-org check, so a raw `super_admin` roleId is not re-promoted here — outside the operator org the rules would refuse those writes.

## `components/admin/Organization/components/primitives.tsx`

- **modal-escape-capture-order**: Capture-phase + stopImmediatePropagation to pre-empt AdminSettings' bubble-phase document listener; mirrors captureEscape in components/common/Modal.tsx. Constraint: first-mounted wins, so nesting two of these would dismiss the outer one — no call site does today.

## `components/admin/Organization/lib/actorBuildingScope.ts`

- **building-id-canonicalization**: Canonicalizes a building_admin's memberBuildingIds so a legacy long-form ID (e.g. `orono-high-school`) still matches canonical BuildingRecord ids.

## `components/admin/Organization/lib/buildingUserCounts.ts`

- **building-id-canonicalization**: Canonicalize both sides so a legacy stored buildingId (e.g. `orono-high-school`) counts against its canonical building (`high`).

## `components/admin/Organization/lib/mediaTakes.ts`

- **media-takes-state**: A take is deletable while any copy of it may still exist — the Drive file, or a Storage transit object that outlived a failed archive. Only a settled `'deleted'` tombstone is never re-deletable: the server refuses it and the audit stamps stand. A `'deleting'` claim whose bytes were never confirmed stays selectable so an admin can retry it.

## `components/admin/Organization/views/BuildingsView.tsx`

- **building-id-canonicalization**: Building admins only see the buildings they manage and can't add new ones or archive existing ones. They can edit their own buildings. Canonicalize b.id: actorBuildingIds is already canonical, so a legacy stored id would never match raw.

## `components/admin/Organization/views/MediaReviewView.tsx`

- **media-review-not-flag-gated**: The console lists whatever `artifactArchive` entries exist and deletes them as a set (every take of one question for one student). It is compliance tooling, so it is deliberately NOT gated on the `quiz-media-response` feature flag — it must still clean up media recorded before it was turned off.

## `components/admin/Organization/views/UsersView.tsx`

- **org-user-status-rules**: Granular gating: status toggle only needs in-scope; role/buildings/delete additionally require manage privileges (domain admin or higher). A building admin (canManage false) can't change a higher tier's status; the rules refuse it. Building admins may deactivate but not reactivate; the rules refuse it.
- **bulk-move-replace-semantics**: Building picker for the bulk "Move to building" action. DECIDED semantics = REPLACE: the picked buildings overwrite each selected user's current building assignments (not merge). A confirm step spells out the replacement impact before the write fires. Reuses the Checkbox primitive + Confirm dialog.
- **building-id-canonicalization**: Canonicalize b.id: actorBuildingIds is already canonical, so a legacy stored id would never match raw.
- **org-account-wipe-super-admin-only**: Wiping a whole account is a heavier action than editing a roster row, so it stops at super admin even though domain admins can manage users.
- **bulk-selection-clear**: Filter changes must clear selection, otherwise bulk actions could fire against rows the user can no longer see. Per repo convention (see CLAUDE.md: "Move event-triggered logic into the event handler, not an effect"), the filter setters are wrapped instead of using useEffect.
- **building-id-canonicalization**: Canonicalize legacy long-form buildingIds (e.g. `orono-high-school`) so scoping/filtering/display match canonical BuildingRecord ids, per lib/buildingUserCounts.ts.
- **org-inactive-lockout**: M1 full sign-in lockout: 'inactive' both removes admin powers (via the organizationMembersSync CF deleting /admins/{email}) AND blocks the user from using the app — AuthContext signs an inactive member out and Firestore rules deny their teacher-data reads/writes (firestore.rules notDeactivated gate). Reactivation restores access on their next sign-in.

## `components/admin/PdfLibraryModal.tsx`

- **save-after-failed-read**: Never offer defaults after a failed read: Save would overwrite the real doc.
- **building-id-canonicalization**: pdf.buildings may hold a legacy long-form id that would never match building.id's canonical form.

## `components/admin/PermissionBuildingMultiSelect.tsx`

- **building-id-canonicalization**: selectedIds may hold a legacy long-form id that would never match a canonical building id.

## `components/admin/PlcResourcesManager/PlcRecoveryPanel.tsx`

- **plc-recovery-org-scope**: Only PLCs in the admin's own org are recoverable (mirrors the rule's `isOrgMember(resource.data.orgId)` + `orgId is string` gate). Org-less legacy PLCs are deliberately excluded.
- **plc-admin-recovery-rules**: Admin read mode: enumerate every PLC regardless of membership. The mutators used here (`adminReassignLead` / `deletePlc`) are authorized for a non-member admin by the rules layer.

## `components/admin/PollConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/PresetSubEmailsManager.tsx`

- **preset-sub-emails**: Normalize before dedup/store — Firestore and .includes() are case-sensitive. Dedup check lives inside the functional updater (not against the outer `draftEmails` closure) so two Add clicks in the same render tick can't both pass the check against the same stale snapshot and both append — same race this PR fixes in the share modals. draftEmails is always seeded from the normalized snapshot and new entries are always stored normalized, so a plain `===` is enough here (no per-comparison toLowerCase needed).
- **preset-sub-emails**: Compares against the RAW Firestore array, not the already-normalized snapshot.emails draftEmails is seeded from — comparing to the normalized list would always match right after seeding, permanently disabling Save for a building whose legacy data (case variants, whitespace, duplicates) needs the normalized/deduped result written back to Firestore.
- **preset-sub-emails**: Normalize legacy mixed-case entries the same way usePresetSubEmails does — otherwise a raw un-normalized value seeds draftEmails as-is, and typing its lowercase replacement gets silently blocked by the case-insensitive dedup check in addEmail below (correct dedup, but no visible cue that the old entry is the reason). Drop whitespace-only entries (mirrors usePresetSubEmails — see that hook for the empty-chip failure mode this prevents) and dedup via Set (the codebase's dedup convention elsewhere; O(n) vs the previous indexOf-based O(n²) filter).
- **preset-sub-emails**: The raw Firestore array (string entries only, unnormalized) as of this snapshot — used to compute `dirty` against, since `emails` is already normalized/deduped and comparing draftEmails to it would always match right after seeding, permanently disabling Save for a building whose legacy data needs the normalization written back.
- **preset-sub-emails**: Reconcile the selection when admin buildings finish loading (or change) and the current pick is no longer in the available list — otherwise the editor would read/write presets under a building id that is not shown in the picker, and the user can't recover without a page reload. In-render sync — see CLAUDE.md "Adjusting state while rendering".

## `components/admin/QRConfigurationPanel.test.tsx`

- **building-id-canonicalization**: Saved config is canonically keyed ('schumann'), but this org's building doc still resolves to the legacy long-form id.
- **building-id-canonicalization**: The panel reads its building list from useAdminBuildings(), which for a real org can hand back a legacy long-form building doc id (e.g. `schumann-elementary`) when that org's building record predates the short-id migration — see config/buildings.ts's BUILDING_ID_ALIASES.

## `components/admin/QRConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/QuizConfigurationModal.tsx`

- **building-id-canonicalization**: useAdminBuildings() can hand back a legacy long-form id, so read and write buildingDefaults under the canonical id like every other building reader.
- **quiz-config-sibling-keys**: Spread the stored config so sibling keys (notably `dockDefaults`, which AuthContext reads as an access gate) survive a save from this modal.

## `components/admin/QuizReadAloudConfigurationPanel.test.tsx`

- **quiz-read-aloud-writes**: A translation-only edit must not rewrite admin_settings/quiz_read_aloud.

## `components/admin/RandomConfigurationPanel.test.tsx`

- **building-id-canonicalization**: The panel reads its building list from useAdminBuildings(), which for a real org can hand back a legacy long-form building doc id (e.g. `schumann-elementary`) when that org's building record predates the short-id migration — see config/buildings.ts's BUILDING_ID_ALIASES.

## `components/admin/RandomConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/RevealGridConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/SaveAsTemplateModal.tsx`

- **template-type-isolation**: Subscribe to templates while modal is open. Filters by target kind so teachers updating a Board template never see Collection templates in the picker (and vice versa) — overwriting across types would corrupt the doc shape.

## `components/admin/ScheduleConfigurationPanel.test.tsx`

- **building-id-canonicalization**: Saved config is canonically keyed ('high'), but this org's building doc still resolves to the legacy long-form id.
- **building-id-canonicalization**: The panel reads its building list from `useAdminBuildings()`, which returns `[]` for a no-org/provider-less render. An admin always has an org in real usage, so mock the hook to supply the building list the panel renders. It can also return a legacy long-form building doc id (e.g. `orono-high-school`) when an org's building record predates the short-id migration — see config/buildings.ts's BUILDING_ID_ALIASES.

## `components/admin/ScheduleConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/SchoologyCategoriesPanel.tsx`

- **save-after-failed-read**: Never show defaults on a failed read: saving would overwrite the real doc.

## `components/admin/ScoreboardConfigurationPanel.test.tsx`

- **building-id-canonicalization**: Saved config is canonically keyed ('schumann'), but this org's building doc still resolves to the legacy long-form id.
- **building-id-canonicalization**: The panel reads its building list from useAdminBuildings(), which for a real org can hand back a legacy long-form building doc id (e.g. `schumann-elementary`) when that org's building record predates the short-id migration — see config/buildings.ts's BUILDING_ID_ALIASES.

## `components/admin/ScoreboardConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/SeatingChartConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/SmartNotebookConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/SoundConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/SoundboardConfigurationPanel.test.tsx`

- **building-id-canonicalization**: Saved config is canonically keyed ('schumann'), but this org's building doc still resolves to the legacy long-form id.
- **building-id-canonicalization**: The panel reads its building list from `useAdminBuildings()`, which returns `[]` for a no-org/provider-less render. An admin always has an org in real usage, so mock the hook to return the real seed buildings — the second test iterates `BUILDINGS` directly and expects each one toggled on. Individual tests can override with `mockReturnValueOnce` (e.g. a legacy long-form id).

## `components/admin/SoundboardConfigurationPanel.tsx`

- **soundboard-drive-file-scope**: The token only covers files the app created or the user picked (drive.file scope), so pasted Drive links can 403 here. Fall back to the public download URL, which works for link-shared files — the same path the widget uses when no token is available.
- **drive-download-cors**: For Google Drive URLs, download via the authenticated API to avoid CORS / redirect issues with the public uc?export=download endpoint.
- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/SpecialistScheduleConfigurationModal.test.tsx`

- **building-id-canonicalization**: A real-world mismatch: the saved config was written (or normalized) under the canonical short id, but useAdminBuildings() still resolves this org's building doc to its legacy long-form id.

## `components/admin/SpecialistScheduleConfigurationModal.tsx`

- **building-id-canonicalization**: Canonicalize the whole record so a legacy-long-form-keyed entry is still found under the canonical id.
- **save-after-failed-read**: Never offer defaults after a failed read: Save would overwrite the real doc.
- **building-id-canonicalization**: Canonicalize once so all buildingDefaults reads/writes agree on one key, even if selectedBuildingId is a legacy long-form ID.

## `components/admin/StationsConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/StickerLibraryModal.tsx`

- **sticker-library-baseline**: When a save completes successfully (isSaving: true → false and no longer dirty), advance the baseline so a subsequent cancel can't delete already- saved stickers.

## `components/admin/SyntaxFramerConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/TalkingToolConfigurationPanel.tsx`

- **talking-tool-defaults-persist**: Pass through only what was already persisted — never force the DEFAULT_TALKING_TOOL_CATEGORIES fallback into storage just because an admin touched the (unrelated) appearance section.
- **building-id-canonicalization**: useAdminBuildings() can hand back a legacy long-form id (e.g. `schumann-elementary`) when an org's building doc predates the short-id migration, so buildingDefaults reads/writes must key off the canonical id.

## `components/admin/TimeToolConfigurationPanel.test.tsx`

- **building-id-canonicalization**: Saved config is canonically keyed ('schumann'), but this org's building doc still resolves to the legacy long-form id.
- **building-id-canonicalization**: The panel reads its building list from useAdminBuildings(), which for a real org can hand back a legacy long-form building doc id (e.g. `schumann-elementary`) when that org's building record predates the short-id migration — see config/buildings.ts's BUILDING_ID_ALIASES.

## `components/admin/TimeToolConfigurationPanel.tsx`

- **numeric-input-clamp-persist**: Clamp to the shared ceiling: the minutes field only advises max via HTML, so keyboard entry above it would otherwise persist a value the validator later clamps — making the saved field re-display differently.
- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/TrafficLightConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/UrlConfigurationPanel.test.tsx`

- **building-id-canonicalization**: Saved config is canonically keyed ('schumann'), but this org's building doc still resolves to the legacy long-form id.
- **building-id-canonicalization**: The panel reads its building list from useAdminBuildings(), which for a real org can hand back a legacy long-form building doc id (e.g. `schumann-elementary`) when that org's building record predates the short-id migration — see config/buildings.ts's BUILDING_ID_ALIASES.

## `components/admin/UrlConfigurationPanel.tsx`

- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/VideoActivityConfigurationModal.tsx`

- **building-id-canonicalization**: Canonicalize once so a legacy stored id still matches building.id.
- **building-id-canonicalization**: activity.buildings may hold a legacy long-form id that would never match buildingId's canonical form.

## `components/admin/WorkSymbolsConfigurationModal.tsx`

- **work-symbols-storage-cleanup**: --- Save / Close --- Storage cleanup only happens on Cancel; the outer "Save Changes" in FeaturePermissionsManager finalizes persistence, so we leave uploaded URLs tracked here until the user closes via Cancel.
- **building-id-canonicalization**: symbol.buildings may hold a legacy long-form id that would never match building.id's canonical form.

## `components/admin/WorkSymbolsConfigurationPanel.tsx`

- **building-defaults-empty-key**: No building selected yet (buildings still loading, or the org has none): bail out rather than writing a `buildingDefaults['']` key that would pollute the persisted global config with an invalid empty building id.
- **building-id-canonicalization**: useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.

## `components/admin/access/ImportOffersSection.tsx`

- **widget-switch-mirror**: Widgets still on the old switch get their own value first, so the mirrored switch can't turn them on.
- **csv-import-no-ai**: A CSV is read as rows, never by AI.

## `components/admin/access/PreviewsPanel.test.tsx`

- **launch-as-teacher-default-off**: Launch-as-teacher is the one switch behind a Cloud Function that writes on another user's behalf, so it has to read as off until an admin turns it on.

## `components/admin/access/useGlobalPermissionsEditor.ts`

- **permissions-mirror-beta-rosters**: Org-only admins can't read the original (beta rosters); they get the stripped mirror.

## `components/admin/access/useRolloutSwitch.ts`

- **rollout-switch-failed-read**: A failed read shows as off, so Retire must not trust it.

## `components/admin/access/useSpeechToTextMonthlyUsage.ts`

- **speech-usage-shard-failure**: A shard that can't be read hides the figure rather than showing a low total.

## `components/admin/libraryOrder.ts`

- **library-order-uniqueness**: Order for a new item: past every existing one, so a deletion never leaves two items tied.
