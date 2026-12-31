# A student's own times have their own docs, one per student

Status: accepted (2026-12-31).

Any signed-in caller can read a quiz session, so different hours for one student, a clue to an accommodation, must not sit on it. Each student's pass, own Opens and Closes, Let in record, worked windows and reopen go in `quiz_sessions/{id}/student_times/{uid}`. That student, the teacher and a substitute with the monitor read it. Its fields have the same names and shape as the session's (`{ studentAccess: { [uid]: until } }`), so one helper or rule reads either place.

It ships in two releases. A student tab opened before the first one reads only the session, so that release writes both places in the same batch or transaction. The next one stops writing the session fields and hides them on new sessions (AB-943).

## Consequences

- `studentTimesHidden: true` on a session means the docs hold the times, so readers fetch them. Without it nobody reads them and the session is current. Nothing sets it yet. Set it only on a new session: an older teacher tab can change a pass without writing the doc, so a running session's docs may be behind.
- On a session with the marker, a student's doc replaces all of that student's session entries. When it is missing, late or refused, the session entries stand, so nobody is locked out or submitted early.
- `passHold` stays on the session because the sweep queries `passHold.until`. The teacher's private assignment doc already has a full copy, so the session's copy loses `students` in the next release and readers work them out from the docs.
- Server code gets the times from `withQuizSessionContent` or `withQuizStudentTimes`, and writes them with `setStudentTimeDocs`. Client code uses `utils/studentTimeDocs.ts`. A write that skips the doc leaves it stale.
- Only quiz sessions have these docs. The other assignment kinds share the helpers and never carry the marker.
