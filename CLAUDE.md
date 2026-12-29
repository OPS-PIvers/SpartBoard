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
- `pnpm run test:rules` runs the rules tests on the Firestore emulator.
- `pnpm run changelog:draft` prints a draft release note. Save it as a new `changelog.d/<name>.json` file (see `changelog.d/README.md`), never as an edit to the shared `public/changelog.json`. Every bullet must be rewritten before committing — the rules are in [docs/DEV_WORKFLOW.md](docs/DEV_WORKFLOW.md#how-to-write-a-release-note), and both `overview` and `details` are shown to every user.
- `pnpm run <script> -- <flags>` forwards a literal `--` and Vitest then ignores the flags. Omit the `--`.
- Dev servers (`.claude/launch.json`): `vite-dev` is real sign-in on `spartboard-dev`, `vite-verify` reaches no backend, `vite-dev-prod` is **prod**. More in `.claude/rules/local-servers.md`.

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

- A push to `dev-paul` never touches production. How deploys are planned: `.claude/rules/firebase-projects.md`.
- **Compatibility is a release-time rule.** Merges into `dev-paul` don't need gating on a marker only the new client writes. At a `main` release, rules and function changes have to tolerate a teacher's already-open tab running the previous client, and read-rule tightening needs that marker.
- **CLI and MCP default to prod.** `.firebaserc` `default` (and the Firebase MCP's active project) is `spartboard`. Pass `--project dev` for any ad-hoc deploy, rules release, log read or data change, and never deploy to prod by hand unless Paul asks.
- **Verify on localhost, isolated first.** Agents check UI changes with `vite-verify` (the `verify-spartboard` skill), and with `vite-dev` signed in for real when the proof needs a backend: saving or loading, Drive, AI, student joins, rules. The deployed https://spartboard-dev.web.app is for phone, Chromebook and student-flow checks. Never verify unreleased work on prod.
- **Prod data needs Paul's typed OK in the thread**, naming the script and its exact arguments, for reads and dry runs too. Run nothing else and change no argument without a new OK. Show him the dry run before he OKs `--apply`.
- **Cloud sessions** run repo scripts with `scripts/cloud-run.sh scripts/<name> [args]` (dev by default; `CLOUD_RUN_PROJECT=prod` for prod). Paul's environment can write Firestore in both projects, so only the rule above protects prod. The team's shared environment can only read dev logs: hand Firestore steps to Paul. Never ask for a prod role beyond Firestore.
- **Never copy student work or other people's data into dev**, never give a dev identity a credential that reads prod Firestore, and never build a dev to prod sync.
- **New function secrets go in both projects**, or the dev deploy fails. Paul sets the values.
- **Read `.claude/rules/firebase-projects.md`** before work on credentials, the "Sync from prod" button, the dev Drive write guard, or deploys.
- **Before changing `firestore.rules`**, read `.claude/rules/firestore-rules.md` (the two size caps, the PR size budget, the shorthands and the dev release test). It loads on its own when you open the rules file.

## Releasing a feature: behind a flag, on for Paul first

Every new user-facing feature or behaviour change reaches `main` switched **off for teachers** and switched on only for Paul, who uses it in prod on his real account before it opens to everyone. Paul tests on `spartboard-dev` while building; the flag is how he tests in prod after release.

- **Non-widget features:** add an id to `GlobalFeature` (`types.ts`) and a `FEATURE_DEFAULTS` entry in `config/featureDefaults.ts` with `defaultAccessLevel: 'admin'`, `defaultEnabled: true`, `missingDocPublic: false`, `stage: 'preview'`, plus the row's `label`, `icon`, `description` and `afterLaunch` (`'retire'` for a redesign whose gate is deleted once public, `'keep'` for a lasting capability; a `keep` flag also names its `widget` or `category`). Admins get a preview flag before any doc exists; teachers don't. Add the id to `functions/src/featureMissingDoc.ts` too (a test fails if it drifts). Gate every entry point with `canAccessFeature('<id>')`.
- **New widgets / internal tools:** the same idea through `feature_permissions` (`canAccessWidget`): ship at access level `admin` (or `beta` with Paul's email).
- **Org-wide rollout switches** (`config/rolloutSwitches.ts`) can't target one person; AND them with a `canAccessFeature` gate.
- **The PR description must say** which flag gates the feature, its starting access level, and the admin path to open it: Admin Settings > Access > Previews (or Widgets for a widget) > set to Public. A `stage: 'preview'` flag that is saved Public shows "Ready to retire" or "Ready to graduate" there; Paul asks an agent to retire it (delete the gate and the registry entry, add the changelog note) or to graduate it (`stage: 'permanent'`). Paul flips it after testing in prod; agents never open a flag to Public on prod themselves.
- **Exempt:** bug fixes that restore intended behaviour, copy and styling tweaks, internal/admin-only tools, and dev-only tooling. When in doubt, flag it.
- **Changelog:** a flagged feature gets its What's New entry (a `changelog.d/` fragment) when the flag opens to everyone, not when the code merges.
- Retiring, graduating and rollout switch details: `.claude/rules/feature-flags.md`.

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
- **useEffect is an escape hatch, not a default**: Only use `useEffect` to synchronize with an external system (Firestore, Firebase Auth, DOM events, timers, Web Audio API, localStorage, etc.). Do NOT use it to compute derived state, reset state on prop changes, or chain state updates — these all cause extra render passes and subtle bugs. Instead:
  - Compute derived values inline during render (or with `useMemo` if expensive).
  - New code never reads or writes `ref.current` during render (the `react-hooks/refs` lint rule fails on it; older sites carry per-line disables). For a callback an effect needs, use `useEffectEvent`; for a latest-value ref read in handlers, assign it in `useLayoutEffect`.
  - Reset state on prop change using a `key` prop or the "adjusting state while rendering" pattern (store the previous prop value in state, compare during render, call the setter immediately if they differ).
  - Move event-triggered logic into the event handler, not an effect.

## Board isolation: config keys are per-board unless explicitly allowlisted

**Every widget config key belongs to its board and only its board.** A teacher running a
separate board per class section must be able to keep a different To-Do list, link set,
roster, or note on each one. Content must never follow a widget type across boards.

Only purely visual keys in the closed `APPEARANCE_CONFIG_KEYS` allowlist (`utils/widgetConfigPersistence.ts`) follow the teacher. A new key is per-board unless you add it there, so leave it off if unsure, and never add one that holds lesson content, student names or teacher text. Full rules: `.claude/rules/board-isolation.md`.

## CI and conventions

- **Every PR targets `dev-paul`, never `main`**, including cloud-session PRs. A session branch can start from `main`, so before the first push run `git rebase --onto origin/dev-paul $(git merge-base HEAD origin/main)` if `git log origin/dev-paul..HEAD` shows commits that are not yours (never on a branch that merges `origin/main` back into dev-paul: keep that merge commit and land it with `gh pr merge --merge`). Only Paul's promotion PRs and `/hotfix` PRs go into `main`. Rulesets require a PR and a green `summary` check on `main` and `dev-paul`; only Paul can bypass, and only Paul merges into `main`.
- **Don't update a green PR because `dev-paul` moved.** `dev-paul` doesn't require up-to-date PRs, and its push run rechecks the merged tree; updating only restarts CI. Update on a conflict only. Sliced work merges into one `integration/<feature>` branch, then one PR into `dev-paul`. See [docs/DEV_WORKFLOW.md](docs/DEV_WORKFLOW.md#merging-into-dev-paul-without-restarting-ci).
- **No checks on a PR means look for a merge conflict first.** GitHub runs no `pull_request` checks while a PR conflicts with its base, and shows no error. The PR Conflicts workflow labels it `merge-conflict` and comments. When CI hasn't started a few minutes after a push, check `mergeable` on the PR (`mergeable_state: dirty` is a conflict). If it conflicts, run `git fetch origin <base> && git merge origin/<base>`, resolve keeping both sides' intent, run the related tests, and push without waiting to be asked. Never force-push to fix a conflict.
- **Don't create shared-file conflicts.** Release notes go in a new `changelog.d/<name>.json` file, one per PR. Don't append to a shared list in another file. GitHub deletes a branch when its PR merges, so never list branches to delete.
- `summary` in `pr-validation.yml` is the required check. How CI runs: `.claude/rules/ci.md`.
- **Release notes** (`public/changelog.json` plus `changelog.d/` fragments) are read by teachers, not developers. Never name a feature flag, a Firestore path or an internal mechanism in it, and check every claim against what admin settings actually enable rather than what the code defines. See [docs/DEV_WORKFLOW.md](docs/DEV_WORKFLOW.md#how-to-write-a-release-note).
- **Comments are banned in `.ts`/`.tsx`** (`local/no-comments`). Write none: name things so the code reads on its own, put a lasting decision in `docs/adr/`, and put root-cause narrative in the PR description. Comments that existed before are counted in `eslint-rules/commentBaseline.json` and may only go down; a sweep lowers them with `pnpm run comments:baseline`; use the `delete-comment` skill for a sweep. Tool-read markers (`eslint-`, `@ts-`, `no-tour-anchor:`, `allow-*:`, `Generated from`) are exempt.
- Widgets are not virtualized — keep dashboards to about 20 widgets.

### Plans in `docs/plans/`

`docs/plans/` holds only live plans; a plan moves to the read-only `docs/plans/shipped/` once its feature is built. Before revising or moving one, read `.claude/rules/plans.md` (it loads on its own when you open a plan).

### The two backlogs

- `backlog/agent/` holds `AB-n` items an agent can do without asking. `backlog/paul/` holds `PT-n` items that need Paul. One file per item; `pnpm backlog next AB` (or `PT`) gives the next ID.
- Delete an item's file in the PR that finishes it. Anything needing Paul's click, test, decision or OK becomes a `PT-` item. Read `.claude/rules/backlog.md` before filing one.
