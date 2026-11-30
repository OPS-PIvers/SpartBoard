# Quiz paper sheets: score bubbles for written answers

**Status:** plan only; no code has shipped. Settled with Paul 2026-11-30 in the project thread "Design paper score bubbles for written answers". Layout A was picked from three whole-page mockups (`/mnt/project-files/score-bubbles/`).

**Flag:** `paper-score-bubbles`, a `GlobalFeature` with `stage: 'preview'`, `defaultAccessLevel: 'admin'`, `defaultEnabled: true`, `missingDocPublic: false`, `afterLaunch: 'keep'`, `requires: 'paper-handwritten-responses'`, in the same category as the other paper flags. Add it to `functions/src/featureMissingDoc.ts` too.

## Goal

A teacher grades a stack of printed tests by hand. Under each written-answer box is a row of score bubbles; the teacher fills in the score. When the stack is scanned, each bubbled score becomes that answer's grade, and the scanned answer image (with the teacher's pen marks) sits beside it in the grader. The teacher can still change any score in the grader, and can mix paper and digital grading freely.

## 1. Current-state facts (verified 2026-11-30 on `dev-paul` 99a8fd84)

- Written boxes print and read by page map (`layoutVersion: 2`). `PaperPageItem` `kind: 'written'` carries `headerMm`, `boxMm`, `lines` (`types.ts:6880`). `planPaperPages` (`utils/paperPageMap.ts`) places them; `functions/src/paperBatchPlan.ts` is the server mirror, held to it by `tests/utils/paperBatchPlanParity.test.ts`.
- The reader (`utils/paperSheetReader.ts`) reads MC rows by map with `fillRatio` and `classifyRow`, and checks ink in each written box with header and box masked out. Each box is cropped with a 2 mm margin (`READER_THRESHOLDS.writtenCropMarginMm`), grayscale, about 150 dpi.
- Import is server-side (`functions/src/importPaperResponses.ts`). D28 of the handwritten plan: MC answers always replace; a written answer replaces only when ungraded and unedited, otherwise it is kept and its private doc gets `newerScan`.
- Grades live at `QuizResponse.grading[questionId]` as `WrittenAnswerGrade` with `pointsAwarded` (`types.ts:7078`). The grader is the shared `FreeResponseGrader` with the shared crop panel.
- Teacher marks already come along: a scan taken after hand grading puts the marks inside the box into the crop, and kept pages (`paper-kept-pages`) store the whole page. Both are grayscale, so red pen shows as gray.
- Print entry points that build page maps: `PaperPrintModal.tsx` (`planPaperPages`), `createTeammatePaperBatch.ts` (server planner, PLC delegated printing), the reprint modals (`PaperReprintModal`, `PaperGroupReprintModal`) which reuse a batch's maps.

## 2. Decisions

| #   | Topic           | Decision                                                                                                                                                                                                                                                                                                                                                                                |
| --- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Input           | Bubbles, never handwritten digits.                                                                                                                                                                                                                                                                                                                                                      |
| D2  | Layout          | **Layout A:** one row directly under the box: "Score of N", then tens bubbles labelled 10, 20, … (only up to the question's points), a divider, ones bubbles 0 up to `min(9, points)`, a divider, and a ".5" bubble. Bubbles are the MC size (5 mm) at a 6.5 mm pitch. The row sits 3 mm below the box, clear of the 2 mm crop margin, and the planner takes its height out of the box. |
| D3  | Narrow columns  | When the row does not fit the box width (one-column sheets), it wraps: tens and ".5" on the first line, ones on the second.                                                                                                                                                                                                                                                             |
| D4  | Reading         | Tens, ones and ".5" are read as three segments with `classifyRow` thresholds. Score = tens + ones + 0.5 if marked. Tens marked with ones blank reads as tens + 0. Only ".5" marked reads as 0.5. Nothing marked = no score, so the answer stays ungraded.                                                                                                                               |
| D5  | Doubts          | Two marks in one segment, a faint mark, or a score over the question's points is a doubt. Doubts go to the import review modal's existing doubt step, where the teacher picks the score or leaves it ungraded.                                                                                                                                                                          |
| D6  | Writing a grade | The server sets `grading[questionId] = { pointsAwarded, paperScore: { scanId } }` only when the answer has **no grade yet**. The server re-checks 0 ≤ score ≤ points, a multiple of 0.5, and that the batch map printed a score row for that item; the payload is never trusted for any of it.                                                                                          |
| D7  | Rescans         | An existing grade is never replaced by bubbles. When the bubbles differ, the answer is listed in the import summary ("Kept the grader's score") and the private doc's `newerScan` records the bubbled score, so the grader can offer "Use paper score". (Paul's default, 2026-11-30.)                                                                                                   |
| D8  | Transcription   | Unchanged. Inked boxes still transcribe; the transcription prompt is told to skip teacher marks (circled text, checkmarks, margin scores).                                                                                                                                                                                                                                              |
| D9  | Publishing      | Unchanged. A bubbled score is a normal grade; the teacher publishes as today.                                                                                                                                                                                                                                                                                                           |
| D10 | Grader          | A small "Scored on paper" note beside the score in the shared grader while `paperScore` is set; editing the score clears it.                                                                                                                                                                                                                                                            |
| D11 | Who sees it     | The print dialogs show a "Score bubbles" checkbox when the flag is on and the test has written questions, default on. The choice is stored on the batch (`scoreBubbles: true`) and every page map item carries its own row, so reprints and readers never guess.                                                                                                                        |
| D12 | One path        | Every print path that builds maps gets the row through the shared planner (client and server mirror). Reprints reuse stored maps. No path hides the option.                                                                                                                                                                                                                             |
| D13 | Versions        | When printed versions swap a question at a slot, the row is sized to the largest points among the swaps. The server clamps to the served question's points and treats over-max as a doubt.                                                                                                                                                                                              |
| D14 | Key sheet       | The key sheet prints the row empty with the points shown, so rows line up across the stack.                                                                                                                                                                                                                                                                                             |
| D15 | Large questions | A question worth over 99 points prints no row.                                                                                                                                                                                                                                                                                                                                          |
| D16 | Color           | Crops and kept pages stay grayscale. Revisit after Paul scans one real hand-graded stack.                                                                                                                                                                                                                                                                                               |

