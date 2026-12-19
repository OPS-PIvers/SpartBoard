# Decisions recorded in the functions-misc code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 219 entries.

## `functions/src/course/callable.ts`

- **classlink-taught-list-cap**: A list too long to read confirms nothing, so it never keeps a class the way an outage does.

## `functions/src/course/saveCourse.ts`

- **course-delete-flag**: Delete never needs the flag, so a teacher can always take a Course down.
- **course-delete-race**: A late or retried event must not undo a class recreated with the same id.
- **course-family-link-ownership**: D5: the class keeps a copy of the Agenda and pinned links; the family link stays with the old Course.
- **course-family-link-public**: D10: only an explicit familyLinkOn makes content public; a merge never switches it on.
- **course-org-scope**: The token's district claim; a copy outside Orono carries it so students of other districts never read it.

## `functions/src/course/shared.gen.ts`

- **course-copy-per-teacher**: `class_pages/{classId}/teachers/{teacherUid}`: one per teacher, so co-teachers never overwrite each other (D22).
- **course-family-link-ownership**: D13, D14: the family link; `shareId` never changes once minted.

## `functions/src/focus/push.ts`

- **focus-push-never-throws**: Wakes each student's devices; never throws, so a push problem can't fail the teacher's action.

## `functions/src/focus/sessionCallables.ts`

- **focus-panel-auth**: The side panel's Focus tab (F12): the teacher's Chrome Google token, never Firebase auth, so no View as.

## `functions/src/focus/sessions.ts`

- **focus-wake-batching**: One wake for every session ended or finished here, so a slow push service can't stall the loop.
- **focus-patch-open-students**: Applies each patch to the student's current doc in its own transaction, skipping sessions that ended meanwhile so a collapsed summary is never rewritten.
- **focus-session-permissions**: Start, Extend and Add site follow the widget permission; Release and End never do, so a session can always be stopped.

## `functions/src/focus/shared.gen.ts`

- **focus-path-matching**: Both sides come from URL.pathname, so percent-encoding already agrees; never decode (that would widen a prefix).
- **focus-ttl-field**: F11 TTL field on both collection groups; `sessions/{id}/students` docs share the group and never use this name.

## `functions/src/focus/studentEndpoints.ts`

- **focus-error-logging-pii**: Class of failure only: never the token, the email or the request.
- **focus-student-gate**: Staff never enforce (F3): only a ClassLink student or a mock-class member gets past here.

## `functions/src/focus/studentStatus.ts`

- **focus-push-host-allowlist**: Chrome's Web Push service; any other endpoint would let a client point FS5's sends anywhere.

## `functions/src/gradebook/finalScorePush.test.ts`

- **gradebook-missing-not-zero**: Past due with nothing turned in: Missing, never a pushed 0.

## `functions/src/gradebook/gradeIndex.ts`

- **gradebook-roster-outage-backoff**: The roster service being down is not the session's fault: back off up to an hour, never drop it.
- **gradebook-roster-vouch**: A member the roster no longer vouches for gets no update, but their existing row is not dropped for that alone.
- **gradebook-overrides-location**: Per-member overrides live in their own docs; a legacy map on the grade is the fallback.
- **grade-index-kind-migration**: A kind-keyed row only exists once its pre-kind row is gone.
- **gradebook-pin-keys**: PIN-keyed quiz and video docs never map to a student, whatever their data says.

## `functions/src/gradebook/gradeIndexQueue.ts`

- **grade-index-session-collections-copy**: Copy of GRADEBOOK_SESSION_COLLECTIONS so the session triggers skip gradebookCore; gradeIndexQueue.test.ts keeps them equal.

## `functions/src/gradebook/gradeIndexTriggers.ts`

- **gradebook-index-legacy-map**: Runs whether or not the index is on: a legacy map keeps a released grade unreadable to members.

## `functions/src/gradebook/gradeProjection.ts`

- **gradebook-roster-lookup-failure**: A lookup that fails leaves what is there; it never adds anything.
- **gradebook-legacy-claim**: Claim and stamp a legacy entry without moving what the student sees.

## `functions/src/gradebook/gradeRowMath.ts`

- **gradebook-row-id-kind**: Kind is part of the id so a same-id session of another kind never holds this row.
- **gradebook-turn-in-trust**: The server's stamp, never the student's own earlier completedAt.
- **gradebook-va-grading-source**: First VA entry per question by list position; client answeredAt and takeIndex never pick the graded one.
- **gradebook-due-date-trust**: A student-written classId outside the session's classes never picks the due date.
- **gradebook-turn-in-slack**: A vouched claim this close to the server's time stands, so an honest turn-in's commit lag never moves it.

## `functions/src/gradebook/projectMemberAuthority.ts`

- **project-member-settled-retry**: A test class read that failed leaves an empty answer unsettled, so the caller retries.

## `functions/src/import/shared.gen.ts`

- **import-untrusted-images**: Untrusted https pictures; copied through `fetchImportImage`, never shown as is.
- **import-untrusted-images**: Untrusted https picture from the prompt; copied through `fetchImportImage`, never shown as is.
- **import-block-shape**: Plain text only, never HTML; a table's rows are maps because Firestore has no nested arrays.

## `functions/src/lti/ags.ts`

