# UI Playground: design widget layouts on a canvas, hand them to Claude

Approved by Paul 2026-12-03 (grilling session, desktop). Decision record: `docs/adr/0019-sketches-are-real-components-not-drawings.md`. Terms (Playground, Sketch, Frame, Shell, Piece, Unpack, Instruction for Claude) are in `GLOSSARY.md` under "Designing widgets".

## Problem

Designing a widget layout or fixing a widget's UI today means describing it in words to an agent, or screenshotting and guessing. There is no place to put a widget on screen, move its parts around, try a variant next to it and hand the result to an agent in a form that names the real components, tokens and words.

## Decisions

### What it is

- **D1. The result of a session is a Sketch**: a saved layout an agent reads and builds, plus a picture of it. Nothing in the Playground changes a real widget, board or teacher's data.
- **D2. Admins only, on prod and dev.** An internal admin tool, so it ships with no feature flag (CLAUDE.md exemption). Bailey gets it as an admin.
- **D3. Desktop and laptop only.** Mouse, trackpad and keyboard. On a phone the tab says to open it on a computer.
- **D4. A Playground tab plus its own page.** The tab sits in Admin Settings' Tools group (`TAB_GROUPS`, `components/admin/AdminSettings.tsx`) and lists Sketches with New, Open, Duplicate, Delete (confirmed, takes the picture with it) and an Open / Built filter. Opening one goes to a full-browser route `/playground/<id>` with nothing else on screen, mounted in `App.tsx` the way `/web-tours` is (auth gate, then an admin check).

### Sketches

- **D5. Every admin sees and edits every Sketch.** Each shows who made it and who last edited it.
- **D6. Autosave plus undo.** Ctrl+Z / Ctrl+Shift+Z inside a session; the Sketch saves as you work, like boards. No version list.
- **D7. Open or Built.** New Sketches are Open. The agent that ships one marks it Built with the PR link through the connector.
- **D8. Per site, synced one way.** Each Firebase project keeps its own Sketches. "Sync from prod" (`functions/src/devSyncFromProd.ts`) copies prod Sketches over their dev copies and leaves dev-only Sketches alone (an exception to its mirror-and-delete rule for admin config, so a Sketch Claude drafted on dev survives a sync). Nothing flows dev to prod.
- **D9. A Sketch is a tree of real parts, not a drawing** (ADR 0019): Frames, Shells, Pieces with props, token-only styles, nesting and layout, pins, the sizes designed at, and Instructions for Claude.
- **D10. The picture is a PNG in Storage**, rendered in the browser on save to an admin-only path. It is an admin asset, so it is allowed; add the path to `tests/storageUploads.static.test.ts`'s allowlist with that reason. Drive does not work here: `drive.file` would stop one admin's session from reading another admin's picture.

### The canvas

- **D11. Endless canvas with pan and zoom.** Scroll or space-drag to pan, Ctrl+scroll to zoom, a Fit button.
- **D12. Several Frames per Sketch.** The first lands centred. Duplicate a Frame to try a variant beside it; one Frame is marked as the chosen one.
- **D13. Frames resize like widgets, with presets**: the widget's default size (`config/widgetDefaults.ts`), small (envelope minimum, `config/widgetEnvelopes.ts`), large 1400×900 and projector 1920×1080. The Sketch records each size designed at.
- **D14. Four Shells** for a blank Frame, matching the real groups in code:
  - **Standard**: the `WidgetLayout` header, content and footer used by about 74 widgets, scaling with container queries.
  - **Library**: the 1180×700 library shell (`LIBRARY_WIDGET_SIZE`, `components/common/library/`).
  - **Assignment views**: the shared Quiz monitor, Live view, results and grader shells every assignment kind reuses (`.claude/rules/assignment-shells.md`).
  - **Fill**: edge to edge, no padding, stretching to fill (`WIDGET_STRETCH_BEHAVIOR` `'fill'`: Embed, PDF, Drawing, Mini App).
- **D15. A Frame can also show the real window chrome** (on by default, with a toggle, and Unpackable) **and the widget's settings drawer** (unscaled). Student views and dialogs are out of scope.
- **D16. Instructions for Claude**: sticky notes and arrows added with the "Tell Claude" button, on or beside a Frame. They go into the Sketch as instructions and are never part of the layout.

### Pieces

