# Level 2 is stored beside Level 1, not in a levels list

A quiz question can carry two Modified versions. Level 1 keeps the flat fields it already has (`modifiedText`, `modifiedStimulusIds`, `modifiedPromptAudio`, `modifiedAnswer`, `modifiedRubricSnapshot`), and Level 2 is one nested object on the question with the same parts. A student's override keeps its on/off `modifiedQuestions` and gains a `modificationLevel` of 1 or 2 beside it. We chose this over moving both into one list of levels because quizzes live in teachers' Google Drives and are copied into question banks and District library copies, so a new shape would mean migrating files we can't reach in one pass. And at a `main` release a teacher's already-open tab, which knows only the flat fields and the boolean, has to keep working: it sees a Level 2 student as "modified" and serves Level 1, which is the right fallback.

## Considered Options

- **A `modifications[level]` list.** Cleaner and open to any number of levels, but it needs a Drive-wide migration and breaks old tabs during the release. Rejected.

## Consequences

- Reading a question's wording for a level goes through one helper that applies the fallback (Level 2, else Level 1, else the original). No code reads the Level 2 object directly.
- Every place that reads the `modifiedQuestions` boolean also has to read `modificationLevel`, or it will quietly treat Level 2 students as Level 1.
- A third level means revisiting this choice, not adding a `level3` object beside the others.