- **lti-socket-drain**: Drain the 200 OK body too — the AGS spec returns the submitted score record as JSON here, and an unconsumed body holds the socket out of undici's pool just as much as an unconsumed error body does. Under Promise.all across many concurrent grade posts, leaving this unconsumed exhausts the pool and starves subsequent token exchanges/score posts, which then time out and report status: 0.
- **lti-ags-ssrf-redirect**: isRedirect is caller-visible (not just logged) so any future retry logic keyed on status:0 can exclude a refused redirect explicitly — retrying would resend the bearer token toward the redirect target.
- **lti-socket-drain**: Drain so undici returns the socket to the pool even on the error path — without this, a burst of 429/503s (or refused redirects) exhausts the connection pool and starves subsequent token exchanges/score posts. Mirrors getAgsAccessToken/fetchMembershipPage.
- **lti-ags-ssrf-redirect**: SSRF guard — see the identical comment on the token-exchange fetch above. Here it also stops the bearer token from being sent to a redirect target.
- **lti-ags-lineitem-slash**: Strip any trailing slash(es) on the path so a line item URL that ends in `/` yields `.../lineitem/scores`, not a 404-prone `.../lineitem//scores`.
- **lti-ags-ssrf-redirect**: SSRF guard: `fetch()` follows redirects by default, so a 3xx response from the (platform-asserted) token/lineitem URL could silently retarget this request — including the Authorization bearer on postScore below — at an arbitrary off-platform host. `redirect: 'manual'` refuses to follow; the resulting response is `!ok`, which the existing error handling below already treats as a failure. Mirrors the `maxRedirects: 0` guard on the axios calls in embedProxy.ts.
- **lti-token-cache-key**: Key the cache by (client, token endpoint, scope-set) — not scope alone — so a client_id or token-URL change never serves a token minted for a different config from a warm instance.
- **lti-token-timeout**: Refresh the cached bearer a full minute before expiry. The margin must exceed NET_TIMEOUT_MS (15s) so an in-flight score POST can't outlive the token it was issued under and 401 mid-request.

## `functions/src/lti/browserBinding.ts`

- **lti-browser-binding**: Binds an LTI launch to the browser that started its OIDC login, via a partitioned cookie. Firebase Hosting forwards only the cookie named `__session` to rewritten functions, so the binding id rides in that name. The state doc stores a hash, never the id.

## `functions/src/lti/classlinkBridge.ts`

- **lti-pii-in-memory**: A ClassLink class's students as lowercased email → SpartBoard uid (the uid their ClassLink SSO mints). Emails stay in memory; callers must not persist them.
- **classlink-bridge-identity-stability**: Live resolve missed. If this student has bridged before, keep that identity rather than silently reverting them to a different uid mid-assignment.
- **lti-id-validation**: Firestore-id shape, matching courseLinkEndpoints.ts. The contextId is platform-supplied and flows into a `.doc()` path, so a slash-bearing value must not be able to escape its collection (path-segment injection).
- **lti-classlink-bridge**: Schoology LTI 1.3 — launch-time ClassLink identity bridge. A Schoology student launch mints a uid namespaced off the LTI `sub` (identity.ts). Everything M17 writes for a student — the per-student pointer doc at `student_assignments/{uid}/items/{assignmentId}` carrying targeting and overrides — is keyed by the ClassLink pseudonym HMAC("sid:"+sourcedId) instead. Those two namespaces never meet, so overrides silently missed every Schoology-launched student. This bridges them, mirroring the proven Google Classroom implementation (classroomAddonAuth.ts): if the section is linked to a ClassLink class and the launch email matches a OneRoster roster entry, the student launches under their ClassLink uid and their pointer doc is theirs to read. STICKINESS. The live match depends on a network fetch and on the section link still existing. A blip would otherwise re-identify a student MID-ASSIGNMENT — they'd resume under the sub-derived uid against an empty response doc. So a successful bridge records `lti_identity_bridge/{subUid} -> {classlinkUid}`, and a later launch that can't resolve live falls back to that stored uid. Both sides of the mapping are HMAC pseudonyms, so nothing here puts PII at rest. A bridge failure must NEVER block a student from taking the assignment: every path degrades to `null` and the caller keeps its current sub-derived uid.

## `functions/src/lti/courseLinkEndpoints.ts`

- **lti-pii-in-memory**: ── ltiSuggestClassLinkMatchV1 ────────────────────────────────────────────── Best-effort auto-match for the linking UI. Overlaps the section's NRPS roster emails with each candidate ClassLink class's OneRoster emails and returns the class with the highest overlap. Emails are fetched TRANSIENTLY on both sides (NRPS membership + OneRoster roster) and never returned or persisted — only the winning classlinkClassId + counts come back. A null suggestion (no email released, no overlap, ClassLink not configured) is a normal outcome: the UI falls back to a title-based manual pick.
- **lti-legacy-link-owner**: ── ltiUnlinkSectionV1 ────────────────────────────────────────────────────── A teacher removes only their own link; a co-teacher's link of the same section stays. A legacy link with no owner goes only to a teacher NRPS lists as an active Instructor.
- **lti-session-kind**: Parse the runner `kind`, rejecting a present-but-unrecognized value instead of silently coercing it to 'quiz' (which would point the trust anchor at the wrong collection and yield a confusing "not the teacher" error). Absent → quiz (the common default), matching the callers that omit it.
- **lti-id-validation**: Firestore-id / sourcedId shape. Applied to ids that flow into a `.doc()` path (contextId, sessionId) so a slash-bearing value can't escape its collection (path-segment injection) or surface as an opaque 500.
- **lti-session-ownership**: TRUST ANCHOR. Throws unless the caller (a) owns the session and (b) the session has actually seen `contextId` — proven by the per-context membership doc written server-side on launch. Returns the captured title + NRPS URL so callers don't re-read the doc. Same opaque error for "no session" and "not your session" so session existence isn't revealed.
- **lti-course-link-ownership**: Each delete re-checks ownership in its own transaction, so a racing unlink or promotion can't take another teacher's link.
- **lti-course-link-squat**: Schoology LTI 1.3 — class↔course linking (Item D part 2, Schoology side). linkLtiCourseV1 — pair a Schoology section (contextId) to a ClassLink class, mirroring linkClassroomCourse. A same-teacher re-link re-points it, and the class's other section links are dropped. A co-teacher NRPS lists as Instructor gets their own link (courseLinkStore.ts). ltiUnlinkSectionV1 — the owner removes one of their own links. ltiSuggestClassLinkMatchV1 — best-effort auto-match: overlap a section's NRPS roster emails with the teacher's ClassLink rosters and suggest the best class. Email is read TRANSIENTLY (never returned, never stored). Schoology has no "list my courses" API, so unlike Google Classroom the tool only "meets" a section when someone launches into it. The TRUST ANCHOR for all three callables is therefore session-context ownership: the caller must own a SpartBoard session that has ACTUALLY SEEN this contextId (its per-context membership doc, written server-side on launch, exists). This is the LTI analogue of `verifyTeacherOfCourse` — rules can't validate an LTI launch, so this server gate is the squat protection (no client write; no claiming a foreign context_id). `lti_course_links/{contextId}` is server-write-only (firestore.rules) and was an empty rules home until now — these are its first writers, so the change is purely additive and does not touch the live launch/AGS/NRPS paths.

