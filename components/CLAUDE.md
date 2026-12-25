# UI design context

Loaded when working under `components/`.

## Live tour anchors

- Live-tour anchors are `data-tour` ids from the typed registry in `config/tourAnchors.ts`; tag with `tourAttr`, and `tests/tourAnchors.test.ts` fails on a registered id that is no longer rendered or an unregistered one.
- **Every UI change keeps live tours working.** Give each new button, field, tab, menu item, select or switch a teacher could be walked to a `tourAttr` anchor (registered in `config/tourAnchors.ts`), and when you move or rebuild a control, carry its existing anchor id over instead of renaming it. The PR check `Live Tour Anchors` (`pnpm run check:tour-anchors`) fails when an anchor in `config/tourAnchorsInUse.json` (what saved tours use, refreshed with `node scripts/snapshot-tour-anchors.mjs --project prod`) disappears, and on a new control without one unless a `no-tour-anchor: <why>` comment on its line or the line above says no tour would point at it. A new file that renders anchors also goes on a surface in `config/tourSurfaces/<area>.ts`, with the anchor that opens it; `tests/tourAnchorRoutes.test.ts` fails otherwise (rerun it with `UPDATE_TOUR_ANCHOR_LIST=1` to refresh the generated map).

## Scroll panels

- **Scroll panels keep bottom padding.** Put the end padding on the element that scrolls (`overflow-y-auto pb-*`), or on a child that grows with its content. Never pad a box pinned to `h-full` inside a scroller: its padding lands at the viewport edge and long content runs flush to the bottom (shipped three times, last in Admin Settings > Features). An Admin Settings tab that owns its own scroll opts in with `fillHeight: true`. `tests/e2e/scroll-end-padding.spec.ts` measures every Admin Settings tab, Profile & Settings section, the settings drawer and every widget library tab (via the `/library-managers-dev` fixture page); add any new tabbed panel surface to it. `tests/scrollEndPadding.static.test.ts` fails when a scroller's direct child is `h-full`/`h-screen`. A full page needs its own `h-screen [height:100dvh] overflow-y-auto` root (`h-dvh` so phone toolbars don't hide the end): `body` is `overflow: hidden`, so a `min-h-screen` page never scrolls.
- **No sideways scrollbars by accident.** `index.css` styles every scrollbar (slim, shown on hover) and clips sideways overflow on `overflow-y-auto` scrollers, so add `overflow-x-auto` only where sideways scrolling is the point. Never style scrollbars per component (`tests/scrollbars.static.test.ts`). Content that is really too wide gets clipped, so let rows shrink (`min-w-0`, `flex-wrap`); `tests/e2e/scroll-end-padding.spec.ts` also fails on a stray sideways scrollbar. A scroller nested inside a modal with 24px padding takes `scroll-bleed`, which moves its bar into the padding. Other nested lists, such as one inside a bordered box or a drawer field, take `scroll-inset`, which floats the thumb clear of the rows. Never let a bar sit flush against content.

## Text contrast and motion

- Muted text on dark surfaces (dashboard `slate-900` / semi-transparent widgets over user backgrounds): use `text-slate-300` for body/label text and `text-slate-200` for headings/emphasis (both clear WCAG AA on `slate-900`). Do NOT use `text-slate-400`/`text-slate-500` for real text on dark surfaces — once rendered over translucent/over-background surfaces they erode below the AA 4.5:1 minimum. `text-slate-400`/`500` stay fine for (a) decorative/icon glyphs (give purely decorative icons `aria-hidden`) and (b) text on LIGHT surfaces (admin/library/student/login UI), where bumping toward white would REDUCE contrast — leave those untouched.
- A global `prefers-reduced-motion` rule (Tailwind base-layer plugin in `tailwind.config.js`) disables decorative/looping animations. Urgency signals are color-based, not animation-based. Don't reintroduce always-on looping animations without a `motion-reduce:` guard.
- Backgrounds can be a Tailwind class string OR a URL/data URI (handled in `components/layout/DashboardView.tsx`); custom backgrounds are set via inline style, not className.
- Keyframes and animation names live in `tailwind.config.js`. Extend them there instead of adding a parallel set.

## Worst-case data

