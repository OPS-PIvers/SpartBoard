# Quiz modification levels: Level 1 and Level 2 on one quiz

Goal: a teacher writes one quiz and gives it two Modified versions, so students who share modifications (Level 1) and students with more significant needs (Level 2) take the same quiz as everyone else. Today a teacher can write only one modified version, so they duplicate the whole quiz for the second group, and pushing to Schoology then makes two assignments and two gradebook columns.

Grilled and settled with Paul on 2026-12-09. Terms are in `GLOSSARY.md` (**Modified version**, **Modification level**, **Student version**). Storage is [ADR 0020](../../adr/0020-level-2-is-stored-beside-level-1.md).

**Code references** were taken at `dev-paul` `7bc9abc0`. Symbol names are authoritative; line numbers are hints.

## Starting facts

- **Schoology already takes one quiz for everyone.** A Deep Link makes one `ltiResourceLink` carrying only the quiz code (`functions/src/lti/deepLink.ts`, `serviceEndpoints.ts`), and Tool Columns push one column per session (`functions/src/lti/toolColumns.ts`). Modifications are applied per student after launch. The two-assignment mess comes only from the duplicated quiz, so this plan changes nothing in `functions/src/lti/`.
- **One modified version per question.** `QuizQuestion` has `modifiedText`, `modifiedStimulusIds`, `modifiedPromptAudio`, `modifiedAnswer` (calculated questions with typed numbers) and `modifiedRubricSnapshot`/`modifiedRubricId` (Free Response, same total points) in `types.ts`. The student-facing copies are projected in `hooks/useQuizSession.ts`.
- **Authoring.** `QuestionModifiedField` (`components/widgets/QuizWidget/components/QuestionFields.tsx`) is the "Modified version" toggle in the prompt footer (`PromptFooterToggle`) that opens "Modified question" and "Modified stimuli". It is wired in `QuizEditor.tsx`. The calculated answer is in `CalcQuestionFields.tsx`, and the modified rubric is in `QuizEditor.tsx`. No quiz-level flag is stored: `hasModifiedQuestions` is computed at assign (`QuizManager.tsx`, `QuizAssignmentSettingsModal.tsx`).
- **Who gets it.** `StudentOverride.modifiedQuestions` is one boolean. A `ModificationGroup` (`components/common/library/assignStepper/modificationGroups.ts`) ORs it in, and a class's standing accommodations seed it (`groupFromStanding`, `StandingAccommodationRules.tsx`). Fewer questions per group (`questionIds`) already exists.
- **Serving order** (`components/quiz/QuizStudentApp.tsx`, `utils/quizOverrideServing.ts`): `applyModifiedRubric(applyHiddenOptions(applyStudentVersion(applyModifiedWording(base, override.modifiedQuestions), override.studentVersions)))`.
- **Student versions** live in `student_versions`, one doc per teacher, quiz, question, student and author (`functions/src/supportStaff/shared.gen.ts`), edited in `components/common/library/StudentVersionEditor.tsx`.
- **Nothing records which wording a student saw.** Grading, the gradebook and PLC math re-derive "modified" from the override when they load (`hooks/quizAssignments/publishGrading.ts`, `functions/src/quizScoreOnSubmit.ts`, `functions/src/gradebook/gradeIndex.ts`, `functions/src/plcAssessmentMath.ts`).
- **The connector doesn't expose modified versions.** `create_quiz`/`update_quiz` don't take them. `functions/src/mcp/quizStore.ts` keeps them on update and clears `modifiedText`/`modifiedPromptAudio` when the prompt or type changes.
- **Banks and District library** copy questions whole, so modified fields ride along. Only `modifiedStimulusIds` is remapped (`utils/questionBanks.ts`, `utils/districtLibraryPackage.ts`).

## Decisions

