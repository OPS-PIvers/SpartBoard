# Decisions recorded in the tests-rules code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 133 entries.

## `tests/rules/absentBlocksJoin.test.ts`

- **absent-blocks-join**: Firestore rules tests for the monitor's Absent block (session `absentUntil`): a marked student can't make a first join until the mark ends or the teacher lets them in; a student already in keeps going. Shared through `periodJoinOk`, so quiz, Video Activity and seated kinds all hold. Requires a running Firestore emulator; invoke via `pnpm run test:rules`.

## `tests/rules/activityWallMergedPage.test.ts`

- **activity-wall-pending-create-gate**: Reads of this collection are an unfiltered listen (see useWallEngagement.ts), so a comment/like attached to a pending post would leak to the whole class the instant it existed; the boundary has to hold at create time.

## `tests/rules/activityWallSharedClasses.test.ts`

- **activity-wall-shared-classes-admin-sdk**: Rules for one Activity Wall shared by two teachers' classes: a Synced colleague adds their class through saveSharedActivityWallV1 (Admin SDK), never by writing the owner's docs. Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/adminDomainsForgery.test.ts`

- **admin-wildcard-collection-group**: Admin wildcards must not let an admin create a nested doc in a subcollection that a server collection-group query trusts. Requires a running Firestore emulator — invoke via `pnpm run test:rules`.

## `tests/rules/adminEmailVerification.test.ts`

- **admin-rules-email-verified**: Same uid space an attacker could occupy: any self-registered account can claim ADMIN_EMAIL as its token email — only email_verified is out of their control (Google sign-in verifies it; email/password sign-in does not).

## `tests/rules/adminSettingsSuperAdmin.test.ts`

- **admin-settings-super-admin-writes**: Security-bearing admin_settings docs (user_roles defines super admins; view_as, lti_config and sub_launch_as_teacher gate server powers) are super-admin-only writes (classlink_sync too: it switches on a destructive roster job). An org-scoped building/domain admin mirrored into /admins must not be able to list themselves in superAdmins[] or flip those switches. Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/announcementCrossOrgAdmin.test.ts`

