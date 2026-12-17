- [ ] **PT-469 🤖 Check prod for other districts' sessions before district-qualified class ids ship.** Before the release carrying AB-573 (sessions write `{orgId}:{classId}` outside Orono) goes to prod, confirm no district other than Orono already has sessions, verified classes or student tokens on prod; if any do, they need a backfill first. Read-only:

  > With `CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh`, count prod session docs in every session collection, and `verified_classes` docs, whose orgId is set and isn't Orono. Report counts only.
