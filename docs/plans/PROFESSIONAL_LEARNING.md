# Professional Learning: staff PD, CEUs and relicensure in SpartBoard

Approved by Paul 2026-12-17 (grilling session, cloud). Phase 1 is built (PRs 1 to 5). The pilot waits on PT-471. Phase 2 (paths) is built (PRs 6 to 9). PR 10 adds connector tools for drafting modules and paths.

## Problem

The district has no single place for staff professional development. Required training (mandated reporter, data privacy, bloodborne pathogens) and relicensure clock hours are tracked on paper sign-in sheets, emailed certificates and each teacher's own uploads to Keep Certified. Staff can't see what is assigned to them, what they've finished and what they still need for renewal, and the people who run PD can't see who has done what.

SpartBoard already signs every staff member in with district Google, already lets an admin assign a single activity to staff by link (the `staff-audience` preview), and already has the activity kinds a PD module is made of. This plan adds the missing layer, a staff page with modules, paths, records and certificates, and builds it as a general assignment engine that students get later.

## Background facts (2026-12-17)

- **Keep Certified** shows no public API, bulk import or SSO, though this is unconfirmed because the vendor site was unreachable. Minnesota districts reach it through TIES (`keepcertified.ties.k12.mn.us`). A district class registered in Keep Certified posts hours to a teacher's record when the instructor takes attendance there. Otherwise teachers upload a certificate and the local committee approves the hours.
- **PELSB renewal:**
  - Tier 3 needs 75 clock hours over 3 years and Tier 4 needs 125 over 5.
  - Hours must come from at least 2 of categories A–I.
  - There are eight mandatory topics: positive behavior intervention strategies; accommodating, modifying and adapting curricula; reading preparation; early-onset mental illness warning signs; suicide prevention; English learners; cultural competency; and American Indian history and culture.
  - No state certificate format exists. Committees ask for participant, title, provider, date, hours, topic, objective and a signature or sponsor.
- **In the code today:**
  - **Assign to staff:** `AssignmentAudience = 'students' | 'staff'` (`types.ts`), `AssignAudienceSwitch.tsx`, `useStaffAudienceGate.tsx` and `StaffSignInGate.tsx`, plus `staffJoinOk` and `isDistrictStaff` in `firestore.rules`. Staff responses carry `staffEmail` and `staffName`. Staff sessions have no assignee list, due date or progress.
  - **Branching and sequencing:** none anywhere. Guided Learning is linear.
  - **Staff attributes:** members (`organizations/{orgId}/members/{email}`) carry admin-set `buildingIds` and `roleId` but no position, job title or license. ClassLink gives staff role names only. Buildings carry `type` (elementary, middle, high, other).
  - **Named grants:** follow the `tour_authors/{email}` pattern, because rules can't read `beta_grants`. Super admin is `roleId == 'super_admin'` (`isSuperAdmin()`).
  - **PDF:** there is no PDF library in the client. `utils/printHtmlDocument.ts` plus the browser's Save as PDF is the house pattern, used by paper answer sheets.
  - **Email:** Trigger Email `mail` docs, recipients checked by `functions/src/mailRecipients.ts`, patterned on `plcWeeklyDigest.ts` and `groupReminderEmails.ts`.

## Decisions

### What it is

- **L1. SpartBoard holds the evidence, and the committee grants the credit.** SpartBoard records completion, the module's hours and a certificate. Hours count only once the relicensure committee approves them in Keep Certified. SpartBoard is never the official licensing record.
- **L2. All district staff take PD here**, licensed or not: teachers, paras, office, transport, administrators. Licensure tools show only to staff who fill in a licensure profile (L19).
- **L3. Only district Google accounts.** No invited outsiders. A sub who needs required training gets a district account. Records, rules and email all rely on a proven district address.
- **L4. One shared engine, staff first.** Modules, paths, requirements, routes and progress are general assignment features with `audience: 'staff'` as their first audience. Students get paths, requirements and routes on My Assignments after a semester of staff use, planned in its own session (L35). Certificates, hours and licensure stay staff-only.