- A Demo / Worst case data toggle (the `break-ui` skill, from the `pauls-skills` plugin that `.claude/settings.json` enables) goes on a `/*-dev` harness page (`components/dev/`, routed in `App.tsx` behind `import.meta.env.DEV`, served by `vite-harness`), never in a widget's shipped UI.
- Realistic worst cases here: roster names from ClassLink (long hyphenated surnames, one-letter first names, non-Latin scripts), classes of 35+ students, a teacher's long custom labels, 20 widgets on one board.
- Check a widget at its minimum and a maximized size, and read it as if projected across a room, rather than only at 320px.

## Touch panels

Teachers run the board on 50" classroom touchscreens as well as laptops, so every board control has to work with a finger and no hover.

- `DraggableWindow` already handles touch: Pointer Events with pointer capture, `touchAction: 'none'` on drag and resize surfaces, a second finger freezing a drag in place, native scrolling inside scrollable panels, no context menu, and `select-none` on the widget. `html` and `body` have `overscroll-behavior: none`. Don't re-add these per widget.
- A 600ms one-finger long-press on a widget takes a screenshot and a two-finger long-press toggles annotation, so don't build a widget gesture on long-press.
- `hover:` and `group-hover:` only apply on devices that can hover (Tailwind `hoverOnlyWhenSupported`), so they never fire on the panel. Don't put meaning in a hover-only change. Raw CSS `:hover` is not gated, so gate it yourself.
- A control revealed on hover (`opacity-0 group-hover:opacity-100`) also takes `touch:opacity-100`; the `touch:` variant targets `(hover: none), (pointer: coarse)`. `tests/agentRules.static.test.ts` fails on a hover-revealed control in a file outside the baseline that lacks `touch:opacity-100`; its baseline in `tests/fixtures/touchHoverBaseline.json` only shrinks.
- Tap targets are at least 44px. `touch-target-expand` (`index.css`) enlarges a small icon button's hit area without changing its look.
- There is no global `-webkit-tap-highlight-color` reset. A custom tap target with its own pressed state adds `[-webkit-tap-highlight-color:transparent]`.
- Detect a touch-first device with `matchMedia('(pointer: coarse)')` (as `utils/contentEditableDragSelect.ts` does); for a control used by mouse and finger alike, branch on the event's `pointerType`.

## On-screen copy

Permanent helper text was cut across the app in September 2026 (`docs/plans/shipped/ALWAYS_VISIBLE_COPY.md`), so don't add it back.

- **Before writing or changing any string**, run the `ui-copy` skill (`pauls-skills` plugin) and use the words in `.claude/rules/ui-copy.md`. One idea per sentence: no "X, so Y". Say what happened and what to do, never how it works. No trailing "…" on a menu item or button.

- A label and its control need no sentence under them. Add a hint only when it states a prerequisite ("Signed-in students only."), a number or limit the label lacks, or the consequence of a destructive action.
- Detail that is needed but rarely goes in the control's `title` tooltip, not in a new permanent line.
- Empty states get a title and at most one short sentence naming the next action.
- No em dashes, "Tip:" or "Note:" boxes, marketing words, or mechanics (Firestore, JSON, CSS, sync internals, flag names) in UI text. Run `ui-copy` on new strings (it overrides `deslop --writing`, which rejoins clauses).
- A student's go at a quiz, card or recording is an "attempt" ("Attempts per card", "Attempt 2 of 3", "First-attempt accuracy"), never a "try" or "take". "Try again" and verbs like "Take a photo" are fine. `tests/copyGuard.test.ts` fails on the noun in `locales/*.json` and in strings under `components/`, `utils/`, `hooks/`, `context/` and `config/`, with no baseline.
- `tests/copyGuard.test.ts` fails on new em dashes, Tip/Note prefixes and strings over 30 words. Shorten the string. Never add to `tests/fixtures/copyGuardBaseline.json`, which may only shrink.

## Picking a number

- A count or a question number is a `<select>` (short fixed list, like 5/10/15/All) or an `<input type="number">` with `min`/`max`. Never render one button per number in a range: a 1-25 wall of buttons shipped in Flashcards assign and again in the paper quiz's written answers.
- Choosing one number from a range (which PDF page) is a number input with its max. Choosing several (which questions are written) is a number input plus Add, listing each pick as a row with a remove button.
- The `no-restricted-syntax` lint rule fails on buttons mapped from `Array.from({ length })` or a 10+ number literal. Real per-item controls (a star rating, an image pager, a named tab per cycle day) take an `eslint-disable-next-line` with the reason.

## Picking from a list