- **L1. Two ordered levels per question.** Today's modified version becomes Level 1, with no migration. Level 2 is new. Quizzes only: Video Activity, Writing and Guided Learning are out of scope.
- **L2. Level 2 falls back.** A Level 2 student gets a question's Level 2 if it has one, otherwise its Level 1, otherwise the original. Teachers write Level 2 only where it differs.
- **L3. On-screen names.** "Modified: Level 1" and "Modified: Level 2" for teachers and Support staff. Students never see either level or the word "Modified".
- **L4. Editor.** The same "Modified version" toggle. Once it's open, a "Level 1 | Level 2" switch sits at the top of the modified panel. Until written, Level 2 shows "Same as Level 1" with a **Write Level 2** button that copies Level 1's parts in for editing. Each part of Level 2 falls back on its own, so a Level 2 that changes only the wording keeps Level 1's stimuli.
- **L5. Level 2 can change everything Level 1 can.** Wording, stimuli, recording, the Free Response rubric (same total points) and the typed-number answer. The answer key stays the original's (PT-235, a modified version with its own key, would apply to both levels if built).
- **L6. Storage ([ADR 0020](../../adr/0020-level-2-is-stored-beside-level-1.md)).** Level 1's flat fields stay. Add `modifiedLevel2?: { text?, stimulusIds?, promptAudio?, answer?, rubricSnapshot?, rubricId? }` to `QuizQuestion` and its projected copy. Add `modificationLevel?: 1 | 2` beside `modifiedQuestions` on `StudentOverride`, `ModificationGroup` and the printed-group rules. Code writes both (`modifiedQuestions: true` plus the level), so an older client serves Level 1. One helper, `modifiedPartsFor(question, level)`, applies L2's fallback; nothing reads `modifiedLevel2` directly.
- **L7. Assign.** The "Modified questions" row on modification groups and standing accommodations becomes Off / Level 1 / Level 2. Level 2 shows only when the quiz has at least one Level 2 version. Saved "on" settings read as Level 1.
- **L8. Student versions sit over the student's level.** The Student version editor starts Support staff from that level's wording and shows which level the student gets.
- **L9. Teacher views show the level.** Student view gets a level choice (original / Level 1 / Level 2) so a teacher can check what each group sees. Support staff see the level on the Caseload.
- **L10. Results record the level.** The level is saved on the student's response when they start, so changing their group later doesn't rewrite what they saw. Results show a small "Level 2" (or "Level 1") tag by the student, and the drilldown shows the wording they saw. Item analysis keeps every student together, since it's one question. Grading reads the saved level, falling back to the override for responses saved before this ships.
- **L11. Paper.** A Level 2 group prints Level 2. The printed stack records its level, so a reprint matches and scanned answers grade against the same question.
- **L12. Connector.** `create_quiz` and `update_quiz` read and write both levels, under the editor's rules: same answer key, same rubric total, and both levels cleared when the prompt or type changes.
- **L13. Not built.** A tool to merge an existing duplicated M2 quiz into Level 2 (teachers paste by hand), and an AI "Write Level 2" button in the editor (the connector covers bulk drafting; revisit once teachers use levels).
- **L14. Flag.** A new `modification-levels` `GlobalFeature`, with `defaultAccessLevel: 'admin'`, `stage: 'preview'` and `afterLaunch: 'retire'`, added to `functions/src/featureMissingDoc.ts`. With the flag off, the editor shows no level switch and assign shows today's on/off row. Level 2 that is already saved and assigned is still served, so turning the flag off never changes what a student gets mid-assignment.

## Build: two PRs into `dev-paul`, both behind L14

**PR 1. Teachers can build and assign Level 2.** L1-L9 and L14:

- the types and the `modifiedPartsFor` helper, with tests for every fallback combination
- the level switch and Write Level 2 in the editor, including the calculated answer and the rubric
- carrying `modifiedLevel2` through banks and District library, remapping its `stimulusIds` the way `modifiedStimulusIds` is remapped
- Off / Level 1 / Level 2 in `ModificationGroupsStep` and `StandingAccommodationRules`
- serving through `applyModifiedWording`/`applyModifiedRubric`, with `modificationLevel` added everywhere the boolean is read (`studentAssignmentTargets.ts`, `useRosters.ts`, `recomputePlcAssessments.ts`, `importPaperResponses.ts`, `quizFibAnswers.ts`, `supportStaff/run.ts`)
- the Student version base level
- the Student view level choice
- the flag

Usable on its own: results just don't tag the level yet.

**PR 2. After the student starts.** L10-L12:

- the saved level on the response
- the results tag and drilldown wording
- grading that reads the saved level
- paper printing of Level 2
- the connector's both-level fields

When it opens to everyone, a `changelog.d/` note says teachers can now write two modified versions of a question on one quiz.
