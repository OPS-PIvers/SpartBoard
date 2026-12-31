- [ ] **PT-651 You: check the Analytics run time and old Help Center searches on prod** (AB-898). In the Firebase console for `spartboard`, under Firestore:
  1. Open `organizations/orono/analytics/snapshot` and read `computeDurationMs`. The run has 540,000 ms, and optional reads now stop 360,000 ms after it starts. Say so in a thread if it is above 300,000.
  2. Optional, once AB-898 is on prod: in `app_signal_days`, delete the `help-search` docs from before that release that list one person under `people`. They otherwise expire 120 days after they were saved.
