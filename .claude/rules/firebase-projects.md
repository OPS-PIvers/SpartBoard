---
paths:
  - '.firebaserc'
  - 'firebase.json'
  - '.env*'
  - 'scripts/cloud-run.sh'
  - 'scripts/dev-seed/**'
  - 'functions/src/devSync*'
  - 'functions/src/devDriveWriteGuard.ts'
  - 'utils/devDriveWriteGuard.ts'
  - '.github/workflows/firebase-*.yml'
  - '.github/scripts/plan-deploy.sh'
---

# The prod and dev Firebase projects

Read this before touching credentials, prod data, the dev sync, or the deploy setup. The short safety rules in `CLAUDE.md` always apply.

A push to `dev-paul` never touches production. `.github/scripts/plan-deploy.sh` maps each branch to its hosting site and deploys only changed backend targets; a branch other than `dev-paul` deploys backend only when it already contains `origin/dev-paul`, because functions deploy with `--force`. Actions > Deploy Dev Branches > Run workflow with `full_backend` redeploys everything. Plan and decisions: `docs/plans/shipped/DEV_FIREBASE_PROJECT.md`.

- **Dev data is config plus the syncing admin's own materials.** The "Sync from prod" button (below) mirrors admin config; `node scripts/dev-seed/copy-config-from-prod.mjs` (`--dry-run` first) is the CLI fallback. Never copy student work or other people's data (sessions, responses, attempts, `users` root docs) into dev; an admin's own roster docs are fine because student names stay in their Drive file. Student sign-in on dev uses the mock class (`organizations/orono/testClasses`).
- **Credentials.** Prod scripts use `scripts/service-account-key.json`; dev uses `gcloud auth application-default login`. CI deploys dev with keyless Workload Identity Federation (`github-deploy@spartboard-dev`; the provider condition admits only `refs/heads/dev-*` in this repo); prod CI still uses the `FIREBASE_SERVICE_ACCOUNT` key.
- **Cloud sessions** have no key and no `gcloud auth`: the proxy replaces the `Authorization` header on every `*.googleapis.com` request with a `claude-cloud@spartboard-dev` token, so any placeholder works (gcloud already sends one). It has `datastore.user`, `firebase.admin` and `logging.viewer` on `spartboard-dev`, and `datastore.user` (Firestore read and write, no other services) on `spartboard`, so every cloud thread can write prod and only the rule below stops it. Run a repo script with `scripts/cloud-run.sh scripts/<name> [args]` (dev by default; prefix `CLOUD_RUN_PROJECT=prod` for prod, even for scripts that hardcode `spartboard`), which starts the metadata shim, sends firebase-admin through the proxy over REST and stands the injected token in for the prod key. Prod needs Paul's typed OK in the thread naming the script and its exact arguments, for reads and dry runs too; run nothing else and change no argument without a new OK. Dry-run first and show Paul the dry-run output before he OKs `--apply`. Never ask for a prod role beyond Firestore.
- **The team's shared cloud environment can only read dev logs.** Its `*.googleapis.com` secret is `claude-cloud-team@spartboard-dev`, with `logging.viewer` on `spartboard-dev` and nothing else: no Firestore in either project, no deploy rights, and no tour-anchor token (`tourAnchorApi` returns 401). The previous bullet's Firestore access is Paul's personal environment only: in the team environment `scripts/cloud-run.sh` and every Firestore or prod call fail by design, so say so and hand that step to Paul instead of retrying.
- **New function secrets go in both projects.** A `defineSecret` missing from `spartboard-dev` fails the dev deploy. Paul sets real values; ClassLink and Spotify are placeholders in dev (ClassLink nightly sync is off there).
- **Shared Drive app.** Dev reuses prod's Google OAuth client (`drive.file` is per client), so dev can read Paul's real Drive files. A dev-only write guard (`utils/devDriveWriteGuard.ts`, mirrored in `functions/src/devDriveWriteGuard.ts`) lets the dev site and dev functions change only files inside the separate "SpartBoard Dev" Drive folder or created in that tab or instance, plus any file dev made through the Sheets, Docs or Slides API (those can't take a parent folder, so the guard marks them with a Drive property), so editing a synced item on dev fails rather than writing prod's file. AI runs on Vertex billed to the dev project.
- A new `admin_settings` kill switch ships off in both projects; toggle it on dev through the admin panel to test.
- **"Sync from prod" button** (sidebar footer, dev site only, admins only): replaces the signed-in admin's dev boards (including Drawing widget canvases), folders, materials, rosters, profile, personal settings and verified class list with their prod ones (`syncMyMaterialsFromProdV1`), then mirrors the shared admin config (`syncConfigFromProdV1`: admin settings, feature/global permissions, buildings and bell schedules, help, standards, org subcollections), deleting dev-only docs except `admins` and Playground Sketches (prod Sketches overwrite dev ones by id, without their picture), keeping only admin member docs and forcing ClassLink sync off. Both live in `functions/src/devSyncFromProd.ts`. It resets any flag switched on in dev for testing. One-way and read-only on prod; it reads through the prod-only `devSyncExportV1` (`functions/src/devSyncExport.ts`), which accepts only the dev functions identity and serves only allowlisted config, plus the own materials and verified class list of the prod admins named in its `MATERIALS_SYNC_EMAILS` (add an account there before it can sync materials). Never give a dev identity a credential that reads prod Firestore. OAuth tokens, assignments, PLC state and group email alerts are never copied. Nothing flows dev → prod, by design: never build a two-way sync.
- `firebase.json` has no hosting `predeploy` hook. Run `pnpm run build` before a manual `firebase deploy --only hosting`.
