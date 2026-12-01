# Rubrics: Total points, a Scale for scoring guides, and decimal scores

**Status:** built 2026-12-01 in #7079 (decimals), #7080 (Total points) and #7081 (Scale), all on `dev-paul`. The flag waits on Paul's prod test (PT-369). Decisions settled with Paul on 2026-12-01 (grill). Terms are in `GLOSSARY.md` "Rubrics and scores"; the Scale's shape is [ADR 0016](../../adr/0016-a-scale-converts-the-rubric-total.md).

**Flag:** `rubric-score-scaling`, a `GlobalFeature` with `stage: 'preview'`, `defaultAccessLevel: 'admin'`, `defaultEnabled: true`, `missingDocPublic: false`, `afterLaunch: 'keep'`. It gates the two editor controls (Total points, Add scale) and the connector fields. Conversion itself is not gated: a Rubric that carries the fields always converts, so a score never depends on who is looking. PR 1 (decimals) ships with no flag as a bug fix.

## Goal

A teacher can say what a Rubric is worth, and can curve a Scoring guide.

- **Total points** (both templates): "this rubric is 20 points" whatever its criteria add up to. 34 of 40 on a 20-point rubric is 17; on a 15-point rubric it is 12.75.
- **Scale** (Scoring guides only): a table from each possible Rubric score to a percent. A 6-point DBQ guide with 0 = 60%, 1 = 75% … 5 = 95%, 6 = 100% and Total points 20 scores 5 of 6 as 19 / 20.
- **Decimal scores** shown and pushed as they are, to two places.

## 1. Current-state facts (verified 2026-12-01 on f3e48159a)

- The type is `Rubric` (`types.ts`); a Scoring guide is a Rubric where any criterion has `guide` (`isScoringGuide`, `utils/rubricGuide.ts`). Guide parts run 0..max with max ≤ `GUIDE_MAX_POINTS` (5). Level points are whole numbers (`utils/rubricValidate.ts`, `functions/src/mcp/rubricTools.ts`).
- `rubricMaxPoints` and `sumRubricScorePoints` (`utils/rubricPoints.ts`) give the max and the earned sum. A question's `points` is overwritten with the rubric max on attach (`QuizEditor.tsx`), on edit (`applyRubricEdit`), in the connector (`functions/src/mcp/quizTools.ts`) and on import (`utils/quizDocumentImport/rubricImport.ts`); the question's Points box is disabled while a rubric is attached. Nothing rescales.
- A grade is `QuizResponse.grading[questionId]` (`WrittenAnswerGrade`): `pointsAwarded` plus `rubricScores[]` (`criterionId`, `levelId`, `points`). The grader's overall points box accepts halves (`step="0.5"`), and `utils/gradeDraft.ts` does not round.
- Rounding to whole numbers: `getEarnedPoints` (`components/widgets/QuizWidget/utils/quizScoreboard.ts`, `Math.round(totalPoints)`), the LMS push (`utils/classroomGradePush.ts`, `Math.round(scaled)`), the final-score path (`gradebookCore.ts`, `finalScoreOverlay.ts`). The server keeps two places (`functions/src/quizScoreOnSubmit.ts`, `round2` in `gradebook/gradeRowMath.ts`).
- Score formatters are scattered: `formatExportPoints` (`utils/assignmentExportShared.ts`), `formatPoints` (`utils/gradebook/studentGrades.ts`), `formatScore` (`gradebookModel.ts`), the grader's own.
- Schoology: `useQuizPublish` → `runPublishGradePush` → `ltiPushGradesForAssignmentV1` / `ltiPushToolColumnV1`. It sends earned and max; max is `quizMaxPoints` (sum of question `points`). A tool column's `scoreMaximum` updates when it changes.
- Writing (`writingGradingMax`, `utils/writingGrading.ts`) and Projects (`run.rubricMaxPoints ?? rubricMaxPoints`, `ProjectGrader.tsx`) grade with the same `Rubric`. Paper rubric pages set `pointsAwarded` to the level sum on the server (`functions/src/importPaperResponses.ts`, QUIZ_PAPER_RUBRIC_PAGES.md D7).
- A question holds a copy (`rubricSnapshot`); library edits reach quizzes through `applyRubricEdit` / `updateLibraryRubrics`.
- These rebuild a rubric field by field and would drop a new field: `firestore.rules` `userRubricKeysOk` and the `shared_rubrics` rule (unknown top-level keys rejected), `functions/src/mcp/rubricShape.ts`, `hooks/usePlcRubrics.ts` (`parseCriteria`, `toPortableRubric`), `rubricTools.ts` `buildCriteria`, `rubricImport.ts`.