- **D17. Real components** from `components/common`, drawn with real props (variant, size, icon, label). Each has a Piece manifest entry (name, editable props, default). A static test fails when a shared component has no entry and no written exemption.
- **D18. Basic Pieces**: box (sections and containers), line, our divider, text in our text scale, and a lucide icon picked by search.
- **D19. Tokens only** for styling: brand and Tailwind colours, radius, shadow and spacing from our scale, fonts from `config/fonts.ts`. Every choice maps to one real class.
- **D20. Pieces nest.** Drop a Piece into a box or Card and it becomes a child; a parent can lay its children out in a row or column with a gap. A layers panel shows the tree.
- **D21. Resizing a Frame scales its Pieces** the way container-query widgets scale, and each Piece can be pinned to an edge or stretched across.
- **D22. Positioning aids**: smart guides that snap to edges, centres and equal gaps; a spacing grid on our 4px scale; align and distribute; arrow-key nudges (Shift for 4 steps); rulers and Alt-to-measure.
- **D23. Words come from the app.** Adding or swapping text searches `locales/en.json` and the Say list in `.claude/rules/ui-copy.md`; picking one records its key so the agent reuses the exact string. Typed words are marked "new copy" so the agent runs them through the `ui-copy` skill before shipping.

### Working widgets

- **D24. Any widget can be put in a Frame**, working, on the widget grader's fixtures (Empty, Typical, Stress per type, `components/dev/widgetGrader/fixtures/`), switchable per Frame.
- **D25. A working widget runs in its own isolated page inside the Frame** (a same-origin iframe of an admin route that checks the admin, then disables the Firestore network as `/widget-grader-dev` does). This keeps the grader's seeded-cache fixtures working, makes writes to Firestore impossible, and leaves the Playground page's own connection free to save the Sketch. Drive calls have no token there.
- **D26. A blocked save shows a quiet toast** saying saving is off in the Playground; the widget behaves as if the save failed. Changes to its own settings still apply inside the Frame.
- **D27. Double-click to use a working widget**, Esc to step back out. A single click selects the Frame or a Piece.
- **D28. Unpack** turns a working widget into an editable copy. Shared components carry a marker attribute, so they come back as real Pieces with their props. Everything else becomes a box or text Piece that keeps its exact look and records which widget file it came from.

### Claude

- **D29. Connector tools, admins only** (`functions/src/mcp/`, new `sketchTools.ts`): `list_sketches`, `get_sketch` (the tree plus the picture), `create_sketch`, `update_sketch` and `mark_sketch_built`. Edits keep the previous version, like other connector items.
- **D30. Claude can draft Sketches** ("three layouts for the Poll results view") from real Shells and Pieces, and Paul adjusts them. Claude writes to whichever site's connector Paul names, defaulting to prod.
- **D31. "Copy for Claude"** on a Sketch copies one line naming it, for pasting into a chat; the agent then reads it through the connector.

## PRs

Each PR targets `dev-paul` and ends with something Paul uses. PR 3 does not depend on PR 2 and can be built alongside it.

### PR 1: Playground

Tab, `/playground/<id>` route, Sketch storage and rules (read `.claude/rules/firestore-rules.md` first; admin-only collection), the canvas, Frames from the four Shells with size presets, basic Pieces, nesting and layers, all positioning aids, token styling, pins, Instructions for Claude, autosave and undo. New controls get tour anchors and the tab joins `tests/e2e/scroll-end-padding.spec.ts` (`components/CLAUDE.md`). Reuse the existing move and resize geometry (GL Studio `regionEdits.ts` and `snapping.ts`, board `AlignmentGuidesOverlay`) before writing new.

Done when Paul can make a Sketch with two Frames from Shells, arrange nested Pieces with guides, leave an Instruction, reload and find it saved.

### PR 2: Handoff

The Storage picture (D10), the connector tools (D29, D30), "Copy for Claude" and the Sync from prod copy (D8).

Done when an agent in a fresh session lists Paul's Sketches, reads one with its picture, drafts a new one Paul can open, and marks one Built.

### PR 3: Real widgets

The Piece manifest and its static test (D17), real component Pieces, working widgets in isolated Frames on fixtures (D24 to D27), window chrome and the settings drawer in a Frame (D15).

Done when Paul puts a working Quiz and a Poll on the canvas, uses them, switches fixtures and sizes, sees the blocked-save toast, and places real Buttons and Toggles with their props.

### PR 4: Unpack and words

Marker attributes on shared components, Unpack (D28) and the word search (D23).

Done when Paul Unpacks a working widget, moves and restyles its parts, swaps a label for an existing string, and an agent reading the Sketch can name each part's component or source file and each string's key.
