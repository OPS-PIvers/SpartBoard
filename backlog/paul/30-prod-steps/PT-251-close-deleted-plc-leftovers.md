- [ ] **PT-251 🤖 Close deleted-PLC leftovers** (security #15, #6191, prod). Ids deleted before #6191 have no tombstone and keep their subcollections.
  > On prod, run `scripts/backfill-plc-creators.mjs` as a dry run if it has not run, and list `plcIndex`-less PLC ids that still have subcollections but no root. Read-only first; writing tombstones or deleting leftovers needs my OK.