### The page

- **L5. "Professional Learning" is its own route**, loaded the way `App.tsx` loads student routes, without the board or teacher Firestore listeners. Teachers reach it from a sidebar link. Staff who never use a board reach it by bookmark or from an email link.
- **L6. Two tabs for learners: assigned work and the catalog** (L13), plus a record of everything finished (L24). Everything is searchable, filterable and sortable by the module fields in L10. A **Manage** tab shows only to Authors and Managers (L17).

### Modules

- **L7. A module is a short, ordered list of parts.** A part is either an existing activity kind (Guided Learning, Video Activity, Quiz, Writing, Mini App) or a staff part: an Event (L9), a link, an upload or a reflection. There is no new long-form editor. Authors pick activities from their own Library, as they do when assigning today.
- **L8. Requirements are optional, per part: must view, must submit, must score at least N%.** A part with a requirement must meet it before the learner moves on. Missing it means redoing that part. A module with no requirements is finished when every part is done.
- **L9. Live PD is an Event part with codes.** The presenter shows a check-in code (and QR) at the start and a check-out code at the end, and staff enter both on their phone. Attendance is the requirement. This replaces paper sign-in sheets.
- **L10. Fixed fields plus one tag list.**
  - **Fixed fields:** hours; PELSB category (A–I); mandatory topics (the eight in Background); audience (positions and building levels); format (online, in person, mixed).
  - **Tags:** a super admin keeps one shared list for everything else (subject, initiative, building goal). There are no free tags.
- **L11. Hours on the certificate are the hours the author set**, which are the hours the committee approves. SpartBoard also records time on task, which authors and Managers see as a check, never as the credited number. An author can set a minimum time.
- **L12. The feedback form is optional per module.** The author adds it as a part.

### Delivery

- **L13. Required and Catalog.** Required: assigned to positions, buildings or named people with a due date; states are Not started, In progress, Completed and Overdue. Catalog: published to everyone or a target group, started whenever the learner likes, and filtered by L10 fields and the learner's own profile.
- **L14. Required can repeat.** A required assignment repeats every year on a set date, or expires a set time after completion. It reopens for each person automatically. Each year's completion is its own record. New hires get it as soon as their member record matches the target.
- **L15. Tries are unlimited by default.** The author can set a cap and a wait between tries (for example, 3 tries, 24 hours apart). Someone who hits the cap shows as Stuck to the author, who can grant more.
- **L16. Submissions are always accepted.** No part waits for approval. The committee reviews evidence in Keep Certified.

### People and access

- **L17. Two roles, granted by super admins from one list: Author and Manager.** An Author builds modules and paths, assigns them and sees results for their own. A Manager does all of that for every module, and also keeps the tag list (L10), the catalog and the district reports (L28). Building admins see required-training completion for their building with no grant.
- **L18. Position and building come from the admin-set member record.** A new `positionId` (from an admin-kept list such as Teacher, Para, Specialist, Office, Admin) sits next to the existing admin-set `buildingIds`. Both are loaded by CSV from HR and editable in Admin Settings. Required training never depends on what staff pick for themselves. Self-reported grades and buildings (`userProfile`) only help filter the catalog.
- **L19. The licensure profile is a snapshot, private to its owner.**
  - **What staff enter:** tier, renewal date, approved hours so far (copied from Keep Certified) and which mandatory topics they've finished.
  - **What SpartBoard adds:** its own completions, shown as "submitted, pending", plus the hours and topics still needed.
  - **Who sees it:** nobody else, not Authors, Managers or admins. District reports see only counts with no names.

### Paths