## `functions/src/lti/deepLink.ts`

- **lti-return-url**: The deep-link response is auto-POSTed to a platform-supplied return URL. Validate it really points at Schoology before we sign+submit, so a tampered client can't redirect a signed response elsewhere.
- **lti-deeplink-nonce**: A fresh nonce for THIS response message. LTI 1.3 requires every message JWT — including the deep-linking response — to carry a `nonce`; Schoology rejects the response without it ("Invalid parameter: nonce is required"). It is the tool's own nonce for the response, NOT the launch nonce echoed back, so the caller generates a random value per response.
- **lti-due-date-timezone**: Serialize a due-date instant (epoch ms) into the LTI `submission.endDateTime` ISO 8601 string. The client (picker) already resolved the due date to an ABSOLUTE instant in the teacher's local timezone (local end-of-day — 11:59 PM Central for Orono), so the server makes NO timezone assumption: it just serializes the instant. Returns null for absent/invalid input so callers can omit `submission`.
- **lti-deep-link-due-date**: LTI Deep Linking 2.0 submission window. `endDateTime` is the assignment DUE date — Schoology applies it to the created assignment. A SIBLING of `lineItem` on the content item (not nested inside it). We deliberately set only `submission` (the due date), never `available` — `available.endDateTime` is the hard LOCK date, which would block late work.
- **lti-deeplink-custom-params**: Schoology LTI 1.3 — Deep Linking 2.0 response building. When a teacher picks a SpartBoard quiz/activity in the picker, we return a SIGNED LtiDeepLinkingResponse JWT containing one `ltiResourceLink` content item. The item carries: • `custom` { kind, quiz_code|session_id } — Schoology REPLAYS these on every subsequent resource-link launch (app-level custom params are NOT replayed, so the quiz identity MUST live here). • `lineItem` { scoreMaximum, label } — so Schoology creates the gradebook column up front (and, with unique-lineitem-per-section on, one per linked section).

## `functions/src/lti/endpoints.ts`

- **functions-region-explicit**: Schoology LTI 1.3 — HTTP endpoints (Firebase Hosting rewrites point here). Phase A: ltiJwks only. The OIDC login-init (ltiLogin) and launch callback (ltiLaunch) onRequest functions land here in Phase B. NOTE: region is set explicitly (not via setGlobalOptions) — separate-file functions are evaluated before index.ts's setGlobalOptions runs, matching the convention in the other extracted function modules in this codebase.

## `functions/src/lti/findSchoologySections.test.ts`

- **lti-taught-classes**: ClassLink's answer for the caller; roster docs alone never prove a class is taught.

## `functions/src/lti/identity.ts`

- **lti-identity-uid**: Stable Firebase uid for a Schoology user, namespaced off their LTI `sub`. The `sub` is the platform's stable per-user id — it is the SAME value the launch id_token carries and that NRPS returns as `user_id`, so a name resolved from NRPS maps deterministically onto the response doc keyed by this uid. PII-free: the input is an opaque platform id, never a name/email.
- **lti-identity-uid**: Schoology LTI 1.3 — student pseudonym derivation. One canonical helper, imported by BOTH the launch endpoint (which mints the studentRole custom token under this uid) AND the NRPS name resolver (which must compute the SAME uid from a membership entry to map it back to a response doc). Keeping it in one place guarantees the write-side and the read-side never drift — if they did, the resolver would map names to uids that match nothing and every Schoology student would silently fall back to "Student".

## `functions/src/lti/jwt.ts`

- **firestore-undefined-fields**: Build without `undefined` fields — Firestore rejects undefined values, and a deep-linking launch has no single `lineitem` yet (only `lineitems`).
- **lti-jwt-alg-pin**: Pin the signature algorithm. Schoology signs LTI id_tokens with RS256; without an explicit allowlist jose accepts whatever the resolved JWKS key permits, so pinning here is defense-in-depth against algorithm substitution if the key source ever changes.

## `functions/src/lti/launchEndpoints.test.ts`

- **lti-classids-claim**: The ClassLink id is what M17 pointer docs key on; the schoology id keeps section-targeted sessions overlapping. Losing either would narrow access.

## `functions/src/lti/launchEndpoints.ts`

- **lti-best-effort**: Persist the PII-free launch context onto the session the student is joining: the NRPS membership endpoint (on-read name resolution), the Schoology section title (class filter), and the resource link (grade push). No name/email is stored. Best effort: a failure here must never block the student from taking the assignment.
- **lti-session-owner**: Bind the link to the session owner; never overwrite an existing owner.
- **lti-context-id-preserve**: Preserve a previously-captured contextId: some Schoology deployments omit the context claim on relaunches (privacy config). Overwriting a stored contextId with null would break AGS grade-push routing for that student — the same preservation pattern applied to contextTitle in nrpsStore.ts.
- **lti-grade-sync-key**: Persist the PII-free grade-sync key from THIS launch's AGS endpoint, keyed by pseudonym uid → { sub, lineitem }. Per-student resolution is what makes linked/merged sections post correctly (each section's lineitem differs).
- **lti-classlink-bridge**: Carry BOTH ids when bridged: the ClassLink class id so /my-assignments class-channel discovery and the rules class-gate see this student as a roster member, and `schoology:<contextId>` so any session targeted only by section still overlaps — a bridge must never NARROW what a student reaches.
- **lti-classlink-bridge**: ClassLink identity bridge. When the section is linked and the launch email matches a OneRoster roster entry, the student launches under the SAME uid their ClassLink SSO mints — which is what M17's per-student pointer docs (`student_assignments/{uid}/items/{id}`) are keyed by, so targeting and overrides finally reach Schoology-launched students. A miss is normal and silent: they keep the sub-derived pseudonym and take the assignment as before, just without per-student overrides.
- **lti-instructor-launch-no-token**: Teacher launches don't get a studentRole token. Grading happens from the SpartBoard dashboard Results view (gated on session ownership), so an instructor resource-link launch needs no server-issued push credential — it just returns the validated context for the diagnostic card.
- **lti-partitioned-cookie**: Resolved before the consume because the predicate is sync; only a district teacher may stand in for the cookie.
- **lti-partitioned-cookie**: The picker's top-level fallback loses the partitioned cookie; the signed-in teacher's ID token stands in.
- **lti-signed-link-session**: A signed link must not send students into a session another teacher recreated at the id.
- **lti-pii-logging**: PII-free presence flags only (never log the values) — confirms whether the platform is releasing the name/email claims that the NRPS membership payload should also carry.

