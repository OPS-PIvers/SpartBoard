# A Scale converts the Rubric's total, not each part

A Scoring guide can carry a Scale: one table that says what percent each possible Rubric score is worth, such as 5 of 6 = 95%. The Score is that percent applied to the Rubric's Total points. The first sketch put a single percent box on each part. We chose a table on the total because the curves teachers bring (an AP conversion chart, a Schoology grading scale that reads 0 as 60% and 5 as 95%) depend on the student's total and cannot be written as one number per part. We chose it over a table per part because several tables on one guide have no obvious way to combine into one grade. Levels rubrics got no Scale at first: a 40-point rubric would need 41 rows, and resizing it through Total points already keeps its percent. ADR 0023 reverses this. Decided 2026-12-01; the plan is [QUIZ_RUBRIC_SCORE_SCALING.md](../plans/shipped/QUIZ_RUBRIC_SCORE_SCALING.md).

## Consequences

- A graded response keeps the level picked for each part. The Score is worked out from those levels, so editing a Scale or Total points recalculates every Score that came from the Rubric.
- A number the teacher types is the Score itself. No Scale applies to it and a recalculation leaves it alone.
- A Scale applies only once a teacher picks levels. A blank answer stays 0 even when the Scale's 0 row is worth more.
- Scores can be decimals, kept to two places on screen, in the gradebook and in an LMS push.
- Quiz, Writing and Projects convert through one shared calculation. Don't sum a Rubric's picked levels to get a Score anywhere else.
- Weighting one part more than another is done with that part's points, not with the Scale.
