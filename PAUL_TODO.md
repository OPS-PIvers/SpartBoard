# Paul's to-do

Work only a person can start. Everything an agent can do on its own is in [AGENT_BACKLOG.md](AGENT_BACKLOG.md).

**Each item is its own file** under [`backlog/paul/`](backlog/paul/), one folder per section, so two PRs that change different items never conflict. `pnpm backlog print paul` shows the whole list on one page. Never add an item to this file: `pnpm backlog check`, which runs on every PR, fails on one.

- [1. Now: blocking a release or a person](backlog/paul/10-now/)
- [2. Waiting on your prod test](backlog/paul/20-waiting-on-prod-test/)
- [2c. Flags to test and open](backlog/paul/23-flags-to-test-and-open/), one table row per file
- [2d. Checks before opening a flag](backlog/paul/24-checks-before-opening/)
- [3. Prod steps that need your OK](backlog/paul/30-prod-steps/)
- [4. Cloud and Google console](backlog/paul/40-cloud-and-google-console/)
- [5. District, IT, counsel and Google](backlog/paul/50-district-it-counsel-google/)
- [6. Decisions](backlog/paul/60-decisions/)

How the items work:

- **You**: only you can do it (prod clicks, your real account, a real device, Google or Admin Console, store listings, emails to IT, counsel or the district, money).
- **🤖 With an agent**: you approve or steer and an agent does the work. Paste the prompt into any SpartBoard session. A step that needs the prod key says so; run that session on the PC that has it.
- **Done?** Delete the item's file, or tell any agent "PT-12 done". IDs never get reused. `(F78)` is the item's old FOLLOW-UPS number.
- **New item.** `pnpm backlog next PT` gives the next free ID. Add `backlog/paul/<section>/PT-<n>-<a-few-words>.md` holding one `- [ ] **PT-<n> You: …**` bullet, or one table row for a flag in `23-flags-to-test-and-open/`. If CI reports a duplicate ID because two PRs took the same number, give the newer item a new one.

Last audited 2026-11-01.