- **L20. A path is a map of modules.** Modules stay reusable across paths. A path is assigned and published like a module (L13).
- **L21. Gates and routes.** Requirements (L8) are gates, and someone who misses one redoes that part. Routes never fail anyone. They send people to different modules by the score on a named part (for example, a pretest: under 80% to the full course, 80% or more to the short one) or by attribute (position, or building level: elementary to B, secondary to C). Every route leads to finishing the path.

### Records and certificates

- **L22. A record keeps a snapshot.** Each completion record and certificate keeps the module's title, hours, category, topics and objective as they were when that person finished. A printed certificate never changes. Edits apply to people who haven't finished. Someone partway through keeps the parts they've already met. A new part applies to them only if the author ticks "Require for people in progress".
- **L23. Records and the answers behind them are kept for good.** They never fall under the yearly cleanups (ADR 0010 covers edit logs, not these). A finished module can't be taken again, except a repeating one (L14). Uploads stay in the staff member's own Drive.
- **L24. Certificates exist for every module and every path.**
  - **Contents:** participant, title, provider ("Orono Public Schools"), date, hours, PELSB category and topics, objective, and the author's name and title as sponsor.
  - **Check page:** a short code and QR open a public page that confirms the certificate is genuine and shows those fields only, never any answers.
  - **PDF:** printed through `printHtmlDocument`.
- **L25. A "Copy for Keep Certified" button** copies the submission fields (title, dates, hours, category, topics, objective) so the staff member's upload takes one step.
- **L26. Automatic Keep Certified submission waits.** We're not contacting the vendor or TIES for now. If an import or API turns up later, it becomes its own phase.

### Building and reporting

- **L27. Authors work on the Manage tab of Professional Learning**, not in Admin Settings, because most Authors aren't admins. It holds their modules and paths, the path map editor, assigning, and each module's Assignment page, built from the Quiz monitor and results pieces (`.claude/rules/assignment-shells.md`). Admin Settings keeps only the role list, positions and tag list.
- **L28. Reports:**
  - **Module:** assigned, started and finished; score spread and per-question results from the Quiz results pieces; time on task against set hours; feedback averages. L36 narrows this.
  - **Path:** how many people reach each module, where they stall, and how routes split.
  - **District (Managers only):** hours delivered, required-training completion by building and position, and how many staff still need each PELSB topic (counts only, L19).
  - **Export:** any report or completion list goes out as a Google Sheet.
- **L29. Reminders.** Staff get one email when work is assigned, a weekly digest of anything open, and one reminder 3 days before a due date, all through the existing `mail` pattern. Managers and Authors can send a reminder to everyone not finished.

### Existing pieces

- **L30. The `staff-audience` preview is folded in.** Assigning a single activity to staff becomes a one-part module behind the scenes, so it shows on Professional Learning with a record, due date and progress. The Students/Staff switch stays in the assign dialog. There is one staff system, not two.

### Rollout

- **L31. One `professional-learning` preview flag** (`GlobalFeature`, `defaultAccessLevel: 'admin'`, `stage: 'preview'`, `afterLaunch: 'keep'`), added to `functions/src/featureMissingDoc.ts`. It gates the sidebar link, the route, the Manage tab and the Admin Settings pieces. All admins pass it, not only Paul.
- **L32. A named pilot.** A short Beta list adds a few Authors and one small group of learners (for example, the tech team or one building) for one real module before anyone else sees it. Learners need the flag too, so during the pilot only pilot staff are ever assigned.
- **L33. Build order (phases below).** Each phase is usable alone, and the pilot can start after Phase 1.
- **L34. A teacher's What's New entry is written when the flag opens to everyone**, not when the code merges.
- **L35. Students come after a full semester of staff use.** Their plan is its own grilling session.
- **L36. Reports show the group, not the person (Paul, 2026-12-18).** No report tracks who was late. Scores show as aggregates only: the average, score bands and percent correct per question, hidden until 5 people have finished, as the connector's results summaries are. No report lists one person's score.

## How it works

A sketch for Phase 1's builder, who confirms each choice against the code and records any change here as a new decision.

### Data

