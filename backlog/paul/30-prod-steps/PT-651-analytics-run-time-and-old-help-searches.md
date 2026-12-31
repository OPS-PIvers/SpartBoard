- [ ] **PT-651 You: check the Analytics run on prod and delete old one-person Help Center searches** (AB-898). In the Firebase console for `spartboard`:
  1. In Firestore, open `organizations/orono/analytics/snapshot` and read `computeDurationMs`. The run has 540,000 ms, and optional reads now stop 360,000 ms after it starts. Say so in a thread if it is above 300,000.
  2. In the `recomputeAdminAnalytics` function logs, search for `assignment totals failed`. Say so in a thread if it is there.
  3. Once AB-898 is on prod, in Firestore `app_signal_days`, delete the `help-search` docs from before that release that list one person under `people`. Nothing else removes them before they expire, 120 days after they were saved.
