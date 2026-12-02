# Support staff: a second adult for chosen students

Approved by Paul 2026-11-30 (grilling session, cloud). Decision record: `docs/adr/0015-support-staff-are-attached-to-students.md`. Glossary: Support staff, Caseload, Student version.

## Problem

A Sp.Ed. case manager, EL teacher, interventionist or para supports students who sit in other teachers' Classes. SpartBoard gives them nothing: every roster, assignment and response belongs to one teacher, so the classroom teacher has to hear about each accommodation some other way and type it in, and nobody but that teacher can write a modified question for a student.

Two shapes were on the table: add the person to the Class with the teacher's full access, or give them a separate caseload page. We took the per-student grant from the second and the editing power of the first.

## Decisions

### Who and what they see

- **S1. The person is "Support staff"; their page is "Caseload".** Not "co-teacher": SpartBoard already uses that for a second ClassLink teacher of a section, who sees the whole Class.
- **S2. Any district staff account can be added** (`isDistrictStaff`). There is no job-title list or case-manager role.
- **S3. Access is to students, not to the Class.** Support staff see results, responses, live progress and accommodations only for the students they are attached to in that Class. Other students in the Class are never shown, by name or by number.
- **S4. They open only work assigned or scheduled for one of their students**, served by a function from the copy frozen at assign time (`frozenDriveFileId`). They get no Drive permission on the teacher's files and never see the unassigned library.
- **S5. No board access.** A teacher who wants to show a board uses the view-only board share.
- **S6. View only on student work.** Grading, publishing scores, Reopen and the gradebook stay with the teacher. Amended 2026-12-02 by [CASELOAD_REDESIGN.md](CASELOAD_REDESIGN.md) C7 and ADR 0017: Support staff can run an assignment for one student; grading stays with the teacher.

### How they get attached

- **S7. Two routes.** A teacher adds staff to one of their Classes and ticks the students. An admin names a student once, and the staff member is attached to that student in every Class the student is in.
- **S8. The by-student route is kept current by the nightly ClassLink sync**: a schedule change adds the new Class and drops the old one with no one re-adding anything.
- **S9. The by-student route is for admins only.** District admins for any student; building admins for students in their building. Support staff can't claim their own students.
- **S10. An admin setting decides what a teacher gets on an admin add: Notice (default), Approval or Silent.** With Approval, a by-student add that spans several teachers waits on each teacher separately; the Classes already approved work meanwhile.
- **S11. ClassLink Classes only.** A hand-made roster has no student ID that holds across Classes, and its names exist only in the teacher's Drive file. Hand-made rosters stay teacher-only.
- **S12. Access ends at the school-year rollover.** Nothing carries into the next year.
- **S13. Removal.** A teacher can remove staff they added. Only an admin can remove an admin-added person. Support staff can remove themselves.

### What they can change

- **S14. Accommodations are set once per student and pre-fill in every Class** the staff member is attached for. Any one Class can adjust them.
- **S15. One shared set per student per Class.** The teacher and support staff edit the same set. It starts from the student-wide one; the teacher's existing standing accommodations for that student (`defaultOverridesByStudentId` in the roster file) carry in as that Class's adjustments. The latest edit to a setting wins.
- **S16. A Student version is per student.** Support staff write their own version of a question's text or stimuli for one or several of their students. It sits over the teacher's modified version (`modifiedText`), which stays the teacher's. Two support staff in one Class never overwrite each other.
- **S17. Changes apply at once**, with no approval step, and show who made them. The teacher can change or remove anything support staff set.
- **S18. They reach unstarted work too.** A change applies to future assignments and to assigned work the student has not started. Work in progress or submitted is left alone.
- **S19. Accommodations and viewing cover every assignment kind; Student versions start on Quiz**, the only kind with modified question text today.
- **S20. Paper answer sheets get Student versions later.** A student on paper gets the teacher's printed copy, and the Class shows that a Student version exists.

### Storage and record

- **S21. Staff-set accommodations and Student versions live in Firestore under the student's ClassLink ID**, with no name stored, written only by functions. The ID is a pseudonym: it is student data protected by who can read it. Per-assignment accommodations are already stored this way (`overridesBySourcedId`).
- **S22. Every change is recorded**: who set or changed each accommodation and Student version, and who was added to or removed from a Class, with the time. The teacher, the support staff member and admins can read it. It is deleted at the school-year rollover (ADR 0010).
- **S23. New work shows on the Caseload page**, marked until the staff member has opened it. No emails.

### Rollout

- **S24. Behind the `support-staff` preview flag** (`GlobalFeature`, admin access level, `afterLaunch: 'keep'`). It gates the teacher's add control, the admin by-student tool and the Caseload page. All admins pass the gate, not only Paul.