## `functions/src/lti/lineItems.ts`

- **lti-lineitem-put-full-body**: Set a column's total. Reads it first and PUTs the full body back with only `scoreMaximum` changed, so a title the teacher edited in Schoology survives.
- **lti-bearer-redirect**: SSRF guard, as in ags.ts: never follow a redirect with the bearer token.
- **lti-service-url-guard**: Schoology LTI 1.3 — AGS line-item client for SpartBoard-created gradebook columns. A column SpartBoard creates is a line item in the section's container. Every URL is built from the section id or returned by Schoology, and each one must pass `isSchoologyServiceUrl` before a bearer token is sent to it.

## `functions/src/lti/linkSectionByUrl.test.ts`

- **lti-taught-classes**: ClassLink's answer for the caller; roster docs alone never prove a class is taught.

## `functions/src/lti/linkSectionByUrl.ts`

- **lti-pii-in-memory**: Schoology LTI 1.3 — link a section to a class by pasting its course URL (docs/plans/shipped/SCHOOLOGY_TOOL_COLUMNS.md D1–D2). ltiLinkSectionByUrlV1 — { url } returns the section title and the caller's classes ranked by student overlap; { url, rosterId } links the section to that roster's ClassLink class. Ownership needs no launch: the caller's email must be an active Instructor in the section's NRPS roster, and the section's learners must overlap the chosen class. NRPS and OneRoster emails are read transiently, never returned or stored. Co-teachers each keep their own link (courseLinkStore.ts).

## `functions/src/lti/nrps.ts`

- **lti-nrps-partial-roster**: A refused redirect is a persistent configuration/attack-shaped failure, not a transient one — unlike an ordinary page-2+ error, silently returning the partial roster so far would let a caller treat a truncated class list as complete. Throw on every page.
- **lti-bearer-redirect**: An opaque redirect (SSRF guard refusal) and a genuine platform error both land here with `res.ok === false`; distinguish them so a refused redirect can't be silently treated as "no more pages".
- **lti-nrps-ssrf-redirect**: SSRF guard: `fetch()` follows redirects by default, so a 3xx from the (platform-asserted) membership URL — or from a `Link: rel="next"` page URL, which comes straight from the platform's response headers — could retarget this request, bearer token included, at an arbitrary off-platform host. `redirect: 'manual'` refuses to follow; the resulting response is `!ok`, already handled as a failed page below. Mirrors the `maxRedirects: 0` guard on the axios calls in embedProxy.ts.
- **lti-pii-in-memory**: Platform-released email, lowercased — present ONLY when the platform's NRPS config releases it (many don't). Used TRANSIENTLY to auto-match a Schoology section to a ClassLink class by roster-email overlap; it is never returned to a client and never persisted (same rule as names). Empty string when absent.
- **lti-pii-in-memory**: Schoology LTI 1.3 — Names and Role Provisioning Service (NRPS) client. Fetches a context's membership roster from the platform-hosted `context_memberships_url` (carried on the launch) so the teacher monitor can resolve a Schoology student's pseudonym uid → real name ON READ — exactly like the ClassLink/OneRoster path. Names are returned to the caller and never persisted; nothing about a student's name comes to rest in Firestore. Auth is the same client_credentials + signed-JWT bearer the AGS client uses (getAgsAccessToken), just scoped to NRPS_SCOPE. We only ever GET.

## `functions/src/lti/nrpsStore.test.ts`

- **lti-pii-in-memory**: PII gate: only the URL + title + ids — never a name/email.

## `functions/src/lti/nrpsStore.ts`

