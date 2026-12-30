---
paths:
  - 'vite.config.ts'
  - '.claude/launch.json'
  - 'scripts/devServerFsDeny.ts'
  - '.env*'
---

# Local dev servers

- The dev and preview servers listen on localhost only; `--host` opens one run to the network. `server.fs.deny` (`scripts/devServerFsDeny.ts`) refuses the service-account key and the local production-data folders (`scripts/output/`, `Data/`, `Quizzes/`, `Dashboards/`); keep new local exports in one of those or add them there.
- Claude Code dev servers (`.claude/launch.json`): `vite-dev` (3000, real sign-in on `spartboard-dev`), `vite-dev-prod` (3004, localhost on **prod**, red banner), `vite-harness` (56300, `VITE_AUTH_BYPASS=true`, for `/*-dev` harness pages and screenshots only), `vite-verify` (56320, bypass plus a dummy Firebase project so nothing reaches any backend; driven by the `verify-spartboard` skill), `functions-emulator` (5001).
- `pnpm dev` reads the committed `.env.development` (the `spartboard-dev` web config), which beats `.env.local`; personal overrides go in `.env.development.local`. `pnpm run dev:prod` uses `.env.prod-local`. Never commit `.env.local`.
- Sign in with Google for real on localhost; the session persists per origin. Drive and the Picker need one of the registered origins `http://localhost:3000`-`3004`.
- `VITE_AUTH_BYPASS='true'` signs in a mock admin (`mock-user-id`) and skips Auth/permission listeners. It is disabled in production builds and is client-side only — it does **not** bypass Firestore security rules.
