- [ ] **PT-112 🤖 PLC assessments made by people who were not members** (security batch 2E, optional). Pooled results already skip them; their assessment entries stay in the PLC's list.
  > On prod, list `plcs/*/assessments` docs whose `createdBy` is not in that PLC's `memberUids` or whose member entry is `status: 'removed'`. Read-only; deleting any needs my OK.
