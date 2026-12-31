# Decisions recorded in the functions-src code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 834 entries.

## `functions/src/activityWallArchive.test.ts`

- **activity-wall-verified-email**: SECURITY: `resolveDrivePermission` trusts its `teacherEmail` argument's domain for a "domain" share, so the default deps' `getUserEmail` must never hand it an unverified, self-reported address (email/password sign-in lets a caller set that to anything) — that could open this teacher's own students' submissions to an unrelated real Workspace domain the caller doesn't belong to.

## `functions/src/activityWallArchive.ts`

- **activity-wall-delete-race**: A submission deleted mid-archive must not be recreated by the merge.
- **activity-wall-orphan-drive-copy**: An unrecorded copy could never be resumed, so remove it rather than orphan it.
- **activity-wall-attempts**: A teacher who never connected Drive must not exhaust the attempts.
- **activity-wall-drive-token-uid**: `session.teacherUid` is client-writable; the sessionId prefix is what `firestore.rules` actually pins to the owner, so that is the only uid a Drive token is ever minted for.
- **activity-wall-drive-streaming**: Streams a temp file into Drive so a 200 MB video never lands in the heap.
- **activity-wall-claim-race**: Check-and-set in one transaction: a concurrent trigger, sweep or legacy callable for the same submission must not reach Drive at all.
- **activity-wall-attempts**: `needs-consent` is the teacher's to fix, so it must not burn an attempt.
- **activity-wall-drive-permission**: A missing `driveVisibility` on a legacy session doc means domain-restricted. A domain-restricted share on a public webmail domain gets no Drive permission at all and settles at 'private' instead of leaking the file to every Gmail/Outlook/etc. account holder. `teacherEmail` must already be verified — every caller passes null for an unverified self-reported one.
- **activity-wall-webmail-domains**: Consumer webmail domains a "domain-restricted" share must never trust: `driveVisibility: 'domain'` on one of these is effectively public, since the domain isn't the school's and anyone with a Google account is on it.
- **activity-wall-drive-url**: Rendering URL per the brief; never the `lh3.googleusercontent.com` form.
- **activity-wall-extension**: Replaces an extension that does not match the validated MIME, so the name cannot pose as another type.
- **activity-wall-drive-names**: Drive names must not carry path separators or leading dots; folder names keep their UTF-16 cap so existing folders still match.
- **activity-wall-media-archive**: Server-driven Activity Wall media archive: Firebase Storage is a transit buffer, the teacher's Google Drive is the durable home. Firestore triggers (and the hourly sweep) run this with no teacher present, minting the access token from the stored refresh token like `quizMediaArchive.ts` does.

## `functions/src/adminActiveStudents.ts`

- **admin-roster-owners-verified**: Keeps only (class, teacher) pairs ClassLink confirms; an owner it can't check is dropped.

## `functions/src/adminAnalyticsCompute.ts`

