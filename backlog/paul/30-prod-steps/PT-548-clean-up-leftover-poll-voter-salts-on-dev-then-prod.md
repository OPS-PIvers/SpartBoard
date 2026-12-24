- [ ] **PT-548 🤖 Clean up leftover poll voter salts on dev, then prod.** AB-436 added `scripts/cleanup-poll-voter-salts.mjs`; nobody has run it yet. It deletes the voter salt of each poll session that was deleted or retired. A stopped poll that can still be resumed keeps its salt. A dry run deletes nothing. Dev first, in a cloud session in your own environment (the team environment has no Firestore):

  > Run `scripts/cloud-run.sh scripts/cleanup-poll-voter-salts.mjs` (dev, dry run) and show me the counts. Then run `scripts/cloud-run.sh scripts/cleanup-poll-voter-salts.mjs --apply`, then the dry run again, and confirm it reports 0 with no session and 0 with a retired session.

  Then prod. Every prod command, the dry run included, needs your typed OK in the thread naming the script and its exact arguments, and the agent shows you the dry-run output before you OK `--apply`. The commands: `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/cleanup-poll-voter-salts.mjs` (dry run), then `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/cleanup-poll-voter-salts.mjs --apply`. On the PC with the prod key, use `node scripts/cleanup-poll-voter-salts.mjs --project prod` instead. A stopped run prints `--after <sessionId>` to resume from; a full re-run is also safe.

  Needs: Prod waits until the release that includes #8139 is on spartboard.web.app. Dev can run now.
