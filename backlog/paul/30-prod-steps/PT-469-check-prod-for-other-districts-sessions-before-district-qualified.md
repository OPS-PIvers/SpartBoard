- [ ] **PT-469 🤖 Check prod for other districts' sessions before dropping raw class ids.** Unblocks AB-574, which takes raw class ids out of non-Orono student tokens. Confirm no district other than Orono has sessions or verified classes on prod stored with raw class ids; if any do, they need a backfill first. Read-only:

  > With `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh`, count prod session docs in every session collection, and `verified_classes` docs, whose orgId is set and isn't Orono. Report counts only.