- **analytics-client-writable-email**: Labels come from the org roster or Auth, never the client-writable users/{uid}.email.
- **ai-usage-per-feature-docs**: Feature IDs that have dedicated per-feature ai_usage counters written by specific Cloud Functions. Each entry corresponds to a `specificFeatureId` that a function actually writes to ai_usage as `{uid}_{featureId}_{date}`. SYNC REQUIREMENT: this list must contain EXACTLY the set of feature IDs that production Cloud Functions write as per-feature ai_usage docs. Adding a genType mapping (specificFeatureId) in aiGeneration.ts or a new per-feature counter in any other function REQUIRES a matching entry here. Removing a function that wrote per-feature docs REQUIRES removing the entry here. DO NOT add entries for functions that skip the per-feature counter (e.g. admin-only functions that bypass usage counting entirely). A phantom entry causes any matching doc to be excluded from totalAiCalls and silently classified into a bucket that will never have real data in production. Current writers (by function → featureId): generateWithAI (aiGeneration.ts): mini-app→mini-app-ai, poll→smart-poll, quiz→quiz, ocr→ocr, ocr+drawing→drawing-ai, ocr+webcam→webcam-ai, blooms-ai→blooms-ai, flashcards→flashcards-ai, video-activity-recommend→video-activity-ai, dashboard-layout→dashboard-layout, instructional-routine→instructional-routine generateVideoActivity (aiGeneration.ts): video-activity-ai generateGuidedLearning, draftGuidedLearningStepTextV1 (aiGeneration.ts): guided-learning-ai transcribeVideoWithGemini (aiGeneration.ts): video-activity-audio-transcription paper handwriting worker (paperHandwritingQuota.ts): paper-handwritten-responses, in pages requestPlcMeetingNotesV1 (plcMeetingNotes.ts): plc-meeting-ai-notes plcGoalCoachV1 (plcGoalCoach.ts): plc-goal-coach writeWebTourTextV1 (webTourWriting.ts): web-tour-writing generateHelpDetailsV1 (helpCenterDetails.ts): help-center-ai importConvertV1 (importConversion.ts): universal-import translateQuizV1 / translateResponseV1 (quizTranslation.ts): translation (count + backCount) extractQuizFromDocumentV1: quiz-document-ai-reader; extractStimulusReadAloudTextV1 counts as ocr Kept for existing docs only: embed-mini-app (Embed's retired generator), video-activity-recommend (now counted as video-activity-ai), widget-builder and widget-explainer (the Widget Builder was removed). tests/components/admin/Analytics/AiFeatureLabels.test.ts reads this list and fails unless components/admin/Analytics/aiFeatureLabels.ts labels every id.
- **analytics-auth-lookup-failure**: Build uid → member lookup so downstream dashboard/AI filters can scope to org members without being gated on a successful `auth().getUsers()` round-trip. An auth lookup failure must not silently drop a real member's dashboards or AI usage from the totals.
- **analytics-foreign-domain-leak**: An unlinked member doc only resolves by email on a domain verified for this org alone, so a planted foreign address reports nothing.

## `functions/src/adminAnalyticsEndpoint.test.ts`

- **admin-email-verified-claim**: SECURITY: an email/password Firebase Auth account can self-report ANY email at sign-up — `verifyIdToken` proves the token itself is genuine, but the embedded `email` claim is only proven to belong to the caller once `email_verified` is true. Authorizing off the bare claim lets an attacker impersonate a real admin's address without ever owning that inbox. Same rail as migratePlcs.ts / organizationUserActivity.ts / isAdmin().

## `functions/src/adminAnalyticsEndpoint.ts`

- **analytics-admin-authz**: 2. Verify caller is authorized for the requested org. Two paths: - Super admin: a `/admins/{email}` doc whose mirrored `roleId` (if any) is super_admin/domain_admin. May view any org. `/admins/{email}` also mirrors building_admin (org-scoped only — see `isSuperAdminRoleId`), so bare doc existence is NOT enough. - Org admin: has a member doc at `/organizations/{orgId}/members/{email}` whose `roleId` is in the admin-tier set. Mirrors the role gating in `assertCallerIsOrgAdmin` (organizationInvites.ts) but also admits building_admin, since reading analytics is a lesser privilege than inviting members.
- **admin-verified-email**: Unverified claims can't prove ownership of the caller's address (email/password sign-in allows a self-reported one) — same rail as organizationUserActivity.ts / isAdmin().

## `functions/src/adminAnalyticsSnapshot.ts`

- **analytics-snapshot-throw**: An empty `targetOrgs` is an anomaly, not a success — the `organizations` collection was unexpectedly empty. Log at warn-level so a Cloud Logging alert on "fleet went to zero" can catch a wiped collection or a misconfigured query. We don't throw here because the alert is the actionable signal; throwing would also fail-pin Scheduler on the (extremely rare) legitimate empty-tenant case.
- **analytics-sequential-compute**: Sequential, not parallel: each org's compute streams two unbounded collections. Running them concurrently would multiply peak memory by the org count and risk OOM on the 4 GiB instance.

## `functions/src/aiCallerGate.ts`

- **ai-caller-gate**: Teacher-only gate for callables that spend on AI, OCR or speech: staff or admin, never anonymous, student or unverified.

## `functions/src/aiGeneration.ts`

- **guided-learning-ai-gate**: Multi-image guided-learning generator (rebuilt in #1368 from the original single-image function into a 10-image / 20 MB authoring tool). Admins are uncapped; everyone else needs `global_permissions/guided-learning-ai` saved above admin level (a missing doc keeps it admin-only) and is charged against its daily limit.
- **ai-caller-outside-transaction**: W7: classify external (no-org) vs org caller BEFORE the transaction (collectionGroup read must not run inside it). Fail-safe toward org.
- **video-transcription-youtube-tos**: Admin-only fallback: uses Gemini multimodal to transcribe a video that has no captions, then generates timestamped quiz questions. Gated behind global_permissions/video-activity-audio-transcription. Separate daily usage counter to control costs independently. NOTE: Audio/video extraction from YouTube may be subject to YouTube Terms of Service. This feature is disabled by default and must be explicitly enabled by an administrator who accepts the associated risk.
- **ai-generation-matching-pipe-encoding**: Quiz: post-validate and trim per-type quotas. Without this, Gemini can return a shape that doesn't match the per-type field rules documented in types.ts (e.g., a "Matching" question with the wrong pipe encoding) and the editor would silently render garbage.
- **ai-caller-outside-transaction**: W7: classify the caller as external (no org) for the daily-cap branch. Resolved BEFORE the transaction (collectionGroup read must not be inside it) and only for non-admins (admins are exempt, so the lookup is wasted for them). Cached per-domain; fail-safe toward "org" — see helper docs.
- **ai-caller-outside-transaction**: W7: classify before the transaction (collectionGroup reads can't run inside it).
- **ai-admin-verified-email**: Caller admin status, gated on email_verified so a self-reported email can't reach the admin-bypass lookup.
- **ai-admin-cache-lag**: Memoized admin lookup. The `admins/{email}` doc rarely changes during a single warm-instance lifetime, so caching for 5 minutes saves one Firestore read per warm `generateWithAI` call. Key is the lowercased email (matches the production read). Trade-offs: TTL bounds both admin demotion lag (cached `true` survives a demotion for up to 5 min — they keep elevated quota briefly) and promotion lag (cached `false` survives a promotion for up to 5 min — they see old limits briefly). Both are acceptable. No try/catch here on purpose. A Firestore failure must throw up to the caller — caching a wrong answer would either grant non-admins admin quotas (false positive) or strip admins of their quotas (false negative), both worse than a temporary 5xx that the client retries.
- **ai-external-classification**: Unverified email can't be trusted to prove org membership — treat as external.
- **ai-external-classification**: No usable token/email → cannot prove "external"; treat as org.
- **ai-caller-outside-transaction**: Classifies a caller as EXTERNAL (no org) or INTERNAL (org) from their VERIFIED token, for the purpose of picking the overall daily AI cap. Run this OUTSIDE any Firestore transaction — `resolveOrgIdForToken` issues a collectionGroup read that must not be entangled with a transaction's read/write set (and must not re-run on transaction retries). EMAIL MUST BE VERIFIED before its domain is trusted: this project's Auth also accepts email/password sign-in, so an unverified self-reported `email`/`hd` claim could otherwise be forged to a real org's domain for the higher cap — same gate `studentLoginV1` already enforces before its own domain lookup. FAIL-SAFE TOWARD THE ORG PATH — WITH ONE EXCEPTION: a missing email/domain or a lookup error still fails toward the normal (org) limit (no adversarial signal there), but an unverified email fails the other way, toward `true` (external), since that's exactly the claim an attacker controls. Admins never reach this — the admin-exempt branch at each call site short- circuits before any limit is computed, exactly as before.
- **external-ai-cap**: --- External (no-org / free-tier) daily AI cap ----------------------------- W7: external availability rollout. Callers whose VERIFIED email domain does not resolve to any organization (e.g. personal gmail.com accounts using the public/free tier) get a separate, LOWER daily cap than org/internal users. Org/internal users continue to read `config.dailyLimit ?? DEFAULT_DAILY_LIMIT` exactly as before — see `isExternalCaller` + `pickOverallLimit`.
- **ai-generation-transactions**: Module-scope read caches for `generateWithAI`. Cloud Functions 2nd-gen reuses warm instances, so caching across invocations within a warm instance materially cuts Firestore reads for high-traffic AI features (audit doc, item #3 — was 4–6 reads per call, now 2 transactional reads on warm hits). 5-minute TTL keeps admin demotions and model-config overrides propagating within an acceptable window. NOT cached: `ai_usage/*` counter reads and the in-transaction `global_permissions/*` reads. Those gate rate-limit enforcement and must be transactional to prevent races.

## `functions/src/aiIntegrations.ts`

- **ai-integrations-fallback**: Never switched to Gemini on their own: no fallback, and no tier model unless the AI tab picks one. Mirrored in config/aiIntegrations.ts.

## `functions/src/aiModelConfig.ts`

- **ai-model-fallback**: Reads `global_permissions/gemini-functions.config`; tier defaults stay Gemini so the fallback always exists.
- **gen2-project-id**: GCLOUD_PROJECT/GOOGLE_CLOUD_PROJECT aren't guaranteed on gen2 (Cloud Run); FIREBASE_CONFIG.projectId is, so it's a fallback, not a replacement.

## `functions/src/aiQuotaExternalLimit.test.ts`

- **ai-external-classification**: Regression: an UNVERIFIED email claiming a real org's domain must not be trusted for org classification. Firebase Auth's public Identity Toolkit `accounts:signUp` endpoint lets anyone self-register any email address with `email_verified: false` — without this gate, that fabricated claim would resolve to the org and grant the higher INTERNAL daily AI cap, defeating the whole point of the lower external/free-tier cap.
- **ai-external-classification**: An org user must NEVER be throttled to the external cap on a transient lookup failure — fail safe toward the org path.

## `functions/src/authz.ts`

- **admin-superadmin-role**: Site-wide check for an existing /admins doc: a mirror stamped with another org falls back to the operator-org member doc, and a deactivated operator-org member never passes.
- **admin-superadmin-role**: A role mirrored from any org but the operator's is scoped to that org, never site-wide.
- **admin-superadmin-role**: `/admins/{email}` also mirrors building_admin (org-scoped) — bare doc existence isn't proof of super-admin; a missing roleId means a legacy pre-sync doc.

## `functions/src/axiosErrorScrub.ts`

- **axios-error-leak**: Drops the request config (auth headers, params, body) and raw request from an AxiosError so a rethrown error cannot leak them.

## `functions/src/buildingIds.ts`

- **building-alias-mirror**: Mirrors `BUILDING_ID_ALIASES` in `config/buildings.ts`; functions cannot import it.

## `functions/src/checkQuizGameAnswer.ts`

- **quiz-game-no-repeat**: D23 never serves a question twice in a row; a retried call gets its first result back.

## `functions/src/claimPaperResponse.ts`

- **paper-let-in-pass**: A "Let in now" pass is keyed by uid and would also keep the old device past the period gate.
- **paper-pin-probing**: Counted as a miss below, so retired PINs can't be probed for free.

## `functions/src/classlinkClassMembers.ts`

- **classlink-concurrent-writes**: Stamps `seenIds` as members of the teacher's class, field by field so concurrent writers never drop an entry.

## `functions/src/classlinkCredentials.ts`

- **classlink-credentials**: computeStudentUid refuses a ':' in the district id, so such an org can't have its own keys.
- **classlink-credentials**: The only secret name an org's config may use, so one district can't name another's.
- **classlink-credentials**: ClassLink's OneRoster hosts; a config can't point the signed requests anywhere else.
- **classlink-credentials**: Why an org's ClassLink could not be used; never falls back to another district's keys.
- **classlink-server-only-doc**: Server-only doc (no client rule matches it): `organizations/{orgId}/classlink_integration/config`.

## `functions/src/classlinkRoster.test.ts`

- **classlink-student-roster-privacy**: A student's own Google session shares the staff domain; their record must never list classmates.

## `functions/src/classlinkRosterReconcile.test.ts`

- **classlink-empty-payload-breaker**: An empty class is far likelier to be a OneRoster hiccup than a real section with nobody in it, and acting on it would empty the roster.
- **classlink-pin-reuse**: A leaver's printed PIN card must not start pointing at the new kid.
- **classlink-unlinked-students**: Aides and hand-added kids are not SIS-governed; a sync has no standing to judge them and must leave them exactly where they are.
- **classlink-sourcedid-rename**: A re-link adds nobody and removes nobody, but it stamps the stable sourcedId that lets the NEXT sync survive an upstream rename. Callers gate their write on `changed`, so this must report it.
- **classlink-reconcile-matching**: Two incoming students sharing a name must not both consume the same local row — the second is a genuinely different kid and has to be appended.

## `functions/src/classlinkRosterReconcile.ts`

- **classlink-empty-payload-breaker**: An empty class is far more likely to be a OneRoster hiccup than a real section with no students, and acting on it would delete every SIS student.
- **classlink-pin-history**: The old PIN stays on file so past responses still show this student's name.
- **classlink-pins**: Assign PINs to students that lack one, skipping `reserved`: random 6-digit PINs for ClassLink-linked students (they sign in with them), sequential otherwise. A linked student's short PIN (the old 01, 02, … defaults) is replaced too, and moves to `formerPins`, which is never handed out again. Mirrors `utils/rosterPins.ts` with one addition: the caller passes the PINs of students being removed in the SAME run, so a departure and an arrival on the same night never hand the leaver's printed PIN to the newcomer.
- **classlink-mass-removal**: Refuse to remove more than this share of a roster's SIS-linked students in one run. A ClassLink outage that returns a short or empty class must not be able to empty a teacher's roster overnight.
- **classlink-reconcile-changed**: Whether `students` differs from `existing` at all. Callers must gate their write on this, not on added/removed: a re-link or an email backfill mutates the roster without adding or removing anyone, and dropping it would throw away the stable sourcedId that makes the NEXT sync survive a rename.
- **classlink-reconcile-removal**: Server-side ClassLink roster reconcile — the engine behind the nightly sync. Deliberately diverges from the client's `components/classes/ mergeClassLinkStudents.ts`, which is additive-only ("never removes"). A teacher clicking Sync is present to notice a departure; an unattended nightly job is the only thing that will ever catch one, so this also REMOVES students whose `classLinkSourcedId` upstream no longer returns. The two copies are intentionally not in lockstep — see the divergence note on `reconcileClassLinkStudents`. Mirrored rather than imported: the functions package has its own tsconfig with no path back to the repo root (same constraint documented in `studentIdentity.ts`).

## `functions/src/classlinkRosterSync.test.ts`

- **classlink-roster-no-pii**: The Firestore roster doc is contractually free of student PII — names live only in Drive. A change summary is exactly the kind of addition that would leak them back in.

## `functions/src/classlinkRosterSync.ts`

- **classlink-pin-retirement**: All linked students (not just enrolled); an empty (owner unconfirmed) or capped list never prunes a retired PIN.
- **classlink-drive-version-order**: Version BEFORE content, never in parallel. A teacher saving between the two must make the pre-write check fail: reading the version second would record their new version against our stale content, and the check would then wave the overwrite through.
- **classlink-partial-pages**: Still full pages at the cap: we cannot prove we saw the whole class, so report it incomplete rather than removing against a partial list.
- **oneroster-pagination-end**: A short page is the end of the list — the only positive proof we have that nothing was withheld.
- **oneroster-signed-params**: OneRoster signs the query string, so the same params must go to both the signature and the request.
- **classlink-owner-verdict**: Only a missing owner is a verdict; a transient Auth error must not skip or wipe anything.
- **classlink-pin-index-order**: Sidecar before Drive and the stamp: a removed student keeping their pin_index entry would still pass the PIN→SSO gate, and a failure here must leave the roster changed so the next run retries it.
- **classlink-drive-race**: Drive has no If-Match on a media upload, so re-read the file version immediately before writing. A teacher who saved this roster while we were merging would otherwise be silently overwritten; we yield to them and pick the roster up on the next run.
- **classlink-reconcile-changed**: Gate on `changed`, not on added/removed: a by-name re-link stamps a stable sourcedId that makes the NEXT sync survive a rename, and dropping it would silently defeat that.
- **classlink-credentials**: Never another district's keys, and never a pin_index wipe: touch nothing.
- **classlink-run-cap**: Only rosters ClassLink confirms count toward the per-run cap, so client-seeded docs can't use it up.
- **roster-prune-dangling-ids**: Swap in the reconciled students and drop group memberships and standing overrides pointing at students who are gone. Mirrors `pruneRosterFileContent` in `hooks/useRosters.ts`, whose own comment names a ClassLink re-sync as the case it exists for — dangling ids silently shrink select-all targeting.
- **classlink-partial-pages**: `complete: false` means the upstream list may be truncated. Because this job REMOVES students absent from the response, a partial page must never be reconciled — it would read as a mass departure of real students.

## `functions/src/classlinkShared.ts`

- **classlink-pin-length**: Shorter PINs (the old sequential 01, 02, … defaults) are guessable without a miss, so they never bridge.
- **response-key-encoding-lockstep**: Mirror of `encodeResponseKeySegment` in `useQuizSession.ts`. Duplicated server-side rather than imported because the functions package has its own tsconfig + emit and the client hook lives outside it. The client + server encoders MUST stay in lockstep — a divergence would produce mismatched `indexKey`s and silently break the PIN→SSO lookup.
- **classlink-email-filter-injection**: Rejects emails that would break (or be injected into) an unquoted OneRoster `filter=email='...'` string. Real Google-verified school emails never contain `'` or `\`, so callers short-circuit to the standard "not in roster" path rather than disclosing the guard's existence. Shared by `getClassLinkRosterV1` (classlinkRoster.ts) and the student identity callables (studentIdentity.ts) — kept here, the ClassLink single-source module, so the two never drift.
- **student-pseudonym-contract**: Stable per-student pseudonym, hex HMAC-SHA256. THE pseudonym contract — see the module header. `sourceOrgId` is the district whose ClassLink returned the sourcedId; Orono's input stays `sid:{sourcedId}`.
- **functions-types-duplication**: OneRoster class shape (subset). Mirrors the canonical `ClassLinkClass` in the repo-root `types.ts` (which adds an optional `subject?`). Kept as a functions-local single source rather than imported from root: pulling the root `.ts` into the `functions/` compilation makes `tsc` emit a stray root `types.js`, which would shadow `types.ts` under Vite's `.js`-before-`.ts` resolution. If a field is added to the root type and functions needs it, mirror it here.
- **classlink-student-uid-contract**: classlinkShared — single source of truth for the ClassLink / OneRoster + CORS primitives that `index.ts` and `classroomAddonAuth.ts` both depend on. These were previously copy-pasted into each file with "keep in sync" / "MUST match index.ts" comments. The riskiest of them is `computeStudentUid`: it is the HMAC pseudonym CONTRACT. A Classroom add-on student and that same student's ClassLink SSO login must mint the IDENTICAL Firebase uid, or the monitor's name resolution and grade passback silently target the wrong (or no) student — with NO compile error to catch the drift. Centralizing the formula here makes that contract un-driftable. No Firebase Admin app is initialized in this module (only `index.ts` calls `admin.initializeApp()`); `resolveOrgIdForDomain` receives the Firestore handle from its caller so this stays a pure, import-anywhere helper module.

## `functions/src/classroomAddonAuth.test.ts`

- **final-grade-maxpoints**: The FINAL push REQUIRES a valid maxPoints (it writes an irreversible grade), unlike the draft batch where it's an optional cap — so the final tests use a variant that includes it.
- **classlink-section-mapping-guess**: Two ClassLink sections, one Google course → no non-arbitrary mapping. Guessing [0] could block the other section's students at the class gate, so the link stays unlinked (nameless path) until per-section mapping.
- **classroom-student-token-classlinkid**: Student tokens carry a `classroom:<courseId>` pseudo-class; only the real ClassLink sourcedId should be written as classlinkClassId.
- **grade-passback-failure-classes**: Malformed entries are real FAILURES (retryable / a client bug), not the benign "not opened yet" skip bucket.
- **grade-passback-failure-classes**: The batch does NOT throw; the failure is captured per-entry. An upstream PATCH error is a real FAILURE (retryable), NOT a benign "not opened" skip.
- **classroom-courses-list-endpoint**: Uses the courses.list endpoint (covered by courses.readonly), NOT the teachers.get endpoint (which 403s on our scope set).
- **classroom-teacher-verification-endpoint**: The teacher-verification seam — the trust anchor for linkClassroomCourse + assignToClassroomV1. Those tests stub it, so these pin the REAL call it makes. It must NOT use courses.teachers.get (/teachers/me needs a rosters/profile scope our tokens lack → 403); it enumerates `courses.list?teacherId=me` (covered by classroom.courses.readonly) and checks membership.
- **student-pseudonym-contract**: uid MUST equal HMAC("sid:<sourcedId>") so it matches ClassLink SSO and the teacher monitor (getPseudonymsForAssignmentV1) resolves the real name.

## `functions/src/classroomAddonAuth.ts`

- **classroom-opaque-errors**: SECURITY GATE: the caller must be the teacher who linked this course. Same opaque error for "no link" and "wrong caller" (never reveal linkage).
- **classroom-grade-clamp**: Unlike the DRAFT push (where maxPoints is an optional sanity cap), the FINAL path writes an irreversible gradebook value, so a valid scale is REQUIRED — we never want an un-clamped assignedGrade. Reject rather than default to no ceiling.
- **classroom-push-skip-accounting**: A "skip" is the BENIGN case: the student never opened the attachment, so there's no Classroom submission to grade against. Everything else that isn't `ok` (an upstream PATCH error, a lookup error, a malformed entry) is a real FAILURE the teacher should retry — never fold those into the "not opened yet" count, which would report a failed push as a success.
- **classroom-security-gate-direct-patch**: The caller-supplied `accessToken` is the linking teacher's own fresh `classroom.addons.teacher` token (minted by their monitor's GIS popup). The security gate above already proved the caller IS that teacher, so we PATCH with it directly — no stored/offline credential is involved.
- **classroom-grade-push-auth**: SECURITY GATE: the caller must be the teacher who linked this course. Read the course link and require an exact uid match. A missing link OR a mismatch (incl. unauthenticated) → permission-denied, BEFORE any token mint or PATCH.
- **classroom-grade-key-verification**: Resolve a student's grade-sync entry from the persisted keys for ONE attachment. Queries `classroom_grade_links/{pseudonymUid}/submissions` by `attachmentId` (the key persisted during the student handshake), then verifies courseId/itemId on the matched doc so a stale key from a different course/item can never be used. Returns null when the student never opened the attachment (→ skip, don't fail). PII-free: only opaque ids are read.
- **grade-sync-key-legacy**: Resolved grade-sync key fields: the add-on submission id (DRAFT path) + the student's opaque Google user id (FINAL path resolves the courseWork submission by it). Either field may be null on an older key written before it existed.
- **classroom-token-draft-grade**: Fresh `classroom.addons.teacher` access token minted by the teacher's monitor at push time. Used directly for the DRAFT-grade PATCH.
- **classroom-opaque-404**: Opaque on purpose: don't reveal whether the course exists to someone who doesn't teach it.
- **classroom-fail-closed**: TRUST ANCHOR: prove the caller teaches this Google course via verifyTeacherOfCourse (courses.list?teacherId=me; mirrors linkClassroomCourse). Fail CLOSED on any UNVERIFIABLE outcome (network/timeout/401/403/5xx) — never unlink on a token we couldn't get a definitive answer for.
- **classroom-identity-source**: Identity comes from the authenticated caller, never the client payload.
- **callable-public-invoker**: Same public-IAM rationale as linkClassroomCourse: the Firebase Auth check runs in the callable framework, not at IAM; auth is still enforced below.
- **classroom-link-writes**: Admin SDK write — bypasses the now read-only client rules. createdAt is set only on first create; merge:true preserves it (and any other fields) on a same-teacher re-link (e.g. the owner correcting the rosterId).
- **classroom-course-link-no-hijack**: A co-teacher may also genuinely teach this course, but silently re-pointing an existing link would re-route the original teacher's students. Preserve the no-hijack invariant — the EXPLICIT correction path for a stale/wrong link is `unlinkClassroomCourse`.
- **classroom-course-link-race**: TOCTOU FIX: run the no-hijack check + write inside a single transaction. The old read-then-write was not atomic, so two co-teachers clicking "Link" on the SAME never-linked course within the same window could BOTH pass the "exists?" check and write (last-writer-wins). It was benign (both racers still cleared teacher-verification above, so a non-teaching squatter could never win — it only decided which authorized co-teacher owned the link), but the transaction makes it deterministic: the read locks the doc, so the first writer commits the create and the second's read now sees it and is either merged (same teacher) or rejected with `already-exists` (a different teacher). Teacher verification stays OUTSIDE the transaction — it's a network call, and the transaction body may be retried on contention.
- **classroom-opaque-404**: 404 → the caller is DEFINITIVELY not a teacher of this course. Opaque on purpose: don't reveal whether the course exists to someone who doesn't teach it.
- **classroom-fail-closed**: TRUST ANCHOR: prove the caller teaches this Google course via verifyTeacherOfCourse (courses.list?teacherId=me). Fail CLOSED on any UNVERIFIABLE outcome (network/timeout/401/403/5xx) — never link on a token we couldn't get a definitive answer for.
- **classroom-identity-source**: teacherUid comes from the authenticated caller, never the client payload.
- **callable-public-invoker**: Public IAM invoker like the other add-on callables: the Firebase Auth check happens IN the callable framework (the ID token is in the request), not at the IAM layer, so the endpoint must be reachable. Auth is still enforced below — an unauthenticated caller is rejected before any work.
- **classroom-course-link-trust**: linkClassroomCourse — server-gated creator of `classroom_course_links/{courseId}`, called from the SpartBoard dashboard's "Link to Google Classroom" flow (NOT inside a Classroom iframe, so there's no getAddOnContext launch to lean on — the trust anchor is a server-side Classroom course-list check instead). WHY THIS EXISTS: the link doc maps a Google courseId → a ClassLink section, and `classroomAddonLoginV1` mints every student's class-gate `classIds` from whatever class this doc names. Firestore rules can only check `teacherUid == auth.uid`; they CANNOT verify the caller actually teaches the Google course. So a client `create` let any authed user squat ANY courseId (first-write-wins → mis-route a victim course's students AND lock the real teacher out, since `update` requires the existing teacherUid). The rules now block client writes; this CF is the only writer. TRUST ANCHOR: a server-side `verifyTeacherOfCourse` check — it enumerates `courses.list?teacherId=me` (covered by `classroom.courses.readonly`) and looks for the exact courseId, rather than `courses.teachers.get`/`teachers/me` (which 403s on the scopes these tokens carry — see that seam's note). A forged/borrowed courseId simply isn't in the caller's list → denied; the check is state-agnostic (ACTIVE/ARCHIVED/PROVISIONED). Any UNVERIFIABLE outcome (401/403/5xx/network) → fail closed (never link). `teacherUid` is taken from `request.auth.uid` (never the client). An existing link owned by a DIFFERENT teacher is never overwritten (`already-exists`), preserving the no-hijack invariant.
- **classroom-course-link-no-hijack**: Fill the roster link only when missing — never clobber a class the teacher set in the Sidebar (which could re-route the name bridge).
- **classroom-co-teacher-link-gate**: A co-teacher already owns the link → leave it untouched; grade push stays gated to the original linker.
- **classroom-course-link-no-hijack**: Ensure the course→teacher link so the existing grade-push CF (gated on classroom_course_links/{courseId}.teacherUid === caller) authorizes this teacher, AND capture the ClassLink class (Item D) so names resolve + a future reverse lookup can auto-target the course. Only the add-on path needs it (the link/redirect model has no embedded grade passback). A link owned by a DIFFERENT teacher is never re-pointed (preserves the no-hijack invariant from linkClassroomCourse), and an EXISTING `classlinkClassId` is never overwritten (a Sidebar-established roster link wins — we only fill the gap when it's missing) so assign can't silently re-route a course.
- **classroom-partner-first-token**: PARTNER-FIRST: no addOnToken — SpartBoard's project created the parent courseWork, so the creating projects match and Google requires none.
- **classroom-redirect-fallback**: Ineligible teacher → the redirect model: carry the plain launch link as a Material (no add-on, no embedded grade passback).
- **classroom-capability-optimistic**: Eligibility for partner-first add-on attachments. Only a DEFINITIVE `allowed: false` routes to the ineligible (Link-Material) path; an unknown result is treated optimistically (with the attachment-failure net below).
- **classroom-fail-closed**: GATE 2 — the caller teaches the Google course. Fail CLOSED on any UNVERIFIABLE outcome (network/timeout/401/403/5xx); never create on a token we couldn't get a definitive teacher answer for.
- **classroom-assign-ownership**: GATE 1 — the caller owns the SpartBoard session being assigned. Closes the hole where a teacher could wire their Google course to another teacher's quiz/VA session.
- **classroom-identity-source**: The session-ownership gate keys off the authenticated caller, never the client payload.
- **classroom-due-date-permission**: assignToClassroomV1 — the TEACHER-INITIATED ("partner-first") assign flow, called from the SpartBoard dashboard (NOT inside a Classroom iframe). Inverts the student-initiated add-on: instead of attaching to a courseWork the teacher built in Classroom's composer, SpartBoard CREATES the courseWork itself, then attaches its own add-on to it. Why this unlocks the due date: Google restricts `courses.courseWork.patch` (and create-time due dates) to the project that CREATED the courseWork. In the student-initiated flow the teacher's composer owns it → PERMISSION_DENIED (see createClassroomAttachment's due-date comment). Here SpartBoard owns it, so it sets `dueDate`/`dueTime` at create time. Two integrity gates, both fail-closed: 1. The caller owns the SpartBoard session being assigned (`{quiz|video_activity}_sessions/{sessionId}.teacherUid === auth.uid`). 2. The caller teaches the Google course (`verifyTeacherOfCourse`, same trust anchor as linkClassroomCourse). Eligibility: `checkUserCapability(CREATE_ADD_ON_ATTACHMENT)`. allowed===false → the documented ineligible path (a plain Link-Material redirect, no embedded grade passback). allowed null/unknown → treated as eligible (Orono optimism) with an attachment-failure → Link-Material safety net. Grade passback then works UNCHANGED: the add-on attachment carries `maxPoints` + `studentWorkReviewUri`, so pushClassroomGradesForAssignment PATCHes its studentSubmissions exactly as it does for a student-initiated attachment. This CF ensures `classroom_course_links/{courseId}.teacherUid` so that push is authorized for the assigning teacher. SECURITY NOTE: requesting the `classroom.coursework.students` scope this flow relies on must be DECLARED on the Workspace Marketplace listing first — an undeclared restricted scope reproduces the org-wide "Account Restricted" sign-in outage. The dashboard entry point is gated behind CLASSROOM_ASSIGN_ENABLED (currently ON, admin-only via CLASSROOM_ASSIGN_ADMIN_ONLY) — the scope is declared on the listing; flipping the flag OFF is the one-line rollback.
- **classroom-due-date-permission**: The due date is intentionally NOT synced here. An add-on cannot set the parent assignment's due date — Google restricts courses.courseWork.patch to the developer project that CREATED the coursework, and add-on attachments live under coursework the teacher created in Classroom's own composer (→ PERMISSION_DENIED). The teacher sets the due date once, in that composer (the screen this add-on iframe is embedded in).
- **classroom-student-work-review-uri**: Make the attachment grade-sync capable. `maxPoints` is invalid without `studentWorkReviewUri`, so they're added together. The review URI is the TEACHER grading route (same as teacherViewUri) — NOT the student view: Classroom opens studentWorkReviewUri when a teacher clicks an individual student's submitted work, so it must land on the grader, not the student runner (which would see a teacher launch, mint no student token, and loop back to the sign-in screen). Only courseWork supports graded student work. BOTH the quiz AND video-activity courseWork runners are grade-sync capable: Classroom grade push is wired for each (the teacher monitor for each runner drives pushClassroomGradesForAssignment), so each gradeable slot is actually filled.
- **classroom-student-role-minting**: Only a TEACHER launch may create an attachment. Never infer role from a query param; a student who reaches this route gets no attachment.
- **classroom-runner-uri-validation**: The view URIs are built from this origin, so it must be one of ours — never relay an arbitrary client-supplied origin into a stored URI.
- **classroom-runner-uri-validation**: Runner discriminator: absent → 'quiz' (back-compat). Any value other than the two known runners is rejected rather than silently treated as quiz.
- **classroom-runner-uri-validation**: createClassroomAttachment — teacher-discovery spike. Called from the Attachment Setup (discovery) iframe with the teacher's OAuth access token. Confirms via `getAddOnContext` that the launch is a TEACHER, then creates an add-on attachment whose student/teacher view URIs point back at SpartBoard. View URIs are derived from a SERVER-validated origin, never trusted blindly from the client (mirrors the ALLOWED_ORIGINS gate).
- **classroom-write-failure-marker**: BY-DESIGN LIMITATION (best-effort persistence): this write is the ONLY record linking the student's pseudonym to their Classroom submissionId. We swallow the error so a transient Firestore hiccup at login never blocks the student from taking the quiz. The downstream cost is silent and deferred: with no key persisted, a later teacher grade push has nothing to resolve and reports this student as 'no matching submission' (see resolveGradeSyncEntry / pushClassroomGradesForAssignment). The student is NOT graded until they relaunch the attachment (which retries this write) and the teacher re-pushes. The tagged marker below lets ops alert on the write-failure RATE — a spike means many students will fail to grade-sync until they relaunch, even though logins look healthy.
- **classroom-pii-gate**: Opaque Google account id (sub) — resolves the parent courseWork submission for the final-grade push. Not a name/email (PII gate).
- **classroom-login-nonblocking**: 3b. Persist the PII-free grade-sync key so a later completion can push a grade back to Classroom WITHOUT a teacher present. Keyed by the student PSEUDONYM (the HMAC uid that also keys the quiz response doc), one sub-doc per Classroom submission. Fields are all opaque Classroom/Firebase/Google IDS — NO name or email is ever written here (the PII gate). Best-effort: a write failure must not block the student from taking the quiz. `googleUserId` (the verified Google account `sub`, an opaque numeric id — never a name/email) is captured so the FINAL-grade push can resolve this student's PARENT courseWork `studentSubmissions` id via `userId=<googleUserId>` (the add-on `submissionId` is the add-on submission, which only drives the DRAFT pointsEarned path). The teacher who owns the partner-first courseWork lists by this id, then patches assignedGrade + returns — the documented way to land a final gradebook grade, with no extra student-side scope.
- **classroom-uid-namespace**: Fallback: deterministic Google-sub pseudonym, namespaced `classroom-sub:` so it can never collide with a ClassLink sourcedId-derived uid. BY-DESIGN LIMITATION (identity continuity): the student's uid is derived from whichever identity wins above — their OneRoster `sourcedId` when the bridge matches, else their Google `sub`. The Google `sub` is stable for the life of the account, but the bridge MATCH keys on the VERIFIED email. If a student's ClassLink/Google email changes (rename, marriage, re-enrollment) AFTER they completed a quiz, a later launch can resolve to a DIFFERENT `sourcedId` (or fall through to the sub path), minting a new uid. Because the quiz response doc is keyed by that uid, prior responses are orphaned under the old uid — they are not lost, but the new session won't see them and the monitor shows the student twice. This is rare and accepted: the alternative (persisting an email→uid map) would put PII at rest, violating the PII gate. Maintainers chasing a "duplicate student / missing prior attempt" report after a roster email change should look here first.
- **classroom-login-nonblocking**: A bridge failure must NEVER block the student from taking the quiz — fall back to the nameless pseudonym path.
- **classroom-login-nonblocking**: Carry BOTH the ClassLink sourcedId (so the monitor name pipeline and any regular-SSO roster-mate resolve against the same class) AND the courseId-scoped id. The class-gate (firestore.rules) authorizes a response when the session's classIds and the token's classIds overlap; keeping `classroom:<courseId>` on every Classroom token guarantees that overlap for ANY Classroom-verified course member — even one the assignment targeted only by courseId (e.g. it was attached before the course was linked) — honoring the "a bridge failure must NEVER block the student" invariant below.
- **classroom-offline-creds-owner**: The teacher who linked this course owns the OFFLINE Google creds the grade-passback push uses. Captured here (PII-free — it's a Firebase uid) so it can be persisted alongside the grade-sync key.
- **classroom-grade-link-pii**: Transient display name for the results watermark. Roster-resolved name (ClassLink givenName/familyName) is preferred; the Google userinfo name is the fallback. Returned to the student's OWN client only — never persisted (the claims + grade-sync key stay nameless, preserving the PII gate).
- **classlink-identity-bridge**: 3. ClassLink identity bridge (best-effort). If this Google course is linked to a ClassLink class, resolve the student's OneRoster sourcedId by their VERIFIED email and mint the SAME uid as their ClassLink SSO login (HMAC("sid:"+sourcedId)) + the real ClassLink classId — so the existing getPseudonymsForAssignmentV1 monitor resolves their real name (still PII-free: email is used transiently, only the pseudonym persists). If anything is missing/unmatched, fall back to a Google-sub pseudonym scoped to the Google courseId — works, but nameless.
- **classroom-email-trust**: 2. Resolve org from the VERIFIED Google identity (read transiently from userinfo — never persisted; PII gate). Never trust a client-supplied email for the org gate.
- **classroom-student-role-minting**: Mint a studentRole token ONLY for a student launch. Never infer role from a query param; a teacher who opens the student route gets no token.
- **classroom-return-nonfatal**: RETURN a courseWork submission so the assigned grade is released to the student (`studentSubmissions:return`). Best-effort: Classroom only allows a return once the work is TURNED_IN, which an add-on assignment may never be — so the caller treats a failure here as non-fatal (the assignedGrade set above already lands the gradebook value; the return just surfaces it to the student). Requires `classroom.coursework.students`.
- **classroom-grade-submission-id**: Resolve a student's PARENT courseWork `studentSubmissions` id from their opaque Google `userId` (the `sub` persisted at handshake). Used ONLY by the FINAL-grade push: the add-on `submissionId` drives the DRAFT pointsEarned path, but `courses.courseWork.studentSubmissions.patch`/`.return` need the courseWork submission id — a different resource the docs don't guarantee equals the add-on id. The partner-first teacher OWNS this courseWork, so `studentSubmissions.list?userId=<id>` (covered by `classroom.coursework.students`) returns exactly their submission. Also returns `state` so the caller can decide whether `.return` (which requires TURNED_IN) is worth attempting. Returns `submissionId: null` when the student has no submission yet (→ skip).
- **classroom-draft-grade-only**: PATCH the DRAFT grade on an add-on student submission. This sets `pointsEarned` on the add-on submission only (a DRAFT grade in Classroom) — it does NOT publish to the gradebook, which is the safe, non-destructive behavior: the teacher still reviews/returns. `updateMask=pointsEarned` scopes the PATCH to that single field.
- **classroom-capability-optimistic**: Eligibility probe for the partner-first add-on flow: `GET /v1/userProfiles/me:checkUserCapability?capability=…&previewVersion=…`. Returns `allowed: true|false` when Classroom gives a DEFINITIVE answer, or `allowed: null` (with `ok: false`) for any non-2xx / network / preview-off outcome — the caller treats null OPTIMISTICALLY (every current Orono GC teacher already holds the add-on license) but guards with a fallback.
- **classroom-fail-closed**: 401/403/5xx are UNVERIFIABLE → fail closed (never read as "not a teacher"). A 403 here would mean the courses.readonly scope itself is missing/ungranted.
- **classroom-teacher-verification-endpoint**: Verify the access token's owner TEACHES a specific Google Classroom course. IMPORTANT — this does NOT use `courses.teachers.get` (`GET .../teachers/me`): that method requires a roster/profile scope (`classroom.rosters[.readonly]` / `classroom.profile.*`) which NONE of our tokens carry (they hold `classroom.courses.readonly` + the add-on/coursework scopes), so it returns **403 ACCESS_TOKEN_SCOPE_INSUFFICIENT for every caller** — the root cause of the "Could not verify that you teach this course (status 403)" failures in both linkClassroomCourse and assignToClassroomV1. Instead we enumerate the caller's TAUGHT courses via `courses.list?teacherId=me` — which IS covered by `classroom.courses.readonly` (the exact call the dashboard course picker uses) — and check whether `courseId` is among them. `teacherId=me` is teacher-specific, so a student can't pass this gate (preserving the no-squatting invariant the link CF relies on). State-agnostic via repeated `courseStates` (ACTIVE/ARCHIVED/PROVISIONED). Return contract (callers map it to fail-closed semantics): - course found in the teacher's list → { ok: true, status: 200, isTeacher: true } - list fully enumerated, not found → { ok: true, status: 200, isTeacher: false } - any non-2xx (401/403/5xx) / network / timeout → { ok: false, status, isTeacher: false } (UNVERIFIABLE → fail closed) Seam so tests can stub it without a live Classroom call.
- **classroom-addon-iframe-params**: Iframe-dependent query params: `addOnToken` is present ONLY in the discovery / link-upgrade iframes; `attachmentId` is REQUIRED for every other iframe (student view, teacher view, student-work review). Sending neither yields a 400 "Attachment ID must be specified." Pass whichever the caller has.
- **classroom-addon-rest-path**: REST path segment is `addOnContext` — the method is named getAddOnContext but the `get` is the HTTP verb, not part of the path. A literal `/getAddOnContext` returns a generic HTML 404 from Google's front end.
- **classroom-runner-uri-validation**: Build the runner-specific content query shared by BOTH the student and teacher add-on view URIs. Validates the per-kind identifier (VA session id charset / quiz join-code charset) and throws `invalid-argument` on a malformed value — never relays arbitrary client text into a stored URI. Shared by createClassroomAttachment (student-initiated) and assignToClassroomV1 (teacher-initiated) so both flows mint IDENTICAL launch URIs — any drift would silently break student launch.
- **classroom-due-date-shape**: Convert a SpartBoard `dueAt` (epoch ms) to Classroom `dueDate` + `dueTime`. Classroom stores `dueDate`/`dueTime` as UTC and renders them in the viewer's local timezone, so a LOCAL-datetime epoch round-trips when we emit its UTC components verbatim. `dueHasTime` says which shape `dueAtMs` is — it CANNOT be inferred from the value, because a real evening pick collides with a legacy date-only value (7pm CDT / 6pm CST both land on exactly UTC midnight): - `dueHasTime` true: the teacher chose a time (date+time picker → a local datetime epoch) → emit the epoch's actual UTC hours/minutes, which render back as that local time in Classroom. - `dueHasTime` false/absent: a date-only value (legacy/other create paths, stored as UTC midnight) → emit the UTC calendar date at end-of-day 23:59, so it renders as that day's end (not the prior evening) for US-Central. Returns null for an absent/invalid due.
- **classroom-due-date-permission**: Body for `courses.courseWork.create` — the PARENT assignment SpartBoard owns in the partner-first flow. Because SpartBoard's project creates this courseWork, it (and only it) may set/patch the due date — the exact permission the student-initiated add-on lacks (see the createClassroomAttachment due-date comment).
- **classroom-grade-sync-fields**: `EmbedUri` view-URI objects + title, per addOnAttachments.create. Grade-sync fields (`studentWorkReviewUri` + `maxPoints`) are added together: Classroom rejects `maxPoints` on an attachment that has no `studentWorkReviewUri`. Both are optional so a non-graded attachment (e.g. a material item that doesn't support student work) omits them entirely.
- **classroom-course-link-identity**: Input to `unlinkClassroomCourse` (the correction path for a wrong/stale course→roster mapping). `accessToken` is the teacher's own `classroom.courses.readonly` token — the SAME token that listed their courses — used here to RE-VERIFY teaching authority server-side before any delete. As with `linkClassroomCourse`, the caller's identity is taken from `request.auth.uid`, never the client payload.
- **classroom-course-link-identity**: Input to `linkClassroomCourse` (the SpartBoard dashboard "Link to Google Classroom" flow). `accessToken` is the teacher's own `classroom.courses.readonly` token — the SAME token that listed their courses client-side — used here to RE-VERIFY teaching authority server-side. `teacherUid` is intentionally absent: it's taken from `request.auth.uid`, not the client, so a caller can never claim to be a different teacher.
- **classroom-grade-sync-capable**: Optional grade-passback point value for the courseWork attachment. When >0 the attachment is created grade-sync capable (studentWorkReviewUri + maxPoints); the DRAFT grade later populates via pushClassroomGrade.
- **classroom-grade-link-pii**: Full display name (present when the `userinfo.profile` scope is granted — the student view requests it). Used ONLY as a transient watermark label, returned to the student's own client; never persisted (PII gate).
- **classroom-grade-link-pii**: Grade-passback key store. Keyed by the student PSEUDONYM (HMAC uid), one sub-doc per Classroom submission: `classroom_grade_links/{pseudonymUid}/submissions/{submissionId}` Fields: { courseId, itemId, attachmentId, submissionId, googleUserId, teacherUid, updatedAt } — all opaque Classroom/Firebase/Google ids, NEVER a name or email (PII gate). Written transiently during the student handshake; read by pushClassroomGradesForAssignment to resolve the add-on submissionId (draft path) and by pushClassroomFinalGradesForAssignment to resolve the student's `googleUserId` → parent courseWork submission (final path).

## `functions/src/createTeammatePaperBatch.test.ts`

- **teammate-paper-rollback**: The join has landed by the time the version refinement runs, so undoing the copy there would strand the target in the participants map with no quiz.

## `functions/src/createTeammatePaperBatch.ts`

- **delegated-print-withdraw**: A batch with no quiz on it cannot be checked for scans, so it is never deleted from here — the owner still can, from their own library.
- **teammate-paper-withdraw**: The owner deletes their own batches through their own library; a helper may only take back the stack they printed, and only before it is scanned (D22).
- **teammate-paper-first-write**: First write of the call. Creating their copy and joining the sync group is the most intrusive thing this feature does (D9), so it happens only once there is a stack to bind to it.
- **delegated-print-roster-source**: Selections are re-derived against their real rosters — the caller's ids are a filter, never a source of students (D16).
- **delegated-print-rollback**: Nothing below this point writes until the whole run is known to be printable: a rejected print must never leave a quiz — or a sync-group membership — behind in someone else's account (§9). No copy and no Drive: reserve the id here and let their own client build the copy on next sign-in (D20), rather than making the print wait on their account being reachable — they open SpartBoard to scan the stack anyway.
- **teammate-paper-rollback**: The copy is already valid and joined by this point, so a failure to refine the version only leaves it stale — which the next pull corrects. Undoing the doc here would strand them in the participants map instead.
- **delegated-print-join-order**: Written inside the claim: this linkage is what a concurrent run collides on, so it cannot be deferred until after the join.
- **delegated-print-dedup**: Create the target's copy and join it to the PLC group (D9, D10). The most intrusive step in the feature: it writes a file into a colleague's Drive and joins them to a sync group while they are out. The copy is claimed in a transaction whose query IS the dedup key — two teammates printing for the same absent colleague at once cannot both add a copy to their library. The loser trashes its own Drive file and prints against the winner's copy, so `quizId` is returned rather than assumed.
- **delegated-print-pii**: Rebuilt field by field so `pin` and `email` cannot ride along (D5).
- **delegated-print-labels**: Printed on every sheet so a stack cannot be handed to the wrong class (D17).
- **delegated-print-authz**: createTeammatePaperBatchV1 / withdrawTeammatePaperBatchV1 — the write half of delegated printing (docs/plans/shipped/PLC_DELEGATED_PAPER_PRINTING.md §5.2, §5.3). Both run as admin AFTER `authorizeDelegatedPrint` proves the caller may act, so `users/{uid}/paper_batches` stays owner-only in `firestore.rules`. The caller sends selections, never a seat map: the batch is re-derived here from the target's own rosters (D16), so a peer cannot hand-craft seats that point at arbitrary students. Student names reach the printed sheet; `pin` and `email` never leave this file (D5).

## `functions/src/deleteQuizMediaForOrgAdmin.ts`

- **org-media-verified-email**: Unverified claims can't prove ownership of the caller's address (email/password sign-in allows a self-reported one) — same rail as isAdmin() / assertOrgMediaAdmin's own admin-doc lookup, resolveOrgForUser.ts.
- **org-media-deletable**: A crop this response cannot prove is its own is left, so the item must not read as deleted.
- **org-media-cross-org**: Cross-org guard: an admin of org A must never reach org B's sessions.
- **org-media-delete-claim**: Phase one of the delete: claims one artifact as `'deleting'` inside the same transaction that reads it, so an archive still in flight cannot hand back a `driveFileId` this call never saw. `deletedAt`/`deletedBy` are the audit record and are stamped once, never overwritten by a later retry.
- **org-media-admin-gate**: Fails closed. A true site-wide super/domain admin (`/admins/{email}` whose mirrored `roleId`, if any, is super_admin/domain_admin — see `isSuperAdminRoleId`) passes; otherwise the caller's own member doc for the TARGET org must carry an admin role. `/admins/{email}` also mirrors building_admin (org-scoped only), which MEDIA_ADMIN_ROLE_IDS deliberately excludes, so bare doc existence must never bypass the org-scoped gate. The client-asserted role is never read.
- **org-media-retention-filter**: An unstamped row (0) is never excluded by a lower bound it cannot satisfy; a records officer asking for "everything before X" must still see it.
- **org-media-deletable**: Folds a take's files into one row; deleted files never make the take deletable.
- **org-media-forged-rows**: An unproven row's Drive copy was archived while the scan still named it (re-imported since); a forged row never got one.
- **org-media-unreadable-scan**: Pages whose scan record could not be read; never listed or deleted until it can be.
- **org-media-safe-keys**: Student-written: an id Firestore rejects as a map key must never reach an artifactArchive write.
- **org-media-drive-access**: Org-admin review-and-delete console for student media (Brief 4.1). COPPA's school-consent pathway requires the district to be able to review and delete student media. RR-03 put the durable copy in the _individual teacher's_ Drive, which no org admin has standing over, so both callables here run Admin-SDK-only and reach Drive through the teacher's own stored, AES-encrypted refresh token (`refreshGoogleAccessTokenForUid`) — exactly the mechanism `archiveQuizMediaArtifact` already uses. No client ever sees a bearer token. `listQuizMediaForOrgAdmin` serves the listing rather than letting the client query `quiz_sessions` across teachers: quiz responses carry no `orgId`, and serving through the Admin SDK avoids both a `firestore.rules` widening and a denormalized index collection. `deleteQuizMediaForOrgAdmin` deletes a _set_: every take of one question for one student, Drive file plus any surviving Storage transit object. A whiteboard take's audio, picture and drawing log are listed as one take and always deleted together; a file that fails leaves the take retryable. It never touches `answers[]`/`artifacts[]` — the student's answer record is a separate FERPA fact from the media COPPA's delete standard reaches. A dead teacher token is surfaced honestly as `'delete-failed'`, never a false success. This console is compliance tooling, so it is deliberately NOT gated on the `quiz-media-response` feature flag: it must clean up media recorded before the feature was ever turned off.

## `functions/src/detachPlcSyncLinkage.test.ts`

- **plc-group-doc-retention**: The group doc is updated (participants emptied) but NOT deleted — re-share must still resolve the doc rather than 404. Reaping is the nightly gcPlcOrphans job's responsibility.

## `functions/src/detachPlcSyncLinkage.ts`

- **plc-sync-detach-membership-race**: Read membership + header inside the transaction so a member who is removed from `memberUids` mid-flow can't keep mutating the group's participants map (the membership read is a contention point that forces a retry on concurrent change).

## `functions/src/devDriveWriteGuard.ts`

- **dev-drive-guard-auth-error**: An expired token fails the write itself too, and the caller's refresh-on-401 needs to see it.
- **dev-drive-write-guard**: Sheets, Docs and Slides create files outside the dev folder, so dev marks them. Only dev writes this, and dev can't write prod files.
- **dev-drive-write-guard**: The root Drive folder the app files into; dev keeps its own so it never touches prod files.
- **dev-drive-write-guard**: Dev only: functions may write only Drive files under the dev folder or made by this instance, never a prod file. Mirrors utils/devDriveWriteGuard.ts.

## `functions/src/devGradebookDemo.ts`

- **dev-only-guard**: Never in prod: every write below lands in whatever project runs this.
- **dev-gradebook-idempotency**: Adds one item to the manifest as soon as it exists, so a run that fails later never makes it twice.

## `functions/src/devSyncExport.ts`

- **dev-sync-verified-email**: The prod uid of a Google-signed-in account, or null; never trusts the user-writable users/{uid}.email field.
- **dev-sync-dropped-fields**: Fields that never leave prod even inside an exported config doc (student emails).

## `functions/src/devSyncFromProd.ts`

- **dev-sync-read-order**: Read everything from prod first so a failed read never leaves dev config half-pruned.
- **dev-classlink-enforce**: Dev ClassLink never counts a list, so enforce would refuse every dev class.
- **dev-sync-sketches-overwrite**: Playground Sketches (UI_PLAYGROUND.md D8): prod copies overwrite dev ones by id; dev-only drafts stay. The picture lives in prod Storage, so the dev copy drops it until the Playground renders a new one.
- **dev-sync-members-prune**: Never removed from dev even when prod lacks them, so a dev-only admin can't be locked out.
- **dev-sync-members-prune**: Organization subcollections mirrored whole; `members` copies admins only and never prunes.
- **dev-sync-student-data**: Shared admin config mirrored whole (top-level docs only, so student-writable subcollections like announcements/*/pollVotes never come over).
- **dev-sync-read-order**: Read everything from prod first so a failed read never leaves a dev collection emptied.
- **dev-sync-dropped-fields**: Fields that never leave prod: inline roster names, and links to shares, linked collections and synced groups that exist only on prod.

## `functions/src/districtClassId.ts`

- **district-class-ids**: LMS ids already carry their source and are globally unique; never qualify them.

## `functions/src/districtPackages.ts`

- **district-package-default**: An id missing from the tables is treated as Full, so a new key never opens to a smaller package.

## `functions/src/districtScope.ts`

- **district-lookup-failure**: An unreadable org doc falls back to the smallest package, never to unrestricted, and isn't cached so the next call retries.
- **district-lookup-failure**: A transient lookup error never blocks a caller (Orono members on outside addresses go through this lookup).
- **district-caller-identity**: An email the token doesn't vouch for, with no server-set district, never gets past the smallest package.
- **district-lookup-failure**: A failed lookup isn't cached; non-strict callers stay ungated so an Auth hiccup never blocks Orono.
- **district-caller-identity**: Who a call is for; `orgId` is the signed-in token's own claim, never client data.

## `functions/src/districtSettings.ts`

- **district-settings-lock**: Safeguards and the district's own admin tools, which a district can never switch off.
- **district-settings-lock**: The flag that opens the district page; it can never turn itself off.

## `functions/src/districtStaff.ts`

- **district-email-domain**: Staff and student checks that never trust the email domain: Orono students and staff share @orono.k12.mn.us.

## `functions/src/driveUpload.ts`

- **drive-folder-race**: Another instance may have raced this create; everyone adopts the oldest. The loser is never deleted, since a racer may already have filed into it.

## `functions/src/embedProxy.ts`

- **embed-fail-closed**: Fail closed: a HEAD the site refused tells us nothing, so never report it as verified.
- **embed-proxy-ssrf-redirects**: SSRF guard: the blocklist check above only validates the initial URL. Without this, axios would follow up to 5 redirects by default, so a public host could 302 to a private/internal IP (e.g. the GCP metadata endpoint at 169.254.169.254) and bypass the check entirely — the same vulnerability that was already fixed in fetchExternalProxy.
- **embed-proxy-ssrf-ipv6**: Any IPv6 address starting with :: — loopback (::1), unspecified (::), IPv4-mapped (::ffff:127.0.0.1) and IPv4-compatible (::127.0.0.1). Globally routable IPv6 is allocated from 2000::/3, so every ::-prefixed address is reserved, local, or private and must be blocked.
- **embed-proxy-ssrf-redirects**: SSRF guard: the allowlist check above only validates the initial URL. Axios follows up to 5 redirects by default, so an allowlisted host could 302 to an arbitrary off-allowlist host and we'd happily proxy the response. Disabling redirects forces 3xx to surface as a request error and keeps the allowlist load-bearing.
- **embed-proxy-response-cap**: 1 MB cap on upstream responses. Audit item #6 — without this a misbehaving upstream could buffer an arbitrary-sized body into the 128MiB function instance and OOM us. We pass both maxContentLength and maxBodyLength so the limit is enforced regardless of whether upstream advertises Content-Length or streams chunked.

## `functions/src/endHeldRuns.ts`

- **held-runs-field-paths**: Field paths by segment, so a uid with a dot or reserved character can't throw or hit another field.

## `functions/src/expireActivityWallShares.test.ts`

- **activity-wall-publicly-shared**: Re-share scenario: one expired link + one permanent link still active for the SAME session — publiclyShared must stay true.
- **activity-wall-share-expiry**: Unit tests for the `expireActivityWallShares` nightly-style sweep. Regression coverage for the bug: `ActivityWallShareModal` flips `publiclyShared: true` onto `activity_wall_sessions/{sessionId}` when a gallery link is created, but nothing ever flipped it back to `false` when the corresponding `shared_activity_walls` share expired or was revoked. Since firestore.rules gates the `submissions` subcollection read (and the Storage photo read) on that flag alone — not on the share doc's `revoked`/`expiresAt` — a caller who already knows `sessionId` could keep reading every submission/photo forever after the teacher's link "expired". Two layers, mirroring `gcPlcOrphans.test.ts`: 1. PURE DECISION HELPER — `isLapsedShare`. 2. SWEEP — `runExpireActivityWallShares` against a stub Firestore that emulates the Admin SDK surface used (where/limit/get, doc().update()).

## `functions/src/expireActivityWallShares.ts`

- **activity-wall-expire-transaction**: Re-reads shares and session in one transaction so a share created mid-sweep keeps the wall open.

## `functions/src/expireSubShares.test.ts`

- **expire-sub-shares-cascade**: Bundled content and answer keys are read-gated by the parent's expiresAt, so a parent deleted without them leaves docs nothing will ever reap.

## `functions/src/expireSubShares.ts`

- **sweep-failure-alerting**: Both sweeps have already completed (allSettled above guarantees neither aborted the other), so re-throwing here is safe and surfaces a persistent failure as a failed invocation — an error metric that can drive a Cloud Monitoring alert — instead of a silent success that lets expired shares accumulate until someone notices the logs.
- **firestore-subcollection-reap**: Collection parents carry boards/, content/ and keys/ sub-collections; reap them after the parent delete succeeds, since subcollections aren't cascaded.
- **sub-shares-purge-safety**: Never delete a share while its grants stand unless they are saved first. Past the 7-day grace window the fileId and permissionId pairs (and a Collection's names file id) move to an admin-only `sub_share_cleanups/{collection}-{shareId}` record, the host is emailed once, and only then is the share deleted (Paul, 2026-12-22). Each run, after both share sweeps, retries up to 500 records as the host, least recently tried first, and deletes each one once its revoke succeeds, skipping any permission a live share of the same host still uses. The host email goes out only after the share delete succeeds, and a share with no usable grant or names file gets no record and no email. The record holds no student data.
- **sub-share-cleanups-host-path**: Rules keep the records admin-only, so a host whose Drive token lives only in the browser reaches their own records through `subShareCleanupsV1` (`functions/src/subShareCleanups.ts`): `list` returns only records whose `hostUid` is the caller, with just the grants and names file id, and `clear` deletes one of the caller's own records after `hooks/useReconcileExpiredSubShares.ts` revoked it with the browser token. So that teachers without records never pay for the call, the reconciler calls it only when the host's `users/{uid}/userProfile/profile` has `subShareCleanupsPending: true`. The server sets that field (by `update`, never creating a profile) when it writes a record, sets it again on every retry that keeps one, and deletes it when the host's last record is cleared or `list` finds none. The profile is owner-writable, so the field is a hint, not a gate: a host who clears it only loses their own fast path until the next hourly retry sets it again, and one who sets it gets an empty list that clears it.
- **sub-share-cleanups-daily-log**: `logStuckSubShareCleanups` logs, once a day, the count of cleanup records, the oldest `movedAt`, and one line each for the oldest 50 with collection, share id, host uid and age in days, then how many more were not listed, so an admin finds stuck ones by searching Cloud Logging for `[logStuckSubShareCleanups]`. It never reads the grants or names file id.
- **sub-share-composite-index**: Equality on intendedMode + range on expiresAt — requires a composite index on (intendedMode ASC, expiresAt ASC); declared in firestore.indexes.json for both collections.
- **sub-shares-purge-safety**: A transient token error or a spent Drive budget keeps the share. A failed cleanup-record write keeps the share too, so grants are never dropped.

## `functions/src/extensionAuth.ts`

- **extension-caller-identity**: The signed-in staff member a token belongs to; its email is Google's, never the extension's.
- **extension-oauth-client-mirror**: Each listing's "Chrome extension" OAuth client (H8). Keep equal to extension/src/listings.ts.

## `functions/src/finalizeExpiredQuizAttempts.ts`

- **hourly-steps-share-the-tick**: Lapsed wall shares, held runs and idle attempts run inside this 5-minute function on one tick an hour instead of in their own hourly functions, which each paid for a cold start. The tick comes from the scheduled time, so a late start neither skips nor repeats it. The schedule is `*/5 * * * *`, not `every 5 minutes`, because the latter starts at an arbitrary minute; half past the hour leaves the rounding room on both sides. Each step has its own catch, and the run fails at the end if any step did.
- **quiz-finalize-student-writable**: Only an attempt the teacher handed back waits: partHeld is student-writable, so it cannot exempt an expired attempt.

## `functions/src/finalizeIdleQuizAttempts.test.ts`

- **quiz-finalize-old-client**: Deploy gate: functions/ ships to the shared production project on every dev-paul push, so a session created by the OLD client (no marker) must be finalized exactly as it was before this feature landed.

## `functions/src/finalizeIdleQuizAttempts.ts`

- **finalize-frozen-held-rows**: A closed or paused period freezes the attempt until the teacher starts it again. A student held at a Stop waits for the next part, possibly for days. None can resume once the run has ended or its close has passed, so they are turned in then.
- **quiz-paused-ordering**: Skip docs whose parent session is paused or recently 'waiting': - paused: teacher intentionally stopped. Force-finalizing now would erase the live attempt with `autoSubmitted: true`. `resumeAssignment` refreshes lastWriteAt on every joined/in-progress response BEFORE flipping status off 'paused', so the cron never sees stale-lastWriteAt + not-paused at the same time for a legitimate resume. - waiting (recent): session created but never started. Joined-state lobby attendees would otherwise be auto- submitted with 0 answers after the idle threshold. - waiting (older than WAITING_ABANDONED_AGE_MS): treated as abandoned and swept normally, so practice/demo sessions can't accumulate as never-finalized lobby ghosts. A parent session present in the map but with `status === undefined` (legacy doc missing the field, or a partially- written doc) is treated as orphan rather than allowed to fall through — falling through would let a malformed parent take the auto-finalize path, which is the least-safe default.
- **finalize-idle-per-doc-tx**: Per-doc transactions instead of a single batch so a student who submits between our query read and the write isn't overwritten — each transaction re-reads the response and re-checks `status` + `lastWriteAt` before promoting drafts. The batch alternative would let one stale doc roll back finalizations for the entire run, OR (without a precondition) silently clobber a fresh submission with `autoSubmitted: true`. Per-doc txs trade some throughput for correctness; at the per-hour cadence and the 400-doc cap, the cost is bounded (~20s on a full sweep).
- **quiz-finalize-no-fallback**: `getAll` issues one network round-trip for N docs. Missing docs come back as `exists === false` snapshots, which we treat as "session gone" — a deleted parent session means orphan responses, which we skip (don't sweep into a missing parent; if the teacher deleted the whole session deliberately, the responses are already inaccessible from the live monitor). Availability fallback: if `getAll` throws (network blip, deadline exceeded), retry once after a short backoff before falling through. If the retry also throws we ABORT the run instead of sweeping every doc as in the original PR — Cloud Scheduler will retry the entire run on the next tick, which is safer than the documented "degrade to pre-PR behavior" path: pre-PR behavior _is_ the data-loss bug this function fixes, so degrading to it on a transient is exactly the regression we want to avoid for paused sessions whose teachers expect to resume next class period. We cache session metadata (status + createdAt) so the per-doc loop can apply the 'waiting' abandoned-age threshold without a second read.
- **quiz-waiting-session-sweep**: Batch-read parent quiz_session docs so we can skip docs whose session isn't currently accepting work. Three skip categories: - 'paused': teacher intentionally stopped (often end-of-day, intending to resume next class period). Without skipping, students get force-finalized with `autoSubmitted: true` 90 min after pause, requiring per-student `unlockStudentAttempt` to recover the live attempt. - 'waiting' (recent): session created but teacher hasn't advanced to Q1 yet (lobby state). Joined students sitting in the lobby shouldn't be auto-submitted with 0 answers just because the teacher got pulled into a meeting before starting. Bounded by WAITING_ABANDONED_AGE_MS — older waiting sessions are treated as abandoned and swept normally. - 'orphan' (parent deleted or malformed): we don't sweep into a missing parent; nothing reads the orphan response in the live monitor anyway. 'active' and 'ended' sessions proceed to the per-doc tx as before. `resumeAssignment` (hooks/useQuizAssignments.ts) batch- refreshes `lastWriteAt` on every joined/in-progress response BEFORE flipping status off 'paused', so the cron never sees stale-lastWriteAt + active at the same time for a legitimate resume. One Firestore read per unique sid, not per response — kept cheap for the public-ed budget. The race-window between this batch read and the per-doc tx below is bounded by the run duration (~20s on a full sweep): a teacher who pauses inside that window may still see some students finalized, but worst case they re- pause next tick and the rest are caught.
- **quiz-finalize-timestamp-type**: lastWriteAt is a server-stamped Firestore Timestamp (see `firestore.rules` for the request.time == lastWriteAt enforcement). The cutoff must be a Timestamp too, otherwise the inequality query against a Timestamp-typed field returns zero rows (Firestore strict type comparison).
- **quiz-finalize-no-fallback**: Single-retry wrapper around `db.getAll`. The original PR landed a "degrade to pre-PR behavior on failure" fallback that, in practice, re-introduced the exact data-loss bug the PR was supposed to fix (sweep paused-session responses and force-finalize their students). A single retry catches transient deadline/network blips; if the retry also throws, we re-throw so Cloud Scheduler retries the entire run on the next tick — strictly safer than degrading.
- **quiz-finalize-pagination**: Paginates the stale-response `collectionGroup('responses')` query up to `MAX_READ_PER_RUN`, `RESPONSE_PAGE_SIZE` docs at a time, via a `startAfter` cursor on `orderBy('lastWriteAt').orderBy(FieldPath.documentId())` (the doc-id tiebreaker keeps pagination correct when multiple responses share an identical `lastWriteAt`). See the module header for why a single un-paginated page silently starved genuinely-idle responses once a skip-only backlog grew past one page.
- **quiz-manual-due-grace**: A Manual due past the same grace; a Scheduled close never counts. With class periods it is marked `dueLocks`. Without them it is marked `manualDue` and needs `closeAt` still equal to `dueAt`; a session without the mark waits for End, since a Scheduled one opened early looks the same. A running let-in pass keeps the attempt waiting.
- **quiz-waiting-session-sweep**: Max age a 'waiting' session is allowed to keep blocking the sweep. 'waiting' sessions normally hold lobby joiners while the teacher advances to Q1; this PR intentionally skips them so a teacher who gets pulled into a meeting before starting doesn't return to find every student auto-submitted. But there is no organic end-state for an abandoned demo/practice session — without this bound the skipped-waiting bucket grows monotonically across a school year. 24h is comfortably past any plausible single-day "started but never advanced" case; older waiting sessions are treated as abandoned and their responses are finalized normally.

## `functions/src/flashcardCheck.ts`

- **flashcard-resubmit-count**: The student resumes the same attempt, so its resubmit must not count twice.
- **flashcard-forced-submit**: A forced submission only stands when the teacher turned on the rule that forces it, for the Check or this student.
- **functions-root-type-mirrors**: Local mirrors of the root types.ts shapes; functions cannot import root code.

## `functions/src/flashcardMatch.ts`

- **functions-root-type-mirrors**: Mirrors utils/flashcardMatch.ts; functions cannot import the root package.

## `functions/src/flashcardRescore.ts`

- **flashcard-rescore-guard**: Guarded on the read, so a reopen or a student's write since then is never overwritten.

## `functions/src/freshservice.ts`

- **freshservice-rate-limit**: A few at a time: quick for a normal site, and never a burst at FreshService's rate limit.

## `functions/src/functionsInit.ts`

- **functions-init-once**: Shared Firebase Admin + global-options bootstrap for the callables that used to live inline in `index.ts` (F12 split). `admin.initializeApp()` MUST run exactly once per process. Every leaf module extracted from the old monolith imports this module, and the guard on `admin.apps.length` makes repeated imports a no-op — matching the pattern the pre-existing Phase-4 modules (`organizationInvites.ts`, etc.) already use. Whichever module is imported first wins; the rest no-op. `setGlobalOptions({ region: 'us-central1' })` is likewise idempotent and is pinned here so every callable inherits the region regardless of which module the deploy entrypoint imports first.

## `functions/src/gcGuidedLearningMedia.ts`

- **gl-media-sweep-legacy**: Files uploaded before GL uploads were marked may be shared with sets that never listed them.
- **gl-media-sweep-old-clients**: Older clients never listed shared files, so an owner with such a set keeps everything.
- **gc-guided-learning-media-reference-check**: gcGuidedLearningMedia — delete Firebase Storage slides that nothing references any more (GUIDED_LEARNING_STUDIO.md P5-3). A file is kept while any personal set lists it in `imagePaths`, any building or Help Center set mentions it, any assignment session or sub-share bundle points at it, or an open tombstone holds it. Duplicates share files on purpose, so this check runs before every delete.

## `functions/src/gcPlcOrphans.test.ts`

- **plc-gc-tombstone-guard**: The load-bearing guard: GC must not eat active content.

## `functions/src/gcPlcOrphans.ts`

- **plc-gc-partial-scan**: Null when the notes scan hit its ceiling, so recordings are never judged against a partial list.
- **plc-gc-tombstone-guard**: A soft-delete tombstone is expired (hard-deletable) when `deletedAt` is set (non-null) AND older than `graceMs` relative to `now`. A null/absent `deletedAt` means the doc is LIVE (or restored) and must never be purged — this is the load-bearing guard that keeps GC from eating active content.

## `functions/src/getMyPreviousAnswers.ts`

- **quiz-verdict-leak**: answerVerdict leaves out choose-all pick marks when the student picked more than the key holds. Choice points could reveal how many options are right, so choices get the mark only.
- **quiz-copy-occupant**: A copy left by an earlier occupant of this key is never the caller's.

## `functions/src/getMyQuizAttempts.ts`

- **quiz-index-row-ids**: Index rows sit at the kind-keyed id (a row not yet migrated keeps the old one); marks keep the old id.
- **quiz-attempts-class-gate**: Class gate (stricter than the rules' list gate: also honors a legacy classId); a PIN token must also match a targeted class.

## `functions/src/getQuizArtifactPlaybackUrl.test.ts`

- **grading-key-contract**: INT-B8: one composite grading key. Drift between this and the client's `gradingKey` (utils/mediaGrading.ts) would grade the addendum under the primary's key and silently overwrite it. `functions/` has no path alias to the client tree, so the contract is pinned as a shared table here and asserted against `gradingKey` in utils/mediaGrading.test.ts.

## `functions/src/getQuizArtifactPlaybackUrl.ts`

- **quiz-artifact-serve-source**: A Drive copy filed from any object but this take's own transit file is never served.
- **results-publish-gate**: The publish gate, re-read every call: a per-student override wins over the class publish. Score on submit shows the score only; recordings wait for a publish.
- **playback-ownership**: A forged `responseKey` dies here: the doc's own `studentUid` is the only ownership fact this callable trusts.
- **playback-take-selection**: The take the grade is about: `gradedTakeIndex` when the teacher pinned one (Brief 3.4), else the highest `takeIndex` — the take scoring reads. Playing a recording the teacher's comments aren't about would be worse than useless. The take is chosen before the part, so every part served comes from one take.
- **grading-key-legacy**: Composite grading key. The unsuffixed key is the primary slot, matching every `QuizResponse.grading` document written before slots existed.
- **quiz-artifact-no-public-drive**: `getQuizArtifactPlaybackUrl` — serves one student their OWN archived audio take back, after their teacher published results (Brief 3.6). The durable copy lives in the assigning teacher's Drive and is never made public (`makeDriveFilePublic` is not called for quiz media), so playback is proxied: this callable mints the teacher's access token server-side via `refreshGoogleAccessTokenForUid` and returns the audio bytes base64-encoded. Neither a Drive URL nor a bearer token ever reaches the client. Four independent gates, all of which must pass: the fail-closed `quiz-media-response` feature record, the session's `mediaResponseEnabled` marker, the teacher's publish state (`scoreVisibility`, re-read on every call so an unpublish revokes playback with no cleanup step), and ownership (`response.studentUid === request.auth.uid`, with a PIN token held to its own session and a student token to the session's classes). Anything unresolvable denies. A whiteboard take (picture, drawing log, or its audio) also needs the fail-closed `quiz-whiteboard-response` record.

## `functions/src/getTeammatePrintContext.test.ts`

- **teammate-print-pii**: Unit tests for the delegated paper-print read path (docs/plans/shipped/PLC_DELEGATED_PAPER_PRINTING.md §5.1). Two things are worth pinning here and nothing else is: the §4 authorization ladder — this is the app's first act-for-another-teacher path, so each of the five checks has to fail on its own — and the D5 PII boundary, because a student's PIN is a join credential and the roster JSON this reads carries it.

## `functions/src/getTeammatePrintContext.ts`

- **print-batch-dedupe**: Batches already printed for this teacher + quiz (D18). A bare equality needs no composite index; `listPaperBatchesForQuiz` sorts the same way. With no copy yet, a deferred run (D20) is only findable by the group it is waiting on — without this a second helper would print a duplicate stack.
- **paper-batch-quiz-id**: The target's own copy of this PLC quiz — the only quiz id a batch may be bound to, because `importPaperResponsesV1` asserts batch.quizId matches THEIR assignment (plan §1.2).
- **teammate-print-pii**: Rebuilt field by field so `pin` and `email` cannot ride along (D5).
- **delegated-print-authz**: The plan's §4 ladder, in order, for every delegated-printing callable. Membership is read server-side; the caller's word is never taken for it.
- **print-record-root-binding**: A record counts only for the root it was written for, so a re-created id can't inherit it.
- **teammate-print-pii**: Name only — never `pin`, never `email` (D5).
- **teammate-print-admin-reads**: getTeammatePrintContextV1 — everything the "print for a teammate" picker needs, read-only (docs/plans/shipped/PLC_DELEGATED_PAPER_PRINTING.md §5.1). Increment 1 of the delegated-printing stack. It answers "what WOULD print for this colleague" and writes nothing, anywhere — the batch-creating half lands separately once this one is proven. Every cross-user read here runs as admin AFTER `authorizeDelegatedPrint` proves the caller may act, the same posture as `importPaperResponses.ts`. No Firestore rule gains a PLC branch into `users/{uid}/**`. PII boundary (D5): student names come out of the target's Drive roster, but `pin` is a join credential and `email` is PII — `toPrintStudent` rebuilds each row from three fields so neither can ride along by accident.

## `functions/src/glBuildingIndex.ts`

- **gl-building-index-order**: Reads the live set inside a transaction, so out-of-order events can't leave a stale entry.

## `functions/src/glMediaReferences.ts`

- **gl-media-revisions**: A restorable Claude revision can name files its item no longer lists.

## `functions/src/glMediaSweep.ts`

- **gl-media-sweep-safety**: An older client's save drops the file list, so that owner's files are never provably unused.
- **gl-media-sweep-safety**: Throws on a failed scan, so a partial reference picture never deletes anything.
- **gl-media-sweep-safety**: Only files a GL upload marked, older than the grace window; unmarked legacy files are never swept.

## `functions/src/glTours.ts`

- **gl-tour-delete-scope**: A deleted set takes its published tour with it, never a web tour that shares the id.
- **gl-tour-firestore-error-codes**: Already published (6) or permanently unpublishable (3, such as over 1 MiB) must not block the marker.
- **gl-tour-publish-race**: create(): never replace a snapshot an admin published meanwhile.
- **tour-snapshot-answers**: A question's answers never reach a tour run, which shows only its text. Must match components/tours/tourSnapshot.ts.

## `functions/src/googleOAuth.ts`

- **google-revoke-best-effort**: Best-effort revoke. Google may have already invalidated the token (`invalid_token` response) — that's fine, deleting the local copy is the load-bearing step. But network failures, 5xx responses, and `invalid_client` (deployment-time misconfiguration) are all worth surfacing in logs so ops can see sustained revoke endpoint regressions.
- **google-token-key-rotation**: Encryption key rotated and we can no longer decrypt — still drop the stored doc so future calls don't keep failing on it.
- **google-view-as-scope**: A View as tab gets the target's token, so it never carries more than drive.file.
- **google-token-key-rotation**: Decryption failed — the most likely cause is rotation of GOOGLE_OAUTH_REFRESH_TOKEN_KEY, which makes every previously-stored ciphertext undecryptable. Drop the stored doc and signal needs-consent so the client routes the user through the auth-code flow instead of looping on a useless popup retry.
- **google-view-as-cleanup**: View as must never change the target's account, so it skips the poison-doc cleanup.
- **google-refresh-token-issuance**: Google only issues a refresh_token on the FIRST consent (or when `prompt=consent` is forced). If we don't get one, leave the existing stored token in place (if any) — this exchange was a re-authorization that doesn't re-issue the refresh leg.
- **google-scope-downgrade**: Reject scope downgrades at the exchange boundary. If the user de-selected a required scope on the consent screen, Google still returns a valid refresh_token — but Drive API calls will fail far downstream with `insufficient_scope` and no obvious cause. Refusing the exchange here gives the client a clean signal to re-prompt with `prompt=consent` and explain what's missing.
- **oauth-decrypt-failure-modes**: CryptoJS's behavior on a truly invalid ciphertext is platform-dependent: - some builds throw "Malformed UTF-8 data" from `.toString(enc.Utf8)` - some return an empty string - some return garbage bytes that happen to decode as valid UTF-8 We need to treat ALL three as a decryption failure so the caller can force re-consent instead of sending nonsense to Google. The control-character guard catches the third (most insidious) case: a real Google refresh token is printable ASCII; any NUL/control byte is a sure sign of a bad decrypt.
- **google-refresh-token-storage**: Brand for ciphertext: structurally a string but never assignable from a raw plaintext string. Construct only via `encryptRefreshToken`, consume only via `decryptRefreshToken`. Prevents a future bug from accidentally writing plaintext into the `encryptedRefreshToken` Firestore field.
- **google-offline-scope**: Scopes the offline Drive integration depends on. If Google returns a grant that omits any of these (user de-selected during consent), the exchange is rejected with `partial-consent` rather than silently persisting a grant that will fail deep in Drive API calls with `insufficient_scope`. Path B (docs/wide-distro-plan.md): the login / code-flow request now asks only for the unrestricted `drive.file` scope, so that is the only scope this offline grant is REQUIRED to carry. `spreadsheets` / `calendar.readonly` are acquired on demand client-side via GIS (`ensureGoogleScope`) and are NOT part of the offline refresh-token grant — so requiring them here would wrongly reject every new offline grant with `partial-consent`.
- **google-refresh-token-storage**: Server-side Google OAuth refresh-token flow. `exchangeGoogleAuthCode` swaps a one-time GIS authorization code for an access_token + long-lived refresh_token. The refresh_token is AES-encrypted with an application-managed secret and stored at `/users/{uid}/private/googleAuth`. Firestore rules deny all client reads/writes on that path — only the Admin SDK from this module touches it. `refreshGoogleAccessToken` exchanges the stored refresh_token for a fresh access_token. Acts as the resilient middle leg in the client's refresh chain: GIS silent first (instant, free), then this callable (survives Google-session expiry), then the Firebase popup (last resort when the refresh_token itself is revoked). `revokeGoogleRefreshToken` drops the stored refresh_token and best-effort tells Google to invalidate it. Idempotent. Security invariants: - The refresh_token plaintext NEVER leaves the server; not even the client sees it after the initial exchange. - `GOOGLE_OAUTH_REFRESH_TOKEN_KEY` (encryption secret) is distinct from `GOOGLE_OAUTH_CLIENT_SECRET`; rotating either is a separate operational concern. - `invalid_grant` from Google (revoked grant) deletes the stored refresh_token and surfaces `needs-consent` to the client rather than looping on a dead token. - The granted `scope` set must include every entry in `REQUIRED_DRIVE_SCOPES`; partial consent is rejected at exchange time to avoid persisting a grant that will later fail deep in Drive API calls with `insufficient_scope`.

## `functions/src/googleTasks.ts`

- **google-tasks-claim-order**: Claim the map doc first so two concurrent fires can't both insert a task.

## `functions/src/gradebookCore.ts`

- **gradebook-awaiting-not-zero**: RR-06 grade state: awaiting-grade is never shown or pushed as 0.

## `functions/src/guidedLearningPublicStep.test.ts`

- **guided-learning-answer-key**: The whole point of the projection: which choice is right stays with the teacher. A choice list still carries the right answer among the others, so the key fields are what must be absent.

## `functions/src/guidedLearningPublicStep.ts`

- **admin-sdk-undefined**: The client assigns every field and leans on `ignoreUndefinedProperties`, which the Admin SDK does not set: here an absent field is omitted instead, or the write throws.
- **gl-public-step-projection**: Everything a student's player renders. What is not named here does not reach a student: the question's own key above all, and with it the teacher's live tour binding and the author's uid.

## `functions/src/guidedLearningRevealKey.ts`

- **gl-reveal-key-access**: Only a response already started at publish; a fresh identity must not get the key.

## `functions/src/htmlEntities.ts`

- **html-entity-single-pass**: Single pass so `&amp;lt;` decodes to `&lt;`, never to `<`.

## `functions/src/importConversionAi.ts`

- **import-text-link-detection**: Ordinary prose: a scheme needs text after its colon (javascript: never passes), a dotted host a real TLD; "Data: facts", Node.js pass.
- **import-prompt-injection-escape**: Page text is untrusted: angle brackets are escaped so it can't close the tag it sits in.

## `functions/src/importInbox.ts`

- **import-staff-gate**: Students share the district domain, so the flag alone can't admit an address.
- **import-block-patterns-server**: D16: refused here too, so an out-of-date extension can't send a blocked page.
- **import-url-fragment**: The fragment never reaches a server; query params stay, since signed picture links need them.

## `functions/src/importPageFetch.ts`

- **import-page-fetch-privacy**: Elements whose contents never reach a page; forms go whole so no field value can leak.

## `functions/src/importPaperResponses.ts`

- **paper-score-maximum**: A score box records `pointsMax` only when the printed row was out of the points the question has now. A sheet printed at another total records none, so nothing scales it from a guess. An old row without `points` counts only for whole totals under 9, because from 9 up different totals print the same bubbles.
- **assignment-pointer-ownership**: Another teacher's or another kind's pointer at this id is never taken over.
- **assignment-pointer-ownership**: Same key-ownership decision as setAssignmentTargetsV1, so a colleague's earlier id is never taken.
- **paper-results-pointers**: Plan Q34: a paper administration is created without `classIds`, so it never reaches a class channel. Once scores are published, give every paper response that resolved to a real pseudonym its own `/student_assignments/{uid}/items/{assignmentId}` pointer, the same doc `setAssignmentTargetsV1` writes, so the result shows in My Assignments.
- **paper-page-write-atomicity**: Same write as the answers, so a page is never recorded on a response that failed to import, and never outlives its scan.
- **paper-attempt-fields**: A replaced device attempt's own state must not follow the answers onto a paper response.
- **paper-scan-count-idempotent**: Recounted rather than incremented, so a rescan or a retried call never double counts.
- **paper-storage-path-trust**: Compared to the path rebuilt from the caller's uid, never parsed from the client's string.
- **paper-storage-path-trust**: Set server-side from the batch map, never from the payload: a custom image box.
- **paper-storage-path-trust**: Payload v2 only; the storage path is re-derived server-side, never trusted.
- **paper-crop-mime**: Mirrors storage.rules for the crop path; older Safari uploads PNG under the same name.
- **paper-import-admin-writes**: importPaperResponsesV1 — writes scanned paper answer sheets as ordinary `quiz_sessions/{id}/responses/*` docs (docs/plans/shipped/QUIZ_PAPER_ANSWER_SHEETS.md §7). The only non-student writer of response docs. The Firestore rules that bind a response to the auth uid that wrote it stay untouched: this runs as admin, after proving the caller owns the batch, the assignment and the session. Identity (Q31/Q32): a seat resolves through the roster's `pin_index` sidecar to the same pseudonym uid SSO login would mint, so those students see the published result in My Assignments. Anyone the index cannot place is keyed `pin-{period}-{pin}`, the anonymous-joiner shape every teacher view already resolves to a name from the Drive roster. No name ever reaches this function. Idempotent per sheet (Q23): the response key is deterministic, so a rescan replaces the earlier import. A response that is NOT from this batch already at that key is a collision (Q25) and is reported, never overwritten, unless the teacher resolved it in review and sent `replaceExisting`. Handwritten answers (docs/plans/shipped/QUIZ_PAPER_HANDWRITTEN_RESPONSES.md D28-D30): each seat merges per answer in its own transaction, and a `layoutVersion: 2` import adds written answers, private subdocs and one transcription job per inked page.

## `functions/src/index.test.ts`

- **functions-barrel-exports**: The barrel is the single source of truth for which Cloud Functions are deployed. Renaming/removing an export silently re-targets or DELETES a live deploy target, so the full set is pinned here. Adding a function means adding its name below (and a re-export line in index.ts). The two `__`-prefixed entries are test-only introspection helpers, not deploy targets — they're still exported from the barrel, so they're included to keep the set exact.
- **ai-model-override-fallback**: No admin has tuned overrides yet — `cfg` is undefined and we fall through to defaults. This is the steady-state for a fresh install and must NOT trigger the fallback UI signal (which is reserved for actual Firestore read failures).
- **ai-model-override-fallback**: Defaults must still be valid (non-empty) model names so generation can proceed — the whole point of the fallback path is to keep AI working during a Firestore brownout.
- **ai-model-override-fallback**: Locks in the silent-failure-hunter contract from PR #1597 review: when the Firestore read for admin model overrides throws (brownout / outage), the function returns hardcoded defaults AND sets `usedFallback: true` so the client can surface a one-time admin notice. Without the flag, regressions in admin-configured AI quality are invisible. Uses an isolated `buildDb` rather than the shared scaffolding so the assertions don't depend on global mock state. Resets the module cache between cases so a successful read from one case doesn't satisfy the throw-path read in the next.
- **beta-email-verified-gate**: ------------------------------------------------------------------------- isVerifiedBetaMember — beta-allowlist membership, same email_verified gate as resolveCallerIsAdmin. SECURITY: without it, a self-reported, unverified email matching a betaUsers entry unlocks a beta-gated Gemini feature without proving inbox ownership. -------------------------------------------------------------------------
- **admin-email-verified-gate**: ------------------------------------------------------------------------- resolveCallerIsAdmin — caller identity verification (generateWithAI) ------------------------------------------------------------------------- SECURITY: an email/password account can self-report ANY email address at sign-up — the ID token still carries that email with `email_verified: false`. getCachedAdminStatus() treats a matching `admins/{email}` doc as an admin bypass (elevated AI usage quota, no rate limits). Trusting `token.email` unverified would let an attacker claim a real admin's address and unlock that bypass without ever proving ownership of the inbox. Same rail as resolveOrgForUser.ts / isAdmin() / migratePlcs.ts.
- **student-uid-hmac-formula**: The studentUid is the same HMAC formula `studentLoginV1` uses for test-bypass tokens (`HMAC(secret, "sid:test:{emailLower}")`). If the formulas drift, name resolution silently breaks — pin them together.
- **teacher-only-endpoint**: Students must never reach the teacher-only endpoint, even if they somehow obtain an email-bearing token. The gate at lines ~3053-3056 throws permission-denied with "Teacher account required.".
- **class-gate-case-folding**: The predicate is `c.sourcedId === classId` with no normalization. 'C-1' and 'c-1' must not match. If this test ever fails, someone introduced case-folding into the gate — re-evaluate whether that's safe before updating the test.
- **classlink-pii-gate**: The PII gate at functions/src/index.ts ~3087-3137 verifies that the calling teacher actually teaches the requested class via (classesResp.data.classes ?? []).some((c) => c.sourcedId === classId) before disclosing student names + pseudonyms. A regression here would leak student PII across teacher boundaries. These tests pin the behaviour of that predicate (strict ===, no normalization, deny on missing/empty teacher records).
- **analytics-scheduler-failure**: Mixed-results path is silent so a single misconfigured org doesn't spam alerts (covered by the test above). But if every active org fails, there's nothing to log-alert on per-org and the scheduler run looks healthy by default — the throw is what tells Cloud Scheduler to mark the run failed so the next-run-failure alarm fires.
- **analytics-scheduler-resilience**: Pin the failure: the first org's member-roster read rejects, while the second org's read succeeds. The scheduler must log the failure, skip writing a snapshot for the failing org, and still complete the recompute for the healthy one. Without this resilience, a single misconfigured org would starve every other tenant of fresh analytics.
- **analytics-tenant-gate**: Tenant isolation: the auth gate must run BEFORE any reads against `organizations/org-b/*`. The post-gate code paths read `collection('organizations/org-b/members')`, `collectionGroup('dashboards')`, etc. None of those should have fired.

## `functions/src/index.ts`

- **plc-index-pii**: ── Slim, PII-free discovery mirror (onWrite of a PLC root keeps /plcIndex/{plcId} in sync) so the org "PLCs in my building" directory never exposes teacher emails/displayNames. Decision 1.1 hardening. ──────────────
- **functions-barrel-deploy-set**: Cloud Functions entrypoint — a THIN BARREL of re-exports (F12). Every Cloud Function lives in its own leaf module; this file only re-exports them so `firebase deploy --only functions` and the test suite see the exact same set of exported identifiers as before the split. Adding a function means adding a leaf module and a re-export line here — NOT editing a 4000-line file. INVARIANT: the set of exported identifiers (and their names) must stay byte-identical, or Firebase would treat renamed/removed exports as deleted deploy targets. A barrel `export { x } from './m'` preserves the deployed function name `x`. `admin.initializeApp()` + `setGlobalOptions()` are NOT called here anymore — each leaf module imports the shared `./functionsInit` side-effect module, which runs them exactly once (guarded on `admin.apps.length`).

## `functions/src/lunchCountSubmit.ts`

- **lunch-count-auth**: District Google accounts that are positively staff: an active non-student org member, a live admin, or a substitute named on a live substitute share. A district address alone is not enough, because students share the domain. Each account may send 20 reports an hour (`lunch_count_sends/{uid}`, Admin SDK only).

## `functions/src/mailRecipients.ts`

- **mail-recipients-source**: Staff addresses for these uids, read from Firebase Auth, never from client-written docs.

## `functions/src/markPlcAssessmentDirty.test.ts`

- **plc-assessment-dirty-race**: A recompute in flight negates the mark; the next change writes a fresh one it can't clear.

## `functions/src/markPlcAssessmentDirty.ts`

- **plc-recompute-failures**: A finished run resets the unfinished-attempt count so old killed runs can't park it early.
- **plc-assessment-dirty-race**: A tag edit adds no results, so it never recreates a deleted assessment.
- **plc-assessment-dirty-race**: Writes a fresh mark unless an unclaimed one is pending, so a recompute in flight cannot clear a newer change.

## `functions/src/memberDeactivationClaim.ts`

- **member-deactivation-claim**: True when the account is revoked in this district, the operator district or the district its orgId claim names; 'clear' never lifts another district's lock.
- **member-deactivation-claim**: 'clear' never lifts an account that is still another revoked member's.
- **member-deactivation-claim**: Another district may only lock or unlock accounts that are its own, never an Orono or third-district account it invited.
- **member-deactivation-verified-email**: A linked account that moved to another live member address is that member now, not this one. Only a verified address counts as a move; anyone can type an unverified one.
- **member-deactivation-claim**: The claim the live doc calls for; a missing doc leaves the claim (null) so a removed member stays locked out.

## `functions/src/mergeQuizAssignments.ts`

- **quiz-merge-lock**: Marked first, so a merge stopped part way never loads this as live again; sweepOrphans finishes it.
- **quiz-merge-triggers**: A turn-in stamp that vouches for itself, so the trigger never re-stamps it with the merge time.
- **quiz-merge-triggers**: Deletes every doc under `ref` (not `ref` itself), so a later set never fires a delete trigger on it.
- **quiz-merge-lock**: Ends with the function's timeout, so a retry after a stopped merge is never refused.

## `functions/src/migratePlcs.test.ts`

- **admin-mirror-authority**: SECURITY: organizationMembersSync mirrors building_admin (not just super_admin/domain_admin) into /admins/{email} too, so bare doc existence does not prove site-wide authority. This global, cross-org migration must stay reserved for a true super/domain admin.
- **migrate-plcs-admin-gate**: --------------------------------------------------------------------------- migratePlcs onCall wrapper — caller identity verification --------------------------------------------------------------------------- SECURITY: an email/password account can self-report ANY email address at sign-up — the ID token still carries that email with `email_verified: false`. Authorizing a privileged action (this one runs arbitrary Firestore writes across every PLC) off `token.email` alone lets an attacker claim a real admin's address and pass the `/admins/{email}` existence check without ever proving ownership of that inbox. Same rail as organizationUserActivity.ts / organizationInvites.ts / isAdmin().

## `functions/src/migratePlcs.ts`

- **email-verified-claim**: Unverified claims can't prove ownership of the caller's address (email/password sign-in allows a self-reported one) — same rail as organizationUserActivity.ts / isAdmin().
- **plc-migration-admin**: A site-wide super/domain admin only — see `isSiteSuperAdmin`. `/admins/{email}` also mirrors building_admins (org-scoped), who must never reach this cross-org, all-of-`/plcs` migration.
- **plc-migration-orgid**: orgId: NEVER overwrite a manually-set value. Only infer when absent/null.

## `functions/src/miniAppGrading.ts`

- **mini-app-submit-check**: Whether the app's code can send results to SpartBoard; leans to yes so a working app is never locked.
- **functions-root-type-mirrors**: Local mirrors of the root types.ts shapes; functions cannot import root code.

## `functions/src/miniAppPublish.ts`

- **mini-app-publish-order**: Hide copies while they are rewritten, so a failed batch never leaves a higher level showing.

## `functions/src/miniAppStudentResults.ts`

- **mini-app-student-copy**: Hide first, so a failure never leaves a copy readable.

## `functions/src/mirrorPlcIndex.test.ts`

- **plc-index-pii**: Explicit: the mirror must never carry email / displayName / members map.

## `functions/src/mirrorPlcIndex.ts`

- **firestore-rule-expression-budget**: Forgery guard (single chokepoint): only carry `orgId` into the discovery mirror if the PLC's LEAD is actually a member of that org. A raw create/update could set `orgId:'other-org'` to inject the PLC into another org's "PLCs in my building" directory (the /plcIndex read is gated on isOrgMember(orgId)). This server-side check denies that regardless of how the root doc's orgId was set. It lives here, not in firestore.rules, because the extra exists() on the PLC update rule blows Firestore's per-evaluation expression budget; /plcIndex has exactly one writer (this function), so this is the right place to enforce it.
- **plc-discovery-org**: The orgId that may appear in the PUBLIC discovery mirror. A PLC is only discoverable by an org's members if its LEAD actually belongs to that org — otherwise a forged `orgId` is dropped to null so the PLC never surfaces in another org's "PLCs in my building" directory. Pure, so the decision is unit-tested directly; the membership lookup happens in the handler.
- **plc-index-pii**: Build the slim, PII-free index mirror from a PLC root doc. Returns null when the root is unusable for discovery (no name). Carries opaque uids + a count (for the directory's "exclude my PLCs" filter and "N members" label) but DELIBERATELY omits emails / displayNames / roles / status — those stay member-gated on the root doc.
- **plc-index-pii**: mirrorPlcIndex — keep a slim, PII-free `/plcIndex/{plcId}` discovery mirror in lockstep with each PLC root doc (`plcs/{plcId}`). Why (code-review hardening of Decision 1.1): the "PLCs in my building" directory lets same-org peers discover PLCs they could join. Backing it by reading the FULL root doc exposed every teacher's email + displayName (the `members` map / `memberEmails`) to all org peers — a PII leak. The fix splits discovery metadata into this slim sibling doc, which carries NO member PII (only PLC name, orgId, buildingId, and OPAQUE memberUids + a count). The root doc's org-peer read branch is removed, so org peers read `/plcIndex` instead of `/plcs`; full member PII stays gated to PLC members. Trigger: onWrite of the root doc → upsert the mirror; on delete (or an unusable root) → remove it. Server-written via the Admin SDK so clients can never forge a discovery entry; the rules pin `/plcIndex` to read-only.

## `functions/src/normalizeModelName.test.ts`

- **gemini-model-allowlist**: Deliberately narrower than "anything below 3.x": docs/AI_MODELS.md names only 1.5/2.0 and the *-preview ids. Widening this is a product decision.
- **gemini-model-name-regex**: The trailing dot in `gemini-1.` is load-bearing: without it a future `gemini-12.x` id would be rejected as if it were Gemini 1.
- **model-name-permissive**: The permissive pattern is deliberate — a new model must not require a functions deploy to become selectable.

## `functions/src/oneRosterPages.ts`

- **oneroster-outage**: A non-JSON body (maintenance page, proxy) is an outage, never an empty roster.

## `functions/src/orgAdmin.ts`

- **member-deactivation-claim**: The tombstone keeps the account's uid so a later address change can't lift its lockout.
- **firestore-dotted-keys**: Firestore reads a dotted update key as a field path, which the planners' top-level merge can't see.
- **org-rules-mirror**: Mirrors the members update rule's domain admin and building admin branches.
- **building-alias-mirror**: Mirrors BUILDING_ID_ALIASES in config/buildings.ts (the rules compare raw ids since PT-175).
- **org-admin-writes**: Org admin writes (organization, buildings, domains, roles, members) run here so firestore.rules no longer validates them.

## `functions/src/orgDomainOwnership.ts`

- **domain-ownership**: Every verified claim must be this org's: a second org claiming the domain could otherwise win a first-match lookup.

## `functions/src/organizationBuildingCounters.ts`

- **org-counter-retry-budget**: Rethrow so Cloud Functions retries the invocation. The counter is supposed to self-heal drift; swallowing transient errors would leave it stale until the next create/delete.
- **org-building-counter**: Firestore trigger that keeps the denormalized `buildings` count on `/organizations/{orgId}` in sync with the live `/organizations/{orgId}/buildings` subcollection. Firestore rules forbid clients (including domain admins) from writing the `buildings` counter on the org doc, so this trigger — running on the Admin SDK — is the only path that updates it. Uses a recount-on-every-write strategy (rather than `FieldValue.increment`) because the collection is tiny (≤ dozens of buildings per org) and recount self-heals any drift from at-least-once event delivery or pre-trigger state. `retry: true` on the trigger lets Cloud Functions retry transient recount failures (recount IS idempotent, unlike increment). The in-handler `MAX_EVENT_AGE_SECONDS` guard caps the effective retry budget — see the constant doc-comment for the rationale.
- **org-counter-retry-budget**: Maximum age (in seconds) of an inbound event that this trigger will still attempt to process. Older deliveries are dropped with a structured error so a persistent permission/quota failure does not log-spam for the v2 default `retry`-on-error budget (Eventarc retries failures for up to 7 days). Firebase Functions v2 does NOT expose `maxRetrySeconds` on the trigger options object (the v1 retry-config knob is not on `EventHandlerOptions`); the documented v2 pattern for bounding retries is to enable `retry: true` and check the event age in-handler. After this budget is exhausted the failure dead-letters quietly and the next create/delete recount will self-heal. 600s (10 min) was chosen to allow a few minutes of transient Firestore / Eventarc instability while keeping the failure feedback loop short for permission/quota-class regressions that are not going to self-resolve.

## `functions/src/organizationInvites.test.ts`

- **invite-role-escalation**: A domain admin must not mint a super admin through the invite callable, nor demote one by re-inviting them (a re-invite rewrites roleId).
- **invite-claim-verified-email**: Regression: an unverified caller must never claim an invitation, even one addressed to a real (possibly admin) email they don't own — email/password sign-in lets an attacker self-report any address. Sibling fix to resolveOrgForUser.ts (#2884) and firestore.rules isAdmin() (#2915).
- **organization-invite-uid-writes**: uid is NEVER written from this path — rules forbid client writes, and CF writes to uid happen only on claim.

## `functions/src/organizationInvites.ts`

- **verified-email-gate**: Unverified claims can't prove ownership of the invited address (email/password sign-in allows a self-reported one) — same rail as resolveOrgForUser.ts / isAdmin().
- **invite-function-memory**: 256MiB: a 128MiB instance OOMs on the nodejs24 + firebase-admin cold-start (~140MiB) and fails the readiness check, so the callable returns `internal`.
- **invite-email-atomicity**: Email queue: only touched when the flag is enabled. Writing here (inside the same tx) means "invite minted AND email queued" is atomic — if the tx aborts, neither lands. The extension picks up /mail/{token} async and appends its own `delivery` subfield for observability.
- **verified-email-gate**: Unverified claims can't prove ownership of the caller's address (email/password sign-in allows a self-reported one) — same rail as resolveOrgForUser.ts / isAdmin().
- **invite-email-kill-switch**: Reads the invite-email kill switch from `/global_permissions/invite-emails`. Missing doc / missing `enabled` field defaults to `false` so email never sends accidentally — we have to opt-in explicitly after the extension is installed and a smoke-test send has landed.
- **member-reactivation**: Only an invited member may claim; a deactivated one must never reactivate through an old link.
- **invite-email-html-layout**: Builds the invitation email body. Pure — no I/O, no side effects. The returned `{subject, text, html}` is written straight into the `mail` collection doc that the Trigger Email extension picks up. Design notes: - HTML body is a single-column table layout (the only thing that renders consistently across Gmail/Outlook/Apple Mail). No external CSS, no web fonts — inline styles only. - The text body is the authoritative plaintext fallback. Spam filters weight the text/html similarity, so the plaintext carries the same claim URL and call-to-action, not a "view in browser" stub. - `personalMessage` from the admin is rendered inside a left-border blockquote so it reads as "the admin's own words" rather than platform boilerplate. - `expiresAt` is shown in the invitee's local time would be ideal, but the CF has no access to their TZ; we show UTC with the date first ("April 27, 2026") which reads naturally in any locale.
- **invite-email-html-escape**: Minimal HTML-escape for user-supplied strings interpolated into the invitation email body. We only interpolate: org name, role label, admin's personal message, and expiry date. Inviters are trusted org admins but the invitee's mail client renders this as HTML, so any `<` / `>` / `&` / `"` in those fields must not become live markup.
- **invite-claim-url-org-param**: Builds the user-facing claim URL for a given token. The `org` query param lets the client claim the invite against the correct organization without a domain lookup — essential for a newly-onboarded org whose domain isn't verified yet (domain resolution would otherwise return null). It is safe to carry the orgId in the URL: `claimOrganizationInvite` still validates the token + invited email server-side, so a tampered org just yields "not found".

## `functions/src/organizationMemberCounters.ts`

- **org-counter-bail-no-throw**: Bail without throwing — throwing would trigger Firestore handler retry, and any per-path writes that succeed before the next org failure would double-apply on the retry. Returning gives clean drift (org-only stale, no per-path writes) plus a loud error log that log-based alerting can match on `action_required`.
- **member-counter-no-resurrect**: Firestore trigger that maintains the denormalized `users` counters on /organizations/{orgId} /organizations/{orgId}/buildings/{buildingId} /organizations/{orgId}/domains/{domainId} Design notes: - Uses `FieldValue.increment()` against `update()` (not `set({merge:true})`) on building and domain docs so a deleted building/domain is NOT resurrected if a stale member doc still references it; the per-path `update` fails with "No document to update", which we log and skip. - The org doc always exists, so its increment uses `update()`. If this increment fails (rules tightened, org doc deleted mid-flight, transient error), we treat it as an ALL-OR-NOTHING signal: we log a structured `error` (with the per-building / per-domain deltas that were skipped plus an `action_required:run scripts/recount-org-members.js` marker for log-based alerting) and RETURN without applying any per-building or per-domain writes. Applying just the per-path deltas after the org write fails would drift the counters in opposite directions — exactly the situation this trigger exists to prevent. - NEVER throws. Throwing from the handler triggers Firestore's handler-level retry, which on a counter trigger would deterministically double-apply every per-path increment that succeeded before the throw. We log and swallow exceptions instead. Note that this only suppresses handler-retry duplication — Firestore/Eventarc delivery is itself at-least-once; a ledger doc keyed by `event.id` (TTL 7 days) makes a duplicate delivery a no-op. `scripts/recount-org-members.js` is the authoritative reconcile tool for any drift (predated writes, partial failures, or the duplicate-delivery case).

## `functions/src/organizationMembersSync.test.ts`

- **admin-mirror-provenance**: Member is active domain_admin and should be mirrored, but the admin doc has a foreign provenance marker. We must NOT clobber it.

## `functions/src/organizationMembersSync.ts`

- **trigger-no-throw**: Log and swallow. NEVER throw — a thrown trigger is retried by Firestore, which could amplify a mapping bug into a loop that thrashes `/admins/{email}` (especially dangerous for the delete path). Operators watch the logs for these errors.
- **org-sync-bail-no-throw**: Bail without throwing — Firestore retries throws and a retry loop here could amplify the failure mode on transient infrastructure issues.
- **membership-sync-ordering**: The live doc, not the event snapshot, decides the mirror so a retried stale event cannot revert a newer change.
- **membership-sync-ordering**: The claim follows the doc's live status, so a late or retried event cannot undo a newer change; a failure is rethrown after the mirror.
- **admins-provenance**: Firestore trigger that mirrors organization membership into `/admins/{emailLower}`. CRITICAL INVARIANT — DO NOT REMOVE: This function MUST NEVER delete or modify a `/admins/{emailLower}` doc that lacks `source: 'organizationMembersSync'`. Pre-Phase-4 admins (the six emails migrated into `/admins/*` before this CF existed) do not carry the provenance marker. If this invariant is violated, a mapping bug in member-doc transitions could silently demote production admins. Before changing the guard logic below, re-read the Phase 4 decision entry dated 2026-04-19 in docs/organization_wiring_implementation.md.
- **admin-mirror-operator-org**: /admins grants site-wide admin, so only the operator org's roles mirror; another org's own stale mirror is removed.
- **admins-provenance**: Pure transition helper that maps a member-doc change (plus the current state of `/admins/{emailLower}`) to the action the CF should take. Kept pure so the full regression matrix can be unit-tested without an emulator. See `organizationMembersSync.test.ts` for the case list. CRITICAL: any branch that would mutate or delete `/admins/{emailLower}` MUST check for `existingAdmin?.source === PROVENANCE_SOURCE`. Pre-Phase-4 admin docs carry no marker and must never be touched by this CF.
- **member-doc-field-lockstep**: Subset of `types/organization.ts` MemberRecord needed for admin-mapping. Kept local because the `functions/tsconfig.json` `rootDir` is `src`, so we cannot import the canonical type from the repo root. Keep the field names in lockstep with `types/organization.ts` — the regression guard depends on reading `roleId` and `status` verbatim from the stored member doc.

## `functions/src/organizationResetPassword.test.ts`

- **password-reset-org-scope**: Auth accounts are global, so a planted member doc must not unlock another org's account.
- **password-reset-role**: A domain admin must not be able to take over a super admin's account by minting (and, with the email queue off, receiving) their reset link.
- **password-reset-verified-email**: Regression: an attacker who self-registers (email/password sign-in) with a real admin's address, without ever verifying it, must not be able to mint — and, with the email queue disabled, receive directly in the response — a password-reset link for another org member. Sibling fix to resolveOrgForUser.ts (#2884) and firestore.rules isAdmin() (#2915).
- **reset-audit-trail**: resetUrl must NOT be present when the queue handled delivery — admins should rely on the audit trail, not bypass it via copy/paste.

## `functions/src/organizationResetPassword.ts`

- **reset-audit-trail**: Queue the email through the Trigger Email extension. If this write fails we let the error propagate — the caller should retry rather than silently fall back to handing the URL to the admin, because doing so would bypass the audit trail the queue provides.
- **verified-email-gate**: Unverified claims can't prove ownership of the caller's address (email/password sign-in allows a self-reported one) — same rail as resolveOrgForUser.ts / isAdmin().
- **reset-audit-trail**: The minted Firebase Auth password-reset URL. Only populated when the `invite-emails` global permission is disabled — in that case the org admin needs the link to copy/paste manually. When the email queue is enabled and the queue write succeeds, the URL is intentionally omitted so admins cannot bypass the audit trail (they must trust the queue).
- **org-admin-authorization**: Admin-initiated password reset — Phase 4 task. A single v2 onCall function that an org admin can invoke to trigger a Firebase Auth password-reset email for another member of their org. Authorization mirrors `createOrganizationInvites`: caller must be a super_admin OR domain_admin on the target org (per the member doc's roleId). Target email must already have a member doc in the org — we never expose this callable for arbitrary email addresses; it's strictly a "reset this existing member's password" primitive. The reset link is minted via Admin SDK (`auth.generatePasswordResetLink`) and queued through the same `mail/{docId}` collection that the Trigger Email extension watches. The email queue respects the `invite-emails` global_permissions flag — when disabled we still mint the link and return it so the admin can copy/paste.

## `functions/src/organizationUserActivity.test.ts`

- **org-activity-partial-flag**: A full Auth outage must NOT look like "every member is idle." If all batches reject, every `lastActiveMs` stays null — the exact same wire shape as a healthy roster of never-signed-in invitees. The `partial` flag is the ONLY signal that separates the two. Pins that invariant: any regression that short-circuits on `outcomes.every(o => !o.ok)` or resets `failedBatchCount` on a total-failure path would fail this case.
- **org-activity-partial-flag**: Batch 2 failed → emails present but lastActiveMs is null (NOT silently indistinguishable from "never signed in" — caller sees `partial: true`).
- **org-user-activity-roles**: The callable must reject anyone outside ACTIVITY_ROLE_IDS. If a future refactor accidentally appends `teacher` to that set, full-org sign-in metadata leaks — these tests exist to fail loudly when that happens.
- **org-activity-leak**: Regression: an unverified caller self-reporting a real admin's address must never reach the role check, let alone leak org-wide last-sign-in timestamps. Sibling fix to resolveOrgForUser.ts (#2884) and firestore.rules isAdmin() (#2915).

## `functions/src/organizationUserActivity.ts`

- **verified-email-gate**: Unverified claims can't prove ownership of the caller's address (email/password sign-in allows a self-reported one) — same rail as resolveOrgForUser.ts / isAdmin().
- **org-activity-access**: Admin-tier roles that can view the org's member activity. Broader than the invite/reset-password admin set (super + domain only) because building admins can already read the members list today — exposing `lastActive` to them is not a new information leak, it's just filling in the column.
- **org-activity-partial-flag**: `true` when one or more `admin.auth().getUsers()` batches failed (e.g. Auth outage, transient 5xx, rate limit). The `activity` array still reflects all data we DID retrieve — emails belonging to a failed batch are returned with `lastActiveMs: null`, indistinguishable on the wire from "never signed in". Consumers MUST inspect this flag and surface a "data is incomplete — refresh to retry" affordance when it is `true`, otherwise users will mistake an Auth outage for a roster of inactive members.

## `functions/src/organizationUserDelete.test.ts`

- **org-user-delete-failure**: Reporting success here would leave an account that can still sign in while the row disappears from the roster — unrecoverable via the UI.
- **org-user-delete-gate**: firestore.rules reads isMemberSuperAdmin() from `organizations/orono` by fixed path, so a super_admin roleId elsewhere grants nothing. This callable must not be the one place that honours it.

## `functions/src/organizationUserDelete.ts`

- **org-user-delete-retry**: Last: leaving it until the end keeps a retry after a partial failure able to find and authorize its target.
- **org-user-delete-retry**: Every step above is idempotent, so the honest move is to keep the member doc — it is the retry anchor — and fail loudly. Swallowing this would report a deleted account that can still sign in, which is the bug this function exists to fix.
- **org-user-delete-storage**: A failed Storage delete stops before the admin doc, Auth account and member doc go, so Delete can be run again. Carrying on would report files as deleted while they remain, with nothing left to retry from.
- **org-user-delete-self**: An admin deleting themselves would strip their own super_admin mirror mid-operation and could leave the org with no one able to administer it.
- **org-user-delete-global**: Listed first: `/users/{uid}` is global, so deleting on one org's behalf would destroy the other org's boards, quizzes and rosters too.
- **delete-caller-authz**: Fails closed. Mirrors `isMemberSuperAdmin()` in firestore.rules: the member doc is read from the OPERATOR org by fixed path, never the target org, because a `super_admin` roleId in any other org grants nothing server-side. An `/admins/{email}` doc is deliberately not a source — `organizationMembersSync` mirrors building_admins into it too.
- **org-user-delete-scope**: Full account deletion for an org member — the real "Delete" behind Admin > Organization > Users. WHY THIS EXISTS The panel's Delete used to remove only `/organizations/{orgId}/members/ {emailLower}`. That is a roster edit, not a delete: the Auth account and every `/users/{uid}` document survived, and because `userTier` derives from the email DOMAIN independent of `orgId`, an Orono user signed back in to the exact state they left. Deactivate (`status: 'inactive'`) was strictly more powerful than Delete. The client cannot do this itself: member docs are keyed by `emailLower` while all user data is keyed by `uid`, so resolving one to the other needs the Admin SDK. `recursiveDelete` also has no client equivalent. WHAT IT DELETES `/users/{uid}` and all 31 subcollections, `/verified_classes/{uid}`, Storage under `users/{uid}/`, `/admins/{email}`, the Firebase Auth record, and the member doc (last, so a retry after a partial failure still resolves its target). WHAT IT PRESERVES `quiz_sessions` carry student responses and are keyed by `teacherUid`, not nested under the teacher. Student assessment records are district records that outlive the teacher's account — the same FERPA line `deleteQuizMediaForOrgAdmin` draws. The response reports the count so the admin knows what stayed behind. WHAT IT REFUSES Shared boards they authored and PLCs they belong to are other teachers' dependencies. Rather than orphan them, a preflight returns them as blockers so the admin reassigns first. `dryRun` runs that preflight alone, which is what the confirmation dialog shows before anything is destroyed.

## `functions/src/paperBatchPlan.ts`

- **paper-batch-plan-parity**: Server mirror of `utils/paperSheetPlan.ts` (plan §5.4). `functions/` has `rootDir: "src"`, so the client util cannot be imported — this is a deliberate duplicate. `tests/utils/paperBatchPlanParity.test.ts` imports both and asserts they agree; a silent divergence would mis-seat a whole stack of paper, so edit the two together or that test fails.

## `functions/src/paperHandwritingQuota.ts`

- **paper-quota-reserve-before-call**: Takes the page against today's counter before the model call, so concurrent workers cannot pass the limit together.
- **paper-handwriting-quota**: Read-only: never writes, so import can show the page count before anything is charged.

## `functions/src/paperRewordLogCleanup.ts`

- **pubsub-retry-age**: Retries stop after this, so a lasting failure can't retry for the 7-day default.

## `functions/src/paperRewordSync.ts`

- **reword-sync-provenance**: Only wording no list knows comes from a stopped run; a teacher's correction never does.

## `functions/src/paperTranscriptionSweep.ts`

- **paper-crop-retention**: K12: only the live scan's page stays referenced; a rescan leaves the older one to this rule.
- **sweep-pagination**: Skipped jobs never leave the window, so walk past them rather than re-reading the same first page.
- **scan-id-pattern**: Matches importPaperResponses SCAN_ID_PATTERN; any other id was never recorded and can't be a Firestore doc id.
- **sweep-fairness**: One owner's share of a pass, so a flood under one uid can't starve the owners listed after it.

## `functions/src/paperTranscriptionWorker.ts`

- **verified-admin-quota**: Admin status from a verified email only, so a self-reported address never lifts the quota.
- **stuck-job-cap**: A stuck run past the cap would otherwise match the stuck query forever.
- **paper-quota-refund**: A run that died after reserving its page leaves the charge on the old job; give it back on every exit that replaces or ends it.
- **paper-blank-scoring**: An unreadable blank is never auto-scored; the teacher marks it from the picture.
- **trigger-no-retry**: One job, start to finish. Never throws for an expected outcome, so the trigger does not retry.
- **archive-nonblocking**: Archival never blocks the transcript: the archive core records its own failures for the hourly sweep.
- **paper-image-not-zero**: Transcription off: each live box keeps its crop for grading, marked `image` so it awaits a grade, never a 0.
- **crop-path-ownership**: A crop path this teacher and scan own; anything else is never read or archived.
- **transcription-lease**: Longer than the 300 s function timeout, so a live run never loses its lease.

## `functions/src/paperWrittenCallables.ts`

- **paper-attempt-jobs**: Creates the page's next-attempt job holding this box, folding in the latest job's boxes when that job has not finished, so the highest attempt stays the only open job and a later retry never collides with this one.
- **paper-scan-visibility**: A student sees only the scan their graded answers came from, never a rescan held for review.
- **crop-drive-copy**: A Drive copy filed from any other object is never served for this crop.

## `functions/src/paperWrittenTypes.ts`

- **seat-authority**: The first server-written seat among the candidates; never a student-editable path.

## `functions/src/permissionExclusion.ts`

- **permission-exclude-precedence**: A permission doc's exclude list beats every other rule, admins included; kept light so any gate can import it.

## `functions/src/permissionMirrors.ts`

- **permission-mirror-stale**: Re-reads the live source so stale/reordered events cannot overwrite newer state.

## `functions/src/pinLoginBudget.emulator.test.ts`

- **pin-login-budget**: Every probe that committed is counted, and the burst can't lock out a correct PIN.

## `functions/src/pinSeatRoster.ts`

- **pin-roster-trust**: A roster whose index was never committed can't vouch either way.

## `functions/src/plAttempts.ts`

- **pl-view-as**: A view-as tab never counts as an editor, as in the rules' plSees.

## `functions/src/plDistrict.ts`

- **pl-view-as**: A view-as tab never counts as a Manager, as in the rules' plSees.

## `functions/src/plDistrictLogic.ts`

- **pl-report-privacy**: Hours and required-training completion for one school year, never naming anyone.

## `functions/src/plEvents.ts`

- **pl-view-as**: A view-as tab never counts as an editor, as in the rules' plSees.

## `functions/src/plLicensureLogic.ts`

- **pl-report-privacy**: Professional Learning licensure counts (docs/plans/PROFESSIONAL_LEARNING.md L19, L28): how many staff still need each mandatory topic, never who.

## `functions/src/plProgress.ts`

- **pl-progress-access**: A Catalog or Assign to staff module is open to all staff; otherwise an assignment, or a path holding it, has to reach the learner.

## `functions/src/plProgressLogic.ts`

- **pl-fold-staff-link**: Whether a module's pl_sessions doc (functions-only) is the fold's own, so an editor can't set staffLink to skip assignments.

## `functions/src/plReminders.ts`

- **pl-view-as**: A view-as tab never counts as an editor, as in the rules' plSees.

## `functions/src/plReportLogic.ts`

- **pl-report-privacy**: Professional Learning module report counts (docs/plans/PROFESSIONAL_LEARNING.md L28, L36): people only as counts, never one person's score.

## `functions/src/plReports.ts`

- **pl-view-as**: A view-as tab never counts as an editor, as in the rules' plSees.

## `functions/src/plSessions.ts`

- **pl-session-results-compat**: Results v2 gives the frame the SpartBoard.submit helper; old apps' posts still save.

## `functions/src/plcAssessmentMath.ts`

- **plc-aggregate-untrusted**: Student-writable `isCorrect` flags are never read; only the server-side grade counts.
- **aggregate-privacy**: Deterministic, anonymized rollup: counts and averages only, never a student name or free-text answer.
- **plc-aggregate-personal-targets**: Personal targets live in a teacher-private document. They may be useful in that teacher's results, but must not cross the PLC aggregate boundary through either their label or linked standards.
- **plc-aggregate-personal-targets**: Per-target (or, with `standards`, per-standard) rows; personal targets never cross into a PLC aggregate.
- **calc-numbers-per-student**: Random numbers: graded from this student's own numbers; a copy without them can't be graded.
- **fib-locale-trust**: Accepted FIB answers for the locale the TEACHER served, never a client-asserted one.
- **paper-scan-stamp**: Server-written scan id; students can't add it once a paper batch is stamped.
- **plc-aggregate-untrusted**: Student-writable; the PLC aggregate never reads it.
- **aggregate-privacy**: Pooled per-band student counts; never per-student rows.

## `functions/src/plcAssignmentSyncJoin.test.ts`

- **sync-version-monotonic**: No update — re-joining must NOT bump version or rewrite the participants map. A version bump from a no-op join would race against the owning client's strictly-monotonic update rule.
- **plc-sync-join-membership**: Critical invariant: a rejected caller must NOT have caused any participant writes. If this ever flips the security model has collapsed — anyone knowing a template id could join the sync group and start publishing edits.
- **plc-sync-join-membership**: Cloud Function unit tests for `handleJoinPlcAssignmentSyncGroup` (Phase 3). Mirrors the gap from Phase 2's `plcQuizSyncJoin.ts` (which had no test either) and pins the security-critical Admin-SDK membership check — the rule that prevents a non-PLC-member from sneaking into a synced group's `participants` map by knowing the template id alone. We exercise `handleJoinPlcAssignmentSyncGroup` with a stub Firestore rather than mocking the `onCall` wrapper. The wrapper's auth / argument validation is trivial; the transaction body is where the invariants live.

## `functions/src/plcAssignmentSyncJoin.ts`

- **plc-sync-join-membership**: Verify membership + group join in one transaction so a member who's removed mid-flow can't sneak into the participants map. Throws `HttpsError`: - `not-found` if the PLC, the PLC assignment template, or the synced group can't be located. - `permission-denied` if the caller isn't a current PLC member. - `failed-precondition` if the template's `syncGroupId` field is missing/non-string (data shape regression).
- **plc-sync-join-membership**: PLC assignment-template sync-join Cloud Function (Phase 3). Sibling of `plcQuizSyncJoin.handleJoinPlcQuizSyncGroup`. Where Phase 2 resolves `syncGroupId` via `plcs/{plcId}/quizzes/{plcQuizId}`, this one resolves it via `plcs/{plcId}/assignments/{plcAssignmentId}` — the new PLC-authored assignment template subcollection. Membership validation is server-side (Admin SDK bypasses Firestore rules — clients can't write `participants` directly); we don't accept the caller's word that they belong to a given PLC. Idempotent: re-joining is a no-op (returns `alreadyJoined: true`) without bumping `version`, matching the Phase 2 sibling.

## `functions/src/plcBuildingGroups.ts`

- **plc-roster-removal**: Remove an auto-rostered member from one group; never touches leads or hand-added members.

## `functions/src/plcContentWrites.ts`

- **callable-write-shape**: Field paths would write nested keys the rules never saw.

## `functions/src/plcDeleteCascade.ts`

- **plc-delete-cascade**: Teachers' gradebook classes still read the PLC's grading config; it holds no member data and the id can't be re-created.

## `functions/src/plcDepartedSyncSeats.ts`

- **plc-seat-stamps**: A stamp naming a PLC the member has left (or that is gone) no longer backs the seat.

## `functions/src/plcFlashcardAggregate.ts`

- **aggregate-privacy**: Counts and averages only; never a student id or a typed answer.
- **flashcard-check-trust**: Server-graded by submitFlashcardCheckV1; students cannot write it.

## `functions/src/plcGoalCoachAi.ts`

- **aggregate-privacy**: Allow-lists team-level fields only; per-student, per-class and per-teacher fields never leave this function.

## `functions/src/plcHeaderDetachMarkers.ts`

- **plc-header-tombstone**: An unshared header must not become joinable again by someone clearing its tombstone.

## `functions/src/plcHeaderSeatStamp.ts`

- **plc-seat-stamps**: Before a PLC header vanishes, stamp the legacy seats it granted so a later departure can still end them.

## `functions/src/plcInviteEmails.ts`

- **plc-invite-no-throw**: Log and swallow. A thrown trigger is retried by Firestore, which could amplify a transient mail-write failure into a retry loop. Operators watch the logs for these errors.
- **plc-invite-email-kill-switch**: Reads the invite-email kill switch from `/global_permissions/invite-emails`. Missing doc / missing `enabled` field defaults to `false` so email never sends accidentally — operator has to opt-in explicitly once the extension is installed and a smoke-test send has landed.
- **invite-name-source**: The Google profile name, which the user can't rewrite from the client the way Auth displayName can.
- **plc-invite-no-throw**: Validates the parsed invite doc. Returns null for shape-mismatched data so the trigger can skip without throwing (throws trigger Firestore retries, which would keep re-queuing the same broken mail).

## `functions/src/plcMeetingNotes.ts`

- **meeting-notes-idempotency**: Runs one queued step for a recording; safe to re-deliver because the claim is transactional.
- **meeting-notes-trigger**: One doc per queued step so the trigger fires only for real work, never for recorder heartbeats.

## `functions/src/plcMembership.ts`

- **pl-view-as**: Rules' isAdmin() && isOrgMember(plc.orgId); a View as tab never gets admin writes.
- **plc-membership-stale-invite**: When the member left or was removed, so an older invite can't bring them back.
- **plc-membership-in-cf**: PLC membership changes run here so firestore.rules no longer has to validate each transition.

## `functions/src/plcQuizSyncJoin.test.ts`

- **sync-version-monotonic**: No update — re-joining must NOT bump version or rewrite the participants map. A version bump from a no-op join would race against the owning client's strictly-monotonic update rule.
- **plc-sync-join-membership**: Critical invariant: a rejected caller must NOT have caused any participant writes. If this ever flips the security model has collapsed — anyone knowing a PLC quiz id could join the sync group and start publishing edits.
- **plc-sync-join-membership**: Cloud Function unit tests for `handleJoinPlcQuizSyncGroup` (Phase 2). Mirrors `plcAssignmentSyncJoin.test.ts` and pins the security-critical Admin-SDK membership check — the rule that prevents a non-PLC-member from sneaking into a synced group's `participants` map by knowing the PLC quiz id alone. We exercise `handleJoinPlcQuizSyncGroup` with a stub Firestore rather than mocking the `onCall` wrapper. The wrapper's auth / argument validation is trivial; the transaction body is where the invariants live.

## `functions/src/plcQuizSyncJoin.ts`

- **plc-sync-join-membership**: Read membership + plc quiz inside the transaction so a member who is removed from `memberUids` mid-flow can't sneak into the synced group's `participants` map (the membership read becomes a contention point that forces a retry on concurrent change).
- **plc-sync-join-membership**: Verify membership + group join in one transaction so a member who's removed mid-flow can't sneak into the participants map. Throws `HttpsError`: - `not-found` if the PLC, the PLC quiz entry, or the synced group can't be located. - `permission-denied` if the caller isn't a current PLC member. - `failed-precondition` if the PLC quiz entry's `syncGroupId` field is missing/non-string (data shape regression).
- **plc-sync-join-membership**: PLC quiz sync-join Cloud Function (Phase 2). Sibling of `syncedQuizGroups.handleJoinSyncedQuizGroup` for the PLC Quiz Library entry point. Where the existing handler uses a `shared_assignments/{shareId}` doc to resolve `syncGroupId`, this one uses `plcs/{plcId}/quizzes/{plcQuizId}` and additionally verifies that the caller is a current member of the parent PLC. Membership validation is server-side (Admin SDK bypasses Firestore rules — clients can't write `participants` directly); we don't accept the caller's word that they belong to a given PLC. Idempotent: re-joining is a no-op (returns `alreadyJoined: true`) without bumping `version`, matching the share-id sibling.

## `functions/src/plcRecordingCore.ts`

- **firestore-timestamp-mixed-types**: Both value types are queried: a range filter never mixes Timestamps and numbers.
- **recording-segment-order**: Segments are removed only after the part file holding them is written.
- **recording-index-preserve**: Unreadable index: keep the old bytes whole as entry -1 and append the rest.

## `functions/src/plcSettings.ts`

- **plc-id-reuse**: An id that was ever used is never re-created.
- **pl-view-as**: isAdmin() && isOrgMember(orgId); a View as tab never passes isAdmin() on a write.

## `functions/src/plcSyncJoinGuards.ts`

- **plc-id-reuse**: True when `snap` was created at or after the current PLC root, so it can't be left over from a dissolved PLC that reused the id.

## `functions/src/plcVideoActivitySyncJoin.test.ts`

- **plc-sync-join-membership**: Critical invariant: a rejected caller must NOT have caused any participant writes. If this ever flips the security model has collapsed.
- **plc-sync-join-membership**: Cloud Function unit tests for `handleJoinPlcVideoActivitySyncGroup` (Phase 4). Mirrors `plcQuizSyncJoin.test.ts` exactly except the expected synced collection is `synced_video_activities` and the per-PLC subcollection is `video_activities` rather than `quizzes`. The membership gate is the security-critical invariant — anyone who knows a plcVideoActivityId could otherwise sneak into the participants map of the canonical synced group and start publishing edits.

## `functions/src/plcVideoActivitySyncJoin.ts`

- **plc-sync-join-membership**: Verify membership + group join in one transaction so a member who's removed mid-flow can't sneak into the participants map. Throws `HttpsError`: - `not-found` if the PLC, the PLC video activity entry, or the synced group can't be located. - `permission-denied` if the caller isn't a current PLC member. - `failed-precondition` if the entry's `syncGroupId` field is missing/non-string (data shape regression).
- **plc-sync-join-membership**: PLC video activity sync-join Cloud Function (Phase 4). Sibling of `plcQuizSyncJoin.handleJoinPlcQuizSyncGroup` for the PLC Video Activity Library. Resolves `syncGroupId` via `plcs/{plcId}/video_activities/{plcVideoActivityId}` and joins the caller into `synced_video_activities/{groupId}.participants`. Membership validation is server-side (Admin SDK bypasses Firestore rules — clients can't write `participants` directly); we don't accept the caller's word that they belong to a given PLC. Idempotent: re-joining is a no-op (returns `alreadyJoined: true`) without bumping `version`, matching the Phase 2/3 siblings.

## `functions/src/plcWeeklyDigest.ts`

- **digest-fanout**: Cost posture (§5/§8): a bounded scan with batched reads + one mail doc per PLC. Pin memory + cap concurrency so the weekly job can never fan out.
- **plc-digest-bcc**: ONE mail doc per PLC (NO per-member fan-out, §8). Recipients go in BCC so no teacher sees another's address; the visible To is the sender when a `from` is configured, else bcc-only (the firestore-send-email extension supplies the default from). Deterministic doc id keyed by PLC + run-week so a retried run overwrites rather than duplicates.
- **digest-recipient-privacy**: Active member uids for a PLC root doc; addresses are then read from Firebase Auth, never from this doc.
- **digest-kill-switch**: Reads the digest kill switch from `/global_permissions/plc-digest`. Missing doc / missing `enabled` field defaults to `false` so the digest never sends accidentally — an operator has to opt-in explicitly. Loaded EXACTLY like `loadInviteEmailConfig` in `plcInviteEmails.ts`, against a SEPARATE doc id so the two switches are independent.
- **digest-recipient-privacy**: Visible To — the sender (when a `from` is configured), never recipients.

## `functions/src/pollCodePointer.ts`

- **poll-code-pointer**: Only mintPollCodeV1 starts a pointer, so a chosen code can't be taken or tested.
- **poll-voter-salt**: A deleted or retired session takes no votes, so its voter salt goes. A stopped session that can be resumed keeps it, so a device keeps its voter id.
- **poll-voter-salt**: A board copy can still bring back a deleted or retired session. When it comes back with no salt, its joins and votes go before the code reopens. The votes carry voter ids from the lost salt, and an open phone's join still holds one, so a rejoining student would count twice. Checking for the salt keeps a repeated event from wiping votes cast after the return. Doing it in the trigger covers every client, older open tabs too.
- **poll-voter-salt**: The trigger retries on failure. Every step re-reads the stored state, and the code stays parked until the clear finishes, so no new join can create a salt and stop a retried clear partway.
- **poll-code-pointer**: Keeps poll_codes/{code} pointing at the session a join code should open, so clients never write pointers.

## `functions/src/pollCodeResolve.ts`

- **poll-code-enumeration**: The shard refund doesn't depend on the caller doc, so a racing repeat can't strand it.
- **poll-code-enumeration**: Counts every overflow lookup, hits too, so the district ceiling can't be refunded away.
- **poll-code-enumeration**: Read only after the caller clears, so a repeat or capped caller never locks the shard.
- **poll-code-enumeration**: The district-wide ceiling on overflow lookups, so more addresses can't sweep without bound.
- **poll-code-enumeration**: Poll join codes resolve here, under per-caller and sharded global miss caps reserved before the lookup, so the short code space can't be swept.

## `functions/src/previewUsage.ts`

- **preview-usage-privacy**: Count only previews this teacher really has, so a report can't claim others.
- **preview-usage-privacy**: A short one-way key so the counts never hold an email.

## `functions/src/projectGradeOverrides.ts`

- **project-override-migration**: The legacy map wins over existing override docs, so a previous client's edit isn't shadowed; true when it moved one.

## `functions/src/projectGroups.ts`

- **project-group-authz**: Never trust a client uid: a kept member must already be on this group.
- **project-group-authz**: Test-class emails the caller may place, keyed by test class id. Same gate as assignment targeting: roster docs are client-writable, so a forged `testClassId` must not reach test students the caller does not administer.

## `functions/src/projectSubmit.ts`

- **pin-token-scope**: A pinLoginV1 token is proven for one quiz or video session, never a project.

## `functions/src/projectUploadArchive.ts`

- **archive-no-throw**: A trigger throw would only re-run the same failure; the attempt count on the doc is what stops it, and at MAX_ARCHIVE_ATTEMPTS it settles 'lost'.
- **archive-race**: An upload deleted mid-archive must not be recreated by the merge.
- **project-upload-domain-share**: A run carries no per-project visibility setting, so an upload always takes the domain-restricted share: the group has to be able to open it.
- **project-upload-storage-prefix**: A doc whose path points anywhere else is not this pipeline's to move, and following it would hand an arbitrary bucket object to the teacher's Drive.
- **drive-token-scope**: The runId prefix is the only uid a Drive token is minted for, never the writable field.

## `functions/src/quizAttemptHistory.ts`

- **quiz-attempt-retry**: The copy is the live attempt's again, so later grades follow it. One past this event, so a retry of it can't write the blank attempt over the copy.
- **retake-empty-submit**: A retake that was submitted with nothing answered; it must not replace the attempt before it.
- **index-kind-isolation**: Another kind's row at this id never takes quiz scores; the requeued recompute rewrites it.
- **quiz-attempt-orphan**: A late event for a blank attempt the live doc has since replaced (a restore) must not land on a copy.
- **quiz-attempt-orphan**: A late event for a response already removed must not leave an orphan copy.
- **quiz-attempt-time-trust**: Copies match on the server's turn-in time, so a reused client time can't fold a retake into an earlier copy.
- **quiz-attempt-number**: Which copy an attempt belongs to; legacy docs whose count lags reuse a closed number, so they move past it.

## `functions/src/quizBankDraw.ts`

- **quiz-bank-draw-authority**: Draws and records a bank-slot quiz attempt's questions on the server, so a student never chooses their own served list.

## `functions/src/quizCalculated.ts`

- **calc-determinism**: A student's numbers for one question, from the session id, the student's key and the question id. Uses only the ranges, so students and the server get the same numbers. Never draws 0 unless the range is only 0.

## `functions/src/quizCode.test.ts`

- **quiz-code-parity**: Pins the FUNCTIONS-SIDE quiz-code canonicalization. These cases are kept IDENTICAL to the client suite (`tests/utils/quizCode.test.ts`) on purpose: the two `normalizeQuizCode` copies (client + functions) must agree byte-for-byte or `pinLoginV1` would resolve a different `quiz_sessions` doc than the teacher created. A change to either normalizer that breaks parity fails one suite.

## `functions/src/quizCode.ts`

- **quiz-code-parity**: Quiz join-code canonicalization — FUNCTIONS-SIDE copy. This MUST stay byte-for-byte identical to the client's `utils/quizCode.ts` `normalizeQuizCode`. The teacher creates a session and students join from the CLIENT (which normalizes there), while `pinLoginV1` resolves that same `quiz_sessions` doc by `code` HERE on the server — so if the two normalizers drift, a student's PIN login would query a differently-cased/-stripped code than the one stored and silently resolve a different session (or none). It can't be a single shared module: `functions/` is a separate TypeScript project that bundles/deploys on its own and can't import the repo-root `utils/`. The drift guard is instead a test (`quizCode.test.ts`) that pins the SAME cases as the client's, so a change on either side fails its suite.

## `functions/src/quizDocumentExtract.test.ts`

- **verified-email-gate**: A self-reported address must not buy the admin bypass inside the gate.
- **quiz-doc-extract-no-invent**: The AI reader for quiz document import (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D3, D18, D19, D20). The rule the whole feature rests on is "extract, never invent": a wrong answer key gets marked on a student's paper, so anything the model was not sure of has to arrive keyless and flagged rather than guessed.

## `functions/src/quizDocumentExtract.ts`

- **quota-before-charge**: Checked before the charge: a request that bails out here never reaches Gemini, so it must not spend one of the teacher's daily uses either.
- **verified-email-gate**: An unverified (self-reported) email must never reach the admin bypass inside either gate.
- **rubric-transcription**: Pass 2, one rubric: a transcription, never a summary (V3).
- **quiz-option-pipe**: `|` separates the stored right options, so it can't sit inside one.
- **quiz-doc-answer-key**: Turns whatever Gemini returned into the shape the client expects, dropping anything unusable rather than trusting the schema to have been honoured. An answer the document's own choices do not contain is the important case: the model paraphrasing a choice would silently mark the wrong option correct, so it becomes a keyless question with a note instead.
- **upload-size-check**: Base64 inflates by 4/3, so the encoded length bounds the decode before it allocates — a caller cannot spend the function's memory to learn the cap.
- **quiz-doc-no-guess**: '' when the document gave no answer — never a guess (D5).
- **quiz-doc-no-storage**: The document itself, base64. Held in memory and never stored (D20).
- **quiz-doc-provider-hidden**: The AI reader for quiz document import (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D1, D3, D18, D19, D20). The browser reader handles a tidy numbered test. This one reads the PDF itself rather than a transcription of it, so layout, bold and a key laid out in a table all count. It returns the same shape the browser reader does, so the review table never learns which one ran. It extracts and never invents: no question the document does not contain, no rewording, and no guessed answer. A question it cannot place comes back as a written response with a note, which the teacher fixes in the review table — an invented answer key would be marked wrong on a student's paper.

## `functions/src/quizMediaArchive.paperPages.test.ts`

- **archive-not-gated**: Archiving is retention hygiene, never gated on the feature.

## `functions/src/quizMediaArchive.ts`

- **compliance-delete-race**: A compliance delete won the race, so the copy just made must not survive. The id is recorded on the tombstone BEFORE the delete is attempted: a swallowed failure here would leave a live student recording that nothing in the system knows about.
- **drive-upload-idempotency**: Stamped the instant Drive accepts the upload, so every later failure path can persist it and the retry never uploads a duplicate.
- **quiz-media-validate-before-io**: Check-and-set in one transaction: a concurrent invocation for the same artifact must not reach ffmpeg or Drive at all.
- **quiz-media-archive-durability**: The Drive copy is the durable one: once an id exists the file is already there, whatever status a later write failure left behind.
- **superseded-rescan**: A superseded rescan's crop must never archive under the live answer.
- **kept-page-source**: A kept page lives only in the server-written `paperPages`, never in student-writable answers.
- **quiz-media-name-authz**: Real name for the Drive filename, resolved through the same authorization `setAssignmentTargetsV1` uses — a teacher can never name-resolve a student they cannot target. Returns null for anonymous PIN joiners, whose names live only in the teacher's Drive roster.
- **quiz-media-gate**: Fail-closed gate, mirroring `resolvePermissionAccess` in `context/AuthContext.tsx`: enabled → admin bypass → access level → `minTier` → `buildings`. Unlike the generic `canAccessFeature` default, a missing `global_permissions/quiz-media-response` record denies access. The subject is always the session teacher, since the gate asks whether this teacher's org turned the feature on.
- **quiz-media-pii**: `{LastName}_{FirstName}__Q{n}_take{k}.m4a`. The real name only exists once the file crosses into Drive; Firebase transit stays pseudonymous.
- **paper-scan-teacher-owned**: Teacher-uploaded paper scan images: owned by the session teacher, never flag-gated past import.
- **quiz-media-prefix**: `artifacts[]` is student-written and Firestore rules cannot validate array element shape, so every reader re-derives the expected prefix itself. The segment is the response key; `legacyStudentUid` still matches objects uploaded before the path was rekeyed.
- **student-name-server**: Name parts resolved server-side; never taken from the request payload.
- **stuck-archive-window**: Hours, not days — the owner constraint that supersedes the map's 7-day text. Lives here (not in the sweep) because the archival core's concurrency claim needs the same window to tell a live sibling run from an abandoned one.
- **quiz-media-drive-home**: `archiveQuizMediaArtifact` — transcodes one committed student audio take from the Firebase Storage transit buffer to M4A/AAC and archives it into the assigning teacher's own Google Drive, then deletes the Storage object. Firebase Storage is never the durable home for quiz media: Drive is. A failed archive leaves `artifactArchive[id].archiveStatus` at `'failed'` (and `hasStuckArchive: true` on the response) so the client retry and the hourly `sweepStuckQuizArchives` sweep can pick it up, and so the student still sees the question as not yet submitted. Modeled on the deleted `archiveActivityWallPhoto` callable for the Drive folder/upload mechanics, with one deliberate difference: this callable mints its own access token via `refreshGoogleAccessTokenForUid(teacherUid)` instead of taking a client-supplied one, because archival must work with no teacher present. `makeDriveFilePublic` is never called — playback is gated through a callable (Brief 3.6), not a public link.

## `functions/src/quizPasswords.ts`

- **quiz-password-budget**: Past the quiz-wide cap a student still gets one try, so guessers can't lock the class out.
- **quiz-password-budget**: Wrong tries for the whole quiz, so new accounts can't guess the class password forever.
- **quiz-password-storage**: Quiz passwords: a class password and per-student ones, kept where students can't read them and checked here.

## `functions/src/quizReadAloud.ts`

- **verified-email-gate**: Unverified email must never reach the admins/{email} bypass lookup (same rail as quizStimulusText.ts's chargeOcr).
- **cache-write-nonfatal**: A failed cache write must never fail playback; the next student re-patches.
- **quiz-translation-stored-text**: Text always comes from the stored translation on the session doc, never from the request.
- **read-aloud-locale-gate**: A locale is only speakable by the student actually assigned that translation. failed-precondition, not permission-denied: the client retries in English.
- **read-aloud-class-membership**: Class-wide assignments write no pointer docs; the token's classIds claim is the same membership proof the student app uses to list them.
- **stimulus-budget-slice**: Each pass gets its own slice so a locale can never eat the English budget.

## `functions/src/quizResponseTotal.ts`

- **paper-ungraded-not-zero**: A paper answer not yet scanned or still untranscribed is owed a grade, never a 0.

## `functions/src/quizScoreOnSubmit.ts`

- **one-score-per-attempt**: One score per attempt: a cleared score with edited answers must not re-grade.
- **multi-seat-no-grade**: One sign-in holding several seats can't say which one it means, so none is graded.
- **verdict-probe-guard**: Only the graded answer per served question gets a verdict, so extra entries can't probe the key.
- **stale-key-no-verdict**: A served question missing from the key (stale key) can't be vouched for.

## `functions/src/quizSectionsChosen.ts`

- **own-array-keys**: The teacher's picks for one section, only as an own array of strings, so ids like `constructor` never throw.
- **html-strip-stable**: Repeats until stable so a tag split by another tag can't survive one pass.

## `functions/src/quizStimulusText.ts`

- **verified-email-gate**: Same unverified-email rule as chargeOcr — see above.
- **ssrf-pinned-get**: One GET pinned to the already-validated addresses; redirects are returned, never followed.
- **verified-email-gate**: An unverified (self-reported) email must never reach the admin bypass.

## `functions/src/quizStudentPasses.ts`

- **teacher-pass-preserved**: Pass writes for the students whose own Opens and Closes changed; a pass the teacher set elsewhere is never removed.

## `functions/src/quizTranslation.test.ts`

- **verified-email-gate**: SECURITY: email/password sign-in lets a caller self-report ANY email — request.auth.token.email alone can't prove ownership of that address. assertQuizTranslationFeature() authorizes off this email (admins/{email} lookup, betaUsers allowlist), so an unverified claim of a real admin's or beta user's address must be rejected before that check ever runs.

## `functions/src/quizTranslation.ts`

- **verified-email-gate**: Unverified claims can't prove ownership of the caller's address (email/password sign-in allows a self-reported one) — same rail as organizationUserActivity.ts / isAdmin().
- **translation-reserve-before-call**: Reserve before the model call: a rejected or truncated generation still costs real tokens and must not be retryable for free (mirrors translateQuiz).
- **translation-truncated-misaligned**: A truncated array is a MISALIGNED array — never serve it.
- **translation-budget-unit**: Reserve the unit first: a rejected or truncated generation costs real tokens and must not be retryable for free. One reserved unit may fund the initial generate call plus its single repair retry; real spend stays bounded by the outputTokens ceiling regardless.
- **translation-index-alignment**: Invariant: `choices` follow filteredChoices order (MC: [0] is correct), so consumers map by index onto the shuffled English array — never render in order.
- **translation-index-alignment**: Index alignment is the load-bearing invariant: every array must match the FILTERED source array in length and order. Returns null when valid.
- **translation-reserve-before-call**: Reserve one back-translation unit BEFORE the model call, mirroring `reserveTranslationUnit`: a failed generation is still paid for, and two concurrent calls at cap-1 cannot both pass. Back-translation is metered on its own ceiling only (`answerDailyLimit` on the quiz-translation row, default 200/teacher/day), so it never spends the org's quiz-translation cap. `backUnits` on the monthly doc is for visibility, not for any gate.
- **translation-reserve-before-call**: Reserve one translation unit BEFORE the model call. Reading and incrementing in one transaction is what makes the caps real: a failed generation is still paid for, and two concurrent calls at cap-1 cannot both pass. Hard block (never degrade): translation has no cheaper tier.

## `functions/src/quizTranslationHash.ts`

- **quiz-translation-hash**: Positional, normalized, filtered. Nothing here may sort the choice arrays: swapping the key with a distractor MUST read stale (plan §9.1).

## `functions/src/quizTurnIn.ts`

- **quiz-turnin-claims**: Only the attempt this event finished; a retry after a retake must not stamp the new one.
- **quiz-turnin-claims**: A claim an earlier attempt already used never vouches, so this attempt keeps the server's own time.

## `functions/src/recomputePlcAssessments.test.ts`

- **recompute-queue-fairness**: The failed item stays dirty but moves behind newer marks, so it can't hold the batch head.

## `functions/src/recomputePlcAssessments.ts`

- **assessment-doc-rules**: Server-only failure count; the assessment doc can't take new fields without a rules change.
- **pooled-sessions-membership**: A session whose owner is not an active member of this PLC never counts.
- **pooled-sessions-membership**: Pools every active member's linked Flashcards check sessions; staff-audience sessions never count.

## `functions/src/resolveOrgForUser.test.ts`

- **verified-email-gate**: Regression: must not resolve an org at all, not just skip auto-enrollment.
- **verified-email-gate**: Regression: an unverified claim must never resolve an org, even at a registered domain.

## `functions/src/resolveOrgForUser.ts`

- **view-as-no-provision**: View as never provisions the target (ADMIN_VIEW_AS.md D6).
- **first-sign-in-provision**: First-sign-in provisioning; a failure here must not fail resolution (the client would fall back to the operator org and lose the resolved orgId entirely). The next app load retries.
- **verified-email-gate**: Unverified claims can't prove domain ownership (email/password sign-in allows a self-reported address) — same rail as studentLoginV1/isExternalCaller.
- **domain-from-verified-token**: Read the domain from the verified token ONLY — never from request.data — so the resolution is always scoped to the caller's own identity.
- **view-as-no-account-change**: View as never changes the target's account; a claim failure never fails resolution.
- **function-memory-instance**: 256MiB: the nodejs24 + firebase-admin cold-start footprint is ~135-144MiB, which OOMs a 128MiB instance during the startup readiness check (the instance never starts → every call returns `internal`). 256MiB is the codebase standard and leaves comfortable headroom.
- **org-claims-revoke**: Claim the open links so a later deactivation can't be undone with one.
- **deactivated-no-fresh-member**: A deactivated account never gets a fresh member doc; an admin re-adds it by hand.
- **student-no-member-doc**: A student must never get a member doc; a ClassLink failure throws, so the next load retries.
- **org-allowlist-no-new-members**: An unlicensed district never gets new member docs once the allowlist is on.
- **org-member-no-demote**: Upserts nothing — strictly CREATES the caller's member doc when absent. Existing docs keep role and buildings (only 'invited' flips to active) so this can never demote an admin or resurrect a deactivated member. Uses `create()` so a concurrent duplicate loses cleanly (ALREADY_EXISTS is swallowed).
- **teacher-auto-enroll**: True when an email is eligible for auto-enrollment as a teacher: non-empty local part that is not all digits (numeric locals are student accounts, the first of several student rails). Pure so it's unit-testable.
- **org-domain-resolution**: Builds the ordered list of domains (`@example.com`, lowercased) to try, in precedence order: the Workspace-issued `hd` claim first, then the email suffix. This mirrors `studentLoginV1`, which resolves the `hd` domain and FALLS BACK to the email domain when `hd` isn't registered (the `hd` claim is not guaranteed on every Workspace configuration, and a user's primary email domain can differ from `hd`). Duplicates are dropped so a typical user (where `hd` == email domain) costs a single lookup. Pure so the precedence is unit-testable without the Admin SDK.

## `functions/src/rolloutRequestEmail.ts`

- **share-security-model**: Pilot / district-rollout request notification. Fires when a visitor submits the "bring SpartBoard to my school/district" form (`/request`), which creates a doc in `/rollout_requests/{requestId}`, and queues a notification email to the SpartBoard team via the `firestore-send-email` extension by writing to `/mail/rollout-{requestId}`. Security: clients can only CREATE rollout_requests docs (see firestore.rules) and can never touch `/mail/*`; the Admin SDK inside this function is the only path that enqueues the email. Create-only trigger so admin status updates on the request doc never re-send the notification. Part of docs/wide-distro-plan.md Phase 2.

## `functions/src/sanitize.test.ts`

- **sanitize-escape-order**: Regression: without escaping `&` first, a user who types `&#123;` gets `&#123;` in the output — which is the HTML entity for `{`, defeating the curly-brace sanitization. The AI prompt ultimately sees `{` again. Correct behaviour: `&` is escaped to `&amp;` first, so `&#123;` becomes `&amp;#123;` — a literal ampersand + hash + digits, not a curly brace.

## `functions/src/sanitize.ts`

- **sanitize-json-injection**: `"` is escaped to prevent JSON-context prompt injection: AI generators that return `application/json` responses embed the sanitized user input inside XML-like delimiters (e.g. <topic>…</topic>), but an unescaped double-quote lets an attacker close a JSON string and append rogue fields. Encoding `"` as `&quot;` makes it opaque to the model's JSON layer.
- **sanitize-double-escape**: `&` is escaped here too: a single-pass replacement on the source string naturally prevents double-escaping (the `&` inside the inserted `&lt;` etc. is never re-evaluated), so a pre-typed `&#123;` survives as the literal string `&amp;#123;` with no structural meaning in HTML or JSON.

## `functions/src/schoologyQuizImport.ts`

- **schoology-staff-check**: Students share the district domain, so the flag alone can't admit an address.

## `functions/src/secrets.ts`

- **google-offline-secrets**: The other two legs of the offline-grant trio. Any function that calls `refreshGoogleAccessTokenForUid` must bind all three.

## `functions/src/shareMembership.ts`

- **substitute-share-never-joined**: Substitute shares carry Drive grant metadata and are never joined.
- **share-host-staff**: A share whose host is not staff never gets a live member.
- **host-name-privacy**: The host's account name, never an email; absent when it has none.
- **share-membership-in-cf**: Joining and leaving shared boards and collection links run here so firestore.rules no longer validates them.

## `functions/src/shared.ts`

- **ai-model-retired-self-heal**: Deprecated per docs/AI_MODELS.md; rejecting them makes a stale Firestore override self-heal to the default instead of needing a manual sweep.

## `functions/src/sharedActivityWallEdit.test.ts`

- **view-only-no-collab**: A View-Only share has no collaborators; even its host can't edit a member's wall here.

## `functions/src/sharedActivityWallEdit.ts`

- **owner-classes-kept**: A colleague's classes sit beside the owner's, so they can never take the owner's off.
- **background-classes-only**: Background utilities only, so a colleague can't slip layout classes into the owner's library cards.

## `functions/src/signInLicense.ts`

- **allowlist-fail-open**: Reads the switch with a one-minute cache; fails open so an outage never locks anyone out.
- **allowlist-fail-open**: True when the switch doc says enforce; a missing doc or a read failure never enforces.

## `functions/src/speechToText.ts`

- **verified-email-gate**: An unverified email must never reach the admins/{email} lookup, as in quizReadAloud.ts.
- **error-name-only**: Names only: a model error must never carry the student's audio or words into the log.
- **speech-reserve-before-call**: Reserves before the model call (D10), as enforceAiFeatureAccess does, minus the overall gemini-functions count (20 a day), which students never pay.

## `functions/src/spotifyOAuth.ts`

- **spotify-refresh-race**: Race-safe handling: another tab may have already rotated the refresh_token (T0 both tabs read R0; T1 tab A rotates to R1 and writes; T2 tab B's refresh with R0 fails as invalid_grant). Two outcomes: - ciphertext unchanged → token was revoked for real, delete & needs-consent - ciphertext rotated → another tab won the race, surface as transient so the client retries against the freshly-written token instead of forcing a needless re-consent
- **spotify-no-stale-token**: All retries failed. We must NOT return the access_token as if everything is fine — the next call will fail with invalid_grant. Surface as transient so the client retries; if the Firestore outage clears, the next call grabs the still-valid refresh_token by way of the original stored ciphertext (Spotify allows brief overlap on rotation).
- **spotify-refresh-rotation**: Spotify rotates refresh_tokens — re-encrypt and persist if one came back. This is the load-bearing write: if Spotify rotated and we fail to persist, the OLD refresh_token is now invalid and the next refresh call will hit `invalid_grant` and force the teacher to re-consent. Retry the Firestore write a few times before giving up.
- **spotify-refresh-rotation**: Exchange the stored refresh_token for a fresh access_token. Spotify rotates refresh_tokens on every refresh call, so when a new one comes back we re-encrypt and persist it. If Spotify omits the new refresh_token (rare but documented) we keep the previous one — the old one stays valid until explicitly revoked.

## `functions/src/studentAccess.ts`

- **unlocked-attempt-close**: An unlocked attempt writes past the run's close (not past its class's).

## `functions/src/studentAssignmentCleanup.ts`

- **pointer-cleanup-receipt**: A failed receipt sweep must not strand the pointers below.
- **student-pointer-cleanup**: Pointer-doc cleanup on assignment deletion — M17 §5 A2b. Assignment deletion is a pure client `writeBatch`, and clients can never touch `/student_assignments` (CF/Admin-SDK writes only, server-only HMAC secret). Without this trigger every delete would strand pointer docs forever and the removed assignment would keep showing on `/my-assignments`. A trigger (not a callable) so admin-console and script deletes are covered too. The deleted doc's own `targetStudents` refs are re-hashed to recover the exact pointer uids — plus `excludedTargets`, whose skip markers are pointer docs too — so no `/student_assignments` query is needed — which also keeps the A3 non-goal (no cross-assignment per-student querying) intact. Assignments with no `targetStudents` (every pre-M17 doc) are a no-op. The refs on a deleted doc are client-written, so a pointer is deleted only when its own `teacherUid` is the user the deleted doc lived under.

## `functions/src/studentAssignmentTargets.test.ts`

- **admin-email-verified-gate**: --------------------------------------------------------------------------- setAssignmentTargetsV1 onCall wrapper — caller identity verification --------------------------------------------------------------------------- SECURITY: an email/password account can self-report ANY email address at sign-up — the ID token still carries that email with `email_verified: false`. `teacherEmail` (from `request.auth.token.email`) drives org resolution (`normalizeEmailDomain` + `resolveOrgIdForDomain`) and the `organizations/{orgId}/members/{teacherEmailLower}` roleId check inside `isTestClassAuthority` — an authorization decision. Trusting it unverified would let an attacker claim a real domain admin's org membership and reach that org's test-class students. Same rail as migratePlcs.ts / organizationUserActivity.ts / organizationInvites.ts / isAdmin().
- **target-refs-cap**: The deletion trigger recovers pointer uids from this array alone, so a stored set larger than one call's cap must still come back whole.
- **override-clear-semantics**: `sanitizeOverride` returns null for an explicit clear AND for garbage; only the first may reach the pointer doc as a delete.
- **strict-diff-refresh**: --------------------------------------------------------------------------- F1 — pointer refresh for already-targeted students The client sends a strict diff, so an already-targeted student never appears in `add`. Without a refresh pass, a D3 edit to their override or the window would never reach their pointer doc. ---------------------------------------------------------------------------
- **merge-concurrent-write**: Field-level writes: a key this call doesn't touch must not be rewritten, or a concurrent call editing a different field loses its update.
- **pseudonym-uid-derivation**: C3/C4: the teacher client can't derive pseudonym uids, so scoring reads this uid-keyed mirror on the teacher's own assignment doc.
- **pointer-garbled-payload**: End-to-end through the parser: a garbled client payload is the one way a present key could reach the handler as a clear it never intended.
- **pointer-partial-resend**: F1: a partial re-send must never erase a stored 504/IEP accommodation.
- **test-class-authority**: F6: a plain teacher can forge `testClassId` onto their own (client- writable) roster doc; the org-admin gate is what stops that reaching a test-class student, so an unauthorized caller resolves nothing.

## `functions/src/studentAssignmentTargets.ts`

- **teardown-order**: Teardown flag last: revealing the assignment to the class channel must not precede the pointer deletes.
- **target-refs-cap**: A concurrent add lands in `fresh` and is kept even past MAX_TARGET_REFS: its pointer doc exists, so dropping the ref would strand it.
- **transactional-merge**: Persisted after the pointer commit so the doc only ever claims targets that actually landed; a failed commit throws and an identical retry converges. Transactional because the merge is a read-compute-write: two concurrent calls reading the same stale `targetStudents` would each write their own view, and the loser's pointer docs — already committed above — would be invisible to the A2b deletion trigger forever. Concurrent remove+add of the SAME ref from two calls can still leave a ref listed with no pointer doc (the pointer batches commit outside this tx); the next edit call for that ref re-resolves it and self-heals. Only exclusions that actually landed are persisted: what the doc already recorded, minus anything this call re-targeted or un-skipped, plus the skips that resolved. An unresolved skip stays out of the doc and is reported in `skipped` instead.
- **language-write-once**: Write-once record of the language each student was served. Never cleared, so de-targeting one still grades their submitted work in the right locale.
- **unlinkability**: Pseudonym-uid mirror of the per-student overrides, so teacher-side scoring can match a response doc (keyed by the same uid) to its served subset. Lives ONLY on the teacher's own owner-read-only assignment doc — never on a session doc or any shared surface (spec §2a unlinkability rule).
- **refresh-never-creates**: A refresh only ever edits a pointer this caller already fanned out — it never creates one, so a ref forged onto `targetStudents` reaches nothing.
- **skipped-student-pointer**: Skipped students: a pointer doc whose only job is to hide the session from the class channel for this one student. Writing it keeps `targetMode` on 'class', so classmates without an SSO identity still receive the work.
- **createdAt-preserved**: Existing pointer docs feed the two parts of the merge contract a field-level write can't express on its own: `createdAt` is preserved, never rewritten, and an untouched stored `override` still decides the effective window.
- **class-channel-lag**: Session flag first: hiding an individually-targeted assignment from the class channel must never lag the pointer writes (§2a one-sided window). The widened bound rides along, so an extended student's pointer never lands before the rules would accept their submission.
- **session-close-bound**: F3 (§3a-E): the response-write rules bound submissions by the SESSION's closeAt, so a per-student extension past it would be rejected. Session level is the server bound; per-student shifts are client-enforced inside it.
- **student-skip-suppression**: Skipping is suppression, not destruction: the stored mirror keeps the excluded student's override so already-submitted work still grades against the locale it was served in.
- **empty-set-stuck**: An empty resulting set with no explicit 'students' intent must not leave a stuck `individualTargeting: true` that hides the assignment from everyone. An explicitly-empty 'students' assignment is intentional and stays hidden.
- **f1-diff-refresh**: F1: an already-targeted student never appears in `add` (the client sends a strict diff), so an override edit or a window change would otherwise never reach their pointer doc. Refresh those pointers in the same batch.
- **excluded-keeps-pointer**: Removals are pure deletes of the caller's own fan-out, so they only need a uid — an unrecognized ref simply deletes nothing. A uid present in both lists keeps its pointer (add wins) and never double-writes one batch. An excluded student KEEPS a pointer doc — it carries the exclusion marker the class channel reads — so their uid must not be deleted here.
- **ref-budget-record**: Admission control on the PERSISTED set, not just this call's payload: `MAX_TARGET_REFS` bounds each `add` list, so incremental calls could push the stored array past it. A ref that cannot be recorded in `targetStudents` must not get a pointer doc either — the deletion trigger would never see it. Refs already carried don't consume budget.
- **assignment-targets-authoritative-set**: The authoritative post-call target set: what the doc already recorded, minus this call's removals, plus the refs that resolved. This — not the caller — is what gets persisted, so the doc always mirrors the real pointer set the A2b deletion triggers re-hash.
- **rules-gate-class-reach**: Where the rules gate on the run's classes, a picked student outside all of them could never open it, so they are skipped.
- **pointer-keys-own-session**: Pointer keys must belong to this session, never another teacher's assignment id.
- **key-first-exists-owner**: A key first exists on its owner's session, so every copy is created later and can't outrank it.
- **named-fields-replace**: Named fields replace whole, so a dropped override key is removed.
- **refresh-never-creates**: A refresh edits a pointer that still exists; it never creates one.
- **session-close-bound**: The session-level server bound (§3a-E): the assignment's own close, widened to cover every per-student extension. An unbounded assignment stays unbounded — a per-student close is a client-enforced shift, never a new bound.
- **pointer-window-effective**: One field of a pointer's TOP-LEVEL effective window (F2). A per-student shift wins; otherwise the assignment-level window applies. Reverting to the assignment level is limited to the one case that needs it — a shift the stored override carried and this call removed — so the ordinary absent-key-preserves rule still holds everywhere else.
- **merge-write-contract**: Resolve one field under the merge contract, as a field-level write against a `{merge: true}` set: an absent payload key is omitted entirely (the stored value survives untouched, so a concurrent call editing a different field cannot clobber it); a present `null` deletes; anything else replaces.
- **link-scheme-https**: Links must be https so a support can't run script or open a non-web scheme.
- **pseudonym-teacher-client**: setAssignmentTargetsV1 — M17 §5 A2. Server-side fan-out of per-student assignment pointers to `/student_assignments/{studentUid}/items/{assignmentId}`. Teachers cannot compute a student's pseudonym uid client-side (the HMAC secret is server-only), and per-student targeting cannot be expressed as a Firestore query filter on the shared session doc (no remaining array-filter budget). So assign-time targeting is translated here: the caller sends roster-level refs (ClassLink `sourcedId` / test-class email), this function re-validates every ref against a class the caller actually teaches, derives the stable uid, and writes one small pointer doc per student. Security posture: - Ownership: the assignment must live under `users/{caller}/…` AND the session doc's `teacherUid` must be the caller. - Targeting: a valid-HMAC-but-unauthorized `sourcedId` must never produce a pointer doc. Candidate classes come from the caller's own roster docs and are then re-verified against ClassLink ("does this teacher teach it?"), mirroring `getPseudonymsForAssignmentV1`. Test classes are scoped to the org resolved from the caller's own email domain AND gated on the same org-admin check that governs the `testClasses` docs themselves — roster docs are client-writable, so same-org alone would let any teacher forge a `testClassId` and reach any test-class student. - Ordering: the session's `individualTargeting` flag is written BEFORE the pointer docs so the exposure window stays one-sided (spec §2a). - PII: `sourcedId` / emails arrive in the payload and are used in memory only. Pointer docs carry no PII. Ref keying: every ref is keyed by KIND + identifier — `classlink:{sourcedId}` (case preserved; OneRoster ids are case-sensitive) or `test:{emailLower}`. `overridesBySourcedId` MUST use these same namespaced keys; a bare identifier is rejected, because test emails and sourcedIds share one record and an unqualified key could cross kinds. Merge semantics for an existing pointer doc (partial payloads must never erase a stored 504/IEP accommodation). Expressed as field-level writes under `{merge: true}`, so an untouched field is never rewritten and a concurrent call editing a different field cannot clobber it: - `override` is rewritten ONLY when this call's `overridesBySourcedId` contains the ref's key. An explicit `null` clears it; an absent key preserves whatever is stored. A present but unparseable value is refused (`malformed-override`) rather than read as a clear, so a garbled payload cannot erase an accommodation. - `openAt` / `closeAt` / `dueAt` are rewritten ONLY when the corresponding key is present in this call's `window`. A present `null` clears the field; an absent key preserves the stored value. - `createdAt` is always preserved from the existing doc. The same merge applies to students who are ALREADY targeted and therefore absent from this call's `add` (the client sends a strict diff): an edit to their override, or any window change, refreshes their existing pointer doc alongside the add batch. A pointer's TOP-LEVEL `openAt`/`closeAt` is that student's EFFECTIVE window: their `override.openAt`/`override.closeAt` shift when set, else the assignment-level window. C1's pointer-wins merge delivers it to `/my-assignments` and the student apps unchanged. Because the response-write rules bound submissions by the SESSION's `closeAt`, a per-student extension past it would be rejected server-side. So whenever this function writes windows it keeps `session.closeAt = max(assignment closeAt, every per-student effective closeAt)` — spec §3a-E: session-level is the server bound, per-student shifts are client-enforced within it. The resolved target set is persisted back onto the teacher's assignment doc (`targetStudents` + `targetMode`) in the same operation — inside a transaction, since that merge is a read-compute-write and a ref lost to a concurrent call would strand its pointer doc — so the doc always mirrors the true pointer set that the A2b deletion triggers re-hash. Clients never write those two fields themselves.

## `functions/src/studentEmailIdentity.ts`

- **staff-evidence**: Staff evidence a domain admin can't write (/admins doc or ClassLink staff role); a ClassLink failure reads as none.
- **sourcedId-memory-only**: OneRoster lookup; the sourcedId is held in memory only, never written.
- **mock-class-not-staff**: A mock-class entry never makes a staff account a student (CHROME_EXTENSION.md F3).
- **failure-no-email**: Carries a failure class only; never the email.

## `functions/src/studentIdentity.test.ts`

- **teacher-email-verified-gate**: --------------------------------------------------------------------------- getPseudonymsForAssignmentV1 — caller identity verification --------------------------------------------------------------------------- SECURITY: an email/password account can self-report ANY email address at sign-up — the ID token still carries that email with `email_verified: false`. `teacherEmail` (from `request.auth.token.email`) drives the ClassLink "teaches this class" re-verification (`filter='email=...'` against OneRoster) below — an authorization decision. Trusting it unverified would let an attacker claim a real teacher's ClassLink identity and pull that teacher's roster pseudonyms (real student names). Same rail as setAssignmentTargetsV1 / organizationUserActivity.ts / isAdmin().
- **pii-free-auth**: Tests for the student-identity callables in `studentIdentity.ts`. These are the PII-free auth paths for the ClassLink-via-Google SSO flow and the PIN→SSO unification. They mint Firebase custom tokens, gate on organization/domain membership, and bridge PIN joins onto the same HMAC pseudonym uid an SSO login would produce — so the adversarial cases here pin the security-critical invariants: - a custom token is minted ONLY after the domain gate (or a seeded test class / roster pin_index) authorizes the caller, - the exact custom-token claim shape (`studentRole`, `orgId`, `classIds`) stays in lockstep across studentLoginV1 / pinLoginV1, - student-role callers can never reach the teacher-only index rebuild, - malformed / unauthorized inputs fail closed with the documented code. The Admin SDK is replaced wholesale by a path-addressed Firestore mock (`docStore`), `google-auth-library` and `axios` are stubbed so no network is touched, and `./classlinkShared` (real HMAC pseudonym math) is left unmocked so the uid/pseudonym assertions exercise the production derivation.

## `functions/src/studentIdentity.ts`

- **fail-closed-probe**: Fail closed: a probe whose attempt couldn't be recorded never reveals or mints anything.
- **ended-video-no-oracle**: Quiz codes only match joinable sessions; an ended self-paced video session must not be a PIN oracle either. A teacher-paced one stays bridgeable so its students can reopen their read-only results.
- **owner-sessions-only**: Only the code's owner's sessions count, so a colliding session can't take the bridge.
- **live-session-not-crowded**: Filter status in the query itself — old non-joinable sessions sharing a reused code must never crowd the live one out of a capped page.
- **pin-login-transaction**: Probes the roster index and records the attempt in ONE transaction, so every hit and miss is decided against the shared budgets it is counted in.
- **daily-budget**: A day-long budget too, so a roster can't be walked 15 minutes at a time or across old sessions.
- **shared-limits-anon**: Shared limits that fresh anonymous uids can't reset: misses from every caller of the session, and of every session on the same roster, share one budget each, and each student can be bridged from only a few uids.
- **pin-login-attempt-limits**: Per (session, caller uid) limits. Seat PINs are short, so a caller that keeps missing, or keeps landing on different students, stops bridging and falls back to the plain PIN join.
- **empty-list-clears-access**: An empty list (owner no longer confirmed) clears access, not the display stamps.
- **retired-pin-rosters**: A doc lists every roster that retired the PIN (`rosterIds`; older docs carry one `rosterId`), so rosters sharing a PIN never prune each other's.
- **pin-index-classlink-org**: Optional on the roster doc; empty-string default keeps the pin_index entry shape stable so `pinLoginV1` can read a string field unconditionally. Stored alongside `classId` so the login path doesn't need a `collectionGroup` lookup to recover orgId.
- **reconcile-removed-student**: Write the `pin_index` sidecar for a roster and delete entries no longer desired. Extracted from `commitRosterPinIndexV1` so the nightly ClassLink sync can reconcile the same sidecar with no teacher in the request — a removed student whose entry survived would still pass the PIN→SSO gate.
- **roster-client-writable-verify**: The roster doc is client-written, so ClassLink itself must confirm the caller teaches this class and each student is enrolled in it.
- **cap-bypass-unindexed**: Skip malformed entries; don't fail the whole rebuild. Counted and surfaced in the response so the client can warn the teacher when one student's row is silently dropped (a typo'd ClassLink id otherwise produces an unindexed student who bypasses the cross-launch cap on legacy PIN).
- **rosters-teacher-only**: Students cannot rebuild a teacher's index. The client-side caller is always the teacher who saved the roster.
- **prune-on-outage**: Sourced ids of the students ClassLink enrolls in `classId`, or null when the caller is not a non-student ClassLink user who teaches it. Throws `unavailable` when ClassLink can't answer, so a caller never prunes on an outage.
- **pii-stays-drive**: ─── PIN → SSO identity unification (Phase 3) ──────────────────────────────── `pinLoginV1` lets a PIN-joining student authenticate with a custom token whose uid is the same HMAC pseudonym `studentLoginV1` would mint for them if they came in via SSO. Once they sign in with that token, the per-session response doc keys by their `auth.uid` (= the SSO uid), so a student who joins one launch via SSO and another via PIN converges on the same response doc and the per-session attempt cap holds across both auth paths. `commitRosterPinIndexV1` is the teacher-side companion: when a teacher saves a ClassLink-origin roster, the client posts the (period, pin, sourcedId) tuples and this function writes the non-PII pin_index sidecar that pinLoginV1 reads. PII (names, emails) never leaves Drive — the index holds only opaque hashes and ids.
- **student-pseudonyms-dual-keys**: Return both pseudonyms so teacher viewers can match whichever one the response doc is keyed by: - studentUid — HMAC(sourcedId, secret); equals the ClassLink student's Firebase Auth UID. Used by quiz/video-activity/guided-learning response docs that key on auth.currentUser.uid. - assignmentPseudonym — HMAC(studentUid + assignmentId, secret). Used by mini-app submission docs that key on a per-assignment opaque id.
- **view-as-read-only**: A read-only View as session never writes.
- **pseudonym-disclosure-authz**: Verify the teacher actually teaches this class before disclosing the roster pseudonyms. A teacher can only retrieve pseudonyms for their own classes.
- **test-student-uid-mirror**: Mirrors `studentLoginV1` test-bypass UID minting at functions/src/index.ts ~2868: HMAC over "sid:test:{emailLower}".
- **test-class-roster-bypass**: ── Test-class branch ──────────────────────────────────────────────── Test classes (admin-managed mocks under `organizations/{orgId}/testClasses`) bypass ClassLink entirely. Their students log in via the `studentLoginV1` test bypass, which mints UIDs as `HMAC("sid:test:{emailLower}", secret)`. ClassLink OneRoster has no record of them, so the standard branch returns an empty pseudonym map and the teacher monitor falls back to "Student". This branch resolves names from the `memberEmails` array on the test-class doc, using the email local-part as the display name (matching what `materializeTestClassStudents` shows in the import dialog).
- **skipped-not-resolved**: ── Target-refs branch (M17 D2) ────────────────────────────────────── Resolves exactly the refs the caller asked for, through the SAME authorization used by `setAssignmentTargetsV1`: a ref that maps to no class the caller teaches (and a `test` ref from a non-test-class authority) is reported in `skipped`, never name-resolved.
- **teacher-only-endpoint**: Teachers authenticate with standard Firebase Auth (email present on token). Students never have email on their token, so this also keeps students out of the teacher-only endpoint.
- **classlink-outage-no-narrow**: A ClassLink outage must not narrow the claim, so the re-mint waits for a clean answer. A View as student preview never gets a fresh token: it would drop the read-only claim.
- **orgid-verified**: Test classes only ever arrive on the token (stored sections are real OneRoster ids). The org-scoped doc path is gated by the student's verified `orgId` claim, so it cannot cross org boundaries.
- **student-pseudonym-derivation**: getAssignmentPseudonymV1 Called by the authenticated student client when opening a specific assignment. Returns the opaque pseudonym to write into the response doc: pseudonym = HMAC_SHA256(HMAC_SECRET, "asn:" + uid + ":" + assignmentId) Stable within (uid, assignmentId), unlinkable across assignments, and unlinkable to a student without both the HMAC secret AND the OneRoster roster.
- **blip-no-narrow**: A section ClassLink couldn't confirm just now keeps its place from the last sign-in (or any, before one was recorded), so a blip never narrows the claim.
- **unverified-owner-pages**: An unverified owner's remaining docs are jumped in one page, so a doc flood can't use up the page cap.
- **owner-reject-not-throw**: Classes ClassLink says an owner teaches; anything but a set rejects the owner, never a throw.
- **auth-outage-not-not-teacher**: Each owner's standing, with Auth read 100 at a time. An Auth outage throws; it must not read as "not a teacher".
- **classlink-sso-design**: Student identity (ClassLink-via-Google) — PII-free auth flow --------------------------------------------------------------------------- Students launch SpartBoard from their ClassLink LaunchPad tile. Because ClassLink is the district IdP and pushes identity into Google Workspace, the student is already signed in with Google on the Chromebook. We use Google Identity Services (GIS) client-side to obtain an ID token, verify it server-side, then look up the student in ClassLink OneRoster and mint a Firebase custom token whose UID is an HMAC pseudonym of the OneRoster sourcedId. Email / name / sub / sourcedId are never persisted. Intentional design choices: - GIS + custom token (NOT signInWithPopup + GoogleAuthProvider) so that the Firebase Auth user record never receives email/displayName/photoURL. - Per-organization domain gating via existing /organizations/{orgId}/domains subcollection; a login with a domain not present (and verified) in any organization is rejected. - Per-assignment pseudonym = HMAC(SECRET, uid + assignmentId) so the server never needs the sourcedId after login. Teacher match-back recomputes it from the OneRoster roster at grading time. - NO PII logging. All catch blocks log class-of-failure only.

## `functions/src/studentTargetDirectory.ts`

- **student-target-authz-single-source**: The single authorization source for ref-level targeting. `setAssignmentTargetsV1` and the ref branch of `getPseudonymsForAssignmentV1` both resolve refs through this, so a teacher can never name-resolve a student they cannot target.
- **refkey-names-not-persisted**: `refKey()` → names. In-memory only; never persisted anywhere.
- **test-class-org-source**: Org comes from the CALLER's own verified email domain, never the payload — that is what makes cross-org test-class targeting impossible.
- **test-class-authority**: Mirrors the `testClasses` rules gate (`isSuperAdmin() || isDomainAdmin(org)`) exactly: only someone who may legitimately read/write those docs may target their members. Same-org membership alone is NOT enough — roster docs are client-writable, so a plain teacher could otherwise forge a `testClassId` onto their own roster and reach any test-class student in the org. `isSuperAdmin()` is an active operator-org member doc with `roleId == 'super_admin'`. An `/admins/{email}` doc is deliberately NOT a source — `organizationMembersSync` mirrors building_admins into it too, and the rules gate excludes building admins.
- **classlink-authz-reverify**: Candidate classes = classes on the caller's OWN roster docs. Roster docs are client-writable, so this is a narrowing hint only; ClassLink re-verification below is the actual authorization for `classlink` refs.
- **target-pointer-cap-logging**: Loud rather than silent: pointers past the cap can no longer be reaped.
- **student-target-refs-cap**: Re-parse persisted `targetStudents` refs (assignment doc or trigger payload). Unknown shapes are ignored, never thrown on. Reads the whole stored array — `MAX_TARGET_REFS` bounds one call's incoming payload, not the doc's history, and applying it here would hide pointers from the A2b deletion trigger.
- **student-target-ref-key**: Kind-namespaced dedupe/override key. Test emails and ClassLink sourcedIds share one `overridesBySourcedId` record, so the kind is part of the key — a bare identifier could otherwise collide across kinds.
- **test-class-authz**: True only when the caller clears the same org-admin gate that governs the `testClasses` docs themselves. False ⇒ every `test` ref is skipped with a distinct reason rather than falling through as "not in your classes".
- **stored-target-refs-recovery**: Ceiling for re-parsing an already-persisted `targetStudents` array. Set far above `MAX_TARGET_REFS` and logged when exceeded: the A2b deletion trigger recovers pointer uids from this field alone, so quietly cutting a stored array strands every pointer past the cut with no path left to reap it.

## `functions/src/studentWindow.ts`

- **student-window-close-marker**: A Close or Reopen since then rewrote closeAt without the marker, so the marker no longer applies.

## `functions/src/subControlAssignment.test.ts`

- **assignment-status-values**: `ended` is a session status. A quiz or video activity assignment only has active, paused and inactive, and the teacher's archived list filters on `inactive`, so writing `ended` there loses the row in the active bucket.
- **sub-control-authz**: The session id is the only thing the caller names, so every other check has to come off the run itself.
- **sub-idle-sweep-refresh**: The hourly idle sweep would otherwise finish every paused student the moment the run goes active.

## `functions/src/subControlAssignment.ts`

- **sub-session-ownership**: The teacher on the run and the teacher on the share must be the same person, or a sub could reach another teacher's session by its id.
- **sub-control-callable**: controlSubAssignmentV1 — a substitute pauses or ends the one run they started (docs/plans/shipped/SUB_SHARE_COLLECTIONS.md §3.6). They cannot write the teacher's session docs, and the plan chose a callable over widening the update rules, so the write runs here as admin once the caller is proven to be the monitor the launch stamped.

## `functions/src/subControlPatches.ts`

- **assigned-tab-done-rule**: A quiz's closedAt keeps it out of the pre-rollout Done rule (ASSIGNED_TAB D20).
- **assigned-tab-done-rule**: closedAt keeps it out of the pre-rollout Done rule, as for a quiz (ASSIGNED_TAB D20).

## `functions/src/subLaunchAssignment.test.ts`

- **sub-study-only**: A graded Check brings a mastery threshold and a score visibility that can reveal answers; Study is the teacher's own default.
- **sub-card-copy-fields**: `content/` is readable by anyone holding the share, so whatever a bundled card picked up must not ride onto a session doc students read.
- **sub-session-allowlist**: The quiz's allowlist has these; this one must not, or a sub could rename the class or re-point the run.
- **score-publish-teacher-only**: Publishing scores reveals the answers, so it stays the teacher's own decision however the run was started.
- **drive-sync-duplicate-ids**: The same Drive-sync race the teacher's own path dedupes: a repeated id would inflate "Step X of N".
- **join-code-clash**: Never block a substitute from starting a lesson over a code clash; the teacher's own path makes the same trade.
- **join-code-reuse**: A code is recycled once its sessions are over, so a pointer alone is not a collision — only a session a student could still join.
- **sub-roster-ids**: A roster id is a document id, so a path on the share doc is dropped before it can be picked rather than read.
- **sub-launch-media-gate**: Both need a gate that does not travel in a share, so a sub-launched run simply does without them.
- **sub-session-fields**: The quiz allowlist is not this one: `revealedAnswers` and the rest have no meaning here, and `publicQuestions` is derived, never supplied.
- **sub-launch-payload-allowlist**: The allowlist is the trust boundary: anything the caller sends that is not on it is refused by name rather than quietly dropped, so a field added to the client without being reviewed fails loudly instead of reaching a student.
- **join-code-minting**: A code is global across every teacher, so a caller's own could eclipse another teacher's live session for students typing it in.
- **sub-share-authz**: D10: any verified district account can read the boards, so being able to see the share is not being allowed to start anything from it.
- **sub-launch-kill-switch**: D14: the switch is the kill switch, so off means off even for a sub the share names.
- **sub-share-roster**: A session reaches students by class id alone, so the caller names rosters the share lists and never a class id — there is nothing to enumerate.
- **sub-run-stamp**: The stamp is what the `isSubMonitor` rule reads, and the tag the teacher sees in Results; the caller cannot supply either.
- **sub-run-ownership**: The run belongs to the teacher, or their Results would never show it.

## `functions/src/subLaunchAssignment.ts`

- **sub-share-gates**: Derived from the key, so a sub cannot change what students see. Media response and learning targets stay off: neither gate travels in a share.
- **join-code-minting**: Minted here, not accepted: a code is global across every teacher, so a caller's own code could eclipse another teacher's live session.
- **sub-answer-field-guard**: Belt and braces: the allowlists already exclude every answer-bearing field, so a hit here means one has been added without being reviewed.
- **pin-join-sign-in-rule**: Quiz and video sessions carry the value the host's own assign stamps, so PIN joins honor the sign-in rule.
- **sub-class-id-source**: A session is visible to students purely by `classIds`, so the caller names rosters the share lists and the class ids are resolved here (plan §3.6 step 4). A sub never supplies a class id at all.
- **fc-deck-bundle-location**: A flashcard set has no answer to withhold — the back of a card is what the student is learning — so it bundles into `content/` rather than `keys/`, and this is the one kind whose deck is read from there. The run is a Study one: see `ALLOWED_FC_SESSION_FIELDS`.
- **share-bundled-sources**: A bundled set always came from the teacher's Drive; a building set is never bundled, so it can't be launched from a share.
- **sub-period-names**: The post-PIN period picker reads these; the sub never supplies them.
- **sub-share-lifecycle**: The teacher's own library is the authority that the set still exists; a share outlives a delete, and a row pointing at nothing grades nothing.
- **session-key-location**: The key never rides the session doc; it goes in `key/answers` below.
- **va-key-location**: A video activity has no join code: students reach it by class, the same way the teacher's own assign does. The key rides in the session's own `key/answers` doc, which is where the grading callable already looks.
- **join-code-ownership**: Server mirror of `allocateJoinCode` (`hooks/useQuizAssignments.ts`): a code has one owner for good, so a candidate someone has claimed is rejected, as is an unclaimed legacy code with a joinable session. Falls back to an unchecked code; the batch's owner `create` then fails rather than sharing a code.
- **sub-targeting-authz**: Resolves the rosters the sub picked into the class ids a session targets. A sub can only name rosters the share itself lists — the only ids they can see — and the class ids come from the host's own roster docs, so there is no class id for a caller to guess or supply.
- **fc-session-doc-readable**: The deck a sub-launched run studies. Field by field rather than a spread: `content/` is broadly readable, so whatever else a bundled card picked up does not travel onto a session doc the world can read. Deduped by id for the same reason every other kind is — a repeated id miscounts the deck.
- **gl-public-steps-mirror**: The steps a sub-launched guided activity runs on: deduped so a repeated id cannot inflate "Step X of N", then projected through the same mirror the teacher's own `createSession` uses.
- **va-public-question-mirror**: The question set a sub-launched video activity runs on: the teacher's own key, deduped so "Question X of N" can't be inflated by a repeated id, and the student-safe projection of it. `toVaPublicQuestion` is the same mirror the scrub trigger uses, so a sub-launched run grades like any other.
- **public-question-mirror**: Mirrors toPublicQuestion: ranges and seed only, never the formula.
- **sub-choice-shuffle-key-leak**: Shuffled with the distractors mixed in, and the distractor list itself never travels — otherwise a student reads the wrong options off devtools.
- **sub-option-order-key-leak**: Sorted by label so the list never gives away the key order.
- **blank-public-fields-mirror**: Mirrors utils/quizBlankTypes publicBlankFields: choices and the word bank travel, the key never does.
- **sub-launch-allowlist**: The same for a flashcard set. `kind` is not offered: a sub starts a Study run, which is the teacher's own default, and the Check kind brings grading, a mastery threshold and a score-visibility setting that reveals answers.
- **sub-launch-allowlist**: The same for a guided activity, which has no pacing and no join code to choose. `periodNames` is derived from the rosters here rather than accepted, and `scoreVisibility` is not offered at all: publishing scores reveals the answers and stays the teacher's own decision.
- **sub-session-fields**: Session fields a substitute may choose: how the run behaves, never what it contains. Content, identity, targeting, grading visibility and the PLC linkage are all set here or left off.
- **sub-launch-admin-write**: launchSubAssignmentV1 — a substitute starts an activity in the teacher's own account (docs/plans/shipped/SUB_SHARE_COLLECTIONS.md §3.6, D7, D14). The substitute cannot write `users/{hostUid}/*` and the session must carry `teacherUid = host`, so the write runs here as admin once the caller is proven. Everything students can read is derived here from the answer key the share bundled; the caller supplies only run settings, from a closed allowlist. Rationale for not re-deriving the whole session: see the PR.

## `functions/src/subShareAccess.ts`

- **sub-share-access-single-check**: The access checks both substitute-share callables run before touching a teacher's data: who the caller is, that the org switch is on, and that the share is a live substitute share naming them. One copy, because a check that drifts between starting a run and controlling one is a hole.

## `functions/src/subShareFiles.ts`

- **sub-refresh-token-grant**: A sub's request must never drop the teacher's stored grant.
- **sub-drive-file-grant**: loadSubShareFilesV1: a substitute named on a live share gets its class lists and names file read from the teacher's Drive with the teacher's stored drive.file grant, so the sub needs no Picker. Names never touch Firestore.

## `functions/src/sweepActivityWallArchives.ts`

- **archive-status-legacy-infer**: Only these two literal values are queried: the new client always writes `archiveStatus` explicitly (unlike a legacy submission, which can imply 'firebase' from `storagePath` alone via `effectiveArchiveStatus` without the field being set), so a Firestore equality filter on the field catches every straggler this sweep owns.
- **orphan-object-release**: Only bytes nothing owns any more are released: the submission is gone, gave up at the terminal 'lost', or no longer points at this object because the archive already succeeded and the transit delete leaked.
- **sweep-backfill-cursor**: Queue doc holding the legacy-flag backfill position; it has no attemptedAt, so the retry query skips it.
- **activity-wall-storage-transit**: Hourly straggler sweep for Activity Wall media archival. The Firestore triggers in `activityWallArchive.ts` run on the critical path, but a transient Drive failure, a cold instance, or a teacher who had not yet connected Drive leaves a submission parked at `firebase`/`failed`. Storage is only a transit buffer, so this retries anything older than `STUCK_SUBMISSION_AGE_MS` and then deletes transit objects nothing owns any more. Modeled on `sweepStuckQuizArchives.ts`.

## `functions/src/sweepProjectUploadArchives.ts`

- **sweep-stamp-first**: Stamped first so a retry that throws or times out still backs off; update() never recreates a deleted doc.
- **consent-failure-attempts**: A consent failure keeps attemptCount at 0 by design, so it never counts here.
- **sweep-retry-starvation**: Retries per run; only docs actually retried count, so backed-off docs never starve newer ones.

## `functions/src/sweepStuckQuizArchives.ts`

- **compliance-delete-ownership**: A compliance delete owns this artifact; never re-archive it.
- **sweep-per-response-isolation**: One response that can't be settled must not cost the rest of the run.
- **sweep-work-budget**: No new retry starts after this, so one slow take can't cost the run its mail step.
- **archive-stuck-window**: Stuck = still syncing/failed AND untouched for longer than the threshold. The window measures from the most recent of `archiveStartedAt` / `lastAttemptAt`; an entry carrying neither has no timestamp to age against and is left alone rather than retried on every run. A terminal `'lost'` entry is never stuck — that is what stops the forever-retry loop.
- **compliance-delete-ownership**: Statuses a compliance delete owns; the sweep must never re-archive these.
- **quiz-archive-sweep-design**: Hourly straggler sweep for quiz media archival. `archiveQuizMediaArtifact` runs on the critical path of every upload, but a transient Drive/ffmpeg failure (or a student closing the tab mid-archive) leaves an artifact parked at `'syncing'`/`'failed'`. Firebase Storage is only a transit buffer, so those cannot sit for days: this sweep retries anything older than `STUCK_ARCHIVE_AGE_MS` (2 hours) and emails the owning teacher once per run about what is still stuck. `artifactArchive` is a map field, and Firestore cannot query into map values, so responses carry a server-maintained `hasStuckArchive` boolean written by the archival core. That keeps this a narrow indexed collection-group query instead of a full scan. Paginated + capped, mirroring `expireActivityWallShares.ts` / `finalizeIdleQuizAttempts.ts`.

## `functions/src/syncedGroupJoin.test.ts`

- **synced-group-join-authz**: Share-link joins for synced quiz and video-activity groups: a share only invites into a group its author currently participates in.

## `functions/src/syncedQuizGroups.ts`

- **synced-group-empty-groups**: Remove `uid` from `/synced_quizzes/{groupId}.participants`. Idempotent: leaving a group the caller isn't in returns the current participant count without throwing. Empty groups are intentionally left in place; a share whose author has left no longer admits joiners. Throws `HttpsError('not-found')` if the group itself is missing.
- **synced-group-participants-tx**: Transactional read-modify-write so concurrent joiners can't corrupt `participants`. Membership writes intentionally don't bump `version` — that field belongs to content listeners.
- **functions-types-local**: --------------------------------------------------------------------------- Types — kept local so the functions tsconfig doesn't cross-import the root types.ts. Shape mirrors `SyncedQuizGroup` and `SharedQuizAssignment`. ---------------------------------------------------------------------------

## `functions/src/tourAuthors.ts`

- **tour-author-verified-email**: A callable's caller as an author; a self-reported, unverified email never counts.

## `functions/src/tourPromptCounts.ts`

- **prompt-counts-real-tours**: Only real tours, so a report can't fill the collection with made-up ids.
- **set-id-no-double-underscore**: No doubled underscore, so the parts of a doc id can't run together.

## `functions/src/tourPublicLink.ts`

- **tour-public-response-no-set**: The public response never names the set (ADR 0003), so Start tour on the public page asks for it signed in.
- **public-page-caching**: Headers every answer carries; a refusal is never cached, a success only briefly and only by the browser.
- **public-tour-token-uniqueness**: Two tours sharing a token is never expected; refuse rather than pick one.
- **public-link-generation-pin**: Pinned to the confirmed generation, so bytes swapped in after the check above are never sent.
- **public-link-cache-no-refusals**: A full check that passed in the last few seconds, or a fresh one; refusals are never kept.
- **public-tour-refusal-indistinct**: The tour behind a token when every check passes; null for every refusal, so callers can't tell them apart. `only` limits the content check to one step's picture.

## `functions/src/turnInQueue.ts`

- **turn-in-closedat-clock**: closedAt is session-written, so it never counts as later than the server's clock.
- **turn-in-close-ordering**: A retried or late event for an older Close must not replace a newer one.
- **turn-in-max-due**: A requeued marker is looked at again at least this often, so a far-off pass end can't park it.

## `functions/src/verifiedClassList.ts`

- **rule-re2-dot-newline**: The rule's whole-string RE2 match, whose `.` excludes only `\n`.

## `functions/src/vertexClientOptions.test.ts`

- **vertex-project-id-fallback**: Regression coverage for vertexClientOptions()'s project-id resolution — see PR #2395 review. GCLOUD_PROJECT/GOOGLE_CLOUD_PROJECT aren't guaranteed on gen2 (Cloud Run); FIREBASE_CONFIG.projectId is the required fallback.

## `functions/src/videoActivityKey.ts`

- **va-probe-attempt**: Otherwise the checked answer is the graded one: record it first, so probing spends the attempt.
- **va-require-correct-reveal**: Require-correct mode only ever records correct answers, so revealing the key can't change a score.
- **va-key-withhold**: Right and wrong waits for the reveal too, and a hidden key's verdicts never go to a free identity.
- **va-key-withhold**: A live student waits for the board's reveal, and a hidden answer never leaves the server.
- **checked-answers-field**: Response field holding what this callable recorded, which the student rule can't write.

## `functions/src/viewAsRevert.ts`

- **viewas-revert-admin-only**: Revert runs from the admin's own session, never from a View as tab.

## `functions/src/webTourExtension.ts`

- **staff-domain-check**: Students share the district domain, so the flag alone can't admit an address.
- **web-tour-run-admin-flag**: The run the extension sends, checked like the runs rule; `admin` comes from the server, never the body.
- **web-tour-protocol-compat**: Step conditions by id, beside the steps so an extension before protocol 12 never sees them.
- **web-tour-protocol-compat**: Pages the admin set on steps, by id, beside the steps so an older extension never sees them.
- **web-tour-old-protocol-list**: An old side panel can't say why a cross-site tour won't start, so it doesn't list one.
- **web-tour-extension-auth**: The extension's own tour calls (docs/plans/shipped/WEB_TOURS_HELP_PANEL.md H7): a Google access token, never Firebase auth.

## `functions/src/webTours.ts`

- **web-tour-cleanup-scope**: Deletes the set's published web snapshot, FreshService record, web public link record and picture folder, unless the draft was re-created; a SpartBoard tour's records at the same id are never touched.

## `functions/src/webmDuration.ts`

- **webm-bounded-work**: Bounded work: a crafted buffer of late-failing Cluster ids would otherwise rescan quadratically.
- **webm-duration-scan**: End time of the last block, from the last parseable Cluster scanning backwards so a corrupt splice can't cut it short.

## `functions/src/writingPeerReview.ts`

- **names-never-stored**: The teacher's ClassLink and test-class students, by uid; held in memory a few minutes, never stored.
- **names-never-stored**: The teacher's students by uid with their names; names are never stored.

## `functions/src/writingResponses.ts`

- **writing-feedback-frozen-copy**: D12/D13: feedback lands only on the frozen copy the teacher saw; a taken-back copy is never recreated.
- **writing-frozen-copy-ids**: Writes a frozen copy under a never-reused id (D12: a taken-back id is never handed out again).
- **writing-summary-allowlist**: Only the known summary numbers, so a client can't grow a frozen copy through it.
- **writing-status-server-only**: Writing assignment status changes (docs/plans/WRITING_ASSIGNMENT.md §4.2): every one runs here, never in a client write.