| Collection                                 | Holds                                                                                                | Written by                                                            |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `pl_roles/{email}`                         | `role: 'author' \| 'manager'`                                                                        | super admins (rules: `isSuperAdmin()`), on the `tour_authors` pattern |
| `organizations/{orgId}/members/{email}`    | adds `positionId`                                                                                    | admins and the HR CSV import                                          |
| `organizations/{orgId}/pl_settings/config` | positions list, tag list                                                                             | Managers and super admins                                             |
| `pl_modules/{id}`                          | fields (L10), ordered parts with requirements, `version`                                             | its Author, Managers                                                  |
| `pl_paths/{id}`                            | module nodes, route edges with rules                                                                 | its Author, Managers                                                  |
| `pl_assignments/{id}`                      | module or path, `required` or `catalog`, target (positions, buildings, emails), `dueAt`, repeat rule | its Author, Managers                                                  |
| `pl_progress/{email}/items/{assignmentId}` | current module or part, tries, time on task, state                                                   | functions only                                                        |
| `pl_records/{id}`                          | completion snapshot (L22), score, hours, certificate code                                            | functions only                                                        |
| `pl_certificates/{code}`                   | public check-page fields only (L24)                                                                  | functions only                                                        |
| `users/{uid}/userProfile/licensure`        | the private snapshot (L19)                                                                           | owner only                                                            |

- **Activity parts reuse the existing staff sessions.** Assigning a module creates one staff-audience session per activity part in that kind's own collection (`quiz_sessions` and the others), so every activity keeps its own player, results and rules. A function trigger on each kind's response docs (matched by `staffEmail`) advances `pl_progress`.
- **Progress, gates, routes and records are server-written** so no client can skip a gate or mint a certificate. That also keeps the new rules small; read `.claude/rules/firestore-rules.md` for the size caps before adding them.
- **Matching targets** (L13, L14, L18) runs in a function when a member record or an assignment changes, plus a scheduled function for repeats and due dates. It writes `pl_progress` items, the same way `setAssignmentTargetsV1` writes per-student pointer docs.

### Pages

- **Route.** The route mounts the staff sign-in gate (`StaffSignInGate`) and only Professional Learning's providers. The sidebar link sits behind `canAccessFeature('professional-learning')`. Every new control gets a tour anchor (`components/CLAUDE.md`).
- **Certificates and the check page.** Certificates print with `utils/printHtmlDocument.ts`. The public check page is its own anonymous route reading `pl_certificates/{code}`.
- **Charts** reuse `components/analysis/charts/`, with their own data source, because the Analysis data layer is tied to students and Classes.

### Words to settle in Phase 1 (with the `ui-copy` skill, before any string ships)

- **N1. Settled 2026-12-17: "Part"** ("Part 2 of 5").
- **N2. Settled 2026-12-17: "Event"** for the live Part with codes.
- **N3. Settled 2026-12-17: no new word.** A Route names the Part whose score it reads by that Part's title.
- **Past due, settled 2026-12-17: "Overdue"**, not Late or Missing.
- **N4. Done in PR 1:** glossary entries for Professional Learning, Module, Part, Event, Requirement, Path, Route, Required, Catalog, Overdue, Position, Author / Manager, Certificate and Licensure profile; word list rows for Part, Event and Overdue.
- **N5.** Two ADR candidates for Phase 1: "SpartBoard holds PD evidence, the committee grants credit" (L1) and "Staff are the first audience of the path engine" (L4).

### Phase 1 build notes

Choices made while building, which change the sketch above:

- **B1 (PR 1).** Roles and settings are written by site admins (`isSiteAdmin()`), not only super admins. The settings doc is `pl_config/settings`, not an org subcollection, because the feature is Orono-only like `isDistrictStaff()`.
- **B2 (PR 2).** Activity Parts are Quiz, Video Activity, Guided Learning, Mini App and Flashcards. Writing waits until it can be assigned to staff.
- **B3 (PR 2).** A score requirement is offered only on Quiz and Video Activity, which save a percent. Guided Learning, Mini App and Flashcards take view or submit.
- **B4 (PR 2).** The Event Part waits for Phase 3 with the codes (L9); it ships in PR 16 (B26). Link, upload and reflection Parts ship now.
- **B5 (PR 2).** The tag list sits in Admin Settings beside positions, written by site admins. Letting Managers keep it (L17) comes with the Manage tab's settings later.
- **B6 (PR 2).** Modules save straight to `pl_modules` from the editor. Site admins and Managers reach every module, and an Author only their own.
- **B7 (PR 3).** PR 3 is split. PR 3a ships publishing, the Catalog, Required assignments, the learner lists and Link and Reflection Parts. PR 3b adds activity Parts, checked against the learner's real responses. Upload Parts and the minimum time came after PR 3b. An Upload Part saves the file to the staff member's own Drive, unshared, and `plProgressV1` records its id, name and size.
- **B8 (PR 3a).** A module is in the Catalog when it is published and its "Show in the Catalog" box is on. Every district staff member can open a published module. Its positions and building levels only narrow the Catalog list.
- **B9 (PR 3a).** A Required assignment lives in `pl_assignments` with positions, buildings, people and an optional due date. It reaches a named person, or anyone whose position and building both match; an empty list matches everyone, and an assignment naming nobody reaches nobody. Past the due date, unfinished work reads Overdue. Staff read only assignments that name nobody or name them; a module's editors read all of its assignments.
- **B10 (PR 3a).** Progress lives at `pl_progress/{email}/items/{moduleId}`. Only that person reads it, and the `plProgressV1` function is its only writer. The function checks that the module is published, that the person may take it, and that the Parts before it are met.
- **B11 (PR 3b).** An activity Part doesn't reuse a teacher's own staff assignment. When a module is saved as Published, `plPublishModuleV1` makes one staff session per Quiz or Video Activity Part, owned by `pl:<moduleId>` instead of the author, and records it in `pl_sessions/{moduleId}`. The editor loads each activity from the author's Library and sends it with its answer key; the key goes where the existing scorers already read it. A Part whose activity changes gets a new session; old sessions stay open.
- **B12 (PR 3b).** A Part with a Submit or Score requirement is finished by `plProgressV1` reading the person's own response on that session and scoring it with the gradebook scorer. The module page checks when the person comes back from the activity tab, and a Check my work button checks on demand. A score requirement waits while any answer needs grading.
- **B13 (PR 3c).** Guided Learning, Mini App and Flashcards Parts get staff sessions the same way. The gradebook skips these kinds' ordinary sessions, so a Submit requirement reads each kind's own field: Guided Learning's finish time, or a Mini App or Flashcards submission time. A Flashcards Part with Must submit opens as a self-rated Check; otherwise it opens as Study. Changing that requirement makes a new session. Each Part's entry in `pl_sessions` is written with its session, so a failed save leaves nothing unlisted; two saves at the same moment can still make a spare session that staff never see.
- **B14 (PR 4, server).** The Part that finishes a module writes its `pl_records` doc and its `pl_certificates/{code}` doc in the same transaction as the progress, so each completion makes exactly one of each. The code is 12 letters from an alphabet without 0, O, 1, I, L or U. The participant is the staff member's Google name. The sponsor is the module's author name; the author's job title waits until member records hold one. The record's score is the mean of the module's scored Parts.
- **B15 (PR 4, screens).** The Completed tab lists the person's records, not their progress, so a module that is edited or unpublished later still shows as it was. Each row has Certificate, which prints through `printHtmlDocument`, and Copy for Keep Certified, which copies the upload fields one per line. The certificate shows the code but no QR yet, because the check page comes in Phase 3.
- **B16 (PR 5).** Assign to staff has no target list: any district staff member with the link joins. So a teacher's new staff session becomes a one-part module, `pl_modules/staff-<kind>-<sessionId>`, published but not in the Catalog, owned by the teacher and marked `staffLink` so any district staff member may take it. Its one Part points at that same session, so the assign dialog and the players are unchanged. The Part asks for a submission where the session takes one, and otherwise for opening it. A trigger on each kind's response docs records the Part once a staff member's work is in (a quiz once it is submitted), for any session a module owns, so the record and certificate land on the Completed tab without a visit to the module page. Student responses carry no `staffEmail` and return before any read. The teacher can open the module in Manage to add hours and a category, or assign it with a due date.