- One choice is a native `<select>`, or a segmented control when there are two or three short options that should stay visible. Every select opens the app's own list (`utils/selectMenu.ts`), date and time fields the app's calendar and time columns (`utils/datePicker.ts`), and a `<datalist>` the app's suggestion list (`utils/suggestionList.ts`), all installed in `index.tsx`. Keep the native control, don't hand-roll a dropdown or date picker, and never call `showPicker()` (use `openSelectMenu` or `openFieldPicker`); `tests/browserPickers.static.test.ts` guards this.
- Several choices are a select-style button that shows the picks as plain text and opens a checklist menu (a check per row, the menu stays open while picking). A long list, like standards, adds a search box at the top of the menu.
- The exception is a short list the step is about, like a teacher's classes in the Assign dialog: an inline checklist that scrolls after about six rows, so no menu covers the buttons below it.
- Never lay out options as a wrapping row of pills or chips, for picking or for showing active filters: it reads as clutter and misaligns the form. Pills are only for read-only status badges.

## Checkboxes and switches

- A checkbox is `Checkbox` and an on/off switch is `Toggle` or `ToggleRow` (all in `components/common`). `tests/checkboxSwitchGuard.static.test.ts` fails on a new native `type="checkbox"` or `role="switch"`; its baseline only shrinks. A custom-drawn box (`sr-only` peer) is the one allowed exception.

## Tab strips

- Page, editor and dialog side tabs are `EditorTabs` (`variant` filled, underline or side); a pill strip is `SegmentedControl` (`role="tablist"`, with `size`, `tone`, `scrollable`); a container-scaled library header is `SegmentedTabs`. One shared key handler (`radioGroupKeyNav`) drives them all. `tests/tabStripGuard.static.test.ts` fails on a new `role="tab"` outside `components/common`; its baseline only shrinks.

## Page sidebars

- The left rail of a full page (Library, Professional Learning, Caseload, Student Supports, PLC) is `PageNavRail` with `PageNavButton` rows and `PageNavSeparator` (`components/common/PageNavRail.tsx`). `phone="strip"` scrolls the rows sideways on a phone; `phone="column"` makes the rail the phone's first screen. Extend it when a page needs more; never copy its classes. `tests/pageRailGuard.static.test.ts` fails on a new `<nav>`, `<aside>` or bordered fixed-width `<div>` rail and on a new `EditorTabs variant="side"`; its baseline only shrinks, and a real non-page panel takes `allow-rail: reason`.

## Menus

- An open menu is `OverflowMenu` (kebab, trigger, `anchorPoint` for right-click, controlled `open`, `placement`, `look`, `footer`), or `MenuPanel` with `MenuRow` rows where the caller positions it (all in `components/common`). Rows take `icon`, `iconClassName`, `description`, `hint`, `checked`, `hasSub`, `destructive` and `roomy`; pass your own `tourAttr` anchor. `tests/menuPanel.static.test.ts` fails on a new hand-rolled `role="menu"` or `role="menuitem"`; its baseline only shrinks.

## Dialogs, left borders and pill tags

- **No working dialog over another.** A short yes or no confirm (`useDialog().showConfirm`) may sit on top. A picker is a step in the same dialog, as `AssignStepper`'s `overlayView` prop does. `tests/nestedDialog.static.test.ts` sees `Modal`, `EditorModalShell` and components built on them, `ImageLightbox`, the `button` and `detached` layouts of `ImagePicker`, and the AI overlays. It does not see other hand-built `role="dialog"` markup or `FullPageDialog`. It fails on a new one of these opened from inside a dialog; its baseline only shrinks, and a real exception takes `allow-nested-dialog: reason`.
- **No strip down the left** of a card, row or quote: no `border-l-2` or wider, `borderLeft` style or narrow `left-0` bar. A category color tints the card (`categoryTint`). The Activity Wall timeline rail is the one exception. `tests/leftStrip.static.test.ts` guards this; its baseline only shrinks, and a real non-card line takes `allow-left-strip: reason`.
- **Badges are for exceptions**: Paused, Needs answers, Overdue, Locked, Missing, Failed, Not saved. Normal states, counts, types and folders are plain gray text or nothing. A badge is `StatusBadge`; `tests/pillTag.static.test.ts` fails on a new `rounded-full px-*` text tag, its baseline only shrinks, and a real non-badge pill takes `allow-pill: reason`.

## Buttons