- **announcement-list-query-rules**: Intentional: documents a pre-existing Firestore quirk (the same one announcementsQuery.test.ts pins for AnnouncementOverlay's old query) — this collection's read rule has branches independent of the caller's identity ("!('orgId' in resource.data)" and "orgId == null" — any authed user can read a legacy/global doc), so an unfiltered list query is not rejected outright the way it is for plcs (which has no such branch); direct getDoc denial above is unaffected, but a raw unfiltered LIST still leaks a foreign doc. This is why the real fix is in the CLIENT (AnnouncementsManager), not just the rules: an org-scoped admin's query must always be where('orgId','==', orgId).
- **announcements-super-admin-read**: A site-wide super admin needs a resource-independent read branch, or Firestore rejects the unfiltered list query components/admin/Announcements/Widget.tsx's AnnouncementsManager runs for a super admin (collection(db,'announcements'), no where()).
- **announcement-write-scope**: Firestore rules regression coverage for a cross-org data leak on `announcements/{announcementId}` — same bug class already fixed in help_resources (#3181) and plcs/plcIndex (#3195). isAdmin() is a bare /admins/{email} doc, which also mirrors org-scoped building_admin (see functions/src/organizationMembersSync.ts: ADMIN_ROLES includes 'building_admin' alongside 'super_admin'/'domain_admin'). Used bare on the read rule's trailing disjunct, it let a building_admin of ANY org read (and, on the write rule, also create/update/delete) another org's org-scoped announcements. The fix swaps that bare isAdmin() for isSuperAdmin() (resource-independent, actually site-wide) on read, and scopes write to "that org's admin, or a real super admin (any org, including global/legacy docs)" via announcementWriteScopeOk() — a super admin's write access mirrors their read access, since the manager UI's edit/delete/toggle actions apply to whatever row the browse query returned with no separate org check of their own. This suite pins: READ: - a building_admin of a DIFFERENT org can NOT read an org-scoped announcement (the leak — fails before the fix, passes after). - a same-org admin CAN still read their own org's announcement (already covered by isOrgMember(), unaffected by the fix). - a real super admin CAN read a foreign org's announcement. - legacy (missing orgId) and explicit orgId:null docs stay readable by any authenticated user, admin or not. WRITE (same bug shape on `allow write: if isAdmin();`, checked per the task's pre-ship requirement before swapping the read rule alone): - a building_admin of a DIFFERENT org can NOT create, update, or delete another org's announcement. - a same-org admin CAN still create/update/delete their own org's announcement. - a same-org admin can NOT re-home an announcement to another org's orgId (or to global) through an update. - only a real super admin can write a global/legacy (no orgId, or orgId:null) announcement; a same-org (non-super) admin can NOT. - a real super admin CAN also create/update/delete an org-scoped announcement belonging to a DIFFERENT org (matches their read access; a building_admin of that different org still can NOT). UNFILTERED LIST QUERY (components/admin/Announcements/Widget.tsx's AnnouncementsManager, which gates entry on plain isAdmin() and — before this fix — ran collection(db,'announcements') with no where()): - a real super admin CAN still run the unfiltered admin query. - a same-org (non-super) admin can NOT run it (Firestore rejects the whole query when no branch is resource-independent for them), but CAN run the where('orgId','==', orgId)-filtered query the fixed client now sends instead. Requires a running Firestore emulator — invoke via `pnpm run test:rules`.

## `tests/rules/announcementsQuery.test.ts`

- **firestore-list-query-rules**: email_verified: true — the where(orgId==orono) list query's permission proof depends on isOrgMember(orgId), which now requires it (see firestore.rules); a query the rules engine can't prove safe is denied outright, even when zero documents would match.
- **firestore-list-query-rules**: Regression test for a multi-tenant data leak in AnnouncementOverlay.tsx's "PATH B" listener query (used whenever orgId hasn't resolved to a non-null org — including the PERMANENT state of an internal-tier user with no `/organizations/{orgId}/members/{email}` doc, not just a brief loading window). The old query — where('isActive','==',true), no orgId filter — was assumed to be protected by the firestore.rules read rule's isOrgMember(resource.data .orgId) branch. Confirmed against the REAL Firestore emulator that this is false: a security rule's per-document branches are only enforced for a list query when the query's own where() clauses structurally pin the field the rule depends on. Without that, Firestore returns every isActive doc, including another org's — even though a direct getDoc() on that same document is correctly denied by the identical rule. See AnnouncementOverlay .tsx's PATH B comment for the fix: where('orgId','==',null), a filter Firestore CAN prove safe.

## `tests/rules/assignmentCloseWindow.test.ts`

- **assignment-close-grace**: --------------------------------------------------------------------------- Grace window (F4) + post-close exemptions (F5) --------------------------------------------------------------------------- The gate carries a fixed 120s grace so the client's mid-attempt auto-submit (spec §3a-D) is not rejected as it races closeAt, and it is scoped so two PRE-EXISTING student flows keep working after close: published-results anti-screenshot writes, and a teacher-granted `unlocked` extension.

## `tests/rules/assignmentModes.test.ts`

- **assignment-mode-field-choice**: The trap from the useStudentAssignments filter test surfaces here too. GL's session `mode` is play-mode and might (in some refactor scenario) collide with the literal 'view-only'. The rule must check `assignmentMode`, not `mode`, so this case allows the response.
- **gl-assignment-mode-field-name**: GL uses `assignmentMode` (the asymmetry — see types.ts and the useStudentAssignments filter for the full rationale). The session's own `mode` field is play-mode (structured/guided/explore).
- **assignment-mode-gate-precedence**: submissionsEnabled=true alone would historically allow the write; the mode gate must dominate so a doc with inconsistent fields can't bypass.

## `tests/rules/assignmentOpenWindow.test.ts`

- **assignment-open-window-compat**: Firestore security-rules tests for the M17 session-level `openAt` gate on response CREATE. Requires a running Firestore emulator; invoke via `pnpm run test:rules`. Contract (mirrors the `closeAt` gate in assignmentCloseWindow.test.ts, but inverted and create-only): each assignment kind enforces `openAt == null || request.time.toMillis() >= openAt - grace` on the STUDENT CREATE branch. Updates are deliberately NOT gated — an attempt that legitimately started must never be bricked by a teacher pushing openAt later. Every pre-M17 session (no `openAt` field) behaves exactly as before.

## `tests/rules/dashboardsAccess.test.ts`

- **dashboards-admin-denial**: Firestore security-rules tests for /users/{uid}/dashboards/{dashboardId}. Covers the studentRole denial added alongside the AppContent + DashboardContext guards: a token carrying `studentRole: true` (minted by `studentLoginV1`) must not be able to read or write under any user's dashboards subcollection, even their own. Teachers retain full access to their own dashboards and remain locked out of other users'. Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/firestore-rules-external-user.test.ts`

- **org-member-self-probe**: Mirrors the organizations suite: the self-probe branch lets a non-member read members/{their-own-email} (which does not exist) so useAuth can resolve them to orgId=null rather than hard-failing on a denied read.

## `tests/rules/firestore-rules-organizations.test.ts`

- **org-member-uid-claim-path**: Phase 4 first-sign-in links a member's uid to their Google auth uid. This MUST go through the `claimOrganizationInvite` callable — the Admin SDK bypasses rules and can legally write `uid`. A client-writable path would let any writer reassign a member's uid, hijacking the linked account.
- **org-member-email-lowercase**: Every membership read keys off `request.auth.token.email.lower()`, which is always lowercase. If a member doc were stored with a mixed-case email/id it would be orphaned and the matching member would get permission-denied. orgAdminV1 lowercases on write; this pins the read side.
- **org-admin-callable-only**: Super admins have bypass-level access almost everywhere else, but invitations stay CF-only so the contract is simple: invite lifecycle is never half-managed across client + CF. Anything super admins need to do goes through the callable.

## `tests/rules/googleTasksPrivate.test.ts`

- **google-tasks-sync-state-privacy**: Google Tasks sync state is server-only, so a teammate can't learn who connected (docs/plans/shipped/GOOGLE_TASKS_ACTION_ITEMS.md D11). Requires the Firestore emulator: `pnpm run test:rules`.

## `tests/rules/guidedLearningSessionOwnership.test.ts`

- **guided-learning-session-ownership**: A synced building_admin can't take over a Guided Learning session (teacherUid is immutable, only the owner or a site admin updates or deletes it), so it never reaches the session's student data. Requires the Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/guidedLearningTourReview.test.ts`

- **gl-tour-review-admin-only**: Firestore security-rules regression for `/building_guided_learning/{setId}/review/{docId}` (LIVE_TOUR_CONSISTENT_START.md C9, C10): a live tour's notes for Claude and its last playtest name admins, so only admins of the set's district (or global admins) read or write them. Requires a running Firestore emulator — invoke via `pnpm run test:rules`.

## `tests/rules/inactiveMemberLockout.test.ts`

- **firestore-list-vs-get-rules**: Mirrors hooks/useStarterPacks.ts's real onSnapshot(query(collection(...))) call — the rule is evaluated as a list, not a get, and Firestore checks these separately.
- **rules-org-resolution**: Firestore security-rules tests for the M1 full sign-in lockout. `notDeactivated()` in firestore.rules denies teacher-data reads/writes to an operator-org member whose member doc is `status: 'inactive'`. Active members (and users with no operator-org member doc) are unaffected. The gate is checked against the operator org (`orono`) by a fixed path — see the function comment in firestore.rules for why rules can't resolve the caller's org dynamically. Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/inactiveOrgAdmin.test.ts`

- **org-admin-deactivation-writes**: Firestore security-rules tests: a deactivated (status 'inactive') domain or building admin loses the org-admin tier, and no client can change a member's roleId or status (orgAdminV1 owns those writes), so a deactivation can't be self-reversed. Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/inviteAndBetaEmailVerification.test.ts`

- **rules-email-verified-claim**: Same uid space an attacker could occupy: any self-registered account can claim a real invitee/beta-tester's email as its token `email` — only `email_verified` is out of their control (Google Sign-In sets it; email/password does not).

## `tests/rules/liveSessionCodes.test.ts`

- **live-session-code-pointers**: Firestore security-rules tests for the Live Session broadcast doc `sessions/{uid}` and its join-code owner pointers `live_session_codes/{code}` (hooks/useLiveSession.ts). Contract under test: only a verified, non-anonymous, non-studentRole teacher writes their own session doc, in the client's shape, and its `code` must be a pointer that teacher owns. Pointers are create-if-absent, so a second principal can never make a lookup of a claimed code resolve to anyone but its owner. Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/liveSessionStudents.test.ts`

- **live-session-student-update-shape**: joinSession's rejoin path (persisted anonymous auth across a page refresh) calls setDoc with the full {pin, status, joinedAt, lastActive} shape against a doc that already exists — Firestore evaluates that as an update, not a create, so the rule must permit this exact shape for the owning student, not just a status-only diff.
- **live-session-student-reads**: Firestore security-rules tests for `sessions/{userId}/students/{studentId}` (the live-session join roster written by hooks/useLiveSession.ts). Contract under test: - create: only the joining student (auth.uid == studentId), payload exactly {pin, status, joinedAt, lastActive, code}, where `code` is the session's current code and the session is live. Holding that record is what lets a student read the session doc. - update: teacher/admin may set `status` to any value (freeze, disconnect sweep); the owning student may only mark themselves disconnected, or rejoin with the full shape while not frozen. - session doc: never listable; get only for the owner, admins, and a student whose record holds the current code (so a stale record from an earlier session reads nothing). Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/ltiCollections.test.ts`

- **firestore-rules-undefined-claim**: Token shape note (mirrors studentRoleClassGate.test.ts): the emulator rules engine throws "Property X is undefined on object" when a rule reads a claim that isn't present, even behind a `!= null` short-circuit. None of these LTI rules read custom claims (they only gate on `request.auth != null`), but we still spell out the full claim surface in every context to match the rest of the rules suite and stay robust to future helper changes.
- **lti-collections-server-write**: Firestore security-rules tests for the Schoology LTI 1.3 collections. Mirrors the Google Classroom add-on collection rules. Four collections: lti_oidc_state/{state} — server-internal, deny all client R/W lti_launch_codes/{code} — server-internal, deny all client R/W lti_course_links/{contextId} — owner-only read, server-only write lti_grade_links/{pseudonymUid}/resources/{rid} — server-internal, deny all client R/W Contract: three collections are owned end-to-end by the Admin SDK — OIDC handshake state + one-time launch codes (transient secrets) AND the grade-sync links (the launch CF writes them and the grade-push CF reads them, both server-side; a link carries a student's LTI `sub` + AGS endpoint URLs, so no client should enumerate them). Clients can neither read nor write those three. lti_course_links exposes READ only to the teacher a link belongs to (the link dialog lists their own links); its WRITE is server-only — rules cannot validate an LTI launch, so a client write would let any authed user squat a context_id. These collections do NOT use the studentRole class-gate helpers (they carry no `classId`/`classIds` targeting), so studentRole contexts are exercised only to confirm they behave identically to any other authed caller. Requires a running Firestore emulator. Invoke via: pnpm run test:rules which wraps the suite in `firebase emulators:exec --only firestore`.

## `tests/rules/ltiSessionMemberships.test.ts`

- **lti-session-memberships-deny-all**: Firestore security-rules regression for `lti_session_memberships/{sessionId}/contexts/{contextId}` (see functions/src/lti/nrpsStore.ts). This collection persists a Schoology NRPS `context_memberships_url` per session — a service endpoint, never a name/email — but is still deny-all for every client: only the Admin SDK (launch + grade-push Cloud Functions) ever touches it. Before this file, the rule (`allow read, write: if false;`) had ZERO test coverage, so a typo'd future edit (e.g. `if true` or a scoped owner check) could silently open student roster data to any authenticated caller with no CI signal. Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/memberStatusRevocation.test.ts`

- **member-status-revocation**: Firestore security-rules tests: a super admin's operator-org member doc must be active to grant the tier, and any stored status other than active or invited revokes access. Member status writes go through orgAdminV1 (functions tests). Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/mixedTargeting.test.ts`

- **mixed-targeting-hint-not-access**: Rules regression for mixed class + student targeting (ASSIGN_STEPPER D5b). A session's `studentTargetClassIds` is a delivery hint written by setAssignmentTargetsV1; access still runs through class match or pointer. Requires `pnpm run test:rules`.

## `tests/rules/multiDistrictChildDocs.test.ts`

- **multi-district-child-docs**: Docs under a session or share carry the session's district outside Orono, so Orono's domain admin reads only Orono's. Requires a running Firestore emulator (pnpm run test:rules).

## `tests/rules/orgIdClaim.test.ts`

- **org-id-claim-trust**: A claim naming Orono on a non-Orono address: the server never mints this, and the rules must not trust it.

## `tests/rules/orgRoleEmailVerification.test.ts`

- **rules-email-verified-claim**: Same uid space an attacker could occupy: any self-registered account can claim a real member's email as its token `email` — only `email_verified` is out of their control (Google Sign-In sets it; email/password does not).

## `tests/rules/plcActivity.test.ts`

- **plc-activity-server-only**: Firestore security rules regression coverage for `plcs/{plcId}/activity`. Pins the Wave-2 activity-log invariants (Decision 2.2, §3.4): - Any current PLC member can read the activity feed. - Clients may NEVER create, update or delete an event (server-only: plcTeamItemsV1 writes, GC deletes). - Non-members cannot read. Requires a running Firestore emulator — invoke via `pnpm run test:rules`.

## `tests/rules/plcAdminRecovery.test.ts`

- **firestore-list-query-rules**: A site-wide super admin needs a resource-independent read branch, or Firestore rejects the WHOLE unfiltered list query hooks/usePlcs.ts's asAdmin mode runs (query(collection(db,'plcs'), limit(500)), no where()) — a rules engine can't prove an org-scoped-only rule holds for arbitrary documents without a matching filter, so it denies the entire query up front, not just individual documents.

## `tests/rules/plcAggregates.test.ts`

- **plc-aggregates-pii-boundary**: Member A is the lead; the server-only rule denies even the lead so the PII boundary can't be bypassed by the most-privileged member.
- **plc-aggregates-pii-boundary**: Firestore security-rules regression for the `/plcs/{plcId}/aggregates/{aggregateId}` match block (Decisions 6.0 + 3.3, PRD §3.6 / §4). These docs are the anonymized, PII-free per-assessment rollups that PLC members read in Shared Data + Meeting Mode. The rules carry two load-bearing invariants: - membership-gated reads — any current PLC member can read an aggregate (the whole point of the shared view), gated via BOTH the canonical `members` map (Decision 1.2) AND the denormalized `memberUids` index so a PLC carrying only one shape still authorizes its members. - SERVER-ONLY writes — `allow create, update, delete: if false`. The aggregation pipeline (`aggregatePlcAssessment`, Wave 3) and the one-shot `migratePlcs` skeleton seed write via the Admin SDK, which bypasses rules. NO client may forge or tamper with an aggregate, which is what keeps the raw-contribution PII boundary intact (a member can't fabricate an aggregate that smuggles named rows). Requires a running Firestore emulator — invoke via `pnpm run test:rules`.

## `tests/rules/plcAssignmentIndex.test.ts`

- **plc-assignment-index-gate**: The dashboard renders the same list for every member; non-members must not see the index at all. Without this gate, anyone with the PLC id could enumerate every PLC-mode assignment a community has run.

## `tests/rules/plcBuildingDirectory.test.ts`

- **plc-root-doc-pii**: The org-peer read branch was removed: org discovery goes through the slim /plcIndex mirror, so a co-org teacher can never read another PLC's raw member emails/displayNames off the root doc.
- **plc-index-pii-free**: Slim, PII-free index mirrors (what mirrorPlcIndex would write). No emails / displayNames — only name / orgId / buildingId / opaque memberUids.

## `tests/rules/plcMembership.test.ts`

- **plc-removed-member-authority**: --------------------------------------------------------------------------- A removed members entry carries no authority, whatever role it records. ---------------------------------------------------------------------------
- **plc-membership-role-promotion**: A removal pointer cannot excuse a role promotion: plcBroadMembersOk requires the named member to flip to status 'removed' and be the ONLY changed entry. Setting OTHER to 'lead' (status active) while naming OTHER as the removal fails the status check; naming MEMBER fails the single-changed-entry check.
- **plc-membership-role-promotion**: The broad sitting-lead branch cannot promote a teammate to 'lead' — plcBroadMembersOk() only permits a lone named removal, so role promotions must go through transferLead. This drives a plain broad update (no roleChangeUid, no removeMemberUid) that sets OTHER to 'lead'.

## `tests/rules/plcRemovedMember.test.ts`

- **plc-removed-member-authority**: Removed/departed PLC members keep a `members` map entry for audit; that entry must grant no read, content-write or membership-manager power. Requires the Firestore emulator.

## `tests/rules/plcResources.test.ts`

- **plc-resources-admin-check**: Firestore security rules regression coverage for `plc_resources/{resourceId}`. Pins the invariants introduced in the PLC redesign Wave 1: - Any authenticated user can read (matches dashboard_templates posture). - Only a real site-wide super admin can create/update/delete (not just any /admins/{email} doc — see plcResourcesCrossOrgAdmin.test.ts for why a bare isAdmin() is unsafe here). - On create/update: `id` must equal resourceId, `kind` and `scope` must be from their allowed enums, required fields must be present and correctly typed, `createdByAdminUid` must equal the admin caller's uid. Requires a running Firestore emulator — invoke via `pnpm run test:rules`.

## `tests/rules/plcRootDoc.test.ts`

- **plc-membership-gate**: A members-map-only PLC (empty memberUids): the map entry alone grants no read, because removed members keep theirs; memberUids is the membership gate.
- **plc-root-doc-admin-sdk-writes**: Firestore rules regression coverage for the PLC _root doc_ (`plcs/{plcId}`). Reads: members and same-org admins read it; a uid keyed only in the members map, or a non-member, cannot. Writes: every client create, update and delete of the root is refused, because plcSettingsV1 and plcMembershipV1 (Admin SDK) do them now: settings, features, cadence, norming labels, layout, calendar, shared sheet URL, membership changes, orgId/buildingId backfill, dissolve. Requires a running Firestore emulator — invoke via `pnpm run test:rules`.

## `tests/rules/plcRootDocMembers.test.ts`

- **plc-removed-member-authority**: Removed members keep a map entry, so the map key alone authorizes nothing.

## `tests/rules/projectRuns.test.ts`

- **project-runs-drive-url-server-only**: The trigger writes these as admin; a client that could would be able to point driveUrl anywhere.
- **project-runs-drive-url**: Otherwise a member could skip the Drive pipeline and pin driveUrl to anything they liked.
- **firestore-list-query-rules**: A list rule is proved against the query, not the returned documents, so every assertSucceeds here runs against a seeded matching doc: a query that returns nothing is always allowed and would prove nothing.

## `tests/rules/quizAssignBatchBudget.test.ts`

- **quiz-assign-batch-budget**: The full batch createAssignment commits (hooks/useQuizAssignments.ts) must stay inside Firestore's per-batch get()/exists() budget, PLC-linked or not. Requires a running Firestore emulator — invoke via `pnpm run test:rules`.

## `tests/rules/quizAttemptLedgerDelete.test.ts`

- **quiz-attempt-ledger-delete**: SSO student-role token — owns the ledger's studentUid but must NOT be able to delete an existing ledger (that would wipe their own attempt cap).
- **quiz-attempt-ledger-delete**: Firestore security-rules tests for the quiz_attempt_ledger (and the parallel video_activity_attempt_ledger) DELETE rule. Regression context: The teacher monitor's "Remove student" action (`removeStudent` in useQuizSession.ts) runs an ATOMIC batch: archive the response, delete the response, and delete the cross-launch attempt ledger. A ledger doc is only ever written for non-anonymous (SSO/studentRole) joiners that finalize via `completeQuiz`. Many common states therefore have NO ledger doc: anonymous PIN joiners, idle/force auto-submitted blanks (`autoSubmitted: true`), joined-but-never-submitted stubs, and legacy pre-ledger responses. The delete rule used to be: allow delete: if request.auth != null && (request.auth.uid == resource.data.teacherUid || isAdmin()); For a NON-EXISTENT ledger, `resource` is null, so `resource.data.teacherUid` null-derefs and the rule DENIES. Because the remove is one atomic batch, that denial rolls back the archive + response delete too — surfacing to the teacher as a "Missing or insufficient permissions" toast (observed in prod for an SSO student whose attempt was idle auto-submitted blank). Fix: add a `resource == null ||` short-circuit (mirroring the collection's READ rule) so deleting a missing ledger is a harmless no-op. The owner / admin gate still applies whenever the doc actually exists. Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/quizCountedChoices.test.ts`

- **quiz-counted-choices-rule-limit**: These denials also come from the 1000-expression limit, not only the new exclusion; the test pins that an admin cannot write the pick.

## `tests/rules/quizDocumentImport.test.ts`

- **quiz-document-import-switch**: Firestore security-rules tests for the "build a quiz from a test document" rollout switch (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D21): /admin_settings/quiz_document_import — any authed user reads it; only an admin flips it. Reads matter as much as writes here. The blanket `match /admin_settings/{document=**}` is admin-only, so without the explicit override every non-admin read is denied, `useQuizDocumentImportSettings` swallows that into "off", and the switch can never turn the feature on for an ordinary teacher however many times an admin flips it. Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/quizJoinCodeLookup.test.ts`

- **quiz-join-code-lookup**: deleteAssignment batches the pointer delete atomically with the session and assignment deletes. Every session that predates this collection has no pointer, and a delete rule that dereferences a null `resource` throws, which Firestore reports as a denial — that would fail the whole batch and break deleting a quiz until the backfill has run.
- **quiz-join-code-lookup**: The one thing this collection must never allow: re-aiming a live code at a different session, which would silently redirect a class mid-join.
- **quiz-join-code-lookup**: Nothing grants `sessions` under a recursive wildcard, so this is denied by omission — asserted so a later `match /{path=**}/sessions/{id}` can't silently turn every code into one query.
- **student-teacher-token-ambiguity**: Students share the district domain, so a student signing in with Google looks like a teacher by token; only the member doc tells them apart.
- **quiz-join-code-lookup**: Firestore security-rules tests for the quiz join-code lookup collection. Requires a running Firestore emulator; invoke via `pnpm run test:rules`. `quiz_join_codes/{code}/sessions/{sessionId}` lets the PIN join resolve a code without listing `quiz_sessions` by `code` (a query a list rule can never prove was filtered). `quiz_join_codes/{code}` is the code's owner record: one owner per code, so no other account can register a session under a code someone holds. The caller these tests care about most is the ANONYMOUS student: K-2 students have no account, so the whole PIN path runs on an anonymous token carrying no claims at all. Every read they need is asserted end to end, and every write is asserted denied.

## `tests/rules/quizPeriodAccess.test.ts`

- **quiz-period-seat-release**: The reset alone leaves the read open, which is why the release deletes the seat.

## `tests/rules/quizPinCollision.test.ts`

- **quiz-pin-no-probing**: Same period, different PIN: no existing doc. The read is denied like a taken key (no PIN probing); the create succeeds (key shape matches the regex, studentUid == auth.uid).

## `tests/rules/quizPreviousAnswers.test.ts`

- **quiz-previous-answers-exposure**: Firestore security-rules tests for showing a student their previous attempt's answers. Requires a running Firestore emulator; invoke via `pnpm run test:rules`. Contract: the two settings live on the session doc. Students read them there but only the session teacher writes them. Turning them on never opens attempt copies or attempt scores to the student; the student reaches their last attempt only through getMyPreviousAnswersV1, which applies the settings.

## `tests/rules/quizResponsePaperAdopt.test.ts`

- **paper-response-claim**: Rules tests: a scan-first hybrid row stays closed to devices until claimPaperResponseV1 hands it over (AB-127). Requires a running Firestore emulator (pnpm run test:rules).

## `tests/rules/quizResponseProtection.test.ts`

- **quiz-response-unlock-flag**: The CREATE-side guard above blocks forging `unlocked: true` at join. This is the companion UPDATE-side guard: a student who already joined cannot post-hoc flip themselves to unlocked via an update. The rule predicate is `request.resource.data.get('unlocked', false) == false` — students may only ever CLEAR the flag (write false), never raise it. The teacher's unlock action runs from the unrestricted teacher branch and is not affected.
- **stimulus-telemetry-size-bound**: The counts themselves are client-enforced pacing, but the teacher monitor reads every response doc in the session, so an unbounded map would let one student inflate their own doc toward the 1 MB limit with junk keys.
- **quiz-response-teacher-only-fields**: Teacher-only signal. A student setting it at join would trip the rejoin resume-unlocked branch in useQuizSession and grant an extra attempt without consuming a slot — silently bypassing the assignment's attempt cap.
- **quiz-response-lastwrite-time**: Firestore security-rules tests for the quiz response CREATE forgery guards and the UPDATE `lastWriteAt == request.time` enforcement landed in PR #1733 (quiz data-loss fix). Contract under test: - CREATE: a malicious join payload cannot stamp the cron-only / teacher-only fields `autoSubmitted`, `unlocked`, `unlockedAt`, or `grading`. Without this guard a student could set `unlocked: true` at join and trip the rejoin resume-unlocked branch in useQuizSession (granting an extra attempt without consuming a slot). - CREATE + UPDATE: `lastWriteAt` (the idle-auto-submit cron's cutoff field) must be server-stamped via `serverTimestamp()`, never a client `Date.now()` number or a forged Timestamp. The rule predicate is `lastWriteAt == request.time` (server-resolved equality). Closes the clock-skew failure modes: past-clock devices can't be force-finalized on the next sweep, future-clock devices can't evade idle auto-submit indefinitely, and multi-tab students with drifting clocks can't lock themselves out. - UPDATE: writes that don't touch `lastWriteAt` (e.g. a results-protection `resultsTabWarnings` increment) must still succeed without supplying it — the rule predicate is an `affectedKeys().hasAny(['lastWriteAt'])` short-circuit. Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/responsePinProbe.test.ts`

- **response-pin-probe-enumeration**: Quiz and video activity response reads must not reveal which `pin-{period}-{pin}` keys exist: an anonymous caller gets the same denial for a missing key as for another student's. Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/resultsProtection.test.ts`

- **results-protection-affected-keys**: The rule swaps `changedKeys()` → `affectedKeys()` specifically because `changedKeys` would let an _added_ (new) field land in `addedKeys` and bypass `hasOnly([...])`. The existing smuggle test seeds `studentUid` (already on the doc, so it hits `changedKeys` either way). This case pins the asymmetric attack the rule comment names: a field that exists on the new doc but NOT the old must still be rejected.

## `tests/rules/rosterWriters.test.ts`

- **roster-writers-teacher-only**: Firestore rules: only a teacher account writes users/{uid}/rosters, so the class directory's collection-group scan can't be seeded. Requires the Firestore emulator: `pnpm run test:rules`.

## `tests/rules/sessionIdAcrossKindsR5.test.ts`

- **session-id-across-kinds**: A quiz session and a Video Activity session never share an id, so a PIN token can't cross kinds (Claude Security 4m1d). Requires a running Firestore emulator: pnpm run test:rules

## `tests/rules/sessionListScoping.test.ts`

- **firestore-list-query-rules**: Firestore security-rules tests for `allow list` scoping on the session collections. Requires a running Firestore emulator; invoke via `pnpm run test:rules`. These four collections previously shipped `allow read: if request.auth != null`, which folds `get` and `list` together and let ANY signed-in caller — including an anonymous PIN student — enumerate every teacher's sessions. `get` stays permissive (join-by-id and pointer hydration depend on it); `list` is now scoped by sessionListScoped(). A `list` rule is evaluated ONCE against the query with an EMPTY resource, so these tests exercise the REAL client query shapes rather than asserting on documents. A query that matches nothing is always allowed, so every assertSucceeds below runs against a seeded matching document.

## `tests/rules/sessionStaffGate.test.ts`

- **session-staff-gate**: Student-facing sessions and public flashcard pages take district staff or an admin, never a student's own district Google account. Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/sharedActivityWalls.test.ts`

- **firestore-list-query-rules**: A list rule is evaluated once against the query, so unpinned revoked/expiresAt fall back to their permissive defaults; only the owner and admins may list.

## `tests/rules/sharedBoards.test.ts`

- **substitute-share-plcid**: Regression (PR #2503 review): the `allow list` plcId branch admits any member of the queried PLC with no @orono/expiry gate, and cannot re-check `intendedMode` — the PLC query doesn't pin that field, so in query scope it resolves to the `.get()` default and the check silently passes (verified against the emulator). The branch is therefore sound only while a substitute share can never carry a plcId: create forbids it, and update must too.
- **firestore-list-query-rules**: The PLC board picker lists by `plcId` alone, so the list rule resolves membership from that pinned value — non-members are denied.
- **shared-board-intended-mode**: `intendedMode` is the host-chosen import mode. The recipient flow trusts it to skip the picker and to drive role assignment, so any update path that allows it to drift would let a participant spoof the host's choice.
- **shared-board-view-only-one-way**: View-only mode is one-way by design — the viewer's role check on the collaborator update branch fails, and no other branch matches.
- **shared-board-host-name-immutable**: This is the spoofing attack the immutability check at firestore.rules:611 prevents. Without it, a Synced collaborator could rewrite the host display name shown in every other participant's import-picker and ShareStatusBanner UI.
- **shared-boards-read-posture**: The shareId is an unguessable Firestore-generated id, so reads are gated only on auth (matches the existing posture).
- **rules-email-verified-claim**: Email/password sign-in leaves email_verified false until confirmed, so an unverified account can self-report an @orono.k12.mn.us address it doesn't own. Regression fixture for the substitute-share email_verified gap.

## `tests/rules/sharedCollections.test.ts`

- **shared-collections-keys-content**: The whole point of keys/ being separate from content/: any verified district account can read the boards of any live substitute share, and answer keys must not travel that far.
- **shared-collections-list-query-eval**: Regression: `allow list` is evaluated against the QUERY (only equality-pinned fields carry a value; a range-filtered field errors), so none of the get-side branches — `intendedMode != 'substitute'`, `hostUid`, `expiresAt` — could pass the /subs Collections query. See sharedBoards.
- **shared-collections-read-scope**: --------------------------------------------------------------------------- 14b. READ after a manager write — an update must not change who can read, and ending a share must cut the sub off on the parent AND the boards. ---------------------------------------------------------------------------
- **shared-collection-hostuid-pin**: The host/admin check reads the pre-update doc, so without the top-level pin a host could hand their own copy share to an arbitrary uid — and lose the ability to update or delete it afterwards.
- **shared-collections-intended-mode-pin**: The copy branch of the update rule is unrestricted, so without the pin a host could promote their own copy share into a substitute one — readable by every verified district account, in any building, for as long as they liked.
- **shared-collection-update-shape**: The /subs directory and the host's manager render boardIds and collection.name unguarded, so the shape create demands has to hold after an update too — a direct REST write is the boundary, not the client.
- **substitute-drive-grants-immutable**: --------------------------------------------------------------------------- 12b. CREATE — substitute Drive-grant fields (subEmails / driveGrants) --------------------------------------------------------------------------- Drive roster grants live on the substitute Collection parent doc (M5), mirroring /shared_boards. Create must accept them; the existing substitute-immutability rule (case 14) then pins them — a host cannot rewrite driveGrants after a sub has opened a board.
- **shared-collections-expiry**: --------------------------------------------------------------------------- 4b. READ — substitute share expiry enforcement --------------------------------------------------------------------------- The client-side `loadSharedCollection` filters expired shares, but a hostile client (direct REST/curl) could otherwise read frozen Board snapshots indefinitely after expiry. The rule rejects expired reads for non-host/non-admin callers; host + admin can still read past expiry for cleanup / debugging.
- **rules-email-verified-claim**: Email/password sign-in leaves email_verified false until confirmed, so an unverified account can self-report an @orono.k12.mn.us address it doesn't own. Regression fixture for the substitute-share email_verified gap.
- **shared-collections-keys-content**: Firestore security-rules tests for /shared_collections/{shareId}. Covers: - Substitute read gating: inline @orono.k12.mn.us / host / admin pattern (no isSubInBuilding helper — mirrors /shared_boards convention) - 14-day expiresAt cap on substitute creates (1209600000ms) - boardIds list validation (non-empty, max 500) - collection.name must be a non-empty string - intendedMode must be 'copy' or 'substitute' - Substitute shares take only the sub-shares manager's keys on update (re-push, extend, retarget, end now, stamp the names file), and who may read them is unchanged by an update - Copy shares are host-or-admin updatable - Delete: host or admin only - /boards/{boardId} and /content/{contentId} subcollections: read mirrors parent, write = host only - /keys/{keyId} subcollection: host, admin or a sub the share names by email, and never past expiry — a district teacher the share does not name is denied, which is what separates keys/ from content/ Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/siteAdminStudentData.test.ts`

- **site-admin-student-data**: A synced building_admin /admins doc keeps ordinary admin settings but never reaches another teacher's student data; hand-made and synced super/domain admins still do. Requires the Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/studentAssignmentPointers.test.ts`

- **student-assignment-items-collection-group**: Recorded non-goal: nothing may read /student_assignments grouped per-student across assignments. No wildcard rule matches the `items` collection group, so the query is denied for every caller.
- **student-assignment-pseudonym**: Firestore security-rules tests for `/student_assignments/{studentUid}/items` (M17 §5 A3). Requires a running Firestore emulator; invoke via `pnpm run test:rules`. Contract: the pointer collection is the per-student fan-out written EXCLUSIVELY by setAssignmentTargetsV1 / the assignment-deletion triggers (Admin SDK). Reads (get AND list) are gated purely on the {studentUid} path segment plus the studentRole claim, so a student's own listener works and nobody — student, teacher, or admin — can enumerate another student's items. No client write path exists at all. Also pins the recorded non-goal: `collectionGroup('items')` must stay denied, because a cross-assignment per-student view is exactly what the pseudonym design exists to prevent.

## `tests/rules/studentRoleClassGate.test.ts`

- **student-role-session-read-out-of-class**: Out-of-class student CAN get the session doc (intentional post-PR #1391).
- **student-tab-switch-history**: Locks in the monotonic-growth check on `tabSwitchWarnings`. Without it, a student could clear their tab-switch history before the teacher reviews results.
- **quiz-sso-student-response-key**: SSO `studentRole` joiners must write under their auth.uid (the stable identity). Routing through a `pin-*` key is denied even when the studentUid field matches — same cross-auth defense.
- **response-pin-probe-enumeration**: A missing PIN key reads as denied, so keys can't be probed.
- **firestore-rules-undefined-claim**: Lock-in for the missing-claim hardening. Real production anon tokens omit studentRole / classIds / email entirely; if any rule helper reverts to direct dot-access on one of those claims, the rules engine can throw "Property X is undefined" and this test reds. Exercises the full anon PIN quiz lifecycle inside `match /quiz_sessions/{sessionId}/responses/{studentUid}`: 1. `getDoc(responseRef)` — traverses `allow read`. Guards `isStudentRoleUser()` (now `.get()`-safe). 2. `setDoc(responseRef, …)` on a non-existent doc — traverses `allow create`. Guards `passesStudentClassGateList` → `isStudentRoleUser()`. 3. `setDoc(responseRef, …)` on the existing doc to submit an answer — traverses `allow update`. In that OR chain `isAdmin()` sits BEFORE the student branch, which is why this PR hardens `isAdmin()` alongside `isStudentRoleUser()`: if `isAdmin()` threw on a missing `email` claim, the throw could deny the update before the student branch is reached. All three must succeed under a bare anon token for real answer submission to work end-to-end.
- **pin-key-cross-auth**: Cross-auth-type grief is also blocked: an SSO user cannot pretend to be an anon PIN joiner by writing to `pin-...` keys.
- **firestore-rules-undefined-claim**: Token shape note: the Firestore rules engine in the emulator throws "Property X is undefined on object" when a rule expression reads a token claim that isn't present (even behind a `!= null` short-circuit). Real Firebase Auth tokens carry the full claim surface; the emulator test harness does not auto-populate it. We therefore spell out every claim the rules may touch — `email`, `studentRole`, `classIds`, and `firebase.sign_in_provider` — in every context, using empty/false defaults for claims that don't apply to that role. This matches what production Auth tokens look like for real sign-ins. Intentional exception: `asAnonStudentBareToken` below deliberately omits `email`, `studentRole`, and `classIds` to reproduce the shape of a production Firebase anonymous-auth token verbatim, which carries none of those claims. That lock-in context exists to catch regressions in any rule helper that reads a custom claim via direct dot access.
- **student-role-class-gate-write-only**: Firestore security-rules tests for the GIS student-role class gate. Requires a running Firestore emulator. Invoke via: pnpm run test:rules which wraps the suite in `firebase emulators:exec --only firestore`. Covers the five session collections where the student class gate is applied: quiz_sessions, video_activity_sessions, guided_learning_sessions, mini_app_sessions, activity_wall_sessions Contract: session reads are intentionally permissive for any authenticated caller (teacher single-doc subscriptions otherwise fail with permission-denied after a status transition — see PR #1391). studentRole class gating is enforced exclusively on the response/submission _write_ rules, which dereference the parent session's `classId` via a runtime `get()`. A studentRole user can see session metadata by id but cannot submit to a session outside their `classIds` claim.

## `tests/rules/subMonitorReads.test.ts`

- **sub-monitor-reads-pin**: The read branch is only as good as the stamp being unforgeable. The callable writes it through the Admin SDK, which skips these rules, so a client write that sets or moves it has to be refused — otherwise a session owner could hand any uid a standing read of their students' work.
- **sub-monitor-switch-access**: The sub's board reads the switch to decide whether to offer Launch, so a signed-in reader must get it; only a super admin may flip it.

## `tests/rules/subSharingSwitch.test.ts`

- **sub-excluded-lowercase**: Rules can't lower-case a list, so a stored mixed-case entry misses; the editor and lowercase-excluded-users.mjs store it lower-case.

## `tests/rules/superAdminRoleId.test.ts`

- **super-admin-email-verified**: email_verified: true — a real member always has it via Google Sign-In; isSuperAdmin() now requires it (see firestore.rules).

## `tests/rules/syncedQuizzes.test.ts`

- **synced-quiz-orphan-groups**: Orphan groups are kept on purpose so a stale share URL still resolves to a bootstrap snapshot rather than 404.
- **synced-quiz-version-increment**: The monotonic version invariant relies on the doc starting at 1.
- **synced-quizzes-uuid-squat**: Without this, any authed user could squat on a UUID by seeding it with someone else's uid in `participants`.
- **synced-quiz-updatedby**: updatedBy must equal request.auth.uid so attribution can't be forged — important once the Part-2 notification system uses updatedBy to route alerts.
- **synced-quizzes-field-lockdown**: The keys().hasOnly() lockdown prevents a malicious client from smuggling fields onto the doc that downstream consumers might trust (e.g. a fake `notifications` array or a `priority` flag).
- **synced-quiz-group-membership**: Membership writes are funneled through Cloud Functions so the client rule can stay simple. Allowing self-add here would let any caller squat on a known groupId by adding themselves as a participant and bypassing the join function.
- **synced-quiz-version-increment**: version + 2 means the caller skipped a peer's edit; the transaction's serializability invariant requires +1 only.
- **synced-quizzes-no-list**: Without `allow list: false`, anyone could enumerate every synced group's title + questions, defeating the unguessable-id assumption that gates `get`.

## `tests/rules/tourPublicLink.test.ts`

- **tour-public-link-admin-only**: Firestore rules for public tour links (TOURS_10X.md S6, ADR 0003): the record that makes a tour public sits under admin_settings/{document=**}, so only admins switch a tour public, whoever authored it. Run via `pnpm run test:rules`.

## `tests/rules/userStorageFiles.test.ts`

- **user-storage-uploads-caps**: Storage rules for per-user teacher files under users/{uid}/...: a district-staff owner uploads within a per-folder size and type cap, never from an anonymous, studentRole or student Google account (162fP); deletes stay open to the owner. Requires the Firestore and Storage emulators. Invoke via: pnpm run test:rules

## `tests/rules/videoActivityResponseProtection.test.ts`

- **video-activity-affected-keys**: Minimal-surface variant of the smuggle: no whitelisted field is touched at all, only the injected one. Under the old `changedKeys()` posture this also slipped through (changedKeys is empty, hasOnly([...]) trivially true). Under `affectedKeys()` the rule sees the added key and rejects.
- **video-response-affected-keys**: THE BYPASS this test pins: under `changedKeys().hasOnly([...])` the smuggled `pwned` field — which does not exist on the prior document — is not part of `changedKeys()`, so the whitelist check passes trivially. The fix is to switch to `affectedKeys()`, which DOES include added keys. We attach a legitimate `answers` append alongside the smuggle so the rest of the student branch's invariants (append-only, attempt cap, completedAt transition, etc.) all pass — proving the whitelist itself is what must reject the write.
- **video-activity-affected-keys**: Firestore security-rules regression for the Video Activity response update rule (firestore.rules ~line 2415, student branch). The student-branch whitelist on `request.resource.data.diff(resource.data).XXX().hasOnly([...])` must use `.affectedKeys()` rather than `.changedKeys()`. Why this matters — the CEL distinction: - `changedKeys()` returns the set of keys that exist in BOTH the old and new maps with DIFFERENT values. New keys added by the write are NOT included. - `affectedKeys()` returns the union of added, removed, and changed keys — i.e. every key the write touched. Consequence with `changedKeys().hasOnly([whitelist])`: a write that adds a brand-new arbitrary field (one that did not exist on the previous document) leaves `changedKeys()` empty, so `hasOnly(...)` trivially passes — bypassing the whitelist entirely. The `score == resource.data.score` immutability check sitting above the whitelist blocks score smuggling specifically, but any unrelated new field (e.g. injected metadata, future protection field added to the doc, etc.) gets through. This test pins the affectedKeys posture so a future edit cannot regress the rule back to changedKeys. Requires a running Firestore emulator. Invoke via: pnpm run test:rules

## `tests/rules/viewAs.test.ts`

- **storage-rules-read-cap**: The view_as read, the wall and the post check would be three reads, so View as never posts media on another teacher's wall.
- **storage-rules-read-cap**: These rules already read two Firestore docs, so the session read would be a third: View as never writes there.
- **view-as-guard-order**: The view-as guard sits ahead of the admin lookup, so admin powers never write.

## `tests/rules/webTours.test.ts`

- **storage-rules-emulator-limits**: The emulator cannot resolve storage's firestore.exists() admin lookup, so admin allows are pinned by source.
- **storage-rules-emulator-limits**: The emulator cannot resolve storage's firestore.get() member lookup either, so the staff allow is pinned by source.
- **storage-rules-emulator-limits**: The emulator cannot resolve storage's firestore.exists(), so the author test is pinned by source.
