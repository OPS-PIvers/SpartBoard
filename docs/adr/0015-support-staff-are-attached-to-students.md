# Support staff are attached to students, not to a Class

A case manager, EL teacher or para can be given access to chosen students in another teacher's Class: those students' assigned work, results and accommodations, and the right to write a Student version of a question for them. Until now every roster, assignment and response had exactly one adult, the owning teacher, apart from a substitute's time-limited view of one run. We chose a grant per student over adding the person to the Class with the teacher's access, because a case manager has no reason to see the other students' work and a mistaken add should expose as little as possible. We chose it over a caseload page that only sets accommodation switches, because the point is that the person who knows the student's plan can also rewrite the question. Decided 2026-11-30; the plan is [SUPPORT_STAFF.md](../plans/shipped/SUPPORT_STAFF.md).

## Consequences

- Support staff never read a teacher's sessions, assignments or roster through rules. Functions check the grant and return only their students' rows.
- Accommodations that support staff can edit, and Student versions, live in Firestore under the student's ClassLink ID with no name, not in the teacher's Drive roster or quiz file. The teacher's own roster defaults stay in Drive.
- A teacher adds staff per Class. Only an admin can attach staff to a student across every Class, and the nightly ClassLink sync keeps that current.
- Only ClassLink Classes are covered, because a hand-made roster has no student ID that holds across Classes.
- The teacher and support staff edit one shared set of accommodations for the student, with no approval step. Each change records who made it.
- Grants, the shared sets, Student versions and the record of changes are deleted each school year, as edit logs are ([ADR 0010](0010-edit-logs-are-deleted-each-school-year.md)).
- Grading, publishing, Reopen, the gradebook and boards stay with the teacher. Amended by [ADR 0017](0017-support-staff-can-run-an-assignment-for-one-student.md): Support staff can Reopen and run an assignment for one of their students.
- A whole-Class co-teacher is a different access level and needs its own decision. Don't widen a support-staff grant to the whole Class to get there.
