- [ ] **PT-465 🤖 Grade docs: copy old scores on prod, then stop writing them on responses.** Last step of the D37 grade doc split (AB-547). Once the release carrying AB-540, AB-543 and AB-546 is on prod and a few days old, an agent writes a backfill script and shows you its prod dry run. Read-only first:

  > Write `scripts/backfill-grade-docs.mjs` for AB-547 (dry run by default), run it on prod with `scripts/cloud-run.sh` and show me how many quiz, video activity and guided learning responses would get a grade doc. Don't pass `--apply` until I OK it.
