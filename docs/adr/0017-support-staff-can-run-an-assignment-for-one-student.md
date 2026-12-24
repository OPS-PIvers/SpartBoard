# Support staff can run an assignment for one student

[ADR 0015](0015-support-staff-are-attached-to-students.md) left Reopen with the teacher: Support staff could see a student's work and set accommodations, and nothing else. That breaks down when the student takes a test in the Support staff member's room. If the Class is Closed, the attempt is locked or the time has run out, the Support staff member has to find the classroom teacher before the student can go on. So Support staff can now run an assignment for one of their students: Reopen it for that student, unlock an attempt, pause or end the student's attempt, add time, print the student's paper copy, and see the student's answers and score at any time. We chose this over letting them start, pause or end the whole Class, because that changes things for students they have no grant for, and over a private copy of the assignment, because the result would then live outside the teacher's gradebook. Grading stays with the teacher. Decided 2026-12-02; the plan is [CASELOAD_REDESIGN.md](../plans/shipped/CASELOAD_REDESIGN.md).

The same session added Support notes between Support staff and a student's teachers. A note is free text about a named child, so keying it by ClassLink ID does not make it safe to store in Firestore the way accommodations are. Each note is a file in the writer's own Google Drive, and a function reads it with the writer's stored token for a reader who holds a current grant or teaches the student. We chose this over sharing the file in Drive, because a Drive share outlives the grant unless something removes it and puts student files in a teacher's "Shared with me", and over a function-only Firestore collection, because that puts free text about students in Firebase.

## Consequences

- This amends ADR 0015's "Grading, publishing, Reopen, the gradebook and boards stay with the teacher": Reopen for one student moves to Support staff as well. Grading, publishing, the gradebook and boards do not.
- Every run action is per student. No Support staff action changes a Class's state or another student's attempt.
- Run actions go through functions that check the grant, as reads do. Support staff still never write a teacher's sessions or assignments through rules.
- There is no approval step. Each action takes effect at once, is recorded in the student's activity log, and shows on that student's row in the teacher's monitor and results.
- Firestore holds, for a note, only the Drive file ID, the ClassLink IDs, the chosen readers and an unread marker. Note text is never written to Firestore, a log, or an email.
- A reader loses a note the moment their grant or Class ends, with nothing to unshare.
- A note writer needs the offline Drive grant, so a function can read their file when they are not signed in.
- The activity log records that a note was written and by whom, never its text.
