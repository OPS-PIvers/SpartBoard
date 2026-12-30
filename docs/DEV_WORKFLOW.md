# Developer Workflow Guide

## Development Branch Setup

Dev branches deploy to a separate Firebase project, `spartboard-dev`, with its own Firestore, Storage, Auth and Cloud Functions. Production (`spartboard`) changes only when `main` moves.

### Branch Names

- `dev-paul` deploys hosting to https://spartboard-dev.web.app and `dev-bailey` to https://spartboard-dev-bailey.web.app. Add a new developer's site in `.github/scripts/plan-deploy.sh`, create it with `firebase hosting:sites:create spartboard-dev-<name> --project spartboard-dev`, and add it to Auth authorized domains and `ALLOWED_ORIGINS` in `functions/src/classlinkShared.ts`.
- Rules, indexes, Storage rules and functions are shared. A push deploys only the ones whose files changed, and only from a branch that already contains `origin/dev-paul`.
- On `dev-paul`, a function reached only through widely shared code waits for a nightly deploy, because one shared change can redeploy hundreds. `pnpm dev:functions` lists what is waiting and `pnpm dev:functions deploy` deploys it now. The full rule is in [.claude/rules/ci.md](../.claude/rules/ci.md).

### How It Works

Day to day, use the repo skills in the Claude desktop app; [ONBOARDING.md](ONBOARDING.md) has setup and the full loop.

1. Each session branches from `dev-paul` (`/new-feature`, `/fix`).
2. `/preview` force-updates your preview branch (`dev-bailey`, or `dev-paul-preview` for Paul) to the session's commit. The run's summary shows the URL; hosting is live in about 3 minutes.
3. `/ship` opens a PR into `dev-paul`, waits for the required `summary` check and the Claude review, and squash-merges.

### Dev Project Characteristics

- **Isolated data**: dev has its own database. It holds config copied from prod (admins, feature permissions, admin settings, standards, buildings, the mock test class) and no student data. Refresh it with `node scripts/dev-seed/copy-config-from-prod.mjs` (`--dry-run` first).
- **Same Drive app**: dev reuses prod's Google OAuth client, so Drive files created in prod open in dev — and a dev bug can still edit your real Drive files.
- **Placeholders**: ClassLink and Spotify secrets are dummy values in dev; ClassLink nightly sync is off. Use the mock test class for student sign-in.
- **Release compatibility**: rules and function changes still have to tolerate a teacher's already-open tab running the previous client when `main` deploys.

### Creating Pull Requests

Once you're happy with your change:

1. Feature and fix PRs go into `dev-paul` (`/ship`). Rulesets require the `summary` check; there's no approval step.
2. The scheduled morning promote, or a `/promote` Paul starts, opens the release PR from `dev-paul` into `main` and merges it. Nothing else merges into `main` without Paul's OK.
3. The prod deploy reuses the release PR's checks when the tree is identical, deploys changed backend targets, smoke-tests https://spartboard.web.app and rolls hosting back if the smoke test fails.

### Merging into dev-paul without restarting CI

`dev-paul` does not require a PR to be up to date with it. The push run after each merge reruns every check on the merged tree before any backend deploys, so that run is the integration check. One dev run goes at a time per branch: a merge doesn't cancel the run in progress. When it ends, only the newest waiting merge runs, and the older ones show as cancelled.

- Rebase onto `origin/dev-paul` once, before the first push. After that, never update a PR only because `dev-paul` moved. Updating restarts its CI (about 6 minutes) and gains nothing.
- Update a PR only when it conflicts (the `merge-conflict` label, or `mergeable: false`). Merge `origin/dev-paul` in, resolve and push.
- A green `summary` merges as it is. Several green PRs merge back to back.
- If the `dev-paul` run goes red after a batch, fix forward with a small PR, or revert the PR that caused it.
- GitHub's merge queue is not offered on a repo owned by a personal account. PR Validation already listens for `merge_group`, so a queue works as soon as the repo is in an organization and the `dev-paul: checks` ruleset turns one on.

### Sliced work: one integration branch, one PR