**Wording (needs Paul's OK before push):** printed label "Score of 4"; print checkbox "Score bubbles"; grader note "Scored on paper"; summary line "Kept the grader's score"; grader button "Use paper score". Run the `ui-copy` skill on each.

## 3. Contracts (S0, merged first)

- `types.ts`: `PaperPageItem` `kind: 'written'` gains `score?: PaperScoreRow` where `PaperScoreRow = { originMm: PaperPointMm; tens: number; ones: number; half: true; wrap?: true }` (`tens` = count of tens bubbles, `ones` = count of ones bubbles). `PaperBatch.scoreBubbles?: true`. `WrittenAnswerGrade.paperScore?: { scanId: string }`. Mirror in `functions/src/paperWrittenTypes.ts`.
- Import payload: a written box gains `score?: number` (absent = nothing marked or doubt left unresolved).
- New pure helper `utils/paperScoreRow.ts`: `scoreRowFor(points, boxMm)` → row geometry and height; `scoreBubbleCentersMm(row)`; `readScoreRow(fills)` → `{ score: number | null; doubt?: RowDoubt }`. Printer, planner and reader all use it. Server mirror for `scoreRowFor` sits in `paperBatchPlan.ts`, added to the parity test.
- Flag registration (D-flag above).

## 4. Slices (S1 to S4 in parallel once S0 merges)

| Slice              | Owns                                                                                                                                                  | Done when                                                                                                                                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S0 Contracts       | `types.ts`, `functions/src/paperWrittenTypes.ts`, `utils/paperScoreRow.ts`, `config/featureDefaults.ts`, `functions/src/featureMissingDoc.ts` + tests | Geometry and decode tests: every points value 0.5 to 99, wrap at one-column width, all D4 cases                                                                                                                   |
| S1 Plan and print  | `utils/paperPageMap.ts`, `functions/src/paperBatchPlan.ts`, `utils/paperSheetPrint.ts`, the print modals and `createTeammatePaperBatch.ts` + tests    | Parity test passes with rows; HTML snapshot of a mixed sheet in both grids; key sheet row; reprint draws the student's filled bubbles; screenshots at three sizes for Paul. Rebase onto #6967 if it is still open |
| S2 Read and review | `utils/paperSheetReader.ts`, `utils/paperImportAssemble.ts`, `PaperImportModal.tsx`, `tests/testHelpers/paperSheetRaster.ts` + tests                  | A rendered sheet with bubbled scores reads back exactly; each D5 doubt shows in review; payload carries `score`                                                                                                   |
| S3 Import          | `functions/src/importPaperResponses.ts` + tests                                                                                                       | Writes `pointsAwarded` only on ungraded answers; rejects bad scores and rows the map did not print; rescan with a different score lands in `kept` and `newerScan.score`; transcription prompt line (D8)           |
| S4 Grader          | shared `FreeResponseGrader` and crop panel + tests                                                                                                    | "Scored on paper" note; editing clears `paperScore`; "Use paper score" applies `newerScan.score`                                                                                                                  |

Every UI slice posts real-app screenshots to Paul and waits for his OK before merge.

## 5. Risks

- Teacher pen marks inside a box can make a blank box read as inked, so an empty answer gets transcribed. Cheap, and the bubbled score still lands.
- The transcription can pick up teacher writing. D8 tells the model to skip it; watch the "Check transcript" rate on Paul's first real stack.
- A teacher who bubbles a score and also writes it in the margin gets only the bubble read. That is intended.

## 6. Out of scope

- Reading handwritten digits.
- Color crops (D16).
- Rubric category scores on paper.
