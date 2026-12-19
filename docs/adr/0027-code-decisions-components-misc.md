# Decisions recorded in the components-misc code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 434 entries.

## `components/activityWall/ActivityWallGalleryView.tsx`

- **ios-safari-viewport-height**: Outer wrapper owns the scroll: body has `overflow: hidden` globally (index.css), so a `min-h-screen` child can't trigger document scroll. Give the outer an explicit viewport height + `overflow-y-auto`. `h-dvh` follows `h-screen` so the dynamic viewport unit wins on browsers that support it — keeps iOS Safari from clipping the bottom row under the collapsing URL bar.
- **activity-wall-derived-normalization**: Derived (not stored) so a late session snapshot re-normalizes legacy no-type photo posts instead of leaving them stuck as text.
- **activity-wall-approved-filter**: Rules only expose approved posts on a published wall, so the filter is required for the query to be authorized (not just cosmetic).
- **activity-wall-gallery-reads**: Subscribe to the underlying session's submissions. Firestore rules unlock this read path because the parent session has `publiclyShared: true`.

## `components/activityWall/engagement/index.ts`

- **activity-wall-anonymity**: A name-hidden wall never stores a commenter's name, so the composer skips its name inputs too.

## `components/activityWall/render/timelineGeometry.ts`

- **timeline-outlier-gaps**: Gaps long enough to shrink, keyed by the date that starts them: more than four times the median gap and more than a sixth of the span still drawn to scale. Chosen from the dates, never the zoom.

## `components/activityWall/render/useMediaUrl.ts`

- **link-host-trust**: The host a link really goes to, read from its URL and never from client-written preview metadata.

## `components/activityWall/submission/submitPost.ts`

- **submission-id-shape**: 8+ url-safe chars for uncapped `${uid}__${suffix}` ids; never purely digits (so it can't collide with the capped `[0-9]{1,3}` shape).
- **view-as-student-writes**: View as student (ADMIN_VIEW_AS.md D15) never posts, edits or deletes.

## `components/activityWall/useActivityWallStudentSession.ts`

- **activity-wall-rules-subscribe**: Only subscribe while the wall is visible so a hidden wall never trips the rules denial; stale rows are ignored via `wallVisible`.

## `components/analysis/AnalysisRouteHost.tsx`

- **analysis-settings-seed**: True until saved settings load, so a save can't overwrite them with the seed.

## `components/analysis/charts/levels.ts`

- **proficiency-score-rounding**: A score rounded for display, never rounded up into the next level (79.6 shows 79, not 80).

## `components/announcements/AnnouncementOverlay.tsx`

- **announcement-overlay-query-rules**: Render-time tenant gate (double-guards the listener gate above): a free-tier (no-org) user must never see any announcement, even if their tier flipped to 'free' mid-session after a prior non-free subscription had already streamed docs. This makes the in-effect setState([]) unnecessary.
- **announcement-overlay-query-rules**: Tenant isolation (defense-in-depth alongside the listener gate and the Firestore read rule): hide an announcement that belongs to a DIFFERENT resolved org. Legacy/global docs (no orgId) are always visible. We only apply the exclusion once this user's `orgId` has positively resolved to a non-null value — while it's still null (membership snapshot not yet delivered), an internal/org user (e.g. Orono, who derives a non-free tier from their email domain BEFORE orgId resolves) must NOT have their own org's announcements hidden. Hiding during that window would flicker Orono's announcements off then on post-backfill — a regression vs. today. Once orgId resolves, any foreign-org doc is filtered out.
- **announcement-subscribe-requires-user**: We only subscribe if we have a user object. isAuthBypass allows the UI to render, but Firestore still needs an auth token unless the rules are set to allow public read (which they are not).
- **announcement-overlay-query-rules**: Subscribe to the announcements collection. Multi-tenant isolation: the query is scoped to the user's org whenever `orgId` is a resolved non-null string. Two paths: PATH A — orgId is a non-null string (user is in a known org): Query: where('orgId', '==', orgId) Rationale: a single equality filter on 'orgId' uses Firestore's automatic single-field index — no composite index and no deploy gate needed. Announcement volume is low so client-side `isActive` filtering (in the useMemo below) is negligible. Every returned doc has orgId === orgId, so the firestore.rules announcements read rule (isOrgMember(resource.data.orgId)) is satisfied and the listener cannot be rejected by a foreign-org doc. Legacy docs without an orgId field won't appear on this path — those are backfilled separately via scripts/migrateAnnouncements.js (see report). PATH B — orgId resolved to null (no org membership doc for this user, e.g. an internal-tier user who was never added as an org member — this is a PERMANENT state, not just a loading window; see `roleResolved` gate below): Query: where('orgId', '==', null) A plain where('isActive','==',true) scan (no orgId filter) was tried here previously and is NOT SAFE: confirmed against the real Firestore emulator, a security rule's per-document OR-branches (e.g. isOrgMember(resource.data.orgId)) are NOT enforced as a per-doc filter for a list query whose own where() clauses don't already pin that field — Firestore silently returns every isActive doc, including other orgs' docs that a direct getDoc() on the same rule correctly denies. 'orgId'=='null' is a real equality filter Firestore CAN prove safe, at the cost of not surfacing legacy pre-isolation docs (missing the field entirely) here either — the same accepted trade-off Path A already has pending scripts/migrateAnnouncements.js. The effect re-subscribes whenever orgId changes so the scoped listener opens as soon as the membership snapshot lands (orgId: null → 'orono'). Gating: a no-org ("free") teacher must NEVER open the announcements listener — `userTier` is the already-exposed distribution tier ('internal' | 'org' | 'free'). `roleResolved` (membership + student-role resolution settled) additionally holds the listener closed while orgId is still loading, so the still-loading window can never run the old unscoped query — both gates fail closed. (We do NOT call setAnnouncements([]) here: a synchronous setState in an effect trips react-hooks/set-state-in-effect, and the render-time guard below already renders nothing for free users even if their tier flips mid-session.)

## `components/assignmentsHub/AssignmentDetailPane.tsx`

- **assignment-empty-class-wipe**: Only treat this as a class-mode edit when EVERY roster resolved. A roster that failed to load would otherwise look like an empty class and wipe the pointer docs the assignment already fanned out.

## `components/assignmentsHub/HubAssignedList.tsx`

- **mini-app-submissions-class**: Submissions carry no class, so a scored per-class Mini App can't tell what's turned in.

## `components/assignmentsHub/useUnifiedAssignments.ts`

- **removed-student-refs**: Individually-targeted refs removed via the hub (M17 §5 D3) — kept so a removed-but-submitted student's row still renders, marked "removed".

## `components/auth/InviteAcceptance.tsx`

- **invite-org-resolution**: Reads the `?org=` query param from the invite URL. Invite links minted by `createOrganizationInvites` carry the orgId so the claim targets the right org without a domain lookup — which matters for a newly-onboarded org whose domain isn't verified yet. Empty string for legacy links that predate it. The value is stripped to Firestore-doc-id-safe slug chars: org ids are slugs (e.g. `orono`), so this is lossless for real values, while a crafted value containing `/` (which would build a malformed Firestore path inside `claimOrganizationInvite` and surface as a thrown error) degrades to a clean "invite not found" instead.
- **invite-org-resolution**: Resolves which org the signed-in invitee belongs to, from their verified email domain. Used only for legacy invite links that don't carry the org in their URL. Returns the operator org as a resilience fallback if the resolver call fails (mid-deploy / transient outage) so internal invites never break. A cross-domain invite on a legacy link (invitee's domain maps to a different org, or none) is the one case this can't cover — newer links avoid it entirely by carrying `?org=`.
- **invite-org-resolution**: OPERATOR_ORG_ID is a resilience fallback only here. The org a user is claiming an invite for normally comes from the invite URL's `?org=` param (see `extractOrgId`); failing that, it's resolved from their verified email domain via `resolveOrgForUser`.

## `components/auth/SignInPage.tsx`

- **signin-page-identical-for-visitors**: The signed-out page at `/`, and in its minimal form at `/remote`. Deliberately just a door: identical for every visitor, with nothing to read past, so a teacher signing in each morning isn't marketed to. What SpartBoard is lives at /about; pilot and district enquiries at /request.

## `components/boardsModal/BoardsModal.tsx`

- **sidebar-tree-search-ancestors**: The sidebar tree needs matches' ancestors too, or a non-matching parent's exclusion makes buildChildrenByParent misread the matching child as orphaned.

## `components/boardsModal/CreateFromTemplateModal.tsx`

- **template-collection-sequential-create**: Fan out Board creation sequentially under the new Collection. Sequential (not parallel) so the order field translates 1:1 to sidebar position without ordering races between concurrent createNewDashboard calls. Track per-Board success so we can roll back if every Board creation fails (same rollback strategy used elsewhere in the codebase for multi-step collection writes).

## `components/boardsModal/useSubShares.test.tsx`

- **sub-share-14-day-cap**: D11: fourteen days is the most a sub share can run, and the rules enforce it, so the button has to stop short rather than write a rejected update.
- **sub-share-roster-clear**: A roster no board references any more has to reach Firestore as a clear, or the sub keeps seeing a class list the teacher took off the boards.

## `components/classes/AccommodationChanges.tsx`

- **accommodations-privacy**: S17: who last changed each shared accommodation, shown to the teacher and support staff (never to students).

## `components/classes/ClassLinkImportDialog.tsx`

- **classlink-provenance-backfill**: Backfill ClassLink provenance on the roster doc itself — rosters imported before the metadata fields existed (or merged with a new ClassLink class) still need `classlinkClassId` so the student SSO gate resolves via session `classIds[]` derivation downstream.
- **classlink-roster-provenance**: Build the provenance metadata to persist on a roster document. For real ClassLink classes: stamps `origin: 'classlink'` and the full set of `classlink*` fields so downstream features (badge, merge dedup, sync) can recognize this as a ClassLink-imported roster. For admin test classes: returns only `testClassId` (the bare slug, with the `test:` prefix stripped). We deliberately do NOT set `origin: 'classlink'` or `classlinkClassId`, because the prefixed `cls.sourcedId` would corrupt real ClassLink session gates and the picker would mislabel test rosters with a "CL" badge. The bare slug routes through `deriveTargetsFromRosterList` into session `classIds[]` so test-bypass SSO students (whose custom token from `studentLoginV1` carries `classIds: [<slug>]`) can find the assignment on `/my-assignments`. NOTE: fields missing from `cls` (e.g., `classCode` cleared upstream) are omitted rather than set to `deleteField()`, so `updateRoster` at merge time additively refreshes metadata without wiping previously-stored values. ClassLink rarely drops these fields in practice; if upstream ever clears a classCode/subject, the badge tooltip shows stale data until the teacher re-imports. Acceptable tradeoff vs. an extra `deleteField()` code path on every merge.

## `components/classes/RosterEditorModal.tsx`

- **roster-pin-editing**: The row whose PIN is being typed keeps its saved PIN until focus leaves, so a half-typed one is never replaced.
- **roster-arrivals-saved**: Arrivals count as saved, so they are never written back as this teacher's edits.

## `components/classes/SchoologyLinkNudge.tsx`

- **schoology-nudge-dismiss-per-uid**: Scoped PER-UID: dismissed section ids are keyed by Schoology context_id, which can collide across teachers who co-teach a section. On a shared classroom browser an unscoped key would let one teacher's dismissals hide a co-taught section's nudge for the next teacher. Mirrors useRosters' per-uid localStorage.
- **schoology-iframe-auth**: SchoologyLinkNudge — the dashboard entry point for Schoology linking (the second of the two surfaces; the first is SidebarClasses). A teacher can't link from inside the Schoology iframe (no SpartBoard auth there), so this gentle, dismissible banner surfaces unlinked seen sections where the teacher IS signed in — the dashboard — and opens the shared LinkSchoologyModal. Dismissal is per-section (the dismissed context_ids are remembered), so it stays quiet about sections you've waved off but reappears when a genuinely NEW Schoology section shows up.

## `components/classes/SupportStaffModal.tsx`

- **classlink-test-class-precedence**: Same rule as the server: a ClassLink roster wins over a mock test class.

## `components/classes/course/agenda/deckDrive.ts`

- **drive-403-semantics**: Drive calls for an Agenda deck: a 403 here means "not yours to share", not a lost sign-in, so it never fires the sign-in toast.

## `components/classes/useRosterSupportContacts.ts`

- **classlink-test-class-precedence**: Same rule as the server: a ClassLink roster wins over a mock test class.

## `components/classroomAddon/AddonShell.tsx`