## 2. Decisions

| #   | Topic              | Decision                                                                                                                                                                                                                                                                                                                                  |
| --- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Scale shape        | One table per Scoring guide on the total: a percent for every possible Rubric score 0..max. Not per part (ADR 0016).                                                                                                                                                                                                                      |
| D2  | Which templates    | Scale: Scoring guides only. Total points: both templates.                                                                                                                                                                                                                                                                                 |
| D3  | The calculation    | Score = percent × Total points. Percent is the Scale's row when there is a Scale, else Rubric score ÷ rubric max. Kept to two decimals.                                                                                                                                                                                                   |
| D4  | Total points       | Lives on the Rubric. Absent means "the criteria total" and follows it. Once typed it stays until changed; a "Use rubric total (N)" link clears it. Whole numbers of 1 or more. The question's `points` always equals it.                                                                                                                  |
| D5  | Adding a scale     | Rows start at plain percent, so adding a Scale changes no Score. "Remove scale" returns to plain percent.                                                                                                                                                                                                                                 |
| D6  | Scale rules        | Each percent is 0 to 100, decimals allowed, and a higher Rubric score is never worth less than a lower one. The top row need not be 100. The editor names the row that breaks a rule and blocks save.                                                                                                                                     |
| D7  | Scale upkeep       | When parts change, rows for totals that still exist keep their percent; new totals start at plain percent and are marked for review. Switching the template to Levels removes the Scale after a warning.                                                                                                                                  |
| D8  | After grading      | Editing a Scale or Total points on a quiz with graded responses asks first, saying how many students' scores change and to send grades to the LMS again if they were sent. On confirm every rubric-derived Score is recalculated from its stored levels.                                                                                  |
| D9  | Typed scores       | A number typed in the grader is the Score, out of Total points, with no Scale applied. The D8 edit knows the rubric before and after. A grade counts as rubric-derived when its `pointsAwarded` equals its `rubricScores` converted by the rubric before the edit, or their plain sum; anything else is typed and recalculation skips it. |
| D10 | Blank answers      | The Scale applies only once a teacher picks levels. An ungraded or blank answer is 0, even when the Scale's 0 row is worth more.                                                                                                                                                                                                          |
| D11 | Decimals           | Up to two places everywhere a Score shows, with trailing zeros dropped (17, 9.5, 12.75). Quiz totals stop rounding to whole numbers; the LMS push sends the decimal. One shared formatter replaces the scattered ones.                                                                                                                    |
| D12 | What shows         | Wherever a converted question's score shows to a teacher or student: the Rubric score ("5 of 6") beside the Score ("19 / 20"). When they are the same number, only the Score. Totals, the gradebook and the LMS use the Score only.                                                                                                       |
| D13 | Students see scale | The Scale table shows under the parts wherever a student can see the Scoring guide, and it prints with the rubric (`utils/rubricPrint.ts`).                                                                                                                                                                                               |
| D14 | Reach              | Quiz, Writing and Projects, through one shared calculation. Projects' `run.rubricMaxPoints` keeps working as that run's Total points and is read through the same helper. Paper rubric pages convert on the server with the mirrored helper.                                                                                              |
| D15 | Travels            | Share codes, PLC copies, document import, export and the connector all carry both fields. The connector can set them (`create_rubric`, `update_rubric`, and a quiz question's inline rubric).                                                                                                                                             |
| D16 | Editor layout      | Total points is a small box in the rubric editor header beside "N criteria · M pts". "Add scale" sits beside "Add part"; the table opens inline under the parts with columns Rubric score, Percent and the resulting points, and "Remove scale" under it. Both controls get tour anchors (`tourAttr`).                                    |

**Wording (run the `ui-copy` skill; Paul OKs before push):** "Total points", "Use rubric total (N)", "Add scale", "Remove scale", column heads "Rubric score" and "Percent", the review mark on new rows, the two rule errors (D6), the recalculation confirm (D8), the Levels-switch warning (D7), and "Rubric score 5 of 6" in the grader and student results.

## 3. Contracts

- `types.ts` `Rubric` gains two optional top-level fields:
  - `totalPoints?: number`: whole number ≥ 1; absent = criteria total.
  - `scale?: number[]`: Scoring guides only; `scale[n]` is the percent for a Rubric score of `n`; length is rubric max + 1.
- `utils/rubricPoints.ts` (pure, mirrored in `functions/src/` and held by a parity test):
  - `rubricTotalPoints(rubric)`: `totalPoints ?? rubricMaxPoints(rubric)`.
  - `rubricScorePercent(rubric, rubricScore)`: the Scale row, else the plain ratio.
  - `rubricScoreToScore(rubric, rubricScore)`: D3, rounded to two places.
  - `reconcileScale(rubric, previous)`: D7.
  - `validateRubric` gains the D4 and D6 checks.
- `pointsAwarded` keeps holding the Score, so results, the gradebook, exports and the push need no new field. Every site that writes `pointsAwarded` from picked levels calls `rubricScoreToScore`; every site that sets a question's `points` from a rubric calls `rubricTotalPoints`. A static test fails on a new `sumRubricScorePoints` call outside the helper.
- `utils/formatScore.ts`: the one formatter for D11.
- `firestore.rules`: add `totalPoints` and `scale` to `userRubricKeysOk` and the `shared_rubrics` rule. Read `.claude/rules/firestore-rules.md` first.

## 4. PRs (each targets `dev-paul`)

| PR                  | Owns                                                                                                                                                                                                                                                                       | Done when                                                                                                                                                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Decimals, no flag | `utils/formatScore.ts`; `quizScoreboard.ts`; the grader, results, student results and gradebook displays; `classroomGradePush.ts`, `gradebookCore.ts`, `finalScoreOverlay.ts`; exports                                                                                     | A typed 8.5 shows as 8.5 in the grader, results, student view and gradebook, and reaches Schoology as 8.5 on a dev course. Whole scores look as they do now. Percent display unchanged.                                                            |
| 2 Total points      | Flag registration; `types.ts`; the helpers and their functions mirror; rules; every `points`-from-rubric site; grader and Writing and Projects score writes; the header control; D8 recalculation and confirm; D12 display; the carriers in D15; `importPaperResponses.ts` | A 40-point rubric set to 20 scores 34 of 40 as 17 / 20 in Quiz, Writing and Projects, pushes 17 of 20, survives a share code, a PLC copy and a connector round trip, and recalculates graded responses on change while leaving typed scores alone. |
| 3 Scale             | `scale` validation and `reconcileScale`; the inline table in `RubricGuideFields` / `RubricBuilderPanel` / `RubricTableModal`; student rubric view and `rubricPrint.ts` (D13); the connector schema; D7 warning                                                             | The DBQ example scores 5 of 6 as 19 / 20; a blank answer is 0; adding a part keeps the old rows; switching to Levels drops the Scale after the warning; the table shows to students and prints.                                                    |

Every UI PR posts real-app screenshots to Paul and waits for his OK before merge. The grader, results and monitor changes go in the shared Quiz shells (`.claude/rules/assignment-shells.md`), never a local copy.

## 5. Risks

- **An open tab on the previous client** grades a rubric that carries `totalPoints` and writes the plain level sum. The flag keeps the controls to admins until the release after PR 2 is in prod, and D9 treats a plain level sum as rubric-derived so the next recalculation corrects it. Until then that grade is wrong; check this case in the release review.
- **D9's test for a typed score** cannot tell a typed number that happens to equal the conversion or the plain sum from a derived one, so a recalculation would move it. Accepted: it is rare, and the D8 confirm shows the count first.
- **Half-point rounding in Schoology.** Confirm on a dev course that a tool column and an assignment both accept and show two decimals before PR 1 merges.
- **Rules size.** Two more keys in two rules; check the compiled size against the cap.
- **Old exports and backups** without the fields read as today (absent = criteria total, no Scale), so no backfill is needed.