A feature built in parallel slices lands through one integration branch, not one PR per slice into `dev-paul`.

1. The lead creates `integration/<feature>` from `dev-paul` and pushes it.
2. Each slice branches from it and opens its PR into `integration/<feature>`. PR Validation doesn't run there (it only runs for `main` and `dev-*`), so a slice merges after its own scoped checks (`pnpm check:changed`) and review.
3. Slices that conflict merge `integration/<feature>` in and resolve. Nobody waits on CI between slices.
4. The lead opens one PR from `integration/<feature>` into `dev-paul`. It runs CI once, gets the Claude review and Paul's screenshot OK for visible UI, and merges with `--squash`.

### Tips

- **Share your dev URL** for early feedback (people sign in with their district account).
- **Stay current**: `/preview` and `/ship` rebase onto `origin/dev-paul` once, before the first push. Don't rebase a PR that's already green.

## Release Notes ("What's New")

User-facing release notes live in `public/changelog.json` (committed) plus the fragment files in `changelog.d/`. Each PR adds its notes as its own `changelog.d/<name>.json` file, so parallel PRs never conflict over the shared file. The app serves the two merged, and `pnpm changelog:collect` folds the fragments into `public/changelog.json` after each release (see `changelog.d/README.md`). The latest entry's `version` is what `scripts/generate-version.js` writes into `version.json`, which is what the running app polls to detect "Update Available". So adding a new changelog entry **is** cutting a release as far as the toast is concerned.

### Must-reload releases (minimum build)

Most releases only show the "Update Available" prompt. A release that must reach every open tab, such as a fix for runaway reads or egress, can set a **minimum build** so tabs on an older build reload themselves.

- **How to set it.** In the release, bump the integer in `config/minBuild.json` by 1 (for example `{ "minBuild": 0 }` to `{ "minBuild": 1 }`) and commit it to `dev-paul` with the subject `release: must reload (minBuild N)`, before the `dev-paul` into `main` PR merges. Never lower it, and never edit `public/version.json` (it is generated).
- **What it does.** `scripts/generate-version.js` writes `minBuild` into `version.json`, and the bundle carries the value it was built with. A tab whose own `minBuild` is lower than the served one is a must-reload tab (`hooks/useAppVersion.ts`). An ordinary release leaves the number alone and keeps today's prompt.
- **When the tab reloads.** Only at a safe moment (`utils/reloadSafety.ts`, `hooks/useForceReload.ts`): hidden for a minute, or visible with no input for 15 minutes and no embed on the page. Never with an unsaved board, a dirty editor, an open dialog, a focused text field, fullscreen, playing media, a recording, a Go Live session, a teacher-paced quiz or a live Video Activity. Code that must hold a reload registers with `useBlockReload` (`utils/reloadBlockers.ts`). Until a safe moment comes, the prompt stays up, and a must-reload prompt shows even if an ordinary one was dismissed. A tab reloads at most once per minimum build in ten minutes, so a stale CDN can't loop it.
- **Student pages** reload only on the My Assignments page, between activities, never inside an attempt.
- **Old tabs.** Tabs built before this feature shipped can't be forced; they still only prompt.
- **For the `promote` skill.** Suggest "must reload" when the release fixes a cost or data-safety problem that old tabs keep causing. After Paul confirms, make the bump commit above and name it in the release PR description.

When you're ready to ship a release:

1. Run `pnpm changelog:draft` to print a draft entry sourced from your recent commits.
   - Output goes to stdout; redirect or pipe it as you prefer:
     ```bash
     pnpm changelog:draft > /tmp/entry.json    # save to a scratch file
     pnpm changelog:draft | pbcopy             # macOS: copy straight to clipboard
     ```
   - Stderr lists any commits that were skipped (no recognized `feat:`/`fix:` prefix) so you can manually fold them in.
