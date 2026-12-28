- [ ] **PT-633 🤖 Mark Orono's building Guided Learning sets and tours as Orono's, on dev, then prod** (security, before a second district goes live; unblocks AB-523 and AB-533). Sets and tours saved before districts name no district, so the rules can't yet stop Orono staff listing another district's. `scripts/stamp-building-gl-district.mjs` fills in `orgId: 'orono'` where it is missing on the sets, their index and the published tours. It changes nothing else, and it is safe to run again. Nobody has run it yet. Dev first, in a cloud session in your own environment (the team environment has no Firestore):

  > Run `scripts/cloud-run.sh scripts/stamp-building-gl-district.mjs` (dev, dry run) and show me the counts. Then run `scripts/cloud-run.sh scripts/stamp-building-gl-district.mjs --apply`, then the dry run again, and confirm all three collections report 0 with no orgId and 0 to check by hand.

  Sync from prod brings unstamped copies back to dev until prod is done.

  Then prod. Every prod command, the dry run included, needs your typed OK in the thread naming the script and its exact arguments, and the agent shows you the dry-run output before you OK `--apply`. The commands: `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/stamp-building-gl-district.mjs` (dry run), then `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/stamp-building-gl-district.mjs --apply`, then the dry run again. On the PC with the prod key, use `node scripts/stamp-building-gl-district.mjs --project prod` instead.

  Prod waits until the release that includes the AB-523 PR is on spartboard.web.app and open tabs have refreshed. Before that, the live tour editor would show a stamped tour as changed since its last publish. Afterwards, tell an agent to move AB-523 and AB-533 back to Ready.
