- [ ] **PT-704 🤖 Review who holds Building admin, then OK the access change** (`docs/plans/STAFF_BOARDS.md` slice 1, AB-947). Building admins in Orono can change settings for the whole district today. Slice 1 limits them to their own buildings.

  > For PT-704, write a read-only script that lists prod members with the Building admin role, their buildings and Position, and whether their `/admins` doc was made by the sync or by hand. Give me the exact command to OK before you run it.

  Then decide who should move to District admin, and say go for AB-947. Before that change reaches prod, set Support staff and Professional Learning to Beta in Admin Settings > Access > Previews, with the building admins on each list, or they lose both.
