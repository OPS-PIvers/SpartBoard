- [ ] **PT-641 🤖 Fill in the class list on older sessions, on dev, then prod** (cost; unblocks AB-58). Older quiz, video, Guided Learning and Activity Wall sessions name their class in one old field, so each student's page runs a second set of queries to find them. `scripts/backfill-session-class-ids.mjs` copies that class into the newer list. It changes nothing else, and it is safe to stop and run again.

  One effect to know before `--apply`: an older session with no list lets in a signed-in student from any class who has the link. Once filled, only students in its class get in, the same as every newer session, and a student who joined from another class can't open it or their result there. The dry run counts how many of these sessions are not ended.

  Dev first, unless the AB-13 PR already records the dev run. In a cloud session in your own environment (the team environment has no Firestore):

  > Run `scripts/cloud-run.sh scripts/backfill-session-class-ids.mjs` (dev, dry run) and show me the counts. Then run `scripts/cloud-run.sh scripts/backfill-session-class-ids.mjs --apply`, then the dry run again, and confirm all four collections report 0 with only classId.

  Then prod. Every prod command, the dry run included, needs your typed OK in the thread naming the script and its exact arguments, and the agent shows you the dry-run output before you OK `--apply`. The commands: `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/backfill-session-class-ids.mjs` (dry run), then `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/backfill-session-class-ids.mjs --apply`, then the dry run again. On the PC with the prod key, use `node scripts/backfill-session-class-ids.mjs --project prod` instead. Run `--apply` outside school hours: each filled session also refreshes its gradebook rows.

  The script leaves alone and lists any session it can't fill safely. `cleared` is expected (a wall whose classes the teacher took off). Have the agent look at any `differs`, `otherClasses`, `wrongDistrict` or `odd` with you. Afterwards, tell an agent to move AB-58 back to Ready and give it those counts.
