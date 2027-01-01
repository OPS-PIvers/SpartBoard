# A student's own times have their own docs, one per student

Status: accepted (2026-12-31).

Any signed-in caller can read a quiz session, so different hours for one student, a clue to an accommodation, must not sit on it. Each student's pass, own Opens and Closes, Let in record, worked windows and reopen go in `quiz_sessions/{id}/student_times/{uid}`. That student, the teacher and a substitute with the monitor read it. Its fields have the same names and shape as the session's (`{ studentAccess: { [uid]: until } }`), so one helper or rule reads either place.

It ships in two releases. A student tab opened before the first one reads only the session, so that release writes both places in the same batch or transaction. The next one hides them on new sessions (AB-943).

## Consequences

- `studentTimesHidden: true` on a session means the docs hold the times, so readers fetch them. Without it nobody reads them and the session is current. Nothing sets it yet. Set it only on a new session: an older teacher tab can change a pass without writing the doc, so a running session's docs may be behind.
- On a session with the marker, a student's doc replaces all of that student's session entries. When it is missing, late or refused, the session entries stand, so nobody is locked out or submitted early.
- Every writer already leaves the student fields off a session with the marker and writes only the docs. Its `passHold` there is only `{ until }` and readers work out `students` from the docs. The teacher's private assignment doc keeps the full copy.
- Two times stay readable on a session with the marker, and both are accepted: `passHold.until` (when the last pass ends) and `answerHold.until` (when answers may next be released, which can be one student's pass end). Scheduled sweeps query both across sessions. They show that somebody has a later time, never who.
- `withAllStudentTimes` (client) lists the docs with a plain read even when called inside a transaction, because a client transaction can't run a query. A pass written between that read and the commit doesn't retry the transaction, so the class close in `useAssignmentClassActions` can miss it. Server code passes its transaction to `withQuizStudentTimes`, which does retry.
- "Let students back in" now records a Let in, so a reopened student's worked time and time limit are counted like any other Let in. A student already working on a reopen from before this has no record and keeps the time they had.
- Server code gets the times from `withQuizSessionContent` or `withQuizStudentTimes`, and writes them with `setStudentTimeDocs`. Client code uses `utils/studentTimeDocs.ts`. A write that skips the doc leaves it stale.
- Only quiz sessions have these docs. The other assignment kinds share the helpers and never carry the marker.
