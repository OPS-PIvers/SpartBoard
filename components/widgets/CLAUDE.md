# Widget development

Loaded when working under `components/widgets/`. New widgets: use the `new-widget` skill (full
registration checklist). Admin-level widget config modals: use the `admin-widget-config` skill.

**Assignment widgets** (Quiz, Writing, Video Activity, Flashcards, Mini Apps, Guided Learning, any new one) build their monitor, Live view, results and grader from the Quiz shared pieces in `QuizWidget/components/monitor/`, `results/` and `FreeResponseGrader`, never from scratch. See `.claude/rules/assignment-shells.md`; `tests/assignmentShells.static.test.ts` enforces it.

**Quiz is student-paced only.** Teacher-paced and game play belong to the Review widget. `QuizSessionMode` still lists `'teacher'` and `'auto'` (view-only shares write `'teacher'`), so don't read those as Quiz features a teacher can pick.

## Content scaling with container queries

`skipScaling: true` widgets (nearly all; `WidgetRegistry.ts`) put their content in a CSS container (`container-type: size`), so every size is a container unit. `drawing` omits it and uses `transform: scale()`.

- Text uses `cqmin` only, never `cqw` and `cqh` mixed. Cap with `min(Npx, Xcqmin)` so text never grows past N px.
- Never use fixed Tailwind text or size classes (`text-sm`, `w-12`, `gap-4`, an `<Icon size={24}>`) in front-face content. Use inline `min(Npx, Xcqmin)` for font size, icon size, gap and padding.
- Hero text scales hard (`min(48px, 25cqmin)`, or a higher cap for a clock or timer); labels around 5cqmin; metadata 3.5-4.5cqmin. Keep headers and footers compact so content dominates.
- Settings render in the drawer outside the container, so a `custom` field uses normal Tailwind classes.
- Empty and error states use `ScaledEmptyState`. `renderCatalystIcon(name, 'min(32px, 8cqmin)')` takes CSS sizes on a front face.
- Reference widgets: `Weather/Widget.tsx`, `RecessGear/Widget.tsx`, `LunchCount/redesign/RedesignedLunchCount.tsx`.

## Audio

Sound goes through the shared `AudioContext` in `utils/timeToolAudio.ts` (`getAudioCtx()`, `resumeAudio()` from a user gesture); `tests/agentRules.static.test.ts` fails on a new `new AudioContext`.

## Persistence

- Update widget state via `updateWidget(id, { config: {...} })`; it debounces and syncs to Firestore. `saveCurrentDashboard()` is only for rare manual saves.
- Widget z-index starts at 1; never set it manually — use `bringToFront(id)`. Dimensions are px, not percentages.
- The `flipped` flag means the widget's settings drawer is open. It is managed by `DraggableWindow` and `SettingsDrawerHost`, not individual widgets.
- A live-tour anchor (`tourAttr`) that only shows after setup declares it with `requires` in `config/tourAnchors.ts` (`widget-selected`, `widget-restored`, `in-view`, `dock-expanded`).
- A tour anchor whose click assigns, shares, publishes, starts a live session or changes account settings is tagged `persists: true` (`destructive: true` if it deletes or clears); `tests/tourAnchors.test.ts` fails on an assign/share/publish/delete id with neither.

## Widget Appearance Standard (Visual System)

All agents must follow the shared widget appearance model when building or updating configurable widgets:

- Declare `fontFamily`, `fontColor` and `textSizePreset` in the widget's `settings.schema.ts` `styleKeys` (shared definitions in `components/settings/schema/styleKeys.ts`, rendered by the drawer's schema fields in `components/settings/renderer/fields/`).
- Use the shared surface primitive in widget style tabs:
  - `components/common/SurfaceColorSettings.tsx`
- Prefer these config fields for visual controls:
  - `fontFamily`
  - `fontColor`
  - `textSizePreset` (`small` | `medium` | `large` | `x-large`)
  - `cardColor`
  - `cardOpacity`
- Keep universal transparency in the global settings shell; do not duplicate full-widget transparency controls inside widget-specific style tabs.
- Ensure front-face widgets actually consume settings values (no dead controls).
- Default widget roots should remain visually transparent; only add localized readability surfaces where content legibility requires it.
