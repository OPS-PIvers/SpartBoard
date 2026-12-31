---
name: new-widget
description: Use this skill whenever building a new widget for the SPART Board or making significant structural changes to an existing widget. Covers the complete widget creation workflow including type registration, file structure, component architecture, CSS container query scaling rules, the settings schema, admin config wiring, and all required config file updates. Follow the step-by-step checklist and refer to the provided templates and reference implementations to ensure your widget integrates seamlessly with the SPART Board's architecture and design standards.
---

# New widget

Copy the closest existing widget rather than a template: `Checklist` (list and schema settings), `ClockWidget` (hero number), `Weather` (icon and text), `QRWidget` (empty state), `ExpectationsWidget` (transparent root). `components/widgets/CLAUDE.md` holds the scaling and appearance rules, and `components/CLAUDE.md` the shared controls, copy and tour anchors.

## What to register

The compiler catches a missing entry only in the maps marked "exhaustive". Then `pnpm check:changed --fix` rewrites the generated lists.

1. `functions/src/shared/widgetType.ts`: the `WidgetType` member (kebab-case). `types.ts`: the config interface, the `WidgetConfig` union and a `ConfigForWidget` branch.
2. `components/widgets/YourWidget/Widget.tsx` and `index.ts`. The export name must match the `lazyNamed` argument exactly, or the widget shows a loading spinner forever.
3. `components/widgets/WidgetRegistry.ts`: `WIDGET_COMPONENTS`, `WIDGET_SCALING_CONFIG` (exhaustive; always `skipScaling: true`) and `WIDGET_SETTINGS_SCHEMAS` (exhaustive; `noSettingsSchema` when there are none).
4. Settings: `pnpm run new-widget-settings your-widget`, after step 3's `WIDGET_COMPONENTS` entry. It scaffolds `settings.schema.ts`, its test, a config fixture and a locale namespace. The drawer renders only schemas, so never write a `Settings.tsx`. Groups `content` and `behavior` show on the Settings tab, `display` on Style; `styleKeys` adds the shared appearance fields. Field types are in `components/settings/schema/types.ts`; anything else is a `custom` field in `settingsFields.tsx`.
5. `config/tools.ts`, `config/widgetDefaults.ts` (exhaustive; use `satisfies YourWidgetConfig`, and match `w`/`h` to the scaling config) and `config/widgetGradeLevels.ts` (exhaustive).
6. Admin config: see the `admin-widget-config` skill. At least a panel in `BUILDING_CONFIG_PANELS`, and a `case` in `getAdminBuildingConfig` (`utils/adminBuildingConfig.ts`); without the `case`, saved building defaults are ignored.
7. Tour anchors: tag the primary actions with `tourAttr('<type>.<action>', widget.id)` as a string literal and register each in `functions/src/shared/tour/tourAnchors.ts` with `perWidget: true`. Add the widget's face to `functions/src/shared/tour/tourSurfaces/widgets.ts` and its admin panel to `functions/src/shared/tour/tourSurfaces/admin.ts`. Set `persists: true` on a click that assigns, shares, publishes, goes live or changes account settings, and `destructive: true` on one that deletes or clears.
8. `data-pii` on elements that show student faces, photos, drawings or free-form student content, so tour recordings blur them. Roster names in text are matched automatically.
9. Release gate: `'<type>': 'admin'` in `WIDGET_DEFAULT_ACCESS_LEVEL` (`config/featureDefaults.ts`). **Without it a widget with no permission record is public to every teacher.** Also add the type to `WIDGET_PACKAGES` in both `config/districtPackages.ts` and `functions/src/districtPackages.ts`.

## Transparency

`DraggableWindow` owns the window's background, and the Transparency slider controls it. Keep the root of `Widget.tsx` transparent in every state, including loading, empty and error, and never put a background on `WidgetLayout`'s `contentClassName`. A fill there makes the slider look broken. Inner surfaces such as rows, cells and cards use `hexToRgba(cardColor, cardOpacity)` from the config.

## Widgets with stages

A widget that starts, pauses, ends or reveals, runs on a timer, or syncs a teacher view with student views keeps its state in one discriminated union with a pure reducer, in `yourWidgetState.ts` beside the widget. Write the transition tests with it. No state library without asking Paul.

- Reuse first: `utils/sessionLifecycle.ts` for an assigned session's run state, `utils/timeToolClock.ts` for a countdown or stopwatch, `utils/quizStudentPhase.ts` or `components/miniApp/miniAppViewState.ts` as the shape for a student screen.
- Pass `now` on the event. A disallowed event returns the same object, and tests assert that with `toBe`.
- Keep the stored config or session doc flat, and read it through one `derive…State(doc, now)` function. Changing the stored shape of existing session or response docs needs a migration plan Paul approves.
- Never use a config field as an event, such as an incrementing `trigger`: every open tab acts on it.
- Enforce teacher-only transitions in `firestore.rules`, not only in the UI, and refuse student writes after the end. Test reads and writes, and read `.claude/rules/firestore-rules.md` first.
- Before coding, list the cases where screens can disagree: the teacher ends while a student submits, a student reloads after the end, two teacher tabs, an offline student, the close time passing. Test each one. Teacher writes that depend on the current state check it with `transition()` first, so a stale tab can't revive an ended session.

## Assignment widgets

Build the monitor, Live view, results and grader from the Quiz shared pieces, and add the new `AssignmentKind` to `ASSIGNMENT_WIDGETS` in `tests/assignmentShells.static.test.ts`. Read `.claude/rules/assignment-shells.md` first.

## Scorecard before the PR

A new widget needs a B or better under `docs/plans/WIDGET_RUBRIC.md` (R24):

1. Add `empty`, `typical` and `stress` fixtures in `components/dev/widgetGrader/fixtures/` (see `components/dev/widgetGrader/README.md`) and an empty `docs/widget-rubric/scorecards/<type>.json`.
2. Grade it with `/grade-widget <type>`.
3. `node scripts/widget-grader/loop.ts new-widget --type <type>` must pass. Fix the lowest dimension first and grade again until it does.
4. Commit the scorecard and put the letter and dimension scores in the PR description.