- **B17 (PR 6).** A path is a `pl_modules` doc with `type: 'path'`, so it reuses that collection's rules, assignments (`moduleId` is the path id), progress, records and certificates with no rules change. It stores `nodes` in display order, the first one the start, and `moduleIds` for the server's lookup. Each node names one module and a `next`: go to a later node or finish, route by a scored Part's percent, or route by position or building level, each with an Otherwise. Routes only lead forward, and a module appears once per path. A missing score takes Otherwise. Path hours may be 0. Completion is worked out by walking the nodes from module progress and the member's position and building levels (`config/professionalLearningPaths.ts`). The editor draws the path as a map from Start to Finish, each module one row below every module that leads to it, with each route labelled on its line. Selecting a card opens its module and route in a side panel, and the path's own fields sit on a Details tab.
- **B18 (PR 7).** `plProgressV1` lets a learner take any module on a published path that reaches them, by assignment or the Catalog. That module's progress has no assignment id. When a module is completed, the server walks each such path (`functions/src/plPathLogic.ts`, kept equal to the client walk by a parity test). A finished path writes its own progress, record and certificate once. The record and certificate carry `kind: 'path'` and the route's module titles. Their hours are the path's own hours, so module hours are not counted twice. Calling `plProgressV1` with a path id finishes a path whose route is already done, such as one assigned after its modules. A failed path completion is logged and retried that way. Deleting a module names the paths that use it.
- **B19 (PR 8).** Paths sit with modules in Required, Catalog and Completed, marked as a path, and open at `?path=` on the page. A module opened from a path adds `?module=`, and Back returns to the path. The path page draws the same map with the learner's route done, the module to open next, what can still come and what the route passed by. Position and level routes are decided from the member record, so only a score route shows both ways ahead. A path is In progress once any of its modules is started, and Completed only once its record is written. A route finished before the path reached the learner asks the server for the record when the path opens. A path certificate adds an Includes line with the route's modules.
- **B20 (PR 9).** Authors build a path on the map alone, since most will not be technical. Every line has a + that puts a module there, Start and Finish lines included. Removing a module joins the lines around it; removing a split asks which route to keep and names what goes with the others. Order comes from the routes, so there is no move up or down and no route can lead back. Splitting a module makes its routes on the map, joined where the module led, and each route's + fills it. Every change can be undone (Ctrl+Z, Ctrl+Y), and a change that drops modules says so with an Undo. Lines read in plain words: "Scored 80% or more", "Elementary staff", "Everyone else".
- **B21 (PR 10).** The SpartBoard connector drafts modules and paths for Authors and Managers (`functions/src/mcp/learningTools.ts`). The server checks the flag and the role, and an Author reaches only their own work, as the rules do (`functions/src/plRoles.ts`). Claude writes drafts only: no publish, assign or delete, since publishing makes staff sessions from the author's own Library. An activity Part must name an item in the caller's Library. Paths come in as steps with plain routes and pass the same checks as the map, and `tests/config/professionalLearningAuthoringParity.test.ts` keeps the server's docs readable by the client.
- **B22 (PR 11, 12).** Reports come from `functions/src/plReports.ts`, for the module's or path's editors only, never from a View as tab. Progress is found with one collection-group query on `items` by module id, kept to docs under `pl_progress`. A path report walks each person's route with the same walk as the server's path completion: everyone assigned, plus anyone who started the first module. The map then shows each module's "finished of reached" and each line's count. Counts carry no names, and score results stay hidden under 5 (L36). Export to Sheets writes a new sheet in the editor's own Drive.
- **B23 (PR 13).** Managers and site admins get a Reports tab with the district report (`functions/src/plDistrict.ts`). It covers one school year at a time, from July 1. Hours sum every record's own hours, so a path's record adds only the path's own hours. A person counts in each of their buildings, and anyone with no member record or building is grouped as No building or No position. Required training means any module or path with an assignment, shown as finished of assigned, and opens to the same counts by building and position. No name appears anywhere in it.
- **B24 (PR 14).** A building admin (an active `building_admin` member of the district) gets the same Reports tab with no role, titled Building report. It holds only required training, counting only staff in their own buildings (legacy building ids included), and lists only those buildings. It has no hours. Someone who is also a Manager or site admin sees the district report.
- **B25 (PR 15).** The check page is `/learning/check/<code>`, anonymous and outside the flag, since anyone a staff member hands a certificate to must open it. It reads `pl_certificates/{code}` (public get, as in Phase 1) and shows only the printed fields. A typed code is read without case, spaces or dashes, and a code the server could never make is not looked up. The printed certificate adds a QR code and the check link under its code; the QR picture comes from the same service as the board's QR codes.
- **B26 (PR 16).** An Event Part has a When and where line and Must attend as its requirement. Its module's editors open Event codes from the Manage tab: a six-letter check-in code and check-out code with a QR each, kept server-only in `pl_event_codes/{moduleId}` and made by `plEventCodesV1`. New codes replace both; anyone already checked in stays checked in. The QR opens the module with the code filled in. `plProgressV1` takes the typed code: the check-in code records the time in the progress doc's `checkedIn`, and the check-out code finishes the Part only after a check-in. An Event is never locked behind earlier Parts, since it meets on its day, but its requirement still gates the Parts after it. The connector can draft Event Parts.
- **B27 (PR 17).** The UI says attempts, never tries, as the copy guard requires. A score Part can cap attempts (1 to 5, or unlimited) and set a wait after a missed score (1 to 72 hours). `plProgressV1` reads the quiz or video's own attempt number and submit time. A missed score on a capped Part is kept in the progress doc's `attempts` as the attempts used and when the last one failed, and the same submission is counted once. An attempt past the cap is refused as out of attempts, and one submitted before the wait ends doesn't count. The learner sees Attempt 2 of 3 and when the next attempt opens; out of attempts, they see who to ask. The module report shows only a count of people out of attempts, in line with L36, and its editors give one person another attempt by typing their email (`plGrantAttemptV1`). The connector can set both limits.
- **B28 (PR 18).** A module assignment can repeat every year on a date, or 1, 2, 3 or 5 years after finishing; paths don't repeat yet. Renewal is worked out when progress is read, so no scheduled function reopens anything. A completion counts until the first reopen date after it; past that, the module reads as Not started for that person, with a due date the same distance after the reopen date as the first due date was after the assignment. `plProgressV1` starts a fresh progress doc on the next Part, and the earlier record and certificate stay, so each cycle has its own record (L23). The module and district reports count a lapsed completion as not finished. New hires get a repeating assignment the same way as any other, as soon as their member record matches.
- **B29 (PR 19).** Reminder emails go through the `mail` collection with one fixed id per email, so a retried run never sends twice. The assigned email goes when the assignment is made. A daily 7:00 AM run sends the 3-days-before reminder and, on Mondays, the weekly digest of open work. The "Email a reminder" button on a module report reaches each assigned person who hasn't finished, at most once a day each. Every email goes only to people the `professional-learning` flag lets in, so while it is admin-only only admins get them. A nested preview flag, `pl-reminder-emails` (Previews > Professional Learning: reminder emails), turns all of these emails on or off and hides the button; a person needs both flags to get mail. Paths get no emails yet. Before any email, the same run settles modules held by a minimum time: one whose time has passed is completed with the code the learner's open uses, and one that gained a Part loses its hold and counts as open work. It does this only for current staff who still have the module and the `professional-learning` flag. `pl-reminder-emails` doesn't affect it. A collection-group index on `items.completesAt` serves the lookup.
- **B30 (PR 20).** The licensure profile lives at `users/{uid}/userProfile/licensure`, which the existing owner-only rule already covers, so no rules change. It holds tier, renewal date, approved hours, the date those hours were last changed and the topics marked done. The Completed tab shows it as a License renewal card: SpartBoard records inside the renewal window (3 or 5 years before the renewal date) finished after the approved hours were last changed count as "Submitted, pending". The Catalog's topic filter adds "Topics I still need". The profile also stores the owner's email and a `plLicensure` marker so the district report can count, per topic, how many current staff still need it; counts show once 5 staff have a profile, and building admins don't see them. A collection-group index on `userProfile.plLicensure` serves that query.
- **B31 (PR 21).** A Feedback form Part holds 1 to 10 statements that staff rate from 1 (Strongly disagree) to 5 (Strongly agree). Its requirement is Must submit, and every statement needs a rating. `plProgressV1` saves the ratings with the person's own progress, which only they can read, so there's no rules change. They never go on the record or certificate. The module report shows one average per statement and how many people answered, with no names. Someone who loads the report before and after a single new submission can still work out that person's ratings from the change in the averages. It stays hidden until 5 people have answered, and so does any one statement fewer than 5 have rated, such as one added later (L36). Averages come from each person's current progress, so a repeating module's earlier ratings drop out when that person starts again. The connector can draft Feedback forms.