2. Put the JSON object in the `entries` array of a new `changelog.d/<name>.json` file.
3. **Rewrite every bullet against the rules below.** The draft is commit subjects; none of it is publishable as written.
4. Pick a `version` (default is today's date as `YYYY.MM.DD`; add `.2`, `.3` for additional same-day releases). Keep entries newest-first — the consumer hook will log a console warning if it spots them out of order.
5. Fill in or delete the placeholder widget notes it printed (see below).
6. Commit alongside the rest of your changes.

The next build will pick up the new version automatically, the "Update Available" toast will offer a "What's New" link, and the sidebar's "What's New" entry will show a red "New" badge until users open it.

### Widget notes

A widget note puts a What's new button under every open widget of that type. Notes live in a top-level `widgetNotes` array, separate from `entries` (add new ones in a `changelog.d/<name>.json` fragment), so a note can ship with code that is still behind a flag without adding a What's New entry:

```json
{
  "id": "2026-10-15-quiz-timer",
  "widget": "quiz",
  "date": "2026-10-15",
  "text": "...",
  "feature": "quiz-time-limit",
  "tourSetId": "..."
}
```

- `id` is unique and never reused; dismissals key on it, so a teacher who dismisses a note never sees that note again in that browser.
- Without `feature`, the note shows for 30 days from `date`.
- With `feature`, the note waits until the teacher can use that flag, then shows for 30 days from the first time they see it (and never more than 180 days after `date`). Admins see it as soon as it ships. When a flag is retired, drop `feature` from notes that name it.
- `tourSetId` adds a Show me button when that set has a live tour.
- Keep `text` to one or two sentences under the rules below.

Every release PR (`dev-paul` into `main`) runs the **Release Widget Notes** check. It lists each widget whose files changed since `main` and fails until each one has a new note, or the PR description has a line `no-widget-note: <widget> <why>` saying why teachers will not notice (e.g. `no-widget-note: quiz internal refactor`). `pnpm changelog:draft` prints a placeholder note for each changed widget.

### How to write a release note

**Both `overview` and `details` are shown to every signed-in user.** `details` is behind a "Read full
update" toggle, not behind a permission check, so there is no place in this file for an engineering
note. If a line would only make sense to someone who read the diff, cut it — an entry with an empty
`details` array is fine and renders without the toggle.

Every bullet has to clear all five of these.

1. **Write what the teacher does or sees, never how it was built.** No file paths, collection names,
   hooks, adapters, rules, caches, flags, hashes, schemas, or "server-side". "Reads the existing
   `plcs/{plcId}/question_banks` headers" tells a teacher nothing; delete the bullet or say what
   changed on their screen.
2. **Never name a feature flag, and never write "admin-only".** A teacher cannot act on either one,
   and the fact that a feature is gated is not news they can use.
3. **Check every claim against what is actually turned on, not what exists in the code.** Curated
   lists like `QUIZ_TRANSLATION_LANGUAGES` are the menu an admin picks from, not the live setting.
   Naming a specific option in a release note hard-codes one school's configuration into a file
   every school reads — describe the capability instead ("any language your school has turned on")
   unless you have confirmed the setting.
4. **Say it the way a person would say it out loud.** "Translations ride the public question through
   the same shuffle as the English strings" fails this; "answer choices are shuffled into the same
   order in every language" passes. Avoid "renders", "parses", "payload", "out of scope", "no-op",
   and "regime".
5. **No em dashes, colons or semicolons inside a sentence.** Rejoin the clause with a conjunction
   rather than splitting it into two stubs. A `Label — ` prefix at the start of a `details` bullet is
   the file's existing convention and stays.

Limitations belong in the notes, in a teacher's words. "Bank-slot quizzes and non-English source
quizzes are out of scope for now" becomes what they cannot do and what they will see instead.

Run `/deslop --writing` on your `changelog.d/` file as a final pass before committing.

## Workflow Files

- **Production**: [`.github/workflows/firebase-deploy.yml`](.github/workflows/firebase-deploy.yml) - Deploys `main` to live site
- **Dev Branches**: [`.github/workflows/firebase-dev-deploy.yml`](.github/workflows/firebase-dev-deploy.yml) - Deploys dev branches to the `spartboard-dev` project

## Troubleshooting

- **Preview not updating?** Only branches mapped in `.github/scripts/plan-deploy.sh` get a hosting site; others build but skip hosting.
- **Build failing?** Check the Actions tab for error details
