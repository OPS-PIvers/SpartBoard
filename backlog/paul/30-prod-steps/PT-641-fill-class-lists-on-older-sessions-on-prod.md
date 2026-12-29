- [ ] **PT-641 🤖 Fill in the class list on older sessions, on dev, then prod** (cost; unblocks AB-58). Older quiz, video, Guided Learning and Activity Wall sessions name their class in one old field, so each student's page runs a second set of queries to find them. `scripts/backfill-session-class-ids.mjs` copies that class into the newer list. Nobody has run it yet. It is safe to stop and run again.

  It writes one field, but that field changes how the rules treat the session, ended sessions included:
  - Only signed-in students in the class get in, to join or to see their work. Today any signed-in student with the link can.
  - Quiz and video sessions refuse a join with a PIN of 6 or more characters, and one with a retired PIN.
  - On quizzes, support-staff start holds begin to apply.
  - Each write refreshes gradebook and PLC figures, and can move the answer key off an ended video session.

  **Sessions it holds back.** It lists these by session id and leaves them alone:
  - `outsideStudents`: someone not known to be in the class has work there. That includes anonymous Guided Learning and wall work, and students who only ever came in from Schoology, Classroom or a PIN, so expect a lot of them. Class membership is as of each student's last sign-in, so a student who has changed classes since then can be missed.
  - `targeted`, `otherClasses`, `differs`, `wrongDistrict`, `odd`: the one old field doesn't tell the whole story.
  - `cleared`: a wall whose classes the teacher took off. Expected.

  View-only sessions are counted and skipped: they never show in a student's list, so filling them gains nothing.

  `--include-outside-students` fills the `outsideStudents` ones too and can cost those students their session and result. Don't OK a command that includes it unless you mean that.

  Dev first. In a cloud session in your own environment (the team environment has no Firestore):

  > Run `scripts/cloud-run.sh scripts/backfill-session-class-ids.mjs` (dev, dry run) and show me the counts. Then run `scripts/cloud-run.sh scripts/backfill-session-class-ids.mjs --apply`, then the dry run again, and confirm all four collections report 0 to fill.

  Then prod. Every prod command, the dry run included, needs your typed OK in the thread naming the script and its exact arguments, and the agent shows you the dry-run output before you OK `--apply`. The commands: `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/backfill-session-class-ids.mjs` (dry run), then `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/backfill-session-class-ids.mjs --apply`, then the dry run again. On the PC with the prod key, use `node scripts/backfill-session-class-ids.mjs --project prod` instead. Run `--apply` outside school hours: a student who joins between the script's check and its write isn't seen.

  The dry run says how many sessions to fill are not ended. Walls have no ended state, so it gives no such count for them. Afterwards, tell an agent to move AB-58 back to Ready and give it the held counts.
