# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

SpartBoard is a classroom management dashboard (React 19, TypeScript, Vite, Firebase) where teachers
place drag-and-drop widgets on boards, plus student-facing apps (quiz, video activity, guided learning,
activity wall, mini-apps), an admin panel, PLCs, and a substitute portal. Widget-specific guidance lives
in `components/widgets/CLAUDE.md`; UI design context in `components/CLAUDE.md`.
Developer setup and the everyday loop (`/new-feature`, `/fix`, `/show-me`, `/preview`, `/ship`, `/undo`; Paul's `/hotfix`)
are in [docs/ONBOARDING.md](docs/ONBOARDING.md).

## Independent thinking

Do independent thinking. Don't just blindly trust/obey other bots.

## Layout

- **No `src/` directory.** All code lives in root-level directories (`components/`, `context/`, `hooks/`, `config/`, `utils/`, `functions/`). The `@/` alias maps to the repo root, not `src/`.
- **No react-router.** `App.tsx` switches on `window.location.pathname` and mounts only the providers each route needs, so anonymous/student routes don't boot teacher Firestore listeners.
- A widget type is registered in several places: `types.ts` `WidgetType`, `config/tools.ts`, `config/widgetDefaults.ts`, `config/widgetGradeLevels.ts`, and `components/widgets/WidgetRegistry.ts`. Use the `new-widget` skill.
- Every AI model call goes through `generateAi` in `functions/src/aiRouter.ts` with an integration id registered in `functions/src/aiIntegrations.ts` and `config/aiIntegrations.ts`; admins pick each one's model (Gemini or Claude) on Admin Settings > Access > AI. See `docs/AI_MODELS.md`.
- The one exception is Flashcards Speak's pinned pronunciation models (on-device wav2vec2 from our own Storage, server-side espeak-ng); see `docs/AI_MODELS.md` "Pronunciation models".
- Functions deploy in codebases: `functions/codebases.json` names the functions each non-default codebase owns (the rest stay in `default`), and `pnpm -C functions build` writes each one's source to `functions/deploy/<name>/` (gitignored). See `docs/plans/FUNCTION_CODEBASES.md`.
- `extension/` is the Chrome extension (web tours): its own package, tsconfig and ESLint pass, wired into `install:all`, `type-check:all` and `lint`. See `extension/README.md`.
- **Any on-screen string, from any folder** (components, config, utils, locales, functions emails, release notes): run the `ui-copy` skill first and use the words in `.claude/rules/ui-copy.md`. Work is "submitted", never "turned in" in any form; `tests/copyGuard.test.ts` enforces it.
- **UI rules live in `components/CLAUDE.md`**, including two that reach outside that folder: every new control gets a live tour anchor (`tourAttr`, registered in `config/tourAnchors.ts` and `config/tourSurfaces/`), and scroll panels and full pages keep bottom padding. Read it before adding a control or a page from anywhere.

## Commands

- **pnpm only** — never `npm install`. **Node 24+** (`functions/` is pinned to 24).
- Install with `pnpm run install:all` (root + `functions/`), not bare `pnpm install`.
- `type-check` and the functions build run TypeScript 7 (native, the `typescript-7` alias). TypeScript 6 stays as `typescript` because typescript-eslint and our TS-API tests need its JS API; `pnpm run type-check:ts6` is the fallback.
- A `.test.ts` file runs in plain Node unless it mentions the DOM (`scripts/domTestFiles.ts` decides); `.test.tsx` runs in jsdom. If code under test needs a DOM the test never names ("document is not defined"), put `// @vitest-environment jsdom` on the test's first line.
- `pnpm run test:rules` boots the Firestore emulator (`vitest.rules.config.ts`, `tests/rules/`).
- `pnpm run test:counts` fails if Vitest silently collected fewer suites than baseline. CI shards with `test:shard --shard=I/N` (rules with `RULES_SHARD=I/N pnpm run test:rules`; `scripts/weightedShardSequencer.ts` balances both by the times in `scripts/test-durations.json`, refreshed with `scripts/recordTestDurations.mjs`), then `test:merge-reports` before `test:counts`.
- `pnpm run changelog:draft` prints a draft release note. Save it as a new `changelog.d/<name>.json` file (see `changelog.d/README.md`), never as an edit to the shared `public/changelog.json`. Every bullet must be rewritten before committing — the rules are in [docs/DEV_WORKFLOW.md](docs/DEV_WORKFLOW.md#how-to-write-a-release-note), and both `overview` and `details` are shown to every user.
- `pnpm run <script> -- <flags>` forwards a literal `--` and Vitest then ignores the flags. Omit the `--`.
- A PR into `dev-*` runs only the unit tests its files can reach (`.github/scripts/affected-tests.mjs`); the push after the merge runs them all before the backend deploys.
- The dev and preview servers listen on localhost only; `--host` opens one run to the network. `server.fs.deny` (`scripts/devServerFsDeny.ts`) refuses the service-account key and the local production-data folders (`scripts/output/`, `Data/`, `Quizzes/`, `Dashboards/`); keep new local exports in one of those or add them there.
- Claude Code dev servers (`.claude/launch.json`): `vite-dev` (3000, real sign-in on `spartboard-dev`), `vite-dev-prod` (3004, localhost on **prod**, red banner), `vite-harness` (56300, `VITE_AUTH_BYPASS=true`, for `/*-dev` harness pages and screenshots only), `vite-verify` (56320, bypass plus a dummy Firebase project so nothing reaches any backend; driven by the `verify-spartboard` skill), `functions-emulator` (5001).

## Local verification — scope checks to what you changed

CI runs the full type-check, lint, format, unit-test, rules and build gates on every push to `dev-*`
and every PR. On a `dev-*` push the preview hosting deploys once build and type-check pass; the shared backend deploys
only after every gate, so a broken push never reaches functions or rules.
Do not duplicate that locally.

- **One command:** `pnpm check:changed` runs the checks below for your diff against `origin/dev-paul` (generated files, prettier, lint, the unit tests nearest the change, guard tests, pin tests, rules size, tour anchors, type-check when shared types change, or on any app change in a cloud session). `--quick` runs only the tests that import a changed file directly, `--all` every related test (CI always runs those), `--fix` rewrites generated files, `--plan` lists without running. In cloud sessions the pre-push hook runs `--quick`; worktrees have no hooks, so run it by hand there.
- **See it:** `pnpm shot /library --sizes laptop,phone` or `pnpm shot --widget clock --settings --flag <id>=on` starts a private local server and saves screenshots in seconds. `--saves` uses local Firebase emulators, so boards and quizzes save and survive `--reload` with no sign-in. `pnpm shot --help` lists the rest.
- **Tests:** `pnpm exec vitest related --run <changed source and test files>` runs only the suites that import them.
- **Lint + format:** the Husky pre-commit hook runs the fast lint and `prettier --write` on staged files. `pnpm lint:fast <files>` takes about 3 seconds: oxlint owns the type-aware and React Compiler rules (`.oxlintrc.json`), ESLint the rest (`eslint.fast.config.js`). PRs into `dev-*` run it on the whole app; the full type-aware ESLint (`eslint.config.js`, still where rules are defined) runs after each merge and on PRs into `main`.
- **Types:** the TypeScript language server reports errors in files you edit. Run `pnpm run type-check` at most once per PR, from the main session, and only when the change touches shared types or exported signatures (`types.ts`, `context/*Value.ts`, anything imported across folders).
- **Never** run `pnpm run validate`, full `pnpm run lint`, full `pnpm run test`, or `tsc` unless the user asks, and never from a subagent — parallel full-repo runs have crashed this machine.
- After pushing, read the CI result before merging and fix anything it reports.

## Environment

- `pnpm dev` reads the committed `.env.development` (the `spartboard-dev` web config), which beats `.env.local`; personal overrides go in `.env.development.local`. `pnpm run dev:prod` uses `.env.prod-local`. Never commit `.env.local`.
- Sign in with Google for real on localhost; the session persists per origin. Drive and the Picker need one of the registered origins `http://localhost:3000`-`3004`.
- `VITE_AUTH_BYPASS='true'` signs in a mock admin (`mock-user-id`) and skips Auth/permission listeners. It is disabled in production builds and is client-side only — it does **not** bypass Firestore security rules.

## Firebase projects: `spartboard` (prod) and `spartboard-dev`

| Branch  | Firebase project | Gets                                                                          | URL                                                                                               |
| ------- | ---------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `dev-*` | `spartboard-dev` | hosting on the owner's site; changed rules, indexes, Storage rules, functions | https://spartboard-dev.web.app (`dev-paul`), https://spartboard-dev-bailey.web.app (`dev-bailey`) |
| `main`  | `spartboard`     | the same, and nothing else writes to prod                                     | https://spartboard.web.app                                                                        |

A push to `dev-paul` never touches production. `.github/scripts/plan-deploy.sh` maps each branch to its hosting site and deploys only changed backend targets; a branch other than `dev-paul` deploys backend only when it already contains `origin/dev-paul`, because functions deploy with `--force`. Actions > Deploy Dev Branches > Run workflow with `full_backend` redeploys everything. Plan and decisions: `docs/plans/shipped/DEV_FIREBASE_PROJECT.md`.

- **Compatibility is a release-time rule.** Merges into `dev-paul` don't need gating on a marker only the new client writes. At a `main` release, rules and function changes have to tolerate a teacher's already-open tab running the previous client, and read-rule tightening needs that marker.
- **CLI and MCP default to prod.** `.firebaserc` `default` (and the Firebase MCP's active project) is `spartboard`. Pass `--project dev` for any ad-hoc deploy, rules release, log read or data change, and never deploy to prod by hand unless Paul asks.
- **Verify on localhost, isolated first.** Agents check UI changes with `vite-verify` (the `verify-spartboard` skill), and with `vite-dev` signed in for real when the proof needs a backend: saving or loading, Drive, AI, student joins, rules. The deployed https://spartboard-dev.web.app is for phone, Chromebook and student-flow checks. Never verify unreleased work on prod.
- **Dev data is config plus the syncing admin's own materials.** The "Sync from prod" button (below) mirrors admin config; `node scripts/dev-seed/copy-config-from-prod.mjs` (`--dry-run` first) is the CLI fallback. Never copy student work or other people's data (sessions, responses, attempts, `users` root docs) into dev; an admin's own roster docs are fine because student names stay in their Drive file. Student sign-in on dev uses the mock class (`organizations/orono/testClasses`).
- **Credentials.** Prod scripts use `scripts/service-account-key.json`; dev uses `gcloud auth application-default login`. CI deploys dev with keyless Workload Identity Federation (`github-deploy@spartboard-dev`; the provider condition admits only `refs/heads/dev-*` in this repo); prod CI still uses the `FIREBASE_SERVICE_ACCOUNT` key.
- **Cloud sessions** have no key and no `gcloud auth`: the proxy replaces the `Authorization` header on every `*.googleapis.com` request with a `claude-cloud@spartboard-dev` token, so any placeholder works (gcloud already sends one). It has `datastore.user`, `firebase.admin` and `logging.viewer` on `spartboard-dev`, and `datastore.user` (Firestore read and write, no other services) on `spartboard`, so every cloud thread can write prod and only the rule below stops it. Run a repo script with `scripts/cloud-run.sh scripts/<name> [args]` (dev by default; prefix `CLOUD_RUN_PROJECT=prod` for prod, even for scripts that hardcode `spartboard`), which starts the metadata shim, sends firebase-admin through the proxy over REST and stands the injected token in for the prod key. Prod needs Paul's typed OK in the thread naming the script and its exact arguments, for reads and dry runs too; run nothing else and change no argument without a new OK. Dry-run first and show Paul the dry-run output before he OKs `--apply`. Never ask for a prod role beyond Firestore.
- **The team's shared cloud environment can only read dev logs.** Its `*.googleapis.com` secret is `claude-cloud-team@spartboard-dev`, with `logging.viewer` on `spartboard-dev` and nothing else: no Firestore in either project, no deploy rights, and no tour-anchor token (`tourAnchorApi` returns 401). The previous bullet's Firestore access is Paul's personal environment only: in the team environment `scripts/cloud-run.sh` and every Firestore or prod call fail by design, so say so and hand that step to Paul instead of retrying.
- **New function secrets go in both projects.** A `defineSecret` missing from `spartboard-dev` fails the dev deploy. Paul sets real values; ClassLink and Spotify are placeholders in dev (ClassLink nightly sync is off there).
- **Shared Drive app.** Dev reuses prod's Google OAuth client (`drive.file` is per client), so dev can read Paul's real Drive files. A dev-only write guard (`utils/devDriveWriteGuard.ts`, mirrored in `functions/src/devDriveWriteGuard.ts`) lets the dev site and dev functions change only files inside the separate "SpartBoard Dev" Drive folder or created in that tab or instance, plus any file dev made through the Sheets, Docs or Slides API (those can't take a parent folder, so the guard marks them with a Drive property), so editing a synced item on dev fails rather than writing prod's file. AI runs on Vertex billed to the dev project.
- **Before changing `firestore.rules`**, read `.claude/rules/firestore-rules.md` (the two size caps, the PR size budget, the shorthands and the dev release test). It loads on its own when you open the rules file.
- A new `admin_settings` kill switch ships off in both projects; toggle it on dev through the admin panel to test.
- **"Sync from prod" button** (sidebar footer, dev site only, admins only): replaces the signed-in admin's dev boards (including Drawing widget canvases), folders, materials, rosters, profile, personal settings and verified class list with their prod ones (`syncMyMaterialsFromProdV1`), then mirrors the shared admin config (`syncConfigFromProdV1`: admin settings, feature/global permissions, buildings and bell schedules, help, standards, org subcollections), deleting dev-only docs except `admins` and Playground Sketches (prod Sketches overwrite dev ones by id, without their picture), keeping only admin member docs and forcing ClassLink sync off. Both live in `functions/src/devSyncFromProd.ts`. It resets any flag switched on in dev for testing. One-way and read-only on prod; it reads through the prod-only `devSyncExportV1` (`functions/src/devSyncExport.ts`), which accepts only the dev functions identity and serves only allowlisted config, plus the own materials and verified class list of the prod admins named in its `MATERIALS_SYNC_EMAILS` (add an account there before it can sync materials). Never give a dev identity a credential that reads prod Firestore. OAuth tokens, assignments, PLC state and group email alerts are never copied. Nothing flows dev → prod, by design: never build a two-way sync.

## Releasing a feature: behind a flag, on for Paul first

Every new user-facing feature or behaviour change reaches `main` switched **off for teachers** and switched on only for Paul, who uses it in prod on his real account before it opens to everyone. Paul tests on `spartboard-dev` while building; the flag is how he tests in prod after release.

- **Non-widget features:** add an id to `GlobalFeature` (`types.ts`) and a `FEATURE_DEFAULTS` entry in `config/featureDefaults.ts` with `defaultAccessLevel: 'admin'`, `defaultEnabled: true`, `missingDocPublic: false`, `stage: 'preview'`, plus the row's `label`, `icon`, `description` and `afterLaunch` (`'retire'` for a redesign whose gate is deleted once public, `'keep'` for a lasting capability; a `keep` flag also names its `widget` or `category`). Admins get a preview flag before any doc exists; teachers don't. Add the id to `functions/src/featureMissingDoc.ts` too (a test fails if it drifts). Gate every entry point with `canAccessFeature('<id>')`.
- **New widgets / internal tools:** the same idea through `feature_permissions` (`canAccessWidget`): ship at access level `admin` (or `beta` with Paul's email).
- **Org-wide rollout switches** (`admin_settings/*`, listed in `config/rolloutSwitches.ts` and shown on the Previews tab) have no per-user targeting; when one is needed, AND it with a `global_permissions` gate, as the Quiz widget does with `paperSheetsRollout.enabled && canAccessFeature('paper-answer-sheets')`.
- **Admins always pass admin/beta gates**, so "on for Paul" really means Paul plus the other `/admins`. Say so in the PR if that matters for the feature.
- **The PR description must say** which flag gates the feature, its starting access level, and the admin path to open it: Admin Settings > Access > Previews (or Widgets for a widget) > set to Public. A `stage: 'preview'` flag that is saved Public shows "Ready to retire" or "Ready to graduate" there; Paul asks an agent to retire it (delete the gate and the registry entry, add the changelog note) or to graduate it (`stage: 'permanent'`). Paul flips it after testing in prod; agents never open a flag to Public on prod themselves.
- **Exempt:** bug fixes that restore intended behaviour, copy and styling tweaks, internal/admin-only tools, and dev-only tooling. When in doubt, flag it.
- **Changelog:** a flagged feature gets its What's New entry (a `changelog.d/` fragment) when the flag opens to everyone, not when the code merges.

## Architecture gotchas

- Canvas hot path (BoardCanvas → WidgetRenderer → DraggableWindow) must use `DashboardActionsContext` / the canvas store from `context/dashboardCanvasStore.ts`, not the full `useDashboard()` value, which re-renders on every provider commit.
- `useToolVisibility()` throws outside `DashboardProvider`. Subs portal and student apps don't mount it — guard or avoid it there.
- `isAdmin` is `null` while loading, `true`/`false` when loaded. Admin status = a document exists at `/admins/{email}`.
- Non-admin clients read `feature_permissions_public` / `global_permissions_public` (CF-mirrored, betaUsers stripped) plus own `beta_grants/{email}`; only admins read the originals. Keep secrets out of permission `config`.
- Feature permissions default to public when no `feature_permissions` record exists; `enabled: false` disables a widget for everyone, admins included.
- **Assignment widgets reuse the Quiz shells** (Quiz, Writing, Video Activity, Flashcards, Mini Apps, Guided Learning and any new `AssignmentKind`): the monitor, Live view, results and grader come from `components/widgets/QuizWidget/components/monitor/`, `results/` and `FreeResponseGrader`; extend the shared piece when it lacks something, never rebuild it. `tests/assignmentShells.static.test.ts` fails on a local copy and names the component to use; read `.claude/rules/assignment-shells.md` first.
- **Teacher uploads go to the teacher's Google Drive, never Firebase Storage or a Firestore blob** (Drive is unlimited, Storage is billed): `uploadDriveAsset` from `utils/driveAssetUpload.ts`, as `useStorage().uploadHotspotImage` does. Storage is only for student work, admin/district assets and files a function processes. `tests/storageUploads.static.test.ts` fails on any new Storage write, writable `storage.rules` path or direct `makePublic` call; read `.claude/rules/storage-uploads.md` first.
- Dashboard IDs are UUIDs, not Firestore auto-IDs. Always check `user?.uid` before Firestore operations, and return the unsubscribe function from real-time listeners.
- Collections and access rules: read `firestore.rules`. Students use anonymous Firebase Auth with a PIN.
- `firebase.json` has no hosting `predeploy` hook. Run `pnpm run build` before a manual `firebase deploy --only hosting`.
- **useEffect is an escape hatch, not a default**: Only use `useEffect` to synchronize with an external system (Firestore, Firebase Auth, DOM events, timers, Web Audio API, localStorage, etc.). Do NOT use it to compute derived state, reset state on prop changes, or chain state updates — these all cause extra render passes and subtle bugs. Instead:
  - Compute derived values inline during render (or with `useMemo` if expensive).
  - New code never reads or writes `ref.current` during render (the `react-hooks/refs` lint rule fails on it; older sites carry per-line disables). For a callback an effect needs, use `useEffectEvent`; for a latest-value ref read in handlers, assign it in `useLayoutEffect`.
  - Reset state on prop change using a `key` prop or the "adjusting state while rendering" pattern (store the previous prop value in state, compare during render, call the setter immediately if they differ).
  - Move event-triggered logic into the event handler, not an effect.

## Board isolation: config keys are per-board unless explicitly allowlisted

**Every widget config key belongs to its board and only its board.** A teacher running a
separate board per class section must be able to keep a different To-Do list, link set,
roster, or note on each one. Content must never follow a widget type across boards.

The one exception is **visual appearance**, which persists per-user so a teacher who picks
a font once doesn't re-pick it on every board. That carry-over is driven by the closed
`APPEARANCE_CONFIG_KEYS` allowlist in `utils/widgetConfigPersistence.ts`.

Rules when adding or changing a widget config:

- **The allowlist is closed by default.** A new config key is automatically per-board. You
  do not need to register anything to keep data isolated — that is the default and it is
  the safe one.
- **Only add a key to the allowlist if it is purely visual** and carries no lesson content,
  student names, or teacher-authored text. If you are unsure, leave it off: the cost of
  omitting a key is "styling didn't stick," while the cost of adding a content key is a
  teacher's data leaking between class sections.
- **Never add a nested key.** The allowlist only matches top-level keys. Per-item colors
  inside `cards`, `nodes`, or custom-widget blocks travel with their content and need no
  entry.
- **Explicit "save as preset" features do not use this path.** Stations presets and the
  Hotspot Image library write to `savedWidgetPresets`, a separate profile field the
  defaults machinery never touches.

This inverts an earlier blocklist design that leaked Checklist `items` and Links `urls`
across every board on the account. Deny-by-omission fails toward data leakage; the
allowlist fails toward a cosmetic annoyance.

## CI and conventions

- **Every PR targets `dev-paul`, never `main`**, including cloud-session PRs. A session branch can start from `main`, so before the first push run `git rebase --onto origin/dev-paul $(git merge-base HEAD origin/main)` if `git log origin/dev-paul..HEAD` shows commits that are not yours (never on a branch that merges `origin/main` back into dev-paul: keep that merge commit and land it with `gh pr merge --merge`). Only Paul's promotion PRs and `/hotfix` PRs go into `main`. Rulesets require a PR and a green `summary` check on `main` and `dev-paul`; only Paul can bypass, and only Paul merges into `main`.
- Pushes to `dev-*` deploy to `spartboard-dev`; pushes to `main` deploy production. See "Firebase projects" above.
- **Don't update a green PR because `dev-paul` moved.** `dev-paul` doesn't require up-to-date PRs, and its push run rechecks the merged tree; updating only restarts CI. Update on a conflict only. Sliced work merges into one `integration/<feature>` branch, then one PR into `dev-paul`. See [docs/DEV_WORKFLOW.md](docs/DEV_WORKFLOW.md#merging-into-dev-paul-without-restarting-ci).
- **No checks on a PR means look for a merge conflict first.** GitHub runs no `pull_request` checks while a PR conflicts with its base, and shows no error. The PR Conflicts workflow labels it `merge-conflict` and comments. When CI hasn't started a few minutes after a push, check `mergeable` on the PR (`mergeable_state: dirty` is a conflict). If it conflicts, run `git fetch origin <base> && git merge origin/<base>`, resolve keeping both sides' intent, run the related tests, and push without waiting to be asked. Never force-push to fix a conflict.
- **Don't create shared-file conflicts.** Release notes go in a new `changelog.d/<name>.json` file, one per PR. Don't append to a shared list in another file. GitHub deletes a branch when its PR merges, so never list branches to delete.
- `pr-validation.yml` runs on every PR; its `summary` job is the required check and fails when any job fails. Docs-only PRs pass in seconds. `preflight` waits for an in-progress `firebase-dev-deploy.yml` run on the PR's head SHA and, if it passed, skips everything except E2E. Release PRs (`dev-paul` into `main`) skip the widget grader.
- A push to `main` skips the checks when its tree equals an already-validated PR head, deploys only changed backend targets, then smoke-tests prod (`scripts/smoke-test.mjs`) and rolls hosting back to the previous release, opening an issue, if it fails.
- **Release notes** (`public/changelog.json` plus `changelog.d/` fragments) are read by teachers, not developers. Never name a feature flag, a Firestore path or an internal mechanism in it, and check every claim against what admin settings actually enable rather than what the code defines. See [docs/DEV_WORKFLOW.md](docs/DEV_WORKFLOW.md#how-to-write-a-release-note).
- **Comments are banned in `.ts`/`.tsx`** (`local/no-comments`). Write none: name things so the code reads on its own, put a lasting decision in `docs/adr/`, and put root-cause narrative in the PR description. Comments that existed before are counted in `eslint-rules/commentBaseline.json` and may only go down; a sweep lowers them with `pnpm run comments:baseline`; use the `delete-comment` skill for a sweep. Tool-read markers (`eslint-`, `@ts-`, `no-tour-anchor:`, `allow-*:`, `Generated from`) are exempt.
- Widgets are not virtualized — keep dashboards to about 20 widgets.

### Plans in `docs/plans/`

`docs/plans/` holds only live plans; a plan moves to the read-only `docs/plans/shipped/` once its feature is built. Before revising or moving one, read `.claude/rules/plans.md` (it loads on its own when you open a plan).

### The two backlogs

- `AGENT_BACKLOG.md` holds work an agent can do without asking, as self-contained `AB-n` briefs; `PAUL_TODO.md` holds work that needs Paul, as `PT-n` items marked "You" (only he can) or "🤖 With an agent" (he approves or steers; the item carries a paste-ready prompt).
- **Each item is its own file**, `backlog/agent/<section>/AB-n-<words>.md` or `backlog/paul/<section>/PT-n-<words>.md`; the two root files hold only the instructions, and `pnpm backlog check` (run on every PR) fails on an item written into them. `pnpm backlog print` shows the whole list.
- The nightly backlog drain routine (`docs/routines/backlog-drain.md`) works through Ready, so Ready holds only work that needs nothing from Paul. Release reviews fix S findings as `release fix:` PRs instead of filing them, and PR sweeps and drain workers fix S findings in the PR they're in; file only M+ work or work that needs Paul, and send a no-impact minor (never security) straight to Known limits.
- Delete an item's file in the PR that finishes it. A new item takes `pnpm backlog next AB` (or `PT`); IDs are never reused. Anything needing Paul's click, test, decision or OK becomes a `PT-` item, with its agent half in `backlog/agent/20-blocked/` naming the `PT-` ID. A flag waiting on his prod test is one table row in `backlog/paul/23-flags-to-test-and-open/` with its retire prompt.
