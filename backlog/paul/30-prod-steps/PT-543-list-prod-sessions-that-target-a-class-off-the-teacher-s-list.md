- [ ] **PT-543 🤖 List prod sessions that target a class off the teacher's verified list** (security, class targeting; after PT-146's fill). Sessions written before the class targeting rules keep whatever class ids they had, so a session can still reach a class its teacher doesn't teach. Run this after PT-146 has filled the lists, or every teacher without a list shows up. Read-only:

  > With my OK: run `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/list-sessions-off-verified-classes.mjs --project prod` and show me the per-collection totals and the listed sessions. Change nothing.

  Then decide with the agent what to do with any it lists (end them, or leave ended ones alone).
