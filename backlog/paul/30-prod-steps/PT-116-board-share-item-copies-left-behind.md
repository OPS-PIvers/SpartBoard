- [ ] **PT-116 🤖 Board share item copies left behind** (security batch 2B, optional). New share ends and member leaves now remove their copies; older ones were not swept.
  > On prod, count `shared_boards/*/items` docs whose share no longer exists or whose `ownerUid` is no longer the share's host or a participant. Read-only; deleting them needs my OK.