- **lti-title-preserve**: Never clobber a previously-captured title with null: some launches omit the context title (privacy configs), and overwriting the stored name with null would degrade the linking UI to a generic "Schoology section" label.
- **lti-title-preserve**: Prefer the stored title over a null from a privacy-configured relaunch: some Schoology deployments omit the context title on relaunches (privacy config). Overwriting a previously-captured title with null would clear the section name shown in the linking UI permanently until a titled launch occurs again — the same preservation logic the seen-section inventory (below) already applies to its own copy.
- **lti-nrps-flag-sync**: Everything below is committed atomically (one batch) so the membership URL and the `ltiNrps` flag can't desync into a silent "names never resolve" half-write. The batch stays empty (no commit) when nothing changed, so a repeat launch from a known context produces zero writes / no snapshot churn.
- **lti-session-owner**: A section filed under a teacher who doesn't own the code can't be told apart safely.
- **lti-session-owner**: A recreated session id must not inherit the previous owner's launches.
- **lti-period-dedupe**: The session's periodNames with a linked section's title removed, or null when nothing should change: the section isn't paired with a class already on the session, the title isn't present, or a response already carries that label (PIN students picked it — removing it would fork the period filter).
- **lti-roster-isolation**: Schoology LTI 1.3 — launch-context persistence (PII-free). When a Schoology student launches a deep-linked assignment, the launch carries PII-free routing data we file under the SESSION the student is joining so the teacher's monitor/results can later (a) resolve every Schoology student's name ON READ via NRPS, (b) filter by the Schoology section, and (c) push grades back to the gradebook. Specifically we persist: • lti_session_memberships/{sessionId}/contexts/{contextId} — the context's NRPS `context_memberships_url` (a service endpoint, never a name/email). Keyed by sessionId (not the recyclable join code) so a recycled code can never leak one teacher's roster to another: the resolver reads only its own session's contexts and is gated on session ownership. • On the session doc itself (denormalized, idempotent): - classIds ← ∪ 'schoology:<contextId>' so students of every linked section pass the rules class-gate (the deep-link only knows the section it was attached from). - periodNames ← the Schoology section title (so the class filter shows the section instead of "No classes" — the analogue of a roster name). Skipped/removed when the section is linked to a class already on the session, so a roster + its linked section count once. - classPeriodByClassId ← { 'schoology:<contextId>': <section title> } so the SSO join resolves each student's period the same way the ClassLink path does. - ltiAttachment ← { resourceLinkId } so the dashboard Results view can push AGS grades (the resource-link id is only known server-side, at launch). - ltiNrps ← routing flag: the monitor calls the NRPS name resolver only for flagged sessions. • For a quiz, periodNames/classIds/classPeriodByClassId are ALSO mirrored onto the archive doc (`users/{teacherUid}/quiz_assignments/{sessionId}`) so the QuizManager card shows the section with ZERO extra client reads (the archive is already streamed) — matching how the Classroom path stores it there. All the writes above are committed in a SINGLE batch so the membership URL and the `ltiNrps` flag can never desync (a half-write would leave names silently unresolvable — the membership filed but the monitor never told to resolve it). Section TITLES are class/section names (e.g. "Math 7"), NOT student PII — the Google Classroom path already stores the equivalent roster names. No student name or email is ever written. Quiz vs Video Activity: a quiz deep-link carries a join CODE plus the signing teacher's uid, so we resolve the session by code among that teacher's sessions (older links without the uid: see quizLinkOwner). A video-activity deep-link carries the session id directly (the session already exists at attach time), so we file under it. Admin-SDK only; `firestore.rules` denies all client access to the membership tree. Best-effort throughout: a failure here NEVER blocks the student.

## `functions/src/lti/serviceEndpoints.test.ts`

- **lti-bearer-redirect**: Regression (#2433 round-3 review): postScore's isRedirect signal was computed but never threaded through GradeResult — a future retry keyed on status:0 would have retried a redirect attack, resending the bearer token toward the redirect target on every attempt.
- **lti-dual-uid-alias**: A student whose section is linked launches under their ClassLink uid, so their response doc is not keyed by the sub-derived uid NRPS yields. The resolver must emit both, or the monitor renders them as "Student".
- **lti-name-gate**: Tests for the teacher-side LTI service callables: ltiResolveNamesForAssignmentV1 — NRPS name resolution. The security-critical invariant is the gate: names go ONLY to the teacher who owns the session. Also pins that members map onto the SAME pseudonym uid that keys the response docs (`ltiStudentUid`). ltiPushGradesForAssignmentV1 — AGS grade push from the dashboard, gated on session OWNERSHIP (not a launch-minted token). Pins the gate + that the resource link is taken from the session's server-captured `ltiAttachment` (never the client) and each score is clamped to [0, maxPoints]. ltiSignDeepLinkResponseV1 — signs a tool-signed LtiDeepLinkingResponse. Gated on the caller being a signed-in teacher (Regression: this callable was `invoker: 'public'` with NO `request.auth` check at all, unlike its siblings above — any unauthenticated caller could mint a signed deep-link response for an arbitrary Schoology return URL). The session-gated two are `kind`-aware (quiz_sessions vs video_activity_sessions).

## `functions/src/lti/serviceEndpoints.ts`

- **lti-pii-logging**: PII-free diagnostics: counts only, never names.
- **lti-class-id-namespace**: Alias every name onto the student's BRIDGED uid too. A student whose section is linked to a ClassLink class launches under their ClassLink pseudonym (classlinkBridge.ts), so their response doc is NOT keyed by the sub-derived uid this map was built with — and the ClassLink name resolver can't reach them either, because a Schoology-created session's classIds hold `schoology:<contextId>`, not a real ClassLink class id. Without this alias every bridged student renders as "Student". The bridge docs hold only pseudonym-to-pseudonym mappings, so no PII is read here. Counted BEFORE aliasing: the alias adds a second key per bridged student, which would silently inflate the member count in the diagnostics below.
- **lti-names-all-failed**: If EVERY context with a URL failed, this is a real NRPS outage (scope denied on the membership endpoint, expired/invalid URL, platform down) — NOT the benign "no LTI students" case (which already returned {} above when there were no contexts). Throw so the client's catch fires (observability + cache eviction → retry on the next monitor open) instead of silently rendering every student as "Student", which is byte-identical to an empty resolve.
- **lti-session-ownership**: SECURITY GATE: the caller must own the session. Same opaque error for "no session" and "not your session" so we don't reveal session existence.
- **lti-pii-in-memory**: ── ltiResolveNamesForAssignmentV1 ────────────────────────────────────────── Teacher-side name resolution for Schoology students — the NRPS analogue of `getPseudonymsForAssignmentV1` (the ClassLink resolver). Given a quiz session the caller TEACHES, fetch the persisted NRPS membership URL(s) for that session, mint an NRPS-scoped service token, GET the membership roster(s), and map each member's LTI `sub` → the SAME pseudonym uid that keys the response docs → their name. Names are returned to the teacher's browser and NEVER persisted (mirrors ClassLink: nothing about a name comes to rest in Firestore). Gated on session ownership, so a teacher only ever resolves their own session's contexts.
- **lti-line-item-trust**: The resource-link id is derived from the session's server-captured LTI attachment — never trusted from the client — so a teacher can only ever push to the line item their own Schoology launch created.
- **lti-push-ownership**: SECURITY: gated on session OWNERSHIP — the teacher pushes from the dashboard Results view, signed in with their own SpartBoard account (same model as the NRPS name resolver). Mirrors getPseudonymsForAssignmentV1: require a verified district teacher token, then verify the caller teaches the session below. No launch-minted credential needed.
- **lti-ags-ssrf-redirect**: True when the failure was the SSRF guard refusing a redirect, distinct from an ordinary platform error — caller-visible so any future retry logic keyed on status:0 can exclude this case explicitly (retrying would resend the bearer token toward the redirect target).
- **lti-deeplink-auth**: SECURITY: the picker only calls this after Google/Firebase sign-in (LtiDeepLinkPicker gates on `teacherReady`) — require and validate auth the same way as the sibling callables, or any unauthenticated caller could mint a tool-signed deep-link response for an arbitrary Schoology return URL.

## `functions/src/lti/stores.ts`

- **lti-stores-replay**: Schoology LTI 1.3 — single-use, TTL'd Firestore stores. Two server-internal collections (Admin SDK only; client read/write denied by rules): • lti_oidc_state/{state} — binds the OIDC `nonce` to a launch across the login-init → callback hop, WITHOUT a third-party cookie (the iframe blocks them). • lti_launch_codes/{code} — a one-time handoff of validated launch claims from the server-side callback to the SPA route (exchanged via the ltiExchange callable). Each doc carries BOTH: • `expiresAt` — a Timestamp, for a Firestore TTL policy to sweep stale docs. • `expiresAtMs` — the same instant as a number, for the in-code expiry guard (keeps this logic free of Timestamp deps, so it's trivially unit-testable). Consumption is a transaction (atomic read+delete) so a captured value can never be replayed; the in-code expiry check is defence-in-depth on top of the TTL sweep.