- **addon-scroll-ownership**: Shared, brand-aligned UI kit for the Google Classroom add-on iframes (teacher attachment-setup + student view). These screens render inside Classroom's fixed-height iframe, so the shell owns the scroll (the document body is `overflow: hidden` globally): an `h-screen overflow-y-auto` outer with a `min-h-full` inner centers short content and scrolls tall content — the same pattern QuizStudentApp's period picker uses. The visual language is SpartBoard's, tuned for the LIGHT context it lives in: Classroom's chrome is white, so these surfaces are light (matching SpartBoard's student-facing / login screens) with brand-blue accents, Lexend (`font-sans`), generous spacing, and restrained motion — clean white cards rather than the teacher dashboard's dark glass. No spike-era debug tables/logs: only friendly status + branded error banners are ever shown to teachers/students.

## `components/classroomAddon/AssignToClassroomModal.tsx`

- **classroom-assign-no-reassign-on-link-failure**: The Classroom assignments exist; only the local linkage write failed. Surface a soft warning rather than implying the assign failed — re-assigning would duplicate the Classroom items.
- **classroom-partial-failure**: Fan out: create ONE courseWork + add-on attachment per selected course, reusing the single consented token. Each is a SEPARATE Classroom item pointing at the SAME SpartBoard session, so a per-course failure is real (that course got nothing) and must NOT abort the others — we collect the successes and report the failures.
- **classroom-due-time-verbatim**: The date+time picker always yields an explicit local time → emit it verbatim to Classroom (vs an end-of-day default for date-only values). dueHasTime only discriminates a PRESENT epoch, so it tracks dueAt's presence (null when no due date was chosen).

## `components/classroomAddon/StudentSpikeRoute.tsx`

- **classroom-student-session**: Render the runner only after a handshake completed in THIS page load (not on a merely-persisted session) so a stale session from another student/course can't mount the runner with mismatched classIds. The handshake re-mints the correct token (incl. the ClassLink bridge) for this exact attachment. The authoritative class-gate is still enforced server-side at write time.
- **classroom-va-url-rewrite-order**: For a video activity, VideoActivityStudentApp reads its sessionId from the pathname (`/activity/:sessionId`). Rewrite the URL in place HERE — in the handshake handler, BEFORE the re-render that mounts the runner — so the child mounts on the correct path. Doing this during render would be an impure side effect; a post-render effect would run AFTER the child has already read the stale path (parent effects fire after child mount). Idempotent, and the query string is preserved.
- **student-name-not-persisted**: Capture the transient watermark name BEFORE sign-in so it's ready when the runner mounts. Held in state only — never persisted.
- **student-name-not-persisted**: Transient display name from the handshake (roster-resolved, else userinfo). Passed to the runner so the results watermark can identify this student — the studentRole session itself carries no name. Never persisted.
- **classroom-student-session**: True only after a handshake completes IN THIS page load. We gate the runner render on this (not merely on a persisted studentRole session) so a stale session from another student/course can never mount the runner with the wrong classIds — the student always re-handshakes for THIS attachment.
- **student-name-not-persisted**: Transient display name (roster-resolved, else Google userinfo) for the results watermark. The studentRole session is otherwise nameless, so without this the watermark falls back to a generic "Student" label. Never persisted — held in component state only and passed to the runner.
- **classroom-student-sso**: QuizStudentApp is the real quiz runner. It reads `?code=` from the URL and, because our handshake already signed the student in with a studentRole custom token, its SSO branch auto-joins without a PIN. Lazy so the handshake page stays light when there's no runner to render.

## `components/classroomAddon/TeacherDiscoveryRoute.tsx`

- **classroom-session-doc-first**: Pass the activity total so the Classroom attachment's maxPoints matches the activity exactly — the grade scale pushed grades are later capped to.
- **classroom-session-doc-first**: Session doc is load-bearing: the Results monitor reads `session.classroomAttachment` (NOT the assignment doc) to show "Push grades". Write it FIRST so a partial failure where the second (archive) write fails still leaves the push button working.
- **classroom-addons-teacher-grant-separate**: The addons.teacher grant is what getAddOnContext validates the teacher launch against — a separate, minimal grant from the SpartBoard Drive sign-in above.
- **classroom-due-date**: ── Per-assignment settings (parity with the normal SpartBoard assign flow). All optional — a teacher can attach with no PLC. Class targeting is NOT here; it's auto-derived from the Classroom course link. The due date is intentionally NOT collected here: an add-on cannot set the parent assignment's due date (Google restricts courseWork.patch to the project that created the coursework), so the teacher sets it once in Classroom's own composer — the same screen this iframe is embedded in. Default the teacher name from the signed-in profile (used for PLC sheet attribution). Falls back to the email local-part, then empty.
- **classroom-targeting-fields**: Targeting derived for a Classroom attachment. `classIds` carries the identity- bridge sourcedId (linked) or `classroom:<courseId>` (unlinked fallback) — this is what gates student responses and is NEVER changed by this resolver. The roster fields (`rosterIds`/`periodNames`/`classPeriodByClassId`) are what the teacher monitor reads to show the assignment's targeted class; they're only populated when the course is linked to a real SpartBoard roster.

## `components/classroomAddon/TeacherReviewRoute.tsx`

- **classroom-grade-passback-scope**: Shared push flow. The iframe renders progress/result on an inline status line (no toasts) and pushes WITHOUT a confirm dialog; a token failure is NOT given the distinct cancelled-consent message (it folds into the generic error line). The grade builder is the shared quiz scaler — same scaling the dashboard monitor (QuizResults) uses, so they can't drift. The iframe is scoped to the ONE course it was launched in, so it pushes to a single-element array (no fan-out — that's the dashboard's job).
- **classroom-grade-passback-consent**: Pre-flight guards (iframe order): check for gradeable work BEFORE the OAuth popup — don't prompt for Classroom permission only to report there's nothing to push. Require a RESOLVABLE pseudonym (the grade builder needs studentUid) AND a response that can actually be scored — mirroring buildQuizClassroomGradeEntries, which also drops unscoreable responses (answer key not loaded / question-id drift). Otherwise a quiz whose only completed responses are unscoreable would pop a consent dialog that then no-ops on an empty payload.
- **classroom-review-google-session-only**: A leftover studentRole custom-token session in the partitioned iframe has a uid but is not the teacher — only a Google session may resolve the session.

## `components/classroomAddon/gisOAuth.ts`

- **classroom-courseWork-restricted-scope**: RESTRICTED scope required to CREATE the parent courseWork in the partner-first "Assign to Google Classroom" flow (`courses.courseWork.create`/`.patch`). ⚠️ This scope MUST be declared on the Workspace Marketplace listing before it is ever requested in prod — an undeclared restricted scope reproduces the org-wide "Account Restricted" sign-in outage. The only caller (`requestClassroomAssignToken`) sits behind the CLASSROOM_ASSIGN_ENABLED flag.
- **gis-popup-oauth**: Shared Google Identity Services (GIS) OAuth helpers for the Classroom Add-on flows: the student handshake + teacher discovery pages, AND the teacher- initiated grade push from the quiz / video-activity monitor (`requestClassroomTeacherToken`). Extracted so callers don't duplicate the popup plumbing. OAuth consent CANNOT redirect inside Classroom's iframe, so we use the GIS token popup (top-level) to obtain an access token.

## `components/common/AIGeneratorOverlay.tsx`

- **ai-overlay-no-aria-modal**: `role="dialog"` advertises the overlay as a dialog landmark for assistive tech, but we deliberately do NOT set `aria-modal="true"`: the overlay is a workspace-scoped panel rendered with `inset-0` inside the editor, not a true modal portal'd to `<body>`, and we don't enforce a focus trap. Lying about modal semantics would tell screen readers focus is trapped here when in fact tab order still walks the editor controls outside the overlay. The parent EditorModalShell handles the page-level focus boundary.
- **escape-key-window-listener**: Escape must be caught at the document level, not via a div-level onKeyDown: nothing here moves focus into the overlay (some consumers, e.g. Video Activity's "Draft with AI" panel, have no focusable field at all), so a JSX onKeyDown can silently never fire. Without this, Escape bubbles straight to the ancestor Modal's window-level Escape handler, which closes/discards the whole editor instead of just this panel (same bug class as #2266/#2289/#2314).

## `components/common/AnnotationCanvas.tsx`

- **pointer-capture-fallback**: Window-level pointerup/pointercancel safety net. The element-level handleEnd is the primary completion path when setPointerCapture succeeds; this listener catches the release when capture failed (older Safari touch, iframe contexts, security-restricted environments) so the stroke can always finalize. Active only while a stroke is in progress so the listeners don't outlive the gesture. committedRef prevents double-commit: when capture succeeds, pointerup bubbles to window AFTER handleEnd fires (React root delegation runs before window listeners in the bubbling order). Both handlers see isDrawing=true from stale closures because setState is async. The ref is set synchronously in whichever handler fires first, making the second a no-op.
- **pointer-capture-fallback**: Drawing still proceeds without capture — the window-level pointerup/pointercancel listener below catches the release when capture isn't available (older Safari touch, iframe contexts, security-restricted environments). Refusing to draw at all would lock those users out of annotations.

## `components/common/Button.test.tsx`

- **focus-ring-contrast**: WCAG 2.4.7: keyboard focus must stay visible (>=3:1) on white, dark, and image backgrounds. A colored ring alone cannot clear 3:1 on every surface, so we pair the brand-blue ring with a white offset that always separates the indicator from the button on dark/photo backgrounds.
- **button-ghost-contrast**: Ghost buttons sit on white surfaces; slate-400 (~3.5:1) failed AA for normal text. Resting text must be slate-600 (~7:1) or darker.

## `components/common/DialogContainer.tsx`

- **dialog-portal-click-outside**: Dialogs render in a portal on document.body, so a pointerdown on this overlay reads as a "click outside" to any open widget SettingsPanel and would close it out from under the dialog that it opened. Marking the overlay excludes it from that check, so confirming/cancelling a dialog leaves the settings panel underneath exactly as it was.

## `components/common/DraggableWindow.test.tsx`

- **escape-key-ordering**: Ordering invariant: stopImmediatePropagation must fire BEFORE blur(). Swapping the order reintroduces the bug: blur() moves focus synchronously, so the event reaches window after isTypingFieldActive() returns false.
- **title-cancel-flag-browsers**: Browsers that skip blur on unmount (Firefox/Safari) leave the cancel flag set; the next rename must still save.
- **pointer-capture-loss**: Regression: pointer capture can be silently dropped mid-gesture (browser- specific — DOM mutations, focus changes, overlapping hit surfaces from a sibling widget of the same type). When that happens, the user's pointerup doesn't reach our listener on the capture target. The next pointermove with buttons=0 must synthesize the teardown so the widget doesn't track the cursor every time it re-enters the drag-surface.
- **focus-ring-contrast**: WCAG 2.4.7: the focus indicator must stay visible (>=3:1) on white, dark, and image backgrounds. The previous ring-blue-400/50 dropped below 3:1 over dark widgets/backgrounds. A full-opacity ring plus a white offset keeps the indicator legible on every surface.

## `components/common/DraggableWindow.tsx`

- **title-blur-cancel-ordering**: Set the cancellation flag BEFORE calling setIsEditingTitle — the state update unmounts the input, which fires onBlur on the stale saveTitle (still holding the typed tempTitle). The flag is read synchronously in saveTitle to skip the write.
- **escape-key-branches**: Intentional structural divergence from handleKeyDown's Escape block: handleKeyDown uses an outer `if (isLocked) { ... return }` guard that groups all locked-widget cases together. Here the same logic is expressed as inline per-branch guards (`&& !isActiveBoardReadOnly`, `else if (!isLocked)`) because handleCustomKeyboard has no preventDefault/stopPropagation to call. If you add a new Escape branch here, mirror it in handleKeyDown and vice-versa.
- **group-drag-undo-batch**: A group drag mutates through per-frame leader updates plus one sibling batch at release. Snapshot once here and suppress the per-call records so a single Ctrl+Z restores the whole group.
- **escape-key-ordering**: Must be called BEFORE blur(): blur() is synchronous, so the event would otherwise reach window after isTypingFieldActive() returns false → widget minimized. stopImmediatePropagation kills the native event at div#root so it never reaches document/window listeners. New modal Escape handlers that register on document should guard the widget-input case with isEscapeFromWidgetInput(e) for the path where a widget stops React propagation before we fire here.
- **two-finger-swipe-propagation**: DO NOT stop propagation here, otherwise DashboardView misses 2-finger swipes
- **portal-event-bubbling**: React events from a portal'd descendant (Modal, Dialog, etc.) bubble through the COMPONENT tree, not the DOM tree — even though the modal is rendered to `document.body`, its events still reach this widget's pointer handlers in the React tree. Without this guard, every click inside an open editor modal would trigger `bringToFront`, focus stealing, or worse on the host widget, making it look like the widget behind the modal was reacting to the user's modal clicks. We can't fix this at the modal layer by calling `stopPropagation` — that would also halt the underlying native DOM event, breaking window-level pointer listeners that legitimate drag handlers (e.g. the GL hotspot marker's `setPointerCapture` flow) rely on. Instead, ignore events whose target is inside a portal'd modal.
- **screenshot-filename-local-date**: Auto-generate filename: "Classroom-[WidgetType]-[Date]" Use local ISO format YYYY-MM-DD (NOT toISOString(), which is UTC-based and shows tomorrow's date for the last few hours of a teacher's local day in every UTC-negative timezone — see utils/localDate.ts).

## `components/common/DriveFileAttachment.tsx`

- **drive-file-attachment-no-storage**: Reusable component that lets users pick a file from Google Drive and extracts its text content for use as AI context. No file data is stored in Firestore — text is extracted client-side and passed to the parent via callback.

## `components/common/DriveOfflineGrantCard.tsx`

- **drive-offline-refresh-token**: One-time prompt to capture a server-side Google refresh token. Without one, Drive access survives only while the browser's Google session does — which is why teachers see "Drive Disconnected" after a weekend. This asks once, from a real click so the consent popup is never blocker-suppressed.

## `components/common/GroupBoundingBox.tsx`

- **group-resize-override-correctness**: Apply to each widget via direct DOM manipulation. The DOM write is the fast path; setWidgetOverride is the correctness path that survives any React re-render that lands mid-resize (siblings' DraggableWindow renders from the override instead of widget.x/y).

## `components/common/IconButton.test.tsx`

- **focus-ring-contrast**: WCAG 2.4.7: the focus indicator must stay visible (>=3:1) on white, dark, and image backgrounds. The dark brand-blue ring reads on light surfaces; the white offset keeps it visible on dark dock/widget surfaces.

## `components/common/PageProtectionGuards.tsx`

- **cross-site-frame-fullscreen**: Fullscreen can't open in a cross-site frame, and a new tab of ours would lose the frame's sign-in, so the student uses the host's pop out.

## `components/common/PenColorSwatches.tsx`

- **escape-key-window-capture**: Touch long-press never focuses the group, so a local onKeyDown can't see Escape; capture it on window instead, before it falls through and minimizes the widget. Paired with an outside-pointerdown dismiss (mirroring DraggableWindow's showMaxMenu effect) so the editor can't be left open indefinitely — with no such dismissal, this listener would keep intercepting every later Escape anywhere in the app.

## `components/common/RosterGroupMenuItems.tsx`

- **roster-group-name-privacy**: The indented group rows under one class in a class picker (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D8/D16). Shared by the Randomizer's `RandomClassContextButton`. This is a teacher-facing surface, so the group name is shown here — it must never reach a widget's front face, which shows the member count instead.

## `components/common/ShortLinkRedirect.tsx`

- **short-link-redirect-safety**: Defense in depth: even though `createShortLink` / `updateShortLink` validate the destination scheme, re-check on read so an out-of-band write (Firestore console, Admin SDK) can never coerce an anonymous visitor into a `javascript:` / `data:` URL via window.location.replace.

## `components/common/StaffEmailInput.tsx`

- **staff-email-no-swap**: A typed full email is added as typed, never swapped for a lookalike.

## `components/common/WidgetAnnotateToolbar.tsx`

- **safari-touch-escape-focus**: Tapped buttons don't take focus on Safari/touch, so catch Escape on window before the widget exits annotate mode.
- **live-tour-anchors**: Live tours point at the inline tool anchors, so tools never fold away during one.

## `components/common/bodyScrollLock.ts`

- **body-scroll-lock-stack**: Shared reference-counted body scroll lock used by every overlay system (Modal, DialogContainer). A single counter means the page unlocks only when the LAST overlay closes — a dialog opened over a modal must not unlock the page behind it when the dialog alone closes.

## `components/common/imagePicker/useImageSources.tsx`

- **image-link-drive-delete-safety**: Files the app itself saved; a link to one is re-picked from Drive so a later delete can't trash the original.

## `components/common/library/AssignStudentPicker.tsx`

- **assign-provenance-recorded-once**: Provenance only (spec §2a) — recorded once, never retroactively edited by later individual removals.

## `components/common/library/AssignTargetingSection.tsx`

- **roster-accommodations-retroactive**: False on a re-edit: standing roster accommodations must not apply retroactively.

## `components/common/library/FolderTree.tsx`

- **dragend-unmount-drag-state**: dragend never reaches a row that unmounts or loses draggable mid-drag, so clear on that.
- **escape-minimizes-widget**: Prevent DashboardView's global Escape handler from minimizing the focused widget (see #2266).

## `components/common/library/LibraryGridLockContext.ts`

- **react-refresh-components-only**: LibraryGridLockContext — channel by which `LibraryGrid` communicates its drag/reorder lock state down to each `LibraryItemCard` it renders. Consumers never read this context directly; it's an internal primitive of the library surface. Separated from `LibraryItemCard` for react-refresh (fast refresh only works when a file exports components-only).

## `components/common/library/OverrideEditorRow.tsx`

- **override-threshold-clamp**: `min` only gates form validation, so clamp here: a 0 or negative threshold would reach the live quiz session.
- **never-hide-correct-answer**: Never allow hiding the correct answer — enforced here regardless of UI state.
- **window-shift-absolute-timestamps**: Set false on standing-default surfaces (e.g. roster accommodations) where openAt/closeAt are absolute timestamps that must never be copied onto future assignments.

## `components/common/library/assignStepper/ModificationGroupsStep.tsx`

- **class-preset-drive-files**: Drive files of class presets: shared with the class, so never deleted here.

## `components/common/library/assignStepper/ModificationsView.helpers.ts`

- **roster-accommodations-retroactive**: False on a re-edit: standing roster accommodations must not apply retroactively.

## `components/common/library/assignStepper/ModificationsView.tsx`

- **accommodation-override-scope**: An explicit empty override hides a standing accommodation for this assignment only.

## `components/common/library/assignStepper/VideoAssignStepper.tsx`

- **video-rules-late-load**: null until the teacher edits a rule, so a last-used value that loads late still applies.

## `components/common/library/assignStepper/VideoRuleStepValues.ts`

- **video-saved-shuffle-reset**: Stepper value from saved behavior; saved shuffle/feedback values never took effect, so they deliberately reset to what the player does today.

## `components/common/library/assignStepper/modificationGroups.ts`

- **group-supports-merge**: Group supports join the student's own, never replace them.
- **group-never-loosens-rules**: A group never loosens a standing answer-choice rule.
- **group-never-shortens-accommodation**: A group never shortens a standing accommodation's extra time.
- **class-preset-drive-files**: Drive file ids of class preset supports, which the step must never delete.

## `components/common/library/assigned/AssignedList.tsx`

- **bulk-publish-lms-grades**: Already-published rows are left out so a bulk run never re-pushes LMS grades.

## `components/common/library/folderShare.test.ts`

- **plc-removed-entries-not-shared**: Sync passes count a removed entry as present, so it is not shared again.

## `components/common/library/folderShare.ts`

- **plc-removed-copy-stays-removed**: A removed copy stays removed: Sync pushes no edits to it.

## `components/common/library/importer/ImportWizard.tsx`

- **import-open-tab-sync**: Open blank tab synchronously to preserve the user gesture (avoids popup blockers).

## `components/common/library/sourceFolders.ts`

- **source-folder-id-colon**: Real folder ids are Firestore ids and never contain ":".

## `components/common/library/useFolderLibraryView.ts`

- **dragend-orphaned-drag**: A dragged row that unmounted never fires dragend, so drop the orphaned drag.

## `components/common/library/useLibraryFolderShare.tsx`

- **plc-share-queue**: Share passes run one at a time, so a Sync pass and a dialog share never both share an item.

## `components/common/library/useSortableReorder.ts`

- **sortable-reorder-loop-guard**: Same ids and order but an item body changed upstream (e.g. a quiz save); absorb it so consumers never act on a stale object. A fresh array wrapping the same objects is skipped, so unstable useMemo references cannot loop.

## `components/common/modalStore.ts`

- **modal-counter-clamp**: Modal calls this on unmount. Clamps at 0 so a stray extra call can't drive the counter negative and leave `document.body.style.overflow` locked.

## `components/common/useCloseOnHostResize.ts`

- **portal-menu-host-resize**: Closes a portalled menu on host geometry changes (Alt+M/Alt+R/resize-drag, none fire 'resize'); WidgetHostContext first, `.closest()` fallback for providerless menus.

## `components/common/widgetRefRegistry.ts`

- **widget-drag-override**: Transient render-time position/size override for siblings during an active group drag or resize. The leader writes per-sibling overrides each RAF tick; each sibling's DraggableWindow subscribes to its own entry and renders from the override instead of widget.x/y so React re-renders (e.g. bringToFront raising every group member's z) don't snap siblings back to their stale prop positions. Identity invariant: every set() replaces the Override object rather than mutating it in place, so useSyncExternalStore snapshot equality works. Shape invariant: w/h must be set together (group resize) or both omitted (group drag — position-only). The discriminated union prevents callers from accidentally setting one dimension without the other, which would break aspect ratio with no runtime signal.

## `components/dev/SessionViewsDevHarness.tsx`

- **auth-bypass-guard**: Guard: without auth-bypass this harness would boot the real AuthProvider + DashboardProvider against a live Firebase account (real Firestore listeners). Bail early. (Hooks above run unconditionally — rules-of-hooks.)

## `components/flashcards/FlashcardPlayer.tsx`

- **flashcards-speak-frozen-check-ids**: A Speak check asks each undecided card once, in deck order; its round summary leads to Submit. Ids are frozen so word fixes that load later still apply; the server grades every card speakable as saved.

## `components/flashcards/SpeakMode.tsx`

- **speak-enter-key-repeat**: A held Enter that repeats onto Stop must not end the take Continue just opened.

## `components/flashcards/TestMode.tsx`

- **flashcards-stable-order**: Ordered by id, so a live fix to a card's text never moves it or changes its question type.

## `components/flashcards/speak/useMicLevel.ts`

- **safari-audio-context-suspended**: Safari starts a context suspended outside a user gesture.

## `components/gettingStarted/FirstRunSetup.tsx`

- **first-run-single-write**: Dock and setup land in one write, as the wizard does, so the empty-dock recovery never seeds over them.

## `components/gradebook/export/gradebookExport.ts`

- **gradebook-export-privacy**: Only names: accommodations and groups never reach an export (D32).

## `components/guidedLearning/GuidedLearningStudentApp.tsx`

- **guided-learning-match-answer-format**: Matching is stored as `"${left}:${right}"` strings (see `isAnswerCorrect`), so split on the FIRST colon — `pair.left` or `pair.right` may legitimately contain colons themselves (e.g. "Ratio: 3"). `String#replace(":")` is first-match-only too, but it doesn't split, so multi-colon strings render with a trailing colon-bearing fragment. `indexOf` + `slice` is unambiguous.
- **gl-score-dedup-consistency**: First-occurrence per stepId, matching publishAssignmentScores's dedup so this can't contradict the published score.
- **gl-never-leak-correct-answer**: ─── Published-score review ────────────────────────────────────────────────── Rendered for a returning student whose teacher has flipped `scoreVisibility` on the session via the archive's "Publish scores" kebab action. The three modes are progressive disclosure: - score-only: just the percentage tally. - score-and-responses: above + per-step rows tagging each of the student's answers correct or incorrect, but never the canonical correct answer. - score-responses-and-answers: above + the canonical correct answer under each row, sourced from `session.revealedAnswers` (populated atomically by `publishAssignmentScores`). All data the screen needs lives on `myResponse` (score + per-answer `isCorrect`) and `session` (publicSteps, revealedAnswers). We don't recompute correctness client-side — the teacher's publish step is the only writer for those fields, so a stale-cache device can't manufacture a "correct" badge that isn't on the authoritative response doc.
- **gl-signed-in-grading-identity**: A signed-in student is graded under their own account, never a PIN.
- **gl-student-assignment-pointer**: M17 C3-gl: this student's accommodation override, read from their own pointer doc (`/student_assignments/{auth.uid}/items/{sessionId}`) — never a session-side map (spec §5 C3). Absent for class-wide (non-individually- targeted) assignments and for view-only shares, which is the normal case. Firestore rules require the `studentRole` claim to read this doc, so the read is gated on `isStudentRole` — anonymous/PIN joiners (the majority of GL traffic) never attempt it, avoiding a permission-denied on every join.
- **firestore-student-response-snapshot**: `snap.exists() === false` is the normal "first visit, no submission yet" path — not an error. A snapshot also clears an earlier listener failure, so a transient one self-heals.

## `components/guidedLearning/glStudentViewState.ts`

- **gl-assessment-school-signin**: Assessment mode refuses a join without a school sign-in, whose self-picked period no rule can check.
- **gl-failed-read-resubmit**: A failed read must not look like "nothing submitted", or a returning student would resubmit.

## `components/help/HelpResourceViewer.tsx`

- **fullscreen-esc-dom-mirror**: Esc and browser chrome can exit fullscreen without us, so mirror the DOM state.
- **live-tour-published-snapshot**: The published snapshot is what Start Live Tour plays, so it is what the steps read from. Only admins read an unpublished draft's steps; teachers keep the player until a snapshot exists.

## `components/import/ImportScreenHost.tsx`

- **import-activity-wall-shared-wall**: Outside a drop, reuse one on this board; a Notebook shows the review only in its library. An Activity Wall from a page gets its own widget, since one on the board may be showing a shared wall.

## `components/landing/AboutPage.tsx`

- **landing-scroll-container**: The app locks `body { overflow: hidden }` for the dashboard, so this page is its own viewport-height scroll container (same trick as LegalPageLayout).
- **about-page-auth-free**: Public product page at `/about` — what SpartBoard is, for visitors who don't already know. `/` is a bare sign-in card, so this is the only page that describes the product, and Orono teachers never pass through it. Auth-free by design: every sign-in CTA is a plain link back to `/`. That keeps the page renderable by scripts/prerender-legal.tsx, which has no provider tree to satisfy a useAuth() call. English-only by design (public marketing surface, like /privacy + /terms).

## `components/layout/AnnotationOverlay.tsx`

- **font-embed-css-live-page**: Never let the library read web-font sheets itself: it writes every rule into the live page.
- **annotation-preview-local-only**: Selection preview is local-only — never written to the shared overlay state. The single commit lands on pointer-up via updateAnnotationObject. (Per the spec's "Live-share interaction" section, the host's selection chrome is intentionally local — viewers do not see it.)
- **annotation-paste-window-listener**: Window-level paste listener for the overlay. The overlay's canvas is not focusable so React's `onPaste` can't reliably reach it; we listen at the window during interactive sessions and stop propagation on consume so Dock's smart-paste handler doesn't open a duplicate picker.
- **annotation-author-stamp**: First commit of a freshly spawned object — append via the standard add path so it picks up authorUid stamping for the per-author undo logic.
- **annotation-live-share-mirror**: Hold the empty TextObject in local state until commit. Skipping the persist-then-edit round-trip means a cancelled spawn never reaches the live-share mirror.
- **annotation-canvas-size-stamp**: Tell the write path which canvas the ink is being authored on. Without this the stamp was recomputed from `window` at write time and could disagree with the backing store the stroke was actually drawn into.
- **annotation-clear-confirm**: Trash wipes ink that may be days old and mirrored to viewers: confirm.
- **annotation-escape-keeps-content**: Flush any open text edit before the toolbar goes away so Exit and Escape never drop unsaved content.
- **annotation-text-local-only**: Text editing — local state, mirrors the widget's pattern. Not part of the shared `annotationState` because edits are local-only by design (per the "Live-share interaction" section of the Phase 2 design spec). We keep the in-flight TextObject in state until commit so a freshly spawned (empty) text never reaches the shared overlay objects array.
- **annotation-ink-layer-camera**: Full-screen annotation overlay — NOT a widget. The canvas renders inside `#dashboard-ink-layer` so ink shares the widgets' pan/zoom camera and stores board coordinates. The toolbar and text editor portal into `#dashboard-root` (fixed, centred in the room left beside the Sidebar pill) so they stay outside the transform. No dimming layer; the Dock stays available.
- **tailwind-literal-classes**: Horizontal room the fixed Sidebar pill needs at top-left (344px) before the toolbar may start, capped at 40vw so it does not crush the bar on phones; the bar keeps at least 60vw. Re-centering on the viewport instead put it back under the pill on 1440-1728px screens. Literal classes so Tailwind sees them.
- **annotation-no-pagination**: AnnotationOverlay — the app-level "draw over the whole dashboard" surface. Pagination is intentionally NOT supported here (Phase 2 PR 2.3 decision). Annotations are a single ink layer that persists with its board until trashed; they are notes across widgets, not a document. The DrawingWidget owns the multi-page document model (`DrawingConfig.pages[]`); the overlay deliberately diverges and continues to store a flat `objects[]` on `dashboard.annotationOverlay`. The shared `useDrawingCanvas` / `useSelection` / `useImageInsertion` hooks are page-agnostic, so the overlay reuses them directly without any page-awareness. If you find yourself adding `pages`, `currentPage`, or anything resembling page navigation to this file, stop and reconsider — the design decision lives in docs/superpowers/specs/2026-05-24-whiteboard-phase-2-design.md (§"AnnotationOverlay parity").

## `components/layout/BoardActionsFab.tsx`

- **escape-minimizes-widget**: Stop the bubble to DashboardView's global Escape handler, which would otherwise minimize an unrelated widget.

## `components/layout/BoardCanvas.tsx`

- **spotlight-stacking-context**: Note: transform and opacity transitions here create CSS stacking contexts. Spotlighted widgets escape this by portaling to document.body.
- **linked-share-host-recorded**: Widgets reach a share only once its host is recorded, so a share re-created at an old id gets nothing.
- **board-global-style-per-board**: Each Board resolves its own globalStyle so hidden boards don't inherit the active Board's styling when widget memoization is evaluated.
- **board-canvas-display-none**: Renders a single Board's widget canvas. Visibility is controlled by the `isActive` flag: inactive boards render with `display: none` so React state (timer counts, drawings in flight, video positions) is preserved across Board switches via the parent's MountedBoardsLayer LRU window. The callback signatures mirror WidgetRenderer's prop interface exactly so values are forwarded verbatim — this component is a structural extraction, not a place to enforce stricter callback types.

## `components/layout/BoardMenuHost.tsx`

- **chrome-long-press-pointercancel**: Chrome can cancel the pointer once it shows its own long-press menu; ours still opens.
- **touch-lift-click-menu**: Lifting the finger that opened the menu can send a mouse click; it must not close the menu.

## `components/layout/BoardNavFab.tsx`

- **escape-minimizes-widget**: Stop the bubble to DashboardView's global Escape handler, which would otherwise minimize an unrelated widget.

## `components/layout/CollectionSwitcherMenu.tsx`

- **escape-minimizes-widget**: Stop the bubble to DashboardView's global Escape handler, which would otherwise minimize an unrelated widget.

## `components/layout/DashboardView.tsx`

- **board-camera-shared-transform**: One camera for two sibling layers — the widget surface and the ink layer must move together or ink drifts off the widgets it annotates.
- **notebook-file-match-extension**: .olf / .notebook / .spartnb — matched by extension; Windows gives these files no MIME type.
- **board-camera-unproject**: The widget surface renders inside a translate()-then-scale() camera (see the "ZOOMABLE WIDGET SURFACE" transform below), so a raw e.clientX/clientY is a SCREEN point, not the board-space coordinate widgets are positioned in. Without unprojecting through the current zoom/pan, anything dropped while zoomed or panned lands away from the cursor. dropPoint() is the shared conversion for every drop branch below.
- **drop-empty-mime-extensions**: Allow PDF and notebook files dragged from the filesystem. Notebook extensions have no registered MIME type, so drag-over (which cannot see filenames) matches them by their empty type and handleDrop confirms.
- **ctrl-z-mid-stroke-ink**: The annotation toolbar owns the history while it is open — otherwise Ctrl+Z mid-stroke deletes widgets instead of ink.
- **escape-handler-order**: A portalled Modal (or anything nested inside one — a confirm/prompt dialog, an in-modal dropdown) owns Escape. Bail before any widget- or group-build handling so the modal's own handler runs unaffected. This must run before the group-build branch below, which would otherwise consume Escape (exiting group-build mode) and swallow it while a modal is open, leaving the modal stuck.
- **live-session-board-pin**: Pin the board hosting the live widget (and the active board) so a live session's board stays mounted. Deleting the live widget ends the session.
- **touches-zero-on-lift**: Track the peak touch count across a gesture. At gesture end (`last`), `touches` has already decremented to 0 as fingers lift, so we cannot rely on it there to distinguish 1-finger from 2-finger gestures.
- **ios-safari-viewport-bounce**: Prevent iOS Safari viewport bounce on the board background. Strategy: - On touchstart: walk the DOM once (getComputedStyle is expensive) to determine whether the touch originated inside a scrollable element. Cache the result so touchmove is O(1). - On touchmove: prevent the bounce (and let our custom swipe handlers win) only when the gesture did NOT start inside a scrollable widget. Applies to single- and multi-touch alike, so two-finger scrolling inside a widget's own content stays a scroll. - Guard every preventDefault() with e.cancelable (required by spec when the listener is already in a non-cancelable scroll sequence).
- **resize-no-state-change-clamp**: Re-clamp panOffset when the viewport shrinks — without this, an offset that was inside the bound at the previous viewport size would leave the widget surface dragged off-center after a window resize. Render-only clamping doesn't catch this because no React state changes on resize. rAF-throttled to match the resize listener pattern at lines ~414-427.
- **focus-null-no-topmost-fallback**: [data-widget-portal] covers the settings drawer, which portals outside its widget's .widget subtree; portals without data-widget-id fall back to topWidgetId. Null when focus is outside every widget — the topmost fallback there let a stray Escape/Delete hit whatever bringToFront had most recently raised.

## `components/layout/DeepLinkShareImporter.tsx`

- **deeplink-import-double**: One pending share at a time; cleared before any await so re-runs can't import it twice.
- **deeplink-import-listener-scope**: Deep-link share-import machinery, split out of DashboardView's synchronous teacher mount. The five hooks below (useQuiz, useQuizAssignments, useVideoActivity, useVideoActivityAssignments, usePlcs) each open a live Firestore `onSnapshot` listener on mount, yet DashboardView consumes ONLY their import/peek callbacks — never their `assignments`/`quizzes`/`plcs` lists (the QuizWidget / VideoActivityWidget run their own independent listeners for that). Mounting this component unconditionally therefore cost every normal teacher load five Firestore listeners + the associated render work for a code path that only matters when a share link is actually being imported. DashboardView now mounts this component lazily — only once a pending share id appears (and it stays mounted thereafter for the session, since imports are rare and the pending id is cleared synchronously by the effects below). On the common path (no share import in flight) none of these listeners are ever opened. Behaviour is identical to the previous inline implementation: the effects fire on mount with the same pending id present, clear it synchronously to avoid the triple-import race, and surface the same toasts / mode picker.

## `components/layout/Dock.tsx`

- **dock-upload-effect-identity**: processAndUploadImage is intentionally omitted: it is only used in a JSX click handler (line ~839), never inside this effect body. Its identity changes on every auth-state change (useImageUpload wraps it in useCallback([user, uploadSticker, uploadFn])), so including it would tear down and re-register the paste listener on every sign-in / sign-out.
- **dock-paste-same-origin**: Stay on this origin so a pasted link can't redirect off the app.

## `components/layout/RemoteControlMenu.tsx`

- **escape-minimizes-widget**: This menu is portalled outside any `.widget` DraggableWindow, so without stopping propagation an Escape here also bubbles up to DashboardView's global window-level Escape handler, which falls back to minimizing the topmost widget on the board — a completely unrelated widget disappearing just because the menu was dismissed.

## `components/layout/UpdateNotification.tsx`

- **update-prompt-build-scope**: Dismissal is scoped to the running build: sessionStorage survives a reload, which must not mute the next deploy's prompt.

## `components/layout/WhatsNewModal.tsx`

- **date-only-parse-timezone**: Parse "YYYY-MM-DD" explicitly so the Date isn't shifted by the host timezone (a bare `new Date('2026-05-19')` is interpreted as UTC midnight and can render as the previous day in negative-offset zones).

## `components/layout/dock/ToolDockItem.tsx`

- **escape-minimizes-widget**: Close popover on Escape, matching every other click-to-dismiss popover in the dock/library (e.g. SidebarPlcs's PlcRow, FolderTree's overflow menu). Critically, this ALSO calls stopPropagation(): the popover trigger button lives outside any `.widget` DraggableWindow, so without stopping propagation an unhandled Escape here bubbles all the way to DashboardView's global window-level Escape handler, which (finding no typing field and no widget ancestor for the dock button) falls back to targeting the topmost z-index widget and minimizes it — a completely unrelated widget disappearing just because the user pressed Escape to dismiss this popover.

## `components/layout/dock/UrlPickerModal.tsx`

- **url-picker-staged-ownership**: The selected image is now owned by the caller (it gets persisted into a new URL widget). Clear the cleanup ref BEFORE notifying so the unmount effect can't race and delete a file the parent just took ownership of.
- **url-picker-orphan-upload**: If the teacher uploads a background image but then closes the modal or switches back to QR without confirming, the upload would otherwise stay as an orphaned blob in Drive/Storage. Track the staged URL and delete on unmount unless `handleConfirm` claimed it first.

## `components/layout/dock/WidgetLibrary.tsx`

- **dock-transition-resizeobserver**: The dock collapses and springs back with a transform transition, which ResizeObserver never sees.

## `components/layout/sidebar/SidebarClasses.tsx`

- **classroom-link-cf-write**: The link doc is removed by the `unlinkClassroomCourse` Cloud Function, not a direct delete: client deletes to classroom_course_links are blocked by the rules, and the CF re-verifies — with the teacher's own courses token — that the caller actually teaches this course before removing the link (a verified co-teacher may also clear a departed colleague's link).
- **classroom-link-cf-write**: The link doc is written by the `linkClassroomCourse` Cloud Function, NOT a direct setDoc: Firestore rules can't verify Google-course teaching, so client writes to classroom_course_links are blocked. The CF re-verifies — with the teacher's own courses token — that the caller actually teaches this course before recording the link, closing the course-squatting hole.
- **abort-timeout-error-type**: AbortSignal.timeout rejects with a DOMException('TimeoutError') — which isn't an `Error` in every engine — so match either type.
- **classroom-readonly-token-reuse**: The `classroom.courses.readonly` token used to LIST the teacher's courses is the same one the link CF needs to RE-VERIFY teaching authority server-side. Captured here so confirming the link reuses it (no second OAuth popup); cleared when the modal closes.
- **classroom-link-server-write**: Args for the `unlinkClassroomCourse` Cloud Function — the correction path for a wrong/stale course→roster mapping. Like the link CF, the delete is written server-side (client deletes to classroom_course_links are blocked by the rules) and the CF re-verifies — with the teacher's own courses token — that the caller actually teaches the Google course before removing the link.
- **classroom-link-teacher-identity**: Args for the `linkClassroomCourse` Cloud Function. The link doc is written server-side (not via `setDoc`) so the CF can verify — with the teacher's own courses token — that the caller actually teaches the Google course before recording the link. `teacherUid` is intentionally omitted: the CF derives it from the authenticated caller, so a client can't claim to be another teacher.

## `components/layout/sidebar/SidebarGoogleDrive.tsx`

- **drive-revoke-failure-privacy**: Local token has been cleared, but the server-side revoke failed. Tell the user so they can finish the disconnect manually rather than believing the privacy-relevant step has happened.

## `components/legal/LegalPageLayout.tsx`

- **legal-pages-public-routes**: Shared layout for the public legal/support pages (/privacy, /terms, /support). These render on ANONYMOUS, no-provider routes so they are publicly viewable without sign-in — Google's OAuth consent / Marketplace review requires the Privacy Policy + Terms URLs to load without authentication. Light-mode, high-legibility (brand uses light mode for public-facing pages).

## `components/legal/PrivacyPolicyPage.tsx`

- **privacy-operator-model**: Privacy Policy — public page at /privacy. ⚠️ A final attorney pass remains advisable before relying on this in production, but the copy below reflects the operator model DECIDED by the owner on 2026-06-22 (see docs/external-availability-legal-review.md): - Orono Public Schools operates SpartBoard. - External (non-Orono) free-tier users are self-serve and act as their OWN data controller; Orono is NOT their data processor and offers no DPA at the free tier. - Orono's FERPA / COPPA / student-data framing is scoped to Orono students ONLY and is not broadened to external students. Google's OAuth consent + Marketplace listing require this URL to be public. The Google API Services User Data Policy / Limited Use disclosure (in the "Google services and third parties" section) must remain intact — it is required for OAuth verification regardless of audience.

## `components/legal/TermsOfServicePage.tsx`

- **terms-operator-model**: Terms of Service — public page at /terms. ⚠️ A final attorney pass remains advisable before relying on this in production, but the copy below reflects the operator model DECIDED by the owner on 2026-06-22 (see docs/external-availability-legal-review.md): Orono Public Schools operates SpartBoard; external (non-Orono) free-tier users are self-serve and act as their own data controller, responsible for their own use and for not entering student PII without their own legal basis. Orono does not act as a data processor or "school official" for external users and offers no DPA at the free tier.

## `components/lti/LtiDeepLinkPicker.tsx`

- **lti-one-time-launch-code**: Sign-in card only BEFORE the exchange. Once `deepLinking` is loaded we stay on the picker even if `teacherReady` momentarily blips false (e.g. a token refresh) — the one-time `lc` is already consumed, so falling back to the sign-in card here would strand the teacher on a dead button.
- **lti-retry-fanout**: Individual targeting only (§3a-G); inside the once-only create block so a sign/POST retry can't re-fan the pointer docs.
- **lti-retry-orphan-session**: Reuse a previously-created assignment for this quiz on retry, so a failed sign / POST never spawns a SECOND orphaned session + join code. The create step runs at most once per quiz; only the idempotent sign re-runs.
- **lti-deep-link-form-post**: Auto-submitting form POST navigates this browsing context back to the platform, which creates the graded material. Framed (the normal case), this navigates the Schoology iframe, so the content-return page runs in its native context and closes the dialog cleanly.
- **lti-launch-code-unconsumed**: Exchange the one-time launch code for the validated deep-linking context — AFTER sign-in, not on mount. The pre-sign-in card offers the top-level fallback, which must redirect with the code STILL UNCONSUMED; the 5-minute launch-code TTL comfortably covers the sign-in round trip.
- **lti-roster-context-id**: The link is the roster's stored `ltiContextId` — never the section title, which two unrelated classes can share. No match, or more than one, means there is no class to expand and the modifications panel stays hidden.
- **lti-teacher-first-party-session**: First-party Google session required (uid + Drive token) — NOT just any Firebase session. A leftover studentRole custom-token session restored in the partitioned iframe has a uid but no google.com provider/Drive token; gating on it would list the wrong (empty) library and skip sign-in.
- **lti-deeplink-return-url**: Deliver the signed LTI deep-linking response: an auto-submitting hidden-form POST to the platform's `deep_link_return_url` carrying a single `JWT` field. Submitting navigates the current browsing context — the Schoology iframe when we're framed (so Schoology's content-return page runs in its native context), or the whole tab on the top-level fallback. SECURITY: the return URL is platform-supplied (validated server-side before signing), but we re-validate it here — inline, so the guard dominates the `form.action` sink — against the same https + schoology.com allowlist the server uses (`isSchoologyReturnUrl`), then submit the PARSED href. A tampered/forged value — a `javascript:`/`data:` scheme (DOM XSS) or a foreign host (open redirect) — is rejected, never assigned to the form.
- **lti-deep-link-data-echo**: Raw LTI `deep_linking_settings` claim. Only the fields we consume are typed; `deep_link_return_url` is where the signed response is POSTed and `data` is an opaque platform round-trip value that MUST be echoed back in the response.
- **lti-iframe-google-signin**: Schoology LTI 1.3 Deep Linking — teacher resource picker. Route: /lti/teacher?mode=deeplink (Schoology opens this in an iframe when a teacher clicks "Add Material → SpartBoard"; the browser arrives via a 302 from the ltiLaunch Cloud Function carrying a one-time `?lc=<launchCode>`.) The picker runs INSIDE Schoology's iframe. Google sign-in works there now that the app's Workspace Marketplace listing declares the Drive/Sheets/Calendar scopes — the earlier "Account Restricted" failures were that listing UNDER-DECLARING scopes, not a frame/partition problem. Running in-frame matters for the return too: the signed deep-link RESPONSE is POSTed from within the iframe, so Schoology's content-return page runs in its native context and closes the dialog cleanly — no top-level self-resubmit, no "Duplicate timestamp/nonce" 401. FALLBACK: if a teacher's in-iframe Google popup is ever blocked, the sign-in card offers a link that navigates the whole top-level tab to this same launch URL (`window.top.location`); SpartBoard then loads first-party in the tab and the flow completes there. The one-time launch code is therefore exchanged only AFTER sign-in, so that fallback can redirect with the code still unconsumed (the launch code's 5-minute TTL comfortably covers a sign-in). PARITY: this picker mirrors the Google Classroom add-on's TeacherDiscoveryRoute — a Quiz / Video Activity segmented selector, the activity's configured behavior carried through, per-assignment settings (teacher name + optional PLC share), and the Schoology section connected to the assignment AT CREATION (periodNames + classPeriodByClassId) so the teacher's monitor shows the class immediately, before any student launches. UI reuses the Classroom add-on's light-theme AddonShell kit.

## `components/lti/LtiLaunchPage.tsx`

- **lti-student-token-required**: A Learner launch MUST carry a custom token. Without it, proceeding would mount the quiz runner as an anonymous/wrong identity instead of the SSO student — so treat a missing token as a hard failure rather than silently signing in as no one.

## `components/miniApp/MiniAppStudentApp.tsx`

- **miniapp-markdone-rule**: Writes a minimal {completed: true} completion marker so the student's assignment badge in /my-assignments shows "Completed". Works for both view-only (submissionsEnabled=false) and submission-enabled sessions. The Firestore rule allows this write regardless of submissionsEnabled.
- **miniapp-student-pseudonym**: studentRole users (ClassLink-launched) submit under an opaque per-assignment pseudonym so the teacher can match-back without persisting PII. Anonymous shared-link users submit under their anon Firebase Auth UID.
- **miniapp-time-multiplier-silent**: Handshake: post SPART_MINIAPP_INIT into the iframe once it loads so the app knows whether to reveal its [data-spart-submit] button. The app is expected to listen for this message and hide submit controls when submissionsEnabled is false. timeMultiplier must be applied silently by the generated app: never displayed, never labeled as extended/modified.
- **miniapp-view-only-submissions**: View-only sessions never accept submissions, regardless of the submissionsEnabled flag stored on the session doc.
- **miniapp-assessment-school-signin**: Assessment mode refuses a join without a school sign-in, whose self-picked period no rule can check.

## `components/playground/useSketchEditor.ts`

- **sketch-save-updatedoc**: updateDoc, never setDoc: a save must fail on a deleted Sketch instead of recreating it.

## `components/playground/workingWidget/networkGuard.ts`

- **networkguard-cross-origin-credentials**: A same-origin window this page can patch, else null (cross-origin children never see our credentials).

## `components/playground/workingWidget/pageClicks.ts`

- **frame-click-audio-gesture**: A click made from the Frame can't start sound, so a widget that waits for sound to start goes on silently.

## `components/plc/PlcTeammatePrintModal.tsx`

- **plc-teammate-print-drive-file**: Only the link-shared route can work here: `drive.file` gives this teacher nothing on somebody else's upload (D6).

## `components/plc/activity/PlcActivityFeed.tsx`

- **plc-mention-private-events**: Per-mention events are PRIVATE notifications for the mentioned member — a comment with N mentions writes N+1 events, and rendering the mention rows for everyone duplicates the general row N times (Decision 2.3, "no per-event spam"). Drop mention events addressed to OTHER members; a mention addressed to me stays (PlcActivityRow gives it the "Mentioned you" treatment). The general comment row is unaffected.

## `components/plc/assessments/PlcAssessmentDetail.tsx`

- **plc-assessment-team-aggregate**: PlcAssessmentDetail — the pooled results view for one assessment (plan D3/D8): team average, students counted, teachers contributing, a score-distribution chart, per-question % correct in quiz order (or most missed first) with a choice-distribution panel. Team aggregate only: no per-teacher breakdown. Reads the server-written aggregate only; no student names exist in it.

## `components/plc/bodies/MembersBody.tsx`

- **plc-single-lead-invariant**: Roles a membership manager (lead / co-lead) can assign to a non-lead member via the role dropdown. `lead` is intentionally excluded — leadership only moves through `transferLead` (the exactly-one-lead invariant); the rules reject minting a second lead on the role-change branch.

## `components/plc/bodies/NotesBody.tsx`

- **plc-note-tombstone-version**: Soft-delete with undo (Decision 3.1): tombstone the note (version-aware), log `item_deleted`, and pop an Undo toast that restores it. Thread the note's loaded `version` so the tombstone write respects the optimistic- concurrency precondition (the delete bumps the canonical version to `version + 1`). The undo restore must therefore expect `version + 1` as its base so its own bump (to `version + 2`) satisfies `new == old + 1`. For a legacy un-versioned note (`version === undefined`) both writes omit the precondition (rollout escape hatch). The tombstoned note has dropped out of the live `notes` list by undo time, so we derive the base from the pre-delete `note.version` rather than re-reading the filtered list.
- **plc-notes-occ-base**: Capture the optimistic-concurrency base (the version the draft loaded) for this note's pending write. Keep the FIRST base captured for a given note across a debounce window — re-capturing on each keystroke would advance it to a teammate's just-arrived version and defeat the conflict guard. `flushPendingSave` resets the ref after the note id changes.
- **plc-notes-conflict-reload**: Reload the canonical note into the draft, discarding the failed local edit. Wired to the conflict toast's "Reload note" action so a teammate's change isn't silently clobbered — and the user explicitly chooses when to drop their unsaved text.
- **plc-note-diverged-overwrite**: The content the draft last shared with canonical — set when we seed from the server and again when a save lands. A draft still equal to it holds no unsaved work and can absorb a teammate's edit; a diverged one must never be overwritten. Keyed off content rather than `pendingNoteId`, which goes null the moment a write is dispatched and so re-opened the re-seed guard while the write was still in flight — that clobber deleted whatever had been typed during the round-trip.
- **plc-note-save-serialization**: Saves go out one at a time so a follow-up never races its predecessor's version.
- **plc-note-version-precondition**: Two-pane shared notebook for the PLC — the native structured meeting-notes surface (Decision 2.5/2.5b), wired live into the Notes & Docs section. Editor writes are debounced (~500ms) and patch-only per field. Each write carries the optimistic version precondition (Decision 2.4): if a teammate's edit wins the race, `updateNote` throws `PlcNoteVersionConflictError` — we surface a conflict toast (with a "Reload note" action) and reload the canonical note into the draft WITHOUT dropping the user's unsaved text (it stays in the editor until they choose to reload). A `kind === 'meeting'` note renders the agenda → decisions → action-items template; the body supports lightweight markdown previewed via the eye/pencil toggle.

## `components/plc/bodies/PlcVideoActivitiesBody.tsx`

- **plc-replica-dirty-autopull**: A replica is "dirty" while its editor is open with unsaved edits — an auto-pull then would clobber those in-flight changes, so we route to a conflict prompt instead. Saving publishes immediately (LWW), clearing it.
- **plc-video-viewer-edit-gate**: Viewers can read the library but not edit/restore content (Decision 3.2 + §4 rules `plcCanEditContent`). Gate the "Version history" affordance on it client-side too (defense-in-depth; the rules hard-deny a viewer restore).

## `components/plc/bodies/notesMarkdown.tsx`

- **notes-markdown-xss**: Minimal, dependency-free, XSS-safe markdown renderer for PLC notes (Decision 2.5b — "a small safe renderer … no new heavy dep"). It returns React elements (never `dangerouslySetInnerHTML`), so user text is always escaped by React. Supported block grammar — deliberately small, matching the agenda → decisions → action-items meeting template: # / ## / ### heading → <h1>/<h2>/<h3> - item / * item → bulleted list 1. item → numbered list - [ ] item / - [x] item → checklist (read-only checkbox glyph) > quote → blockquote plain line → paragraph blank line → paragraph break Inline grammar inside any block text: **bold** **bold** → <strong> _italic_ _italic_ → <em> `code` → <code> \* \_ \# (backslash) → the literal character Unsupported syntax (images, raw HTML, links) is rendered as literal text — there is no URL handling at all, so there is no anchor-injection surface.

## `components/plc/norming/PlcNormingFlagControl.tsx`

- **norming-flag-keyboard-select**: Arrow/Home/End: always selects (never toggles off) and never closes, since Home/End can land back on the already-checked option with no real move.

## `components/plc/norming/PlcNormingSection.tsx`

- **norming-audio-storage-access**: Fetches through the rules-checked read (never a public download URL) on first play.

## `components/plc/notes/NoteActionItemsToolbar.tsx`

- **note-action-items-local-view**: Sort + filter controls above a note's action-item list. The view is local to the open editor — nothing here is persisted, so one member's filter never changes what a teammate sees.

## `components/plc/notes/meetingNotes/RecordingMeetingNotes.tsx`

- **meeting-notes-draft-claim**: Claim the draft first so two editors can't insert it twice; give it back if the write fails.

## `components/plc/search/plcSearchIndex.ts`

- **plc-search-sort-order**: Stable comparator over two results: tier asc, then match offset asc, then title `localeCompare`, then id `localeCompare` (a total order, so the sort never churns across renders even for otherwise-identical hits).

## `components/plc/sections.ts`

- **plc-legacy-section-deep-links**: Legacy section ids the router still ACCEPTS (so historic deep links don't 404) but which are no longer rail items. Each maps to its canonical replacement via {@link PLC_SECTION_ALIASES}.

## `components/plc/tabs/PlcAssignmentIndexRow.tsx`

- **plc-assignment-sheet-url**: Defense-in-depth: only render the entry's `sheetUrl` as a link if it parses as an `http:` or `https:` URL. The Firestore rule already pins `sheetUrl` to the trusted Google Sheets domain, but a stale entry (or future schema change) shouldn't be able to smuggle a `javascript:` URL through the dashboard.

## `components/plc/teams/notes/NotesDocsPage.tsx`

- **notes-recorder-placement**: The recorder lives above the open note so switching notes never stops a recording.

## `components/plc/teams/notes/useNoteDraft.ts`

- **note-draft-save-ordering**: Re-send the failed fields at their latest value, so a queued or newer save is never undone.
- **note-blocks-functional-update**: Functional update so a teammate's blocks are never dropped.

## `components/plc/teams/teamRollout.ts`

- **team-layout-freeze**: The layout to freeze on a new team; undefined when the defaults can't be read, so it keeps following them.

## `components/poll/PollVoteApp.tsx`

- **poll-answer-ordering**: Typed answers list newest first by the server's clock, which a student can't set.
- **poll-vote-privacy**: Votes are keyed by the session's voter id, never the account; typed answers stay owner-only.

## `components/poll/pollPhoneState.ts`

- **poll-shown-answers-match**: Matched by id, so an edit after the session snapshot can't move a tick.
- **poll-voter-id**: Keys this device's votes, so other devices can't tie a vote to its account.

## `components/poll/pollSession.ts`

- **poll-hidden-words-storage**: Hidden word cloud words are student text, so they live in an owner-only doc, never in shared board config.
- **poll-stopped-session-end**: Drop a stopped session and its join code, so a later Start can't bring its votes back.
- **poll-fresh-code-rotation**: Open (or reopen) a public voting session. `mode: 'resume'` reuses the sticky code and its prior votes; `mode: 'fresh'` rotates to a new code (and a new, empty session doc) — but only once a previous session has actually run, so a link shared before the first Start keeps working. A rotation blanks the previous session doc's questions and drops its code pointer; its votes are left in place.
- **poll-join-code-merge**: Reserve the widget's sticky join code, writing an inert (`startedAt: null`) session doc so the link is shareable before voting ever opens. Returns the minted code, or null when one already exists. Deliberately returns only the code rather than a patched config: the caller must merge it (with `joinCodeOwnerUid`) onto whatever config is current when this resolves, or a concurrent edit is lost.

## `components/professionalLearning/data/learningDelivery.ts`

- **pd-module-report-privacy**: A module's report for its editors: counts and group results, never one person's score (L36).

## `components/quiz/LiveViewNotice.tsx`

- **quiz-live-view-stamp**: A closed teacher tab never clears the stamp, so the banner ends itself at `until`.

## `components/quiz/QuizReviewScreen.tsx`

- **quiz-review-marks-local**: Review before you submit and Mark for review (docs/plans/shipped/QUIZ_MCA_PRACTICE.md M23–M25); marks never leave the student's device.

## `components/quiz/QuizStimulusView.tsx`

- **quiz-stimulus-media-key**: Stimulus renderers for the quiz student app, teacher monitor, preview, and post-submit review. House idiom: media elements are keyed by STIMULUS id, never by question id, so a stimulus shared across consecutive questions does not remount (and audio/video does not restart) as the student advances within its question set (see GuidedLearningPlayer's unkeyed-media precedent). `cqScaled`: set only by callers mounted inside a widget's own container- query scope (the `quiz` monitor and preview views). Left unset (default false) by every other consumer — the full-page `/quiz` student route (`QuizStudentApp.tsx`), the teacher grading UI (`FreeResponseGrader.tsx`), and the Present paced-answering view (`PresentPacedAnswering.tsx`, which mounts into a `window.open()` popup document via `components/common/PresentWindow.tsx`) — none of which sits inside a `container-type: size` ancestor. `cqmin` would compute to zero there, so those three keep the fixed Tailwind sizing.

## `components/quiz/QuizStudentApp.tsx`

- **rubric-preview-no-answer-key**: Collapsible rubric preview shown while a student is answering a written question — criteria, levels, points, and descriptors. Contains no answer key, so it's safe on the student-safe `QuizPublicQuestion` payload.
- **quiz-results-no-answer-key**: A written answer with no grade entry is still owed a teacher grade, so any score shown here is provisional (M12 decision 8 / RR-06). Detected from the student's own response — no answer key is exposed to this view.
- **classroom-iframe-lockout**: Inside the Classroom add-on iframe: on tab-warning lockout, render an in-iframe "see your teacher" screen instead of redirecting to the standalone /my-assignments page (which the partitioned iframe can't host).
- **quiz-answer-key-exposure**: ─── Published-score review ────────────────────────────────────────────────── Rendered on the post-end results screen when the teacher has flipped `scoreVisibility` on the session via the archive's "Publish Scores" kebab action. The three modes are progressive disclosure: - score-only: top card with the percentage + correct/total tally. - score-and-responses: above + per-question rows showing each of the student's answers tagged correct (green) or incorrect (red), but never the canonical correct answer. - score-responses-and-answers: above + the canonical correct answer under each row, from the student's own response (older publishes: `session.revealedAnswers`), resolved by `resolveResultsVisibility`. All data the screen needs already lives on `myResponse` (score + each answer's `isCorrect`) and `session` (publicQuestions, revealedAnswers). We deliberately don't recompute correctness client-side — the teacher's publish step is the only writer for those fields, so a stale-cache student device can't manufacture a "correct" badge that isn't on the authoritative response doc.
- **quiz-ref-propagation**: Mirror every change up to the parent ref so timer auto-submit can capture partial placements. We can't use the inline setter (the parent stores the value in a useRef, not state) so an explicit propagation call is required.
- **quiz-essay-blank-overwrite**: Teacher-paced has no self-advance, so (unlike self-paced) we can safely gate Submit on the cache: disabled while the editor is unseeded (`submittableAnswer === null`) — never typed, or the saved answer hasn't echoed yet — so a fast tap can't write a blank over a not-yet-loaded saved essay. A deliberate clear (cache holds '') is non-null, so it stays enabled. The button re-enables once the student types or the saved answer loads and seeds the cache.
- **quiz-touched-remount**: The input remounts per question (keyed by id) and its mount effect re-emits the seeded answer. Skip the write when the emitted value already matches the cached value: a back-nav remount would otherwise mark the question touched (freezing out the seed-from-server refresh) and churn the autosave / pollute the history log for a no-op overwrite. Genuine placements differ from the cache and fall through.
- **quiz-chromebook-width**: `overflow-x-hidden` is a defensive backstop so an oversized child (a long unbreakable token in a student answer, a misconfigured grid below a fold, a future refactor that adds a fixed-width element) can never produce a horizontal scrollbar on an 11" Chromebook. The max-width caps above keep content well-anchored on widescreens; this guarantees the narrow-viewport path stays scroll-free regardless of what's rendered inside.
- **quiz-recording-fail-closed**: Recording questions: absent block = every existing quiz, unchanged. The session marker is the fail-closed gate — `/quiz` has no AuthProvider.
- **quiz-answer-fallback-chain**: Read order: selectedAnswer (post-explicit-submit) → cache (timer auto-submit landed but the response listener hasn't echoed yet) → Firestore answers as the final fallback. Without the cache hop, an auto-submitted answer compared against a stale myResponse can produce a false-incorrect on a correct submission during the teacher's reveal-snapshot tick.
- **quiz-blank-draft-guard**: Saved-equal short-circuit. Uses the ref-synced saved value so the [] deps don't freeze the closure. Handles the "never typed" empty case (saved null, draft '') without short-circuiting on empty draft alone — a deliberate clear of a previously-saved answer is allowed through; the #1 guard in submitAnswer refuses the unsafe blank-over-non-blank case from there.
- **quiz-saved-equal-race**: Bail if the response has already been finalized at the doc level (last-question submit / completeQuiz), OR if the current question was just explicitly submitted locally. The doc-level check covers the post-completeQuiz unmount path; the `submittedRef` check covers the per-question-submit + tab-close race where the listener hasn't yet propagated the just-submitted answer back into savedAnswerForCurrent, so the saved-equal bail-out below would otherwise fail and re-write the answer as a draft — downgrading the just-submitted answer.
- **quiz-unload-save**: Flush pending draft autosave for the current question on unmount, visibility-hidden, beforeunload, and on the teacher pause event. The synchronous Firestore write can't be awaited inside an unload handler, but kicking it off before the page tears down is the best- effort flush we can do. Covers every answer type — without this the 500 ms debounce window is enough for tab-close to lose the last typed character / clicked option / dropped chip.
- **quiz-question-change-flush**: Question-change watcher: if a draft is pending for the OUTGOING question when the user advances, flush it synchronously before the new question's autosave path clobbers the shared timer slot. The state-driven effect's cleanup also flushes when its own deps caused the cleanup, but Matching/Ordering pending saves are scheduled imperatively (not in a tracked effect), so this watcher is the only path that flushes them on advance.
- **quiz-autosave-cleanup-order**: Only clear the timer here. We can't flush from this cleanup when the question has advanced — React runs cleanups BEFORE the ref-sync effect updates `currentQuestionRef.current`. The flush-on-advance happens in the question-change watcher below, which runs after the ref-sync. handleSubmit / handleSubmitAndAdvance / the timer-expiry auto-submit effect all explicitly null `pendingDraftRef.current` so the watcher skips already-submitted answers.
- **quiz-lastwriteat-rule**: Surface autosave failures to the student. The `lastWriteAt == request.time` Firestore rule rejects writes from clients with stale auth tokens / session state, and other transient failures (offline, quota) land here too. Without this setter the student silently loses keystrokes until the idle-finalize cron sweeps their last successfully persisted value.
- **quiz-blank-draft-guard**: Deliberate-clear short-circuit: the student cleared a previously- saved answer. The hook's `isUnsafeBlankDraft` guard would refuse the write silently, so detect the condition here and surface a hint to the student instead of queuing a doomed timer. Submit with the explicit Submit/Next button still bypasses the guard and lets them persist an empty answer if that's really intended.
- **quiz-submit-gate**: Submit-gating value: the cache-backed answer ONLY (no Firestore fallback). The Submit / NEXT affordances gate on this — not on `liveAnswer` — so a tap can never fire on a value the student hasn't committed to the cache: something they typed/selected this session, or that the seed-from-server seeded from a saved value (resume / revisit). `liveAnswer` still feeds the inputs/highlights so a saved answer shows immediately while the submit affordance waits for the cache to back it. (React coalesces the seed-from-server render-phase update into the same commit, so today this matches `liveAnswer` in committed renders — but gating on the cache is the correct statement of intent and stays safe if that seed ever moves into an effect, where the fallback WOULD reach a committed render and a fast tap could re-submit-and-advance an answer the student never re-affirmed.)
- **quiz-tab-handoff**: A copy whose attempt moved to another tab must not overwrite it.
- **quiz-timer-spent**: Never 0 here: only a saved timeout marks the countdown spent, so an unsaved one retries.
- **quiz-unmount-flush-guard**: Mirror of `myResponse.status` for the visibility/unmount flush handlers (which are scoped to `[]` deps and can't read state directly). Used to short-circuit the flush after the student has already submitted — without this, the cleanup flush at unmount re-writes the answer with `status: 'draft'`, downgrading the parent response from `'completed'` back to `'in-progress'` and silently breaking the teacher's "Finished" counter.
- **quiz-sso-submit-race**: Derived state: full reset on question change, narrow update on alreadyAnswered flips. The two branches exist because their triggers race for SSO students: their response doc is keyed by `auth.uid`, so the `myResponse` listener fires from the local optimistic write before `setLocalIndex` advances. If we naively re-ran the full reset on every `alreadyAnswered` flip, the active submit-and-advance flow would briefly land in `submitted=true` on the still-current question, swapping the button to the auto-submit "NEXT QUESTION" fallback and forcing a second click. The narrow branch skips the `submitted`/hydration updates while a submit is in flight; when not in flight, we _do_ hydrate so a page refresh mid-quiz (where `myResponse` arrives after the initial mount) still highlights the student's prior answer instead of leaving NEXT disabled.
- **quiz-answer-seed-race**: Seed-from-server for the current question. For any question the student hasn't locally edited this session, mirror the freshest saved value into the cache so navigation / refresh / teacher-resume all recover prior work without dedicated effects. Handles the same load orders the old lazy-fill did (initial mount before myResponse arrives; page refresh mid-quiz; teacher resume / late snapshot) plus the stale-seed-clobber race. Two correctness details: - Refresh, not fill-once: if the saved value changes while the question is still untouched, update the cache to match so the autosave's saved-equal short-circuit holds and never writes an outdated seed back over a newer server answer. Touched questions are skipped — the cache wins after the first local edit. - Re-read `savedAnswerForCurrentRef.current` inside the updater: if a newer snapshot lands between scheduling and React applying it, the closure would otherwise lock the stale value into the cache.
- **quiz-double-submit-guard**: Self-paced save errors. `saveError` surfaces a retry banner above the NEXT/SUBMIT button when `onAnswer`/`onComplete` rejects (offline, permission-denied, etc.). `advancingRef` is a synchronous re-entry guard so a tap-storm can't double-fire `handleSubmitAndAdvance` in the window between calling `setSubmitting(true)` and React committing the render.
- **quiz-draft-autosave-all-types**: Per-question draft autosave timer. Coalesces autosaves for every answer type — dropping non-written answers on tab close was the primary source of the originally reported quiz data loss.
- **quiz-speed-bonus-effective-limit**: M17 C3 — per-student extended-time accommodation (self-paced only, same reasoning as the subset/hidden-option overrides above). Speed bonus divides by this same effective limit (M17 C3 F6) — dividing by the raw limit would inflate an extended-time student's bonus past 100% and leak the accommodation.
- **quiz-submitted-status**: Drafts don't count: a debounced autosave of a written-response in progress must not flip `submitted` true and shouldn't trigger `QuizCompleteCard`. Only explicit Submit writes `status: 'submitted'`. A cleared answer in a choose-N section is saved empty, and doesn't count.
- **quiz-fib-answer-key**: A FIB answered in a translated locale is graded against the teacher's translated key, which this client never sees — no local verdict here.
- **quiz-student-denominator**: Every student-facing denominator in this component derives from this, never from `session.totalQuestions` (M17 spec §3a-F).
- **quiz-shuffle-per-attempt**: Shuffle settings are read once per attempt, so a teacher's mid-attempt edit can't reorder a student's screen.
- **quiz-ordering-dnd-kit**: Test integrity: when the teacher enabled "Block Copy & Paste", suppress copy/cut/paste — and drag-and-drop, the other channel for importing text composed elsewhere — across the question + answer area. Default off (clipboard allowed). The drop guard is safe alongside the Matching/ Ordering inputs because those use dnd-kit's pointer sensors, not native HTML5 drag events.
- **quiz-tab-handoff**: The tab the attempt moved to submits it; this stale copy must not.
- **quiz-close-grace-bound**: M17 F2 — a per-student window shift lands on the pointer doc's top-level `closeAt`, so an extended student must not be auto-submitted at the session's close. The session bound still applies server-side (§3a-E).
- **quiz-submit-success-banner**: `onComplete` must be awaited and its rejection handled — a rules rejection (e.g. the tab was suspended past the post-closeAt grace window) or a network failure must never render the success banner, or the student sees a false "submitted" state while their response stays in-progress with no way to retry. On failure we reset the trigger ref so both the next poll tick and the banner's retry button can attempt the write again.
- **quiz-post-close-write-notice**: M17 C2 (§3a-D) — mid-attempt window close: when `closeAt` passes while the student has an attempt open, auto-submit what's answered with a brief NON-BLOCKING notice (never a silent rules rejection — the write still lands inside the rules' post-closeAt grace window). Polls on an interval rather than a countdown (Design Contract §4 forbids countdowns) — this only needs to notice the boundary was crossed, not display it.
- **quiz-review-marks-local**: Review before submit: this tab's sessionStorage only, so teachers never see marks.
- **quiz-class-channel-exclusion**: Teacher skipped this student: the class channel still carries the session, so the exclusion marker is the only thing that can stop the activity here.
- **quiz-artifact-upload-orphan**: null means the commit was declined (closed slot, or the response doc no longer exists) — never upload an artifact no answers row references.
- **quiz-take-metadata-first**: The metadata lands first, so a mid-upload crash still shows the student a pending take rather than losing the question silently.
- **recording-outbox**: Kept on the device until SpartBoard has it, so Submit or a closed tab can't lose it.
- **quiz-recording-notice-ack**: Tennessen acknowledgment. localStorage is the once-per-device fast path; `recordingNoticeAckedAt` on the response doc is the durable proof and carries the ack to a student who continues on another device.
- **quiz-log-level-rules**: logError (not warn) so a sustained 100% failure rate — e.g. schema drift breaking the rule's keys().hasOnly check — surfaces in any error-level log filter rather than getting lost in warn noise.
- **quiz-viewedat-write**: View tracking — log each pageview of a view-only Share link as an immutable doc in the session's `views/` subcollection. Best-effort and fire-and-forget; the Firestore rule accepts a single `viewedAt` field. The `wroteViewRef` guard prevents duplicate writes from React StrictMode double-invokes in dev and from unrelated session-doc field changes that re-run the effect (e.g. teacher status flips). The contract is "URL opens, refresh-inflation accepted" — but a single mount = one write.
- **quiz-student-denominator**: Served subset of `session.publicQuestions` for this student (§3a-F). Every student-facing denominator below derives from this, never from `session.totalQuestions`/`session.publicQuestions.length` directly.
- **quiz-student-versions-source**: S16: Student versions arrive from a function, never the pointer; they ride on the override from here.
- **strictmode-run-once-ref**: No run-once ref here: the `ssoGate !== 'pending'` guard already stops a re-run once the gate resolves, and `cancelled` makes StrictMode's double-invoke safe (run #1 is cancelled, run #2 resolves). A ref set before the await would instead DEADLOCK under StrictMode — run #2 would early-return on the ref while run #1's setState is suppressed by `cancelled`, stranding the student on the 'pending' loader forever.
- **classroom-sso-fail-open**: Resolve the SSO gate. SSO students skip it (the auto-join effect handles them). Otherwise look up the session to learn whether it's ClassLink- rostered; any failure falls back to the PIN path (fail-open) so a flaky lookup never blocks a student from joining. Runs only for URL-code joins (otherwise ssoGate starts at 'pin' and this effect returns immediately).
- **quiz-classroom-async-session**: Fall back to read-only review mode in two cases so the student can see their published score / responses / answers: 1. SessionEndedError — the session is over (the /my-assignments Completed path). 2. AttemptLimitReachedError — the student already completed this quiz and is at the attempt cap, but the session is STILL active (a Google Classroom async attachment never gets "ended" by a live teacher). Without this, a completed student who reopens a published assignment hits the generic "attempt limit reached" error screen and can never reach the published-results gate — the exact symptom of grades being published but invisible until the teacher manually ends the session. Re-join threw BEFORE any reset, so the response is still `status: 'completed'` and the active-session gate renders PublishedScoreReview. Branch on the typed sentinels rather than the error message — the latter would silently break the fallback if the copy ever changes. Other join failures (no such code, network error, etc.) bubble up to the existing error UI.
- **quiz-sso-lookup-fail-open**: Fail-open: a lookup failure falls through to the join below, which surfaces its own error.
- **quiz-sso-response-key**: SSO auto-join: bypass the PIN form AND the period picker entirely. SSO students arrive with a stable identity (auth.uid via /student/login), already matched to their class via classId — so the response doc is keyed by auth.uid and classPeriod is irrelevant for join. The teacher monitor view can resolve a student's period from their classId via the roster if it needs to group by period.
- **quiz-pin-period-key**: Anon (PIN) joiners must always disambiguate by period — same PIN can recur across periods, and `pin-{period}-{pin}` is what keys the response doc. Show the picker whenever the assignment declares any periods, even when there is only one. (handleJoin is only reached on the anon path; the SSO auto-join effect short-circuits before render.)
- **quiz-preview-no-auth**: Static read-only preview of the quiz join form — no hooks, no auth, no submission. Mounted when the URL carries `?preview=1` so a teacher can verify what students will see without their Firebase Auth session being touched by `signInAnonymously` or the SSO auto-join path.
- **quiz-embedded-partitioned-iframe**: True when rendered inside the Google Classroom add-on iframe. Changes the results lockout to an in-iframe "see your teacher" screen instead of redirecting to the standalone /my-assignments page (which isn't designed for the partitioned iframe). Threaded down to the results screens.

## `components/quiz/QuizSupportsParts.tsx`

- **quiz-support-iframe-sandbox**: No popups or top navigation, so a support can't take the student out of the quiz.

## `components/quiz/WrittenResponseEditor.tsx`

- **writtenresponse-paste-plaintext**: Strip formatting from pasted content so students can't inject styled HTML by copy/pasting from rich sources. We only allow plain text on paste; the toolbar buttons are the only path to formatting. When `blockClipboard` is on (teacher enabled "Block Copy & Paste"), paste is suppressed entirely — preventDefault and bail before inserting.
- **chrome-contenteditable-lines**: Normalize the live editor structure before reading innerHTML. Chrome leaves the FIRST line as a bare text node and only wraps subsequent Enter-separated lines in `<div>` blocks — that mixed shape (a) collapses drag-selection at the paragraph boundary, (b) makes `insertUnorderedList` / `insertOrderedList` apply to only the cursor's paragraph instead of the visible selection, and (c) loses paragraph structure on save because `sanitizeQuizResponse` strips `<div>`. The helper is a fast no-op for already-uniform structures and only moves nodes (never clones), so the user's caret survives per the DOM spec.
- **legacy-mixed-content-normalize**: Seed innerHTML once on mount. Subsequent edits are driven by the contenteditable element itself — re-writing innerHTML on every value change would reset the caret on every keystroke. After seeding, normalize the block structure to uniform `<p>` blocks so a resumed response with legacy mixed content (bare text + <br> from earlier Phase 1 saves) renders with the same selection / list- command behavior the live editor uses. No-op for already-uniform content. `wrapTag: 'p'` because `sanitizeQuizResponse` allows `<p>` but strips `<div>` — using `<div>` here would lose paragraph structure on the next save.
- **chrome-contenteditable-selection**: Install the drag-select enhancer once the editor is mounted. Chrome's default drag-selection inside contenteditable anchors to the clicked text node and refuses to extend across block boundaries — clicking the first character of paragraph 1 and dragging through paragraph 3 only selects paragraph 1. The enhancer overrides extension on every mousemove using `caretPositionFromPoint` so the selection always reaches the pointer's actual position.

## `components/quiz/orderingListOrder.ts`

- **ordering-initial-shuffle**: Never start in the authored (correct) order, or an untouched list would score.

## `components/quiz/paper/markup/markupStyle.ts`

- **markup-style-single-source**: What marks look like comes from the print renderer, so the editor shows what prints; only editor chrome lives here.

## `components/quiz/paper/markup/useMarkupHistory.ts`

- **markup-history-refs**: Refs advance synchronously so key auto-repeat never applies one step twice.

## `components/quiz/paper/markup/useSavedMarkupComments.ts`

- **saved-comments-write-race**: Read after each write, so two quick changes never overwrite each other.

## `components/quiz/recording/AudioResponseCapture.tsx`

- **recording-consent-before-mic**: Tennessen notice comes first — the mic is never probed before it.
- **recording-cutoff-commit**: D16: a cutoff stops the running take and commits it before its rule runs.
- **recording-take-budget**: Nothing turned in yet always leaves one recording, so redos alone never lock the student out.

## `components/quiz/recording/MicrophoneGate.tsx`

- **recording-consent-before-mic**: The Tennessen notice comes first: the mic is never probed before it.
- **recording-mic-prompt-tab-exit**: Asks for the mic before question one, so the browser prompt never counts as a tab exit.

## `components/quiz/recording/NoticeReminderOverlay.tsx`

- **recording-overlay-no-unmount**: The reminder layers ABOVE the live recorder; capture never unmounts.

## `components/quiz/recording/RecordingConsentNotice.tsx`

- **recording-tennessen-notice**: Minn. Stat. § 13.04 subd. 2 Tennessen warning, shown once per assignment before any recording UI mounts and before the mic is ever probed. All four required elements appear: purpose, whether the student may refuse, what happens if they do, and who else receives the recording.

## `components/quiz/recording/ResponsePlaybackCard.tsx`

- **response-playback-access**: The student's own recorded answer on the published-results screen (Brief 3.6). Renders only when the teacher has published; the bytes are fetched lazily on the student's first press, through the server-verified playback callable — the Drive file is the teacher's and is never public. A take that is still archiving, failed, or compliance-deleted renders an honest state instead of a player that would never load.

## `components/quiz/recording/TakeReviewPlayer.tsx`

- **chrome-webm-infinite-duration**: A take committed by Chrome can report `Infinity`; the element's own metadata is the fallback once the file is decoded.

## `components/quiz/recording/WhiteboardResponseCapture.tsx`

- **whiteboard-recovery-order**: Recovery writes run in order, so a late chunk never lands after a wipe.
- **recording-take-budget**: Nothing turned in yet always leaves one recording, so redos alone never lock the student out.

## `components/quiz/recording/activeTake.ts`

- **active-take-registry**: Returns the unregister function; a stale unregister never clears a newer capture.

## `components/quiz/recording/useRedoCount.ts`

- **redo-count-persistence**: Redos used on this question, kept in localStorage so leaving and returning can't refill attempts.

## `components/quiz/targets/TargetsField.tsx`

- **question-targets-undefined**: Receives undefined when the last tag is removed, so untagged items stay free of the key.

## `components/quiz/useCrossedOutChoices.ts`

- **crossed-out-local-only**: Per-device record of options a student crossed out; display only, never sent to the server.

## `components/quiz/useKeptQuizDrafts.ts`

- **quiz-kept-drafts**: Keeps every edited answer until the server confirms it, so a pause, closed class or reload can't drop it.

## `components/quiz/useQuizPassageTools.ts`

- **quiz-sso-placeholder-key**: Highlights wait for the response doc, so they never land under a placeholder key.

## `components/quiz/useStimulusHighlightPainter.ts`

- **stimulus-highlight-no-dom-rewrite**: Paints highlights with the CSS Custom Highlight API, so passage and PDF text are never rewritten.

## `components/quiz/whiteboard/replayFrame.ts`

- **replay-frame-layer-order**: One replay frame: page and starting page, then the ink layer so pixel erasing never cuts the background.

## `components/quiz/whiteboard/whiteboardLog.ts`

- **whiteboard-log-no-images**: Students cannot insert images (D8), so an image object in a log is rejected rather than rendered.

## `components/quiz/whiteboard/whiteboardLogTypes.ts`

- **whiteboard-starting-page-ref**: Stable id of the starting page the take began from; the log references it, never copies it (D7).
- **whiteboard-bitmap-scale**: The bitmap is always 2x the logical page, never `devicePixelRatio` (RR-B4 sd-5).

## `components/remote/MobileRemoteView.tsx`

- **remote-pending-write-echo**: Auto-sync from the desktop when activeDashboard changes (new Firestore snapshot). Widgets with pending remote writes are kept at their local version to avoid Firestore echo reversions; all other widgets receive the latest desktop state.

## `components/remote/controls/RemoteQuizControl.tsx`

- **remote-quiz-answer-key**: The remote never scores or shows questions, so the answer key is not fetched on a phone.

## `components/remote/useRemoteControlSetting.ts`

- **remote-control-fail-closed**: Keep the last received value: dropping it would fail open, reviving a stale `true` from sign-in after the teacher switched the toggle off.
- **remote-control-setting-listener**: Live view of the account's "allow mobile devices to control this board" toggle. AuthContext reads the profile doc once at sign-in, so an already paired /remote page would never notice the teacher switching it off — this listener is the smallest read that keeps the remote honest.

## `components/settings/SettingsDrawerHost.tsx`

- **widget-config-sparse-patch**: Sparse patch: updateWidget merges over the live config, so an async write never reverts newer keys.
- **canvas-selector-identity**: Identity-stable selections: existing widget objects, never allocations (§4.8).

## `components/settings/renderer/fields/List.tsx`

- **settings-list-row-keys**: Keyed by object identity, not array index, so remove/reorder can't steal another row's focus.

## `components/share/ShareWithSubModal.test.tsx`

- **share-email-case**: Ported from ShareLinkCreatorModal.test.tsx when substitute mode moved into this dialog (docs/plans/shipped/SUB_SHARE_COLLECTIONS.md §3.2). The sub-email regressions guarded there are this component's now: every other "add an email" call site in the app lowercases before storing and de-duping, because `.includes()` and Firestore array membership are case-sensitive, and the de-dupe has to happen inside the functional updater or a double-click appends twice.

## `components/student/MyAssignmentsPage.tsx`

- **assignments-server-time**: M17 C2 — clock-skew guard for window enforcement (spec §3a-D): window comparisons use server-offset time, never raw Date.now().

## `components/student/ProjectStudentPage.tsx`

- **project-approval-lock**: D41 — an approved step is locked, and students never set an approval step to done.

## `components/student/StudentIdleTimeoutGuard.tsx`

- **student-idle-signout**: StudentIdleTimeoutGuard — arms the 15-minute idle-timeout sign-out for studentRole (ClassLink-via-Google) sessions on the lightweight student assignment routes that DON'T sit behind `StudentAuthProvider` (Mini-app, Video Activity, Activity Wall, Guided Learning). No-op for: - Anonymous code+PIN student launches (no `studentRole` claim). - Teachers previewing a student route (no `studentRole` claim). - Auth-bypass testing mode. Subscribes to `onIdTokenChanged` so claim updates from a mid-session token refresh (student switches classes, admin revokes role, etc.) propagate immediately — no page reload required.

## `components/student/StudentLoginPage.tsx`

- **gis-button-target**: The GIS button must stay mounted whenever we're in the `ready` (or early `loading-sdk`) states so that `renderButton` has a target. We toggle visibility with `hidden` rather than unmounting.
- **student-login-pii**: Log only the error code for debugging. Never log `err.message` or `err.details` — the server may include email-derived diagnostics.
- **student-login-pii**: IMPORTANT: never log the id_token or the raw error object — either could carry PII. We only pull out `code` via classifyError.
- **student-login-pii**: Capture the first name into tab-scoped sessionStorage BEFORE we drop the ID token. Cleared on signOut(); never sent to Firestore. See class-doc at top of file.
- **student-bounce-reason-allowlist**: Read a one-shot bounce reason from the URL (set by `StudentAuthContext` when it rejects a signed-in user from a protected page). We only trust a fixed allow-list of values to avoid surfacing arbitrary attacker text.
- **student-login-claims-server-side**: --------------------------------------------------------------------------- Response + error-code shapes for the studentLoginV1 callable. Kept narrow on purpose — any claim about the student is server-side only. ---------------------------------------------------------------------------
- **atob-utf8-jwt**: `atob` interprets the decoded bytes as Latin-1, which garbles any non-ASCII glyph in the JWT payload (accented student names, non-Latin scripts). Pipe through TextDecoder so the JSON parses as UTF-8.
- **student-login-pii**: --------------------------------------------------------------------------- Decode the student's first name from the Google ID token. The token's signature has already been verified by GIS (the SDK rejects tampered tokens before invoking our callback). We parse the payload purely to read `given_name` (preferred) or fall back to the first word of `name`. The result is stored in tab-scoped `sessionStorage` and is the _only_ piece of student PII that ever survives the verifying step. It's cleared on `signOut()` and never written to Firestore. ---------------------------------------------------------------------------
- **student-login-pii**: Student login page (Phase 2A of the ClassLink-via-Google auth flow). This page is intentionally Firestore-PII-free: - We never log or persist the student's email or `sub` — anywhere. - The Google ID token is passed to `studentLoginV1` and discarded. - Firebase Auth only ever sees the minted custom token, which contains an opaque pseudonym UID. The one personalization we keep: extracting the student's first name from the ID token at sign-in time and parking it in tab-scoped `sessionStorage` for the sidebar greeting on `/my-assignments`. The name never leaves the tab — never written to Firestore, never sent to any server we own, and cleared on `signOut()` (see `StudentAuthContext`). We use Google Identity Services (GIS) directly — NOT `signInWithPopup(googleProvider)` — because the built-in provider writes email / displayName / photoURL onto the Firebase Auth user record, which defeats the entire PII constraint.

## `components/student/TeacherPreviewBanner.tsx`

- **teacher-preview-no-auth**: Banner shown atop student route lobbies when the URL carries `?preview=1`. Lets a teacher verify what students will see without their teacher Firebase session being replaced by `signInAnonymously` or contaminating a session via the SSO auto-join path. Pure visual — reads no auth state.

## `components/student/keyboards/MathAnswerField.tsx`

- **keyboard-blur-on-remove**: A field removed while focused never fires the blur that hides the keyboard; check before the DOM goes.

## `components/student/keyboards/insertAtCursor.ts`

- **react-value-tracker-input**: React's value tracker still holds the old value, so this reaches onChange.

## `components/student/writing/WritingAssignmentPage.tsx`

- **accommodations-location**: Per-student accommodations live on the student's own pointer, never on the session (M17).

## `components/studentPhotos/studentPhotos.tsx`

- **student-photos-ref-race**: Read by save and remove, so two quick saves never both miss the older file.

## `components/subs/SubBoardCanvas.tsx`

- **subs-css-url-sanitize**: Sanitize external background URLs — strip characters that could break or inject into the CSS url("...") value (double-quote, single-quote, backslash, and bare newlines are the only vectors inside a CSS string).
- **sub-toolbar-height-sync**: Height (px) reserved at the top of the canvas for the SubProfileToolbar. Must stay in sync with SubBoardScreen's `<main className="... pt-20">` (Tailwind `pt-20` = 5rem = 80px).

## `components/subs/SubShareUpdateBanner.tsx`

- **sub-share-update-no-auto-apply**: Tells a sub their teacher pushed new boards, and lets them take them when they are ready. Nothing changes until they press Reload: a teacher updating mid-lesson must not wipe a running timer or a half-taken lunch count.

## `components/subs/SubsApp.tsx`

- **subs-building-key-per-uid**: Restore the last-picked building so a sub bouncing between cards doesn't lose their place if they refresh. Per-UID key prevents cross-user leakage on shared classroom hardware.

## `components/subs/SubsAuthGate.tsx`

- **subs-domain-gate**: SubsAuthGate — gates the `/subs` portal on Google sign-in restricted to the @orono.k12.mn.us domain. The teacher app's AuthProvider doesn't enforce a domain at sign-in (parents/admins may use personal accounts in edge cases), so we layer an additional check here: - Not signed in → show the sign-in panel. - Signed in with non-orono email → sign out, show "Not allowed" panel. - Signed in with orono email → render the portal.

## `components/subs/SubsDashboardProvider.tsx`

- **sub-readonly-chrome-vs-content**: Local-only widget mutation. Deliberately does NOT honour the isActiveBoardReadOnly flag — that flag exists to lock chrome (drag / resize / close), not to lock widget content. Without this, every counter / score / timer / lunch-count interaction would silently no-op for the sub. Mirrors the canonical DashboardContext.updateWidget config-merge logic: partial config updates are shallow-merged so widgets that call updateWidget(id, { config: { someField: x } }) don't clobber other config keys.
- **board-isolation-apply**: Rewrites only the open board's widgets, never another board's.
- **subs-session-only-state**: Kept per board so walking to the next board and back does not throw away a running timer or a ticked checklist (plan D3). Session only — nothing here is ever written to Firestore, and a reload starts over.
- **subs-student-names-pii**: This board's student names, from the share's Drive names file. The board snapshot reaches Firestore scrubbed of them (plan §3.4), and the sub unlocks the file after the board is already on screen, so they are folded in here rather than baked into the snapshot.
- **sub-board-id-unversioned**: Which board of the collection this is, unversioned. `boardKey` carries the content version too, so it cannot stand in: `launchSubAssignmentV1` checks a widget against this board's own snapshot document.
- **subs-board-key-isolation**: Which board's session state to use. A Collection share carries one shareId for every board in it, so without this the sub would walk to the next board and find the previous one's widgets. Defaults to the share id, which is what a single-board share wants.

## `components/subs/subShareNav.ts`

- **sub-nav-order**: Flattened from the groups, not from `boardIds`, so prev/next can never step in an order different from the one the sub is looking at.

## `components/subs/useSubCollectionShares.ts`

- **sub-collection-expiry-enforcement**: Live, not one-shot: the teacher can end a share or push new boards while the sub has the directory open, and both have to show up without a refresh. Firestore evaluates a list query's rule against the QUERY, not the matched docs: only equality-pinned fields carry a value, so the `shared_collections` `allow list` rule gates @orono callers on `intendedMode` alone. Expiry is therefore ours to enforce — the `where('expiresAt','>')` constraint (composite index provisioned in firestore.indexes.json) plus the client-side filter below. Mirrors useSubstituteShares.ts.

## `components/subs/useSubShareTarget.ts`

- **sub-share-building-source**: Resolving a `/subs/s/{shareId}[/{boardId}]` link into a view. A link carries no building, and the `/subs` screens need one, so this reads the share and takes the building from the doc itself. That is not a weakening: the read rules never gated a substitute share on building — any verified district account can already fetch any unexpired one by id — and the teacher sending the link is the signal that this sub should have it. The directory path keeps its own building check, which still guards against navigating sideways out of the building the sub picked. Expiry is enforced here, as it is on every other read path.

## `components/tours/LiveTourRunner.tsx`

- **tour-cleanup-order**: Boards first, so a collection's move-up never touches one being deleted; one failure doesn't stop the rest.
- **tour-sandbox-writes**: Editor runs, and teacher runs of a tour with materials, never write real items.

## `components/tours/anchorQueueStore.ts`

- **anchor-queue-save-guard**: Guarded like a Studio save, so an edit made elsewhere is never overwritten.
- **anchor-queue-status-immutable**: Status and firstSeenAt only on create, so a PR-open or rebound item is never reopened.

## `components/tours/editor/RecordFromHere.tsx`

- **tour-recording-no-loss**: Steps still bind without pictures, so a failed upload never loses the recording.
- **tour-roster-privacy**: Built once; the roster names never leave this matcher.

## `components/tours/editor/TourAnchorPicker.tsx`

- **synthetic-click-native-select**: A synthetic click can't open a native dropdown, so the modifier click opens its list directly.

## `components/tours/editor/TourConditionFields.tsx`

- **firestore-undefined-fields**: The step without the key, so Firestore never sees an undefined.

## `components/tours/editor/TourEditorSettings.tsx`

- **firestore-undefined-fields**: Firestore rejects undefined, so a cleared flag is removed, not set to undefined.

## `components/tours/popups.ts`

- **tour-popup-shield-copies**: Its own copy, so one shield coming down never removes another's.

## `components/tours/publicLink/PublicLinkConfirm.tsx`

- **public-link-picture-serving**: Not in this project's Storage (an old Drive slide): shown here, never served publicly.

## `components/tours/publicLink/publicTourApi.ts`

- **public-tour-picture-address**: Each picture is read straight from the function, so it is never a lasting address.

## `components/tours/settleDom.ts`

- **settledom-removed-node**: A removed node's parent stays connected, so its box still says where the change was.

## `components/tours/snapshotFonts.ts`

- **snapshot-fonts-isolation**: Web-font CSS for html-to-image built off to the side, so a picture never writes rules into the page's own stylesheets.

## `components/tours/stepSnapshot.ts`

- **stepsnapshot-font-embed**: Never let the library read web-font sheets itself: it writes every rule into the live page, which flashes it white.
- **step-snapshot-raw-capture**: Already blurred; the raw capture never leaves `captureStepSnapshot`.

## `components/tours/tourReview.ts`

- **tour-review-visibility**: Admins only (firestore.rules), so notes naming an admin never sit where students can read the draft.

## `components/tours/tourSelfHeal.ts`

- **tour-selfheal-no-replay**: Openers only: a click that changes or removes something is never replayed.

## `components/tours/tourSession.ts`

- **tour-replay-writes**: A sandboxed editor replay clicks through, but a real write never runs without the author.

## `components/tours/tourSnapshot.ts`

- **tour-snapshot-surface**: The snapshot's top-level surface is the one the read rule checks, so it wins.
- **tour-snapshot-answer-strip**: A question's answers never reach a tour run, which shows only its text. Must match functions/src/glTours.ts.

## `components/tours/tourTestRun.ts`

- **tour-test-run-project-guard**: A run clicks destructive controls and adds a class, so it never runs against a real project.

## `components/tours/web/WebConditionFields.tsx`

- **firestore-undefined-fields**: The binding without the key, so Firestore never sees an undefined.

## `components/tours/web/WebTourEditor.test.tsx`

- **web-tour-check-results-no-draft**: Results save on their own, never as an edit that bumps the draft.

## `components/tours/web/WebTourEditor.tsx`

- **web-tour-delete-race**: A step that lands after Delete must not re-create the draft.

## `components/tours/web/WebTourHubPage.tsx`

- **web-tour-run-log-ordering**: Created here, not after the start reply, so the first step's clue is never lost.
- **web-tour-start-param**: `?start=1` (Start tour on a public tour page): kept here and dropped from the address at once, so a reload never restarts.

## `components/tours/web/WebTourIntakePage.tsx`

- **web-tour-intake-trust**: Steps come only from this page's own extension port, never from page messages.

## `components/tours/web/extensionClient.ts`

- **web-tour-fix-ownership**: A check run's suggestion is the editor's, never a run's.
- **web-tour-learner-press**: Only a check may press for itself; a learner's tour never carries what to press.

## `components/tours/web/extensionProtocol.ts`

- **extension-staff-only**: Refused unless the Chrome profile is a staff account (D3).
- **extension-storage-access**: A step picture as bytes, since the extension can't read Storage (T9).
- **extension-protocol-purity**: Messages between a SpartBoard page and the Chrome extension (docs/plans/CHROME_EXTENSION.md D3, D6). Pure data and validators: imported by both the page and `extension/`, so no DOM or chrome APIs here.

## `components/tours/web/fixClues.ts`

- **web-tour-fix-clues**: A check run's fix: the admin's own run, so new page words stay unless they look like student data; the page title never does.
- **web-tour-fix-clues**: A run's fix as it may be stored: page words come only from the step's own reviewed clues, never from a teacher's page (C15).

## `components/tours/web/handoff.ts`

- **web-tour-lasting-controls**: A control named like one of these does something lasting, so a check stops for the author there unless they say otherwise.

## `components/tours/web/recorderProtocol.ts`

- **extension-protocol-compat**: The intake target as a page speaking `protocol` reads it: older pages never get the goal.
- **extension-protocol-compat**: The step as a page speaking `protocol` can review: older pages never get the clues their review can't show.

## `components/tours/web/studentData.ts`

- **student-data-redaction-order**: Redact before cutting, so a cut never leaves part of an email or number behind.

## `components/tours/web/useWebPictureTools.tsx`

- **web-tour-picture-redaction**: The blur goes on the capture too, so a later re-crop never brings back what was hidden.

## `components/tours/web/useWebTourCheck.ts`

- **web-tour-check-watch-order**: Watching first, so the first step's result is never missed.

## `components/tours/web/useWebTourDraft.ts`

- **web-tour-picture-retention**: Every picture a draft in the undo history uses, so publishing never deletes one undo can bring back.
- **web-tour-check-results**: Check results save on their own, so a check never counts as an edit of the published tour.
- **web-tour-draft-race**: Saving it back would race Claude's next edit; only a save of ours still in flight could have overwritten it.
- **web-tour-draft-conflict**: A save from outside this tab replaces what is shown, as one undoable edit, so the next save can't put old words back.
- **web-tour-draft-race**: Built on the latest set, so a step the recorder just added is never overwritten.
- **web-tour-picture-retention**: Every picture an earlier version in this session used; once the editor closes, undo can't bring them back.
- **web-tour-draft-undo**: Fields saved on their own (check runs, fixes, picture confirms, Claude's revision pictures); undo never rolls them back.

## `components/tours/web/useWebTourRecorder.ts`

- **web-tour-save-queue**: Queued behind the fix it follows, so that fix is saved first.
- **extension-port-lifecycle**: Re-attaching is harmless and keeps the extension's worker from going idle. Posts only while this port is the live one; Chrome throws on a closed port.

## `components/tours/web/webEditorModel.ts`

- **web-tour-step-text**: A web step with nothing a person or Claude wrote: a recording's starter title and no tip. Messages are the admin's own words, so never.

## `components/tours/web/webTour.test.ts`

- **web-tour-run-log-routing**: A check run's fix never reaches a teacher's run log, nor a run's the editor's check.
- **web-tour-run-log-routing**: The hub's own parser drops them, so a check run never reaches a teacher's run log.

## `components/tours/webTours.ts`

- **web-tour-upload-cleanup**: Every upload settles first, so a failure can't leave one finishing after the cleanup.
- **web-tour-picture-cleanup**: The server sets `until`; a browser clock running ahead must not sweep a picture a restore still needs.
- **web-tour-picture-cleanup**: A draft's uncropped capture counts too; a published copy never has one.

## `components/videoActivity/VideoActivityStudentApp.tsx`

- **video-activity-answer-leak**: ── Completion screen ───────────────────────────────────────────────────── Defense-in-depth gate: in addition to the existing video-ended / completedAt triggers, also short-circuit to the completion screen when the student is at or past the session's attempt cap, regardless of the response's `completedAt` state. The join hook resets `completedAt: null` when a student rejoins under the cap, and throws AttemptLimitReached when at/over it — so this branch is normally redundant. It exists so a future bug or stale snapshot that leaves a capped response in `completedAt: null` state can't leak the question UI back to the student.
- **video-activity-view-only-writes**: View-only shares never persist responses — the Firestore rule rejects the write defense-in-depth, but skip it client-side too so the console stays clean.
- **video-activity-pin-period-key**: Anon (PIN) joiners disambiguate by period when the assignment declares more than one — `pin-{period}-{pin}` is what keys the response doc. With a single period there's nothing for the student to choose, so auto-pick to skip a friction tap.
- **video-activity-sso-student-gate**: M17 C3-va: read the student's own pointer override (`timeMultiplier` accommodation). VA has no timed elements in its player today (no per-question countdown, no session time limit) — this is a documented no-op pass-through wired for when a timed element is added, per spec §5 C3. `enabled: isStudentRole` because only SSO joiners carry the `studentRole` claim the Firestore rule requires; anon/PIN joiners are out of scope for individual targeting (spec §6 non-goals). Keyed off the URL session id (not `session?.id`) so the exclusion marker resolves BEFORE the auto-join effect can create a response doc.
- **video-activity-view-as-no-join**: View as student (ADMIN_VIEW_AS.md D15): show an existing response, never join.
- **video-activity-preview-no-auth**: Static read-only preview of the activity join form for teachers. Renders the lobby UI without mounting any hooks that would touch Firebase Auth or Firestore — pasting the `?preview=1` URL into a tab is safe regardless of what auth state that browser profile already carries.

## `components/videoActivity/VideoPlayer.tsx`

- **video-player-popup-window**: Inside a Present popup the API must run in that window, or the player never hears back.

## `components/widgets/WidgetRegistry.ts`

- **widget-settings-component-map**: Maps widget types to their flip-panel settings components (the back-face shown when the user clicks the gear icon). Note: This map is intentionally NOT exhaustive over all `WidgetType`s. Several widget types deliberately have no flip-panel settings component: - Every type registered in `WIDGET_SETTINGS_SCHEMAS`: its schema owns both Settings and Style drawer content, so it must not also be registered in either legacy component map below. - `blooms-detail`: Read-only companion widget spawned programmatically by `blooms-taxonomy`. All editing happens on the parent widget; the detail widget has no per-instance configuration. - `sticker`: Decorative overlay — see the `WIDGET_COMPONENTS` JSDoc above for the full sticker special-case explanation. - `onboarding`: One-time system widget with no user-configurable state (see inline comment below). Do not assume `WIDGET_SETTINGS_COMPONENTS[widgetType]` is defined for every `WidgetType` — always handle the `undefined` case at call sites.
- **widget-registry-chunk-reload**: Lazy load helper for named exports. If the dynamic import fails because the chunk no longer exists (the classic stale-deploy hazard — see utils/chunkLoadError.ts), trigger a one-shot full-page reload to pick up the new build. If reload was already attempted this session, re-throw so the surrounding LazyChunkErrorBoundary can render a scoped fallback UI.

## `components/widgets/WidgetRenderer.tsx`

- **widget-renderer-stacking-context**: When spotlighted we switch to position:fixed so the element escapes all parent stacking contexts (will-change:transform / container-type:size on DraggableWindow both create stacking contexts that would otherwise trap the widget below the backdrop overlay). position:fixed is relative to the viewport, and the dashboard is always full-screen, so widget.x / widget.y map 1:1 to viewport coordinates — the widget stays visually in place. A widget a live tour moves glides to its new place.