## How it works

### The grant

One grant document per (staff member, student, Class), written only by functions, carrying who added it, by which route (teacher or admin) and its approval state. The by-student route also stores one caseload entry per (staff member, student) that the nightly sync expands into grants. Students are named by ClassLink ID throughout; names come from ClassLink at read time, as the class directory does today.

### Reads go through the server

Rules can't express "responses in this session whose student is on this caller's grant list" without a read per response, and a second adult on a session has no precedent beyond the time-limited sub stamp (`subMonitorUids`). So support staff never read `quiz_sessions/**/responses`, assignment docs or roster docs directly. Callables check the grant and return only the attached students' rows. Live progress is polled or pushed from the same callables; it does not open the teacher's `live` subcollection.

### Accommodations

The student-wide set and each Class's adjustments are Firestore docs keyed by ClassLink ID. `AssignStudentPicker.applyDefaultOverride` merges them with the roster file's defaults when the teacher assigns. When support staff change a set, a function re-fans the `student_assignments/{studentUid}/items` pointers for that student's unstarted assignments, the path `setAssignmentTargetsV1` already uses.

### Student versions

Stored per (assignment or quiz, question, student) beside the accommodations, not in the teacher's Drive quiz file. The student's quiz payload is built with the Student version in place of the question's text or stimuli when one exists for that student.

### Rules for the build

- The monitor, results and response views support staff see come from the Quiz shells (`.claude/rules/assignment-shells.md`), fed the filtered rows. No local copies.
- No new Storage paths. Stimulus images in a Student version go to the support staff member's own Drive and are made public, as teacher uploads are.
- A student never sees who set an accommodation or wrote a version.
- `firestore.rules` changes follow `.claude/rules/firestore-rules.md`; the new collections are function-written, so the rules stay small.

## Slices

1. **Grants and the teacher route.** Grant docs, the add, remove and list callables, the add control on a ClassLink Class in the Classes UI with the student picker, the staff list on the Class, and the record (S22). Behind `support-staff`.
2. **Caseload page, read only.** Sidebar entry, the staff member's students grouped by Class, their assigned work and results through the filtered callables (S3, S4, S6, S23).
3. **Shared accommodations.** Firestore sets by ClassLink ID, the student-wide set with per-Class adjustments, the merge at assign time, the carry-in of the teacher's roster defaults (S15), and the re-fan to unstarted work (S18).
4. **Student versions on Quiz.** The editor on the Caseload page and in the teacher's Modifications view, storage, and the student payload (S16).
5. **Admin route.** The by-student tool, the building-admin limit (S9), the Notice, Approval or Silent setting (S10), and the nightly sync step (S8).
6. **Year rollover.** Grants, caseload entries, sets, Student versions and the record are deleted (S12, S22).

Paul OKs slice 2 on `spartboard-dev` before slices 3 to 6 start.

## Before prod is switched on

- **Privacy policy wording.** The policy says access is limited to the account that owns the content (`components/legal/PrivacyPolicyPage.tsx`). Support staff are a second reader of student work, so the wording changes, and the district privacy review should see it. Paul's; add a `PT-` item when slice 1 starts.
- **What Orono's ClassLink IDs look like.** Not checked. If they are derived from the SIS student number they are more recognisable to staff than a random ID. S21 holds either way, but the review should know.

## Not in scope

- A whole-Class co-teacher who sees every student. Nothing here blocks it; the gradebook's `editorUids` is still waiting for it.
- Hand-made rosters.
- Boards, and the teacher's unassigned library.
- Grading or Reopen by support staff.
- Student versions on paper, and on kinds other than Quiz.
- Emails about new work.

## Facts this plan rests on (checked 2026-11-30)

- A roster doc is `users/{uid}/rosters/{rosterId}`, owner-only, with no staff or co-teacher field. Names, groups and standing accommodations are in the teacher's Drive file; the app's Drive scope is `drive.file`.
- There is no shared class document. Two ClassLink teachers of one section each hold their own roster doc with the same `classlinkClassId`.
- A session has one `teacherUid`. Responses are readable by that teacher, a site admin, a live sub monitor and the student.
- `StudentOverride` is the one accommodation type for every assignment kind. Per-assignment overrides are stored on the owner-only assignment doc by ClassLink ID and fanned out to `student_assignments/{studentUid}/items`.
- A question has one modified version (`modifiedText`, `modifiedStimulusIds`, `modifiedPromptAudio`), served to every student flagged `modifiedQuestions`.
- Quizzes, banks, Video Activities and Guided Learning are Drive files; each assignment freezes a copy.
- Org roles are the three admin tiers, teacher and student. Subs are any district staff named in a share, not a role.
