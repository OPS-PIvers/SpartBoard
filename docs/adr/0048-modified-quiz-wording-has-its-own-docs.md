# Modified quiz wording has its own docs, one per level

Status: accepted (2026-12-31).

Any signed-in caller can read a quiz session, so wording written for one student's accommodation must not sit on its public questions. Each level's wording, passages, audio and rubric go in `quiz_sessions/{id}/modified/level1` and `level2`. The teacher's writes put them in the same batch as the questions. A student reads a level only when the teacher's `student_assignments` pointer, or the level the server stamped on their own response, gives it to them.

It ships in two releases. A student tab opened before the first one reads only the public questions, so that release writes the docs and still publishes the wording. The next one stops publishing it (AB-378).

## Consequences

- `modifiedHidden: true` on a session means its public questions carry no modified wording, so readers fetch the level docs. Without it nobody reads them, and the public questions are current.
- When a public question does carry modified wording, it wins over the level doc. An older teacher tab can sync a quiz or edit a rubric without knowing about the level docs, which leaves them behind.
- A Level 2 student reads both docs, because Level 2 falls back to Level 1 part by part.
- Server code gets the full questions from `withQuizSessionContent`. Don't read `publicQuestions` from a raw session when modified wording matters.
- A write that changes modified wording goes through `writeModifiedLevels`, or the level docs go stale.
