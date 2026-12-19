- [ ] **PT-2 🤖 Re-run the widened demote script** (F73, #4900). The first run only checked auto-enrolled teacher records; this one checks all of them, which can include students. On the PC with the prod key and ClassLink env vars:
  > Run `node scripts/demote-student-member-docs.mjs` on prod as a dry run and list who it would demote, then add `--apply` after I say go.
