### Rejected; don't re-propose without answering these

- **AI writing check with Pangram** (was AB-371, PT-311..313, dropped 2026-12-14): Paul decided not to pursue a Pangram integration. ADR 0012 is withdrawn; the plan is in git history.
- **A modified version with its own choices and answer key** (quiz modifications part 3c, was PT-235, parked 2026-12-14): Paul, "not right now". Modified versions keep the original key. The 3c design is in /mnt/project-files/assign-modifications/PART3-PLAN.md.
- **Unit Overview widget** (was AB-43, rejected 2026-11-28): a separate unit library duplicates Course & Agenda, which already holds per-course structure. Unit fields on a projected sheet are a possible later slice of `docs/plans/COURSE_AND_AGENDA.md`.

From the 2026-10-01 cost audit, adversarially reviewed:

- **Prod `minInstances: 0` for `getPseudonymsForAssignmentV1`**: cold starts measured 5-10 s (up to 20 s+), and about 19% of calls would land cold. A visible regression for about $4-5/mo net.
- **`persistentLocalCache`**: can't be route-scoped, leaves student data in IndexedDB on shared devices, and feeds stale first snapshots into the save baseline.
- **Skipping the transactional read in `saveDashboard`**: reopens the multi-device clobber #2813 fixed.
- **Moving `currentQuestionIndex`/`questionPhase`/`autoProgressAt`/`revealedAnswers` out of the session doc**: already-open student tabs freeze, and those fields lose atomicity with `status`.
- **Slowing the student written-answer autosave from 500 ms**: negligible egress saved, wider data-loss windows.