- A text button is `Button` (`variant` primary, outline, quiet, danger-solid and more; `textCase="sentence"` for normal case, `size` xs to lg, `fullWidth`), an icon-only button is `IconButton` (`variant` ghost, muted, danger-hover or on-dark; `size` xs to xl; `shape` circle, square, rounded or tight), and an AI action is `AiActionButton` (always the Wand2 icon; `variant="solid"` only when it submits). `tests/rawButton.static.test.ts` fails on a new raw `<button>` styled like one of these; its baseline only shrinks. Toggles, list rows and picture tiles stay raw.

## Shared pieces and tests

- Reuse `Button`, `Modal`, `Toggle`, `SettingsLabel` and `MagicInput` from `components/common/`. Widgets that talk to each other use the Nexus system; document every active connection in `docs/nexus.md`.
- Hidden inputs (file uploads) take an `aria-label`; icon-only buttons take an `aria-label` or a `title`. Never silence lint with `eslint-disable`; the few sanctioned per-line disables carry a reason.
- Component tests sit beside the source; cross-cutting tests go in `tests/`. Use accessible queries (`getByRole`, `getByLabelText`) and mock `useDashboard` explicitly.
- Playwright specs (`tests/e2e/`) disable animations in `beforeEach`; ones that need saving go in `tests/e2e-emulator/`. Skip a visual E2E check only when the element can't be reached (camera, microphone) and say why in the PR.

## Design Context

### Users

Teachers (K-12) managing live classrooms on projected screens, tablets, and desktops. They are often multitasking -- running a lesson, managing behavior, and tracking time simultaneously. The tool must be instantly legible at a glance, even from across a room on a projector. Students interact through separate lightweight views (quiz, activity wall, guided learning) on personal devices.

### Brand Personality

**Clean. Professional. Calm.**
SpartBoard is the quiet, competent tool that just works. It doesn't demand attention -- it gives teachers control. Every surface should feel considered and deliberate, never cluttered or decorative for decoration's sake.

### Aesthetic Direction

- **Visual tone**: Premium, restrained, Apple/Arc Browser-caliber polish. Surfaces feel like frosted glass (glassmorphism is already the core visual language). Generous whitespace, subtle depth via shadows and blur, minimal ornamentation.
- **Theme**: Dark mode primary (slate-900 base), light mode for student-facing and login screens. Widgets float on transparent/glass surfaces over user-chosen backgrounds.
- **Typography**: Lexend for UI (clean, high-legibility), Patrick Hand for classroom warmth where appropriate. Type hierarchy is the primary tool for visual organization -- not borders, dividers, or heavy color blocks.
- **Color**: Brand blue (#2d3f89) and brand red (#ad2122) as anchors. Widget accent colors from the Tailwind palette. Color is used sparingly and purposefully -- to indicate state, draw attention, or differentiate widgets. Never decorative noise.
- **Motion**: Subtle and purposeful. Transitions ease state changes; nothing bounces, jiggles, or pulses unless it's communicating urgency (e.g., timer alarm). Respect `prefers-reduced-motion`.
- **Anti-references**: Must NOT feel overwhelming like Canva. No rainbow palettes, no competing visual elements, no "everything is customizable" overload. Also not sterile like a spreadsheet -- the glassmorphism and careful shadows provide warmth without clutter.

### Design Principles

1. **Clarity over cleverness** -- Every element earns its place. If it doesn't help the teacher understand or act, remove it. UI should be self-explanatory: a teacher can use a control without its tooltip, which holds only rarely needed detail.

2. **Calm confidence** -- The interface should feel like a deep breath. Neutral surfaces, consistent spacing, predictable interactions. Teachers are managing 30 kids -- the tool must never add cognitive load.

3. **Glanceable at distance** -- Content must be legible on a projected screen from across a classroom. Strong type hierarchy, high contrast where it matters, container-query scaling that actually fills the widget. No tiny metadata that only works on a laptop.

4. **Purposeful restraint** -- Use color, motion, and decoration only when they communicate something. A red badge means something is wrong. A subtle fade means something changed. Silence is the default.

5. **Premium materiality** -- Glassmorphism, soft shadows, and backdrop blur create depth without heaviness. Surfaces feel like they exist in physical space -- layered, translucent, real. This is the visual signature that makes SpartBoard feel high-end.

### Accessibility Baseline

- **WCAG AA compliance** as the minimum standard
- Sufficient contrast ratios on all text (4.5:1 for normal text, 3:1 for large text)
- Keyboard navigation support for all interactive elements
- Respect `prefers-reduced-motion` -- disable non-essential animations
- Focus indicators visible on all interactive elements
- Screen reader labels on icon-only buttons
- Projector-friendly: designs must hold up on washed-out, low-contrast display environments
