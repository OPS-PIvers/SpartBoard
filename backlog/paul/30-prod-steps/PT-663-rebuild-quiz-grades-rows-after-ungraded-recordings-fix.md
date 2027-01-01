- [ ] **PT-663 🤖 Rebuild quiz rows in Grades on prod after the ungraded recording fix** (AB-907, #8417). Finished quizzes keep the old 0 for a recording nobody graded until their Grades rows are rebuilt. `scripts/backfill-grade-index.mjs` queues every quiz session (Review games are skipped), and `gradeIndexRecompute` rebuilds up to 200 every 5 minutes. The script writes only the `grade_index_sessions` queue. It is safe to run again.

  **When:** after the release that carries #8417 is live on prod and its functions deploy has finished. Run earlier, it rebuilds the same 0s. The score index switch must be on (PT-435). While it is off, the script warns and the queue waits. If PT-61's full backfill runs after that release, it covers this too, so delete this item.

  In a cloud session in your own environment, each command needs your typed OK in the thread with its exact arguments, the dry run included. The agent shows you the dry run before you OK `--apply`:
  1. Dry run: `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/backfill-grade-index.mjs --project prod --kind quiz`
  2. Apply: `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/backfill-grade-index.mjs --project prod --kind quiz --apply`

  On the PC with the prod key, use `node scripts/backfill-grade-index.mjs --project prod --kind quiz`, then the same with `--apply`.

  The dry run prints `quiz: N session(s)`. It counts every quiz, not only the ones with recordings.

  **What it does not fix:**
  - Earlier attempts. A rebuild rescores only each student's latest attempt. An earlier one corrects when its grade is written or the quiz's rubric points are re-scored, and a published one keeps its score while its recording is ungraded.
  - Scores that were already published. They stay as published.
  - PLC results. They rebuild on their own after the release.
