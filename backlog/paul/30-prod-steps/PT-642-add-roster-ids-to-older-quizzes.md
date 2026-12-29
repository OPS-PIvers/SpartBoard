- [ ] **PT-642 🤖 Add class roster ids to older quizzes, on dev, then prod** (AB-38). Quizzes assigned before April 23, 2026 know their classes only by name, so features that look classes up by roster miss them: the not-joined list, printed seats and Reopen > Select students. PIN-only ones are also missing from the Gradebook. `scripts/backfill-quiz-roster-ids.mjs` fills in `rosterIds` on closed quizzes whose class names each match one roster. It changes no other field, and it is safe to run again. After the prod run, filled quizzes can show up in the Gradebook and offer Reopen > Select students. Prod can run any time after the script is on `dev-paul`, because the app already reads this field.

  Dev first, in a cloud session in your own environment (the team environment has no Firestore):

  > Run `scripts/cloud-run.sh scripts/backfill-quiz-roster-ids.mjs` (dev, dry run) and show me the counts. Then run `scripts/cloud-run.sh scripts/backfill-quiz-roster-ids.mjs --apply`, then the dry run again, and confirm it has nothing to fill or copy.

  Then prod. Every prod command, the dry run included, needs your typed OK in the thread naming the script and its exact arguments, and the agent shows you the dry-run output before you OK `--apply`. The commands: `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/backfill-quiz-roster-ids.mjs` (dry run), then `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/backfill-quiz-roster-ids.mjs --apply`, then the dry run again. On the PC with the prod key, use `node scripts/backfill-quiz-roster-ids.mjs --project prod` instead.

  In the prod dry run, look at the PLC count: each write to a PLC quiz also makes the server recompute that quiz's PLC results. Quizzes it leaves alone keep working by class name, so the app's name matching stays.
