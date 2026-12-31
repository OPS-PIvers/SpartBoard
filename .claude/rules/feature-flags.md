---
paths:
  - 'config/featureDefaults.ts'
  - 'config/rolloutSwitches.ts'
  - 'functions/src/featureMissingDoc.ts'
---

# Releasing a feature behind a flag

Every new user-facing feature or behaviour change reaches `main` switched **off for teachers** and switched on only for Paul, who uses it in prod on his real account before it opens to everyone. Paul tests on `spartboard-dev` while building; the flag is how he tests in prod after release.

- **Non-widget features:** add an id to `GlobalFeature` (`functions/src/shared/globalFeature.ts`) and a `FEATURE_DEFAULTS` entry in `config/featureDefaults.ts` with `defaultAccessLevel: 'admin'`, `defaultEnabled: true`, `missingDocPublic: false`, `stage: 'preview'`, plus the row's `label`, `icon`, `description` and `afterLaunch` (`'retire'` for a redesign whose gate is deleted once public, `'keep'` for a lasting capability; a `keep` flag also names its `widget` or `category`). Admins get a preview flag before any doc exists; teachers don't. Add the id to `functions/src/featureMissingDoc.ts` too (a test fails if it drifts). Gate every entry point with `canAccessFeature('<id>')`.
- **New widgets / internal tools:** the same idea through `feature_permissions` (`canAccessWidget`): ship at access level `admin` (or `beta` with Paul's email). Set a new widget's start in `WIDGET_DEFAULT_ACCESS_LEVEL` (`config/featureDefaults.ts`), because a widget with no record is public.
- **Org-wide rollout switches** (`admin_settings/*`, listed in `config/rolloutSwitches.ts` and shown on the Previews tab) have no per-user targeting; when one is needed, AND it with a `global_permissions` gate, as the Quiz widget does with `paperSheetsRollout.enabled && canAccessFeature('paper-answer-sheets')`.
- **Admins always pass admin/beta gates**, so "on for Paul" really means Paul plus the other `/admins`. Say so in the PR if that matters for the feature.
- **The PR description must say** which flag gates the feature, its starting access level, and the admin path to open it: Admin Settings > Access > Previews (or Widgets for a widget) > set to Public. A `stage: 'preview'` flag that is saved Public shows "Ready to retire" or "Ready to graduate" there; Paul asks an agent to retire it (delete the gate and the registry entry, add the changelog note) or to graduate it (`stage: 'permanent'`). Paul flips it after testing in prod; agents never open a flag to Public on prod themselves.
- **Exempt:** bug fixes that restore intended behaviour, copy and styling tweaks, internal/admin-only tools, and dev-only tooling. When in doubt, flag it.
- **Changelog:** a flagged feature gets its What's New entry (a `changelog.d/` fragment) when the flag opens to everyone, not when the code merges.
