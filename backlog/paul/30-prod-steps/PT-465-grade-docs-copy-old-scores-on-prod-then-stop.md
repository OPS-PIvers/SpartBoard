- [ ] **PT-465 🤖 Grade docs: copy old scores on prod, then stop writing them on responses.** Unblocks AB-547, the last step of the D37 grade doc split. Once the release carrying AB-540, AB-580, AB-543 and AB-546 is on prod and a few days old, run AB-581's backfill script. Read-only first:

  > Run `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/backfill-grade-docs.mjs` (dry run, from AB-581) and show me how many quiz, video activity and guided learning responses would get a grade doc. Don't pass `--apply` until I OK it.

  Each grade doc write fires the `gradeIndex*Grade` and `markPlcAssessmentDirtyOn*Grade` triggers, so expect a burst of function runs and gradebook and PLC re-marks during `--apply`. Exact commands and notes: PT-540.