## Phases

1. **Core loop.**
   - Flag (L31) and roles (L17).
   - Positions on members, with the CSV import (L18).
   - Linear modules with parts and requirements (L7–L12).
   - Required and Catalog delivery (L13).
   - The Professional Learning page and Manage tab (L5, L6, L27).
   - Records with snapshots (L22, L23).
   - Module certificates and Copy for Keep Certified (L24, L25).
   - Folding in `staff-audience` (L30).

   The pilot starts here (L32).

2. **Paths:** the map editor, gates and routes (L20, L21), path certificates.
   - PR 6: the path model, the Manage path editor and map, assigning a path.
   - PR 7: the server lets a learner take a path's modules, and records a finished path with its certificate.
   - PR 8: the learner's path page, path rows in Required and Catalog, and path records on the Completed tab.
3. **Licensure and upkeep:**
   - Licensure profile and its filters (L19): PR 20.
   - Repeats (L14): PR 18.
   - Tries cap and Stuck (L15): PR 17.
   - Reminders (L29): PR 19.
   - Event part with codes (L9): PR 16.
   - The public check page (L24): PR 15.
4. **Reports and exports (L28, L36).**
   - PR 11: the module report. A server function counts assigned, started and finished, and sums up each scored Part's results the way the connector's results tools do. It opens from a published module on the Manage tab, with Export to a Google Sheet.
   - PR 12: the path report, drawn on the map: how many people reach each module, where they stop, and how routes split.
   - PR 13: the district report for Managers: hours delivered and required-training completion by building and position, with Export.
   - PR 14: building admins see their buildings' required training (L17).
   - PR 21: the feedback form (L12) and its averages on the module report.
   - Waiting on other work: time on task (L11) is not recorded yet. The PELSB topic counts came with the licensure profile in PR 20.
5. **Students (L35):** separate plan.

## Paul's parts

- **Choose the pilot group and Authors** at the end of Phase 1 (L32).
- **Ask HR for a staff export** with building and position for the CSV import (L18).
- **Ask the relicensure committee** whether the certificate fields in L24 are enough for them to accept SpartBoard certificates as evidence.
- **Open the flag to Public** after testing in prod (Admin Settings > Access > Previews).
