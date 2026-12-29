---
name: admin-widget-config
description: 'Use this skill whenever the user asks to add, edit, create, or wire up a widget configuration modal in the SPART Board admin settings. This covers Admin Settings > Widgets > Widget Config Modal — NOT the user-level widget settings panel on the dashboard. Triggers include: add admin config for a widget, create a config modal, the widget needs global settings, add building defaults, wire up the config button, admin config is not showing, or any request to manage widget behavior from the admin level. Always use this skill for admin-level widget configuration — do not place these settings in the user-facing widget settings panel.'
---

# Admin widget config

The gear on a widget card in Admin Settings > Widgets sets building defaults and admin-only controls. It is not the teacher's settings drawer, which comes from the widget's `settings.schema.ts`. Read that schema first: every teacher setting worth a building default gets one here.

## Where it lives

`/feature_permissions/{widgetType}.config`, with per-building values under `buildingDefaults[canonicalBuildingId(id)]`. Only admins read that collection. A Cloud Function mirrors it to `feature_permissions_public` for everyone else, so never put an API key or other secret in `config`.

## Pick a path

- **Panel (most widgets):** `components/admin/YourWidgetConfigurationPanel.tsx`, taking `config` and `onChange`, registered in `BUILDING_CONFIG_PANELS` in `FeatureConfigurationPanel.tsx`. The shared modal saves it, so the panel never touches Firestore. Copy `ClockConfigurationPanel.tsx` or `DiceConfigurationPanel.tsx`.
- **Own modal (calendars, several tabs):** `components/admin/YourWidgetConfigurationModal.tsx`, rendered from `FeaturePermissionsManager.tsx` when `activeModalTool?.type` matches. Also add the type to `CUSTOM_MODAL_TYPES` there, or the generic modal opens too. Copy `SpecialistScheduleConfigurationModal.tsx`: shared `Modal`, `getDoc` then `setDoc(..., { merge: true })`.

Both paths also need the config interfaces in `types.ts` and a `case` in `getAdminBuildingConfig` (`utils/adminBuildingConfig.ts`) that checks each field before copying it. **Without the `case`, admins save defaults and new widgets ignore them.**

## Traps

- Spread `permissionIdentityFields(type, existing)` (`utils/featurePermissionRecord.ts`) into every save from your own modal. A record without `widgetType` is never found again.
- Skip Firestore when `isAuthBypass` is true.
- Get buildings from `useAdminBuildings()`, never the static `BUILDINGS`, with `useBuildingSelection` and `BuildingSelector`. Key by `canonicalBuildingId(...)`, and run the record through `canonicalizeBuildingKeyedRecord` before reading or spreading it, so legacy ids don't linger.
- For a value that follows the admin config after the widget is on a board, read `featurePermissions` from `useAuth()` with `useWidgetBuildingId(widget)`.
- Tour anchors use the shared ids: `tourFieldAttr('admin.widget-config.field', type, key)` on a field, and `tourTypeAttr('admin.widget-config.save', type)` (also `.close`, `.add`, `.remove`) on buttons. `Toggle` takes it through its `anchor` prop.
- Match the existing panels: `SettingsLabel`, `Card`, `Button`, and `addToast` after a save.