## `functions/src/lti/taughtClasses.ts`

- **lti-taught-classes**: Which ClassLink classes the LTI link callables may act on: server-held sources only, never roster docs.

## `functions/src/lti/toolColumnEndpoints.ts`

- **lti-course-link-trust**: Schoology LTI 1.3 — callables for SpartBoard-created gradebook columns (docs/plans/shipped/SCHOOLOGY_TOOL_COLUMNS.md D4–D8, D12–D14). ltiToolColumnCategoriesV1 — each target section's categories, column state and default pick ltiCreateToolColumnCategoriesV1 — create categories in a section that has none ltiPushToolColumnV1 — create/update the column and write changed cells ltiDeleteToolColumnsV1 — remove an assignment's columns from Schoology Target sections are always derived server-side from the caller's own lti_course_links, never taken from the client.

## `functions/src/lti/toolJwks.ts`

- **lti-jwks-rotation**: AUTO-GENERATED by scripts/lti-keygen.mjs — PUBLIC key material only (safe to commit). The matching private key lives in Secret Manager secret LTI_TOOL_PRIVATE_KEY. Served at https://spartboard.web.app/.well-known/jwks.json by the ltiJwks function. Rotation: re-run `node scripts/lti-keygen.mjs <new-kid>`, add a new secret version, and APPEND the new key to the `keys` array (keep old keys until in-flight JWTs expire).

## `functions/src/mcp/apps.ts`

- **mcp-card-cache**: A page without the marker (live app older than this code, or the SPA fallback) is served but not cached.
- **mcp-card-cache**: Present only in the card page, so the SPA fallback is never cached as the card.
- **mcp-preview-uri-cache**: Bump the suffix when the page changes shape, so Claude never pairs new data with a cached old page.

## `functions/src/mcp/authorizeCallables.ts`

- **mcp-view-as**: A View as session never mints a grant for the account it is viewing.
- **mcp-oauth-redirect**: Never redirect to a URI the client did not register: that would be an open redirect. Any-port loopback matching applies only to CIMD clients; registered clients keep exact match.

## `functions/src/mcp/boardEngine.gen.ts`

- **board-layout-constants-mirror**: Mirrors utils/layoutMath.ts SNAP_LAYOUT_CONSTANTS and the fixed app chrome measured in docs/plans/shipped/AI_BOARDS.md.

## `functions/src/mcp/boardShare.ts`

- **board-share-copies**: A View-Only copy is removed when its share ends; a guest's ended copy is theirs once the share is gone.
- **linked-collection-edit-rule**: Same rule as canEditLinkedCollection in utils/linkedCollectionSync.ts.

## `functions/src/mcp/boardStore.ts`

- **mcp-board-partial-read**: False when get_board showed this setting cut down, so Claude can't send a whole replacement for it.
- **mcp-student-state**: Student, class and session state; Claude never sees or writes it (D18).
- **board-pii-scrub**: Pulled from Drive at load and scrubbed before Firestore (utils/dashboardPII.ts); never shown even if a stale doc has them.

## `functions/src/mcp/boardWrite.ts`

- **mcp-student-state**: Scoreboard teams that are a class's students or groups; get_board never shows their real names.
- **mcp-board-partial-read**: Settings get_board showed cut down can't be replaced whole: Claude would drop what it never saw.
- **mcp-student-state**: Claude's value with the student state get_board never showed taken from the stored value (list items matched by id), or zeroed on new items.
- **mcp-student-state**: Class-based widgets use the class picked in SpartBoard; Claude never sets one (D18).

## `functions/src/mcp/cimd.ts`

- **mcp-cimd-ssrf**: The metadata documents Claude publishes; any other path on a Claude host is never fetched.

## `functions/src/mcp/codes.ts`

- **mcp-auth-code-single-use**: Deletes the code whatever happens next, so a code can never be redeemed twice.

## `functions/src/mcp/config.ts`

- **mcp-gemini-redirect-path**: Gemini custom MCP relay; underscores keep it apart from /r/<project-id> account linking (project ids can't hold them).
- **mcp-issuer-origin**: Public origin, pinned per project so a forwarded Host header can never change the issuer (CC-D13).

## `functions/src/mcp/flashcardStore.ts`

- **flashcard-check-fix**: A swap or a side cleared is a new card, not a fix, so it never reaches a Check.
- **flashcard-revoke-order**: A revoke deletes the snapshot first, so a missing one must not be re-created from a stale read.

## `functions/src/mcp/glAnchorRequests.ts`

- **gl-anchor-requests**: Context, status and firstSeenAt only on create, so a stored note is kept and a PR-open or rebound item is never reopened.

## `functions/src/mcp/glCreate.ts`

- **firestore-undefined-fields**: The stored set; undefined fields are left out because Firestore refuses them.

## `functions/src/mcp/glTools.ts`

- **gl-optimistic-concurrency**: Fails if the set changed since it was read, so a Studio save in between is never overwritten.
- **gl-revision-slides**: Slide fields an update may change; never snapshotted, so a restore keeps the current slides and the files behind them.
- **gl-district-isolation**: Another district's set reads as missing, as the Studio's library never lists it.
- **gl-step-media-trust**: Step media that points at files the set owns; carried from the stored step, never taken from Claude.

## `functions/src/mcp/grants.ts`

- **mcp-grant-rotation**: Retries must not move the anchor, or a replayed old token could keep the window open forever.
- **mcp-grant-revoke**: A revoked grant is never revived, so tokens minted before a Disconnect stay dead.
- **mcp-grant-race**: One transaction, so two simultaneous first exchanges can't each create a grant.

## `functions/src/mcp/managedAuth.ts`

- **managed-auth-replay**: 9. Replay, last, so a refused assertion never burns its jti.
- **mcp-cimd-ssrf**: Client lookup only after the signature, so unsigned requests never trigger a CIMD fetch.
- **managed-auth-issuer**: Only switched-on orgs count, so a switched-off copy of another org's issuer can't block it.

## `functions/src/mcp/oauth.test.ts`

- **oauth-replay-timestamp**: Replaying it again later must not ride the retry's timestamp.

## `functions/src/mcp/oauthEndpoints.ts`

- **mcp-cimd-ssrf**: Verify first: a slow or failed CIMD fetch must not burn the code.

## `functions/src/mcp/pictureSweep.ts`

- **mcp-picture-sweep**: Daily trash of week-old pictures teachers shared with Claude, before the doc TTL drops the only pointer to them.

## `functions/src/mcp/pictureUploads.ts`

- **mcp-picture-ticket**: Counted only once the picture is valid, in a transaction so parallel posts can't pass the cap.
- **mcp-picture-ticket**: Uploads one ticket allows, so a leaked ticket can't fill a Drive.

## `functions/src/mcp/quizStore.ts`

- **quiz-district-origin**: District library origin, mirroring utils/districtLibraryOrigin.ts: it only grows, so a rewrite never clears it.
- **quiz-order-mirror**: Mirrors quizOrder in utils/questionBanks.ts for question entries: drops removed ids, appends new ones last.
- **quiz-paper-lettering**: Same options as the paper: keep its lettering. Different options: the paper no longer describes them.

## `functions/src/mcp/resultsTools.ts`

- **mcp-results-privacy**: Shapes the aggregate for Claude: counts and percents only, never a student or a typed answer.

## `functions/src/mcp/seatingRoom.ts`

- **mcp-student-state**: What get_board_guide tells Claude about building a room (furniture only, never students: D18).

## `functions/src/mcp/seatingRoomTools.ts`

- **seating-room-preserve**: Every entry of the saved list as stored, so a write keeps ones this tool can't read.

## `functions/src/mcp/sketchTools.test.ts`

- **mcp-sketch-privacy**: The whole Sketch goes to the canvas only, never into Claude's reply.

## `functions/src/mcp/sketchTools.ts`

- **sketch-style-injection**: Values Unpack measured from a real widget: one bracketed value, never a URL or a second declaration.

## `functions/src/mcp/sketchTypes.ts`

- **sketch-style-classes**: D19: every style value is real Tailwind classes (space-separated where one isn't enough), never a raw colour or pixel value.

## `functions/src/mcp/toolKit.ts`

- **mcp-paging-cursor**: Newest-first page of a collection filtered in memory. The cursor is "<updatedAt>:<docId>" so equal timestamps never drop a doc, and at most 200 docs are read per call.

## `functions/src/mcp/tourCopy.ts`

- **tour-copy-guard-parity**: Mirror of copyProblem in scripts/widget-grader/static/copyGuard.ts, which functions can't import; tests/tourCopyParity.test.ts keeps them equal.

## `functions/src/mcp/tourPictures.ts`

- **mcp-picture-ticket**: Uploads one ticket allows, so a leaked ticket can't be replayed without limit.

## `functions/src/mcp/webTourFixes.ts`

- **web-tour-fix-privacy**: Claude never reads a check's new page words, only the site's own clues.
- **web-tour-fix-privacy**: Must match runFixClues in components/tours/web/fixClues.ts (without a roster): page words only from the step's own clues, never a page title.

## `functions/src/mcp/webTourTools.test.ts`

- **web-tour-fix-privacy**: A teacher's page words and title never reach Claude: the step's own words stay (C15).

## `functions/src/mcp/webTourTools.ts`

- **web-tour-revisions**: The editor's sweep and publish can't read Claude's revisions, so the draft lists what they still need.
- **web-tour-optimistic**: Saves a new title and steps (and any goal or start page), keeping the old version as a revision; fails if the draft changed since it was read. Step-list revisions keep every step whole.
- **web-tour-clue-mirror**: Mirrors UNSTABLE and the 80-character cap in extension/src/playback/clues.ts: the recorder drops these, so playback never matches them.
- **web-tour-url-student-data**: The page a written step plays on, origin lowercased; refuses anything the extension's matcher can't use or that holds student data.
- **web-tour-fix-privacy**: Never a page title: it can name the student whose page it was.
- **web-tour-fix-privacy**: A step as Claude sees it: words, action, address, the readable clues, the admin's note and any suggested fix; never the CSS or box.
- **web-tour-fix-privacy**: The clues Claude may read: never the CSS path or the box.

## `functions/src/pronunciation/cmudict.ts`

- **pronunciation-cmudict-role**: English cross-check against CMUDict (BSD-2-Clause, functions/data/cmudict); never a reference source, only a second opinion.

## `functions/src/schoology/restClient.ts`

- **schoology-path-injection**: A dot-only id would resolve as a path segment (`..`), so it can't be one.
- **schoology-grade-overwrite**: Text such as EX stays non-null so Missing never overwrites a teacher's mark.
- **schoology-secrets**: Schoology REST API v1 client: grading categories, column categories and exception flags, which AGS can't reach. Two-legged OAuth 1.0a with a PLAINTEXT signature over HTTPS, against one hard-coded host. Never log the key, a signed header, or a response body (they hold student grades).

## `functions/src/supportStaff/accommodations.test.ts`

- **staff-teacher-impersonation**: Staff can't pose as the teacher by leaving teacherUid out.

## `functions/src/supportStaff/accommodations.ts`

- **accommodation-precedence**: S15: a carried-in roster default never beats a setting the student-wide set already holds.

## `functions/src/supportStaff/adminRoute.ts`

- **oneroster-filter-injection**: Letters, spaces, apostrophes and hyphens only, so the OneRoster filter can't be broken out of.
- **caseload-grant-precedence**: A teacher-added grant wins and a declined or self-removed admin grant stays; last year's doc counts as absent.
- **classlink-empty-list-trust**: An empty class list is only believed when ClassLink no longer knows the student.
- **caseload-outage-no-prune**: Brings one caseload entry's admin grants in line with ClassLink. Throws before any write when a lookup fails, so an outage never prunes.

## `functions/src/supportStaff/adminRouteCallables.ts`

- **teacher-lookup-prune**: Only a missing account means "no teacher"; any other error must not prune.
- **nightly-sync-checkpoint**: Save the nightly refresh's place this often, so a timeout never repeats the slice.
- **admin-list-cursor-sealed**: A building admin's list cursor is sealed, so it never names an entry outside their scope.

## `functions/src/supportStaff/callables.ts`

- **grants-on-class-delete**: Grants on a deleted class go with it (S13: the teacher can't see or remove them any more).

## `functions/src/supportStaff/caseload.ts`

- **caseload-student-key**: Stands in for the student's uid in a caseload session view, so staff never see it.
- **response-fields-allowlist**: What the shared answer view reads; a join PIN, device signals and recordings never leave the server.
- **caseload-session-lookup**: This school year's sessions, found through the teacher's assignment docs so old history is never read.

## `functions/src/supportStaff/caseloadCallables.ts`

- **caseload-extra-pick-rule**: The shared drilldown grades from the question, so it carries the extra-pick rule.
- **names-never-stored**: Names from ClassLink at read time (mock-class students from their email); never stored.

## `functions/src/supportStaff/grants.ts`

- **lazy-feature-grant-import**: Lazy: featureGrant pulls heavy deps a staff callable otherwise doesn't need.

## `functions/src/supportStaff/notes.ts`

- **support-note-batch-order**: Replies go first, so a failure part way never leaves replies without their note.
- **support-note-drive-file-ownership**: The writer swaps their note's text for a new file in their own Drive; the old file is theirs to trash.
- **support-log-no-content**: C21: the log says a note was written, never what it says.
- **names-never-stored**: A person's display name at read time; never stored.

## `functions/src/supportStaff/notesCallables.ts`

- **support-note-no-log**: Never logs or caches the text.

## `functions/src/supportStaff/now.ts`

- **now-fair-cap**: Takes rows a student at a time in turn, so the cap never leaves a student with nothing.
- **now-row-cap**: Reads per call stay bounded however many old assignments were never ended.

## `functions/src/supportStaff/paperCopyBatch.ts`

- **paper-copy-field-allowlist**: Every field a staff copy may carry; a key, a teammate stamp or a review never rides along.

## `functions/src/supportStaff/progress.ts`

- **html-tag-strip-loop**: Drops tags until none are left, so a split tag can't survive one pass.

## `functions/src/supportStaff/rosterRow.ts`

- **roster-row-pii**: Finds the row ClassLink linked to this student; pin and email never leave this file.

## `functions/src/supportStaff/run.ts`

- **paper-copy-context-no-key**: C7: the print context for one student's paper copy, from the copy students are served (never the key).
- **let-in-pass-class-state**: A Let in pass for this one student when their Class is not open; the Class's own state is never changed (C8).

## `functions/src/supportStaff/runCallables.ts`

- **view-as-readonly-writes**: Saving the printed copy writes the teacher's stack and a record entry, so read-only View as can't call it.
- **start-lookup-error-retry**: A lookup error throws so the student retries; only a missing account counts as "can't start".

## `functions/src/supportStaff/shared.gen.ts`

- **support-note-pointer-no-text**: `support_notes/{autoId}`: functions write it and clients never read it. No note text, title or name (C15).
- **firestore-doc-id-slash**: Firestore doc ids can't contain "/"; these ids never hold one.
- **audit-detail-no-pii**: Short machine detail (changed setting keys, question id); never names or free text.
- **support-note-text-in-drive**: C15: one pointer per Support note or reply. The text is a file in the writer's Drive, never here.

## `functions/src/supportStaff/startHold.ts`

- **start-hold-stale-doc**: The join rule reads any stored doc, so one from an earlier school year must go.
- **start-hold-teacher-gate**: Whether the quiz's teacher can see Start; a hold never bites a quiz whose teacher can't press it.

## `functions/src/supportStaff/studentVersions.ts`

- **view-as-no-freeze**: View as previews a student; it reads but never freezes their set.
- **student-versions-freeze**: The calling student's versions for one session. S18: frozen at the first call after they join, so work in progress never changes; versions saved after they joined are left out.
- **student-versions-no-recreate**: Never recreate a deleted session, and skip ones already marked.

## `functions/src/supportStaff/teacherRoute.ts`

- **roster-delete-grants**: A deleted roster takes its grants with it, so staff never keep access to a class the teacher can no longer see.

## `functions/src/utils/boundedLruMap.ts`

- **lru-undefined-key**: Use the iterator's `done` sentinel rather than checking the key for `undefined`, so eviction still fires when `K = undefined` is a legal key in the map.
