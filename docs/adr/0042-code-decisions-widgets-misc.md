# Decisions recorded in the widgets-misc code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 333 entries.

## `components/widgets/ActivityWall/ShareModal.tsx`

- **activity-wall-share-order**: Share doc first, so the hourly relock sweep never sees an unlocked session with no live share.

## `components/widgets/ActivityWall/Widget.test.tsx`

- **sub-share-activity-wall-privacy**: The session doc is keyed on the teacher's uid: a substitute can neither read it nor write the mirror, and the posts are not theirs to see.
- **sub-share-activity-wall-privacy**: Empty: a substitute's own library has none of the teacher's walls, so anything on screen has to have come from the bundle.

## `components/widgets/ActivityWall/Widget.tsx`

- **sub-share-activity-wall-bundle**: In a sub share the posts came along in the share's names file, which only the named substitutes can read; the teacher's own session is unreadable here.
- **sub-share-activity-wall-bundle**: In a share the wall is the teacher's, bundled: their definition is in their own `users/` tree and the session doc is keyed on their uid, so a substitute reads neither, and the library behind this widget is the substitute's own and empty.

## `components/widgets/ActivityWall/adapters/activityWallImportAdapter.tsx`

- **activity-wall-import-privacy**: The teacher's prompt and wall shape only; never student posts (docs/plans/IMPORT.md D10).

## `components/widgets/ActivityWall/buildingDefaults.ts`

- **activity-wall-building-defaults**: Resolves the per-building Activity Wall defaults an admin configured in `ActivityWallConfigurationPanel` — stored on `feature_permissions/activity-wall` as `config.buildingDefaults[buildingId]` — into the activity-level fields used to seed a _new_ activity. Mirrors `getAdminBuildingConfig()` conventions: keys are canonicalized so legacy building IDs still resolve, only the first selected building is used, and persisted values are validated so a malformed Firestore document can't push an unrenderable mode/identification value into the editor. Returns an empty object when no building is selected or no matching defaults exist.
- **activity-wall-building-defaults**: The subset of {@link ActivityWallActivity} fields an admin can pre-seed via the per-building Activity Wall defaults. These are _activity-level_ defaults (applied when a teacher authors a new activity), not _widget-instance_ config, which is why they are resolved here at activity-creation time rather than through `getAdminBuildingConfig()` (that helper only seeds new widget config).

## `components/widgets/ActivityWall/editor/WallEditorModal.tsx`

- **firestore-undefined-fields**: Firestore rejects `undefined`; mirror classIds[0] onto the deprecated single-class field only when a class is targeted.

## `components/widgets/ActivityWall/hooks/useActivityWallSession.ts`

- **activity-wall-share-ids**: An id already listed is never rewritten, and live shares are never evicted, so open boards can't fight.

## `components/widgets/ActivityWall/hooks/useLegacyActivityWallMigration.ts`

- **activity-wall-legacy-migration**: Any wall we have already seen proves the library exists; deleting the last one must not resurrect it.

## `components/widgets/ActivityWall/hooks/useWallBoardAccessCleanup.ts`

- **activity-wall-view-as**: View as stages board edits (D11), so it never closes a wall on the real share.

## `components/widgets/ActivityWall/sharedWallEdit.ts`

- **activity-wall-shared-edit-merge**: Only what the colleague changed, so a save never overwrites the owner's other edits.

## `components/widgets/ActivityWall/useSubShareActivityWall.ts`

- **sub-share-activity-wall-bundle**: The teacher's Activity Wall inside a sub share. The definition lives in the teacher's `users/` tree and the session doc is keyed on their uid, so a substitute can read neither. The definition is bundled at share time and the session derived from it locally. The posts are not bundled: a submission carries a student's own words, name and uid.

## `components/widgets/ActivityWall/wallLibraryShared.ts`

- **activity-wall-count-billing**: One aggregate count per wall, cached by entry id so re-sorting never re-bills it.

## `components/widgets/Calendar/Widget.test.tsx`

- **sub-share-calendar-no-token**: `/subs` renders the teacher's board: a substitute holds no token for the teacher's Google account, so the bundled events stand in and nothing is fetched or connected.

## `components/widgets/Calendar/Widget.tsx`

- **calendar-substitute-oauth**: Show the connect affordance only when the teacher has configured personal calendars, we've confirmed the silent calendar.readonly acquisition failed (`calendarNeedsConnect`), and we don't have a token yet. Never shows for already-granted users (the silent path returns a token) or when no personal calendars are configured. In a share this stays false because the acquisition above never runs, so a substitute is never asked to connect their own Google account.
- **calendar-local-date**: Same helper CalendarConfigurationModal writes with, so producer and consumer can't drift back to UTC.
- **sub-share-calendar-no-token**: In a share the teacher's events come from the bundle: a substitute holds no token for someone else's Google account, so nothing here is acquired or fetched.

## `components/widgets/Calendar/useSubShareCalendar.ts`

- **sub-share-calendar-no-token**: The teacher's personal calendar events inside a sub share. A substitute has no `calendar.readonly` token for someone else's Google account, so the events are read on the teacher's client at share time and bundled. Building and local events are not bundled: the first is readable by anyone in the building and the second travels in the widget's own config.

## `components/widgets/Classes/rosterUtils.ts`

- **roster-pin-reuse**: A student's old PIN still names them on past responses, so nobody else may take it.
- **roster-id-matching**: Generates a list of Student objects from first and last names, preserving IDs (and `classLinkSourcedId`) from an existing list if possible. Matching is two-phase, not raw array-index lookup: (1) an unchanged name is matched to the existing student with that exact name first, so reordering/inserting lines above it can't reattach its ID to someone else; (2) any names left over (a genuine rename) are paired with any existing students left over, in the order each side appears, so a same-position rename still keeps its ID/pin/ClassLink link — matching the previous position-based behavior for that case only.

## `components/widgets/ClockWidget/Widget.test.tsx`

- **clock-date-legibility**: The date label must never carry a fixed slate text class: the frame tint and transparency are user-controlled, so only a config-driven color is legible everywhere.
- **clock-minute-alignment**: A free-running setInterval(60_000) never realigns: event-loop delay and background-tab throttling shift its phase off the minute boundary permanently, so an always-on display drifts further behind the wall clock the longer it runs. Each tick must re-derive its delay from Date.now().

## `components/widgets/ClockWidget/Widget.tsx`

- **clock-drift**: Seconds hidden: tick once a minute instead of every second, re-deriving the delay from the wall clock each tick so throttling/jank can't accumulate drift.

## `components/widgets/Countdown/Widget.tsx`

- **countdown-midnight-rollover**: Stable "today at midnight" timestamp, refreshed every minute so the widget recomputes automatically when the calendar day changes. Without this ticker the useMemo dependency arrays never change at midnight and the countdown stays frozen until the user edits a config field.

## `components/widgets/CustomWidget/Widget.tsx`

- **custom-widget-event-queue**: Queue of BLOCK_EVENTs dispatched since the last state flush — used to fire side effects after the reducer has settled. A queue (not a single ref) is required because some blocks emit multiple events in sequence (e.g. counter: on-counter-reach-X AND on-value-reach-X).
- **sub-share-custom-widget-bundle**: Live Firestore doc for the custom widget definition — the sub reads the bundled copy instead, since the teacher's beta widget is closed to them.

## `components/widgets/CustomWidget/blockReducer.ts`

- **custom-widget-threshold-recursion**: Process threshold events (one level deep to avoid infinite loops)
- **custom-widget-reducer-side-effects**: Apply all state-changing connections for a given (sourceId, event) pair. play-sound and show-toast are no-ops here (side effects handled in Widget.tsx). Reused by both BLOCK_EVENT and TIMER_TICK for atomic state transitions.
- **custom-widget-event-variants**: Value threshold: emit all three variants so connections using any naming convention (on-value-reach-N, on-counter-reach-N, on-score-reach-N) fire.

## `components/widgets/CustomWidget/useSubShareCustomWidget.ts`

- **custom-widget-sub-share**: A custom widget's definition doc inside a sub share. A substitute cannot read a beta-gated `custom_widgets` doc — its rule needs the reader's email in the widget's `betaUsers`. The definition is bundled at share time so the sub sees the same widget the teacher placed.

## `components/widgets/DrawingWidget/PageStrip.InlineTitle.test.tsx`

- **drawing-inline-title-propagation**: Regression (#2429 round-2 review): the popover's dismiss-on-Escape handler (a React onKeyDown on the popover element itself, see PageStrip.tsx), while InlineTitle cancels a rename from its own React synthetic `onKeyDown` that calls `e.stopPropagation()`. The concern raised in review was that Escape would bubble past the rename input and also close the whole popover when the user only meant to cancel the rename. It does not, and these tests pin that. InlineTitle's own `stopPropagation()` stops the bubble before it can reach the popover's onKeyDown. This is load-bearing: if InlineTitle's `stopPropagation()` is ever removed (it also exists to stop the widget wrapper's Backspace/Delete/arrow nudge handlers), Escape-to-cancel-rename would start tearing down the whole popover. These tests fail in that case.

## `components/widgets/DrawingWidget/PageStrip.escapePropagation.test.tsx`

- **drawing-draggable-escape**: Regression: a `document`-level Escape listener never fires inside a DraggableWindow, which stops the native event first (same class as #2544).

## `components/widgets/DrawingWidget/PageStrip.tsx`

- **drawing-inline-title-blur-race**: Guards against the stale-onBlur race: pressing Escape calls cancel(), which calls setIsEditing(false). React batches the update, so the browser fires a synchronous blur event on the still-mounted input before the new state commits. The blur's commit() closure sees the pre-cancel draft. Setting this ref synchronously in cancel() lets commit() short-circuit.
- **drawing-draggable-escape**: Outside-click dismiss for the popover. Escape is handled separately via a React onKeyDown on popoverRef below — a `document` listener never fires inside a DraggableWindow, whose own Escape handler stops the native event first (same fix pattern as HotspotImage/Widget.tsx, #2544).

## `components/widgets/DrawingWidget/TextEditorOverlay.tsx`

- **drawing-text-keystroke-propagation**: Always stop propagation so keystrokes inside the editor never reach the canvas wrapper's key handler (which would delete the underlying object on Backspace, or nudge it on Arrow keys) or the AnnotationOverlay's window-level Escape handler (which would close the overlay entirely). That window listener is NOT gated on editing state, so this stopPropagation is the only thing keeping Escape local to the editor.
- **drawing-text-no-innerhtml**: Set initial content via innerText so newline characters survive as <br> in the browser's contenteditable model while keeping the source string plain-text. We intentionally avoid innerHTML so a stale object content with HTML-looking characters renders literally.
- **drawing-text-reseed**: Swapped to a new object while an edit was still open (parent spawned or double-clicked before blur fired): commit the old text first so the reseed below never wipes unsaved content.

## `components/widgets/DrawingWidget/Widget.tsx`

- **drawing-export-migration-guard**: Migrated but we can't address the subcollection — exporting now would silently produce blank pages, so fail loudly instead. The message deliberately avoids the word "blocked" so the PDF handler's pop-up blocker branch doesn't misclassify it.
- **drawing-clear-all-undo**: Clear All ships as a single bulk-remove command — one undo restores every object. This is the user-visible regression from today's irreversible clear and matches the design spec's deliberate choice.
- **drawing-transform-write-batching**: Selection preview: local-only override applied during a transform drag. The persisted `objects[]` stays untouched until pointer-up commits, so a 60fps drag produces one Firestore write instead of ~120/sec.
- **drawing-text-spawn-persistence**: Text spawn: keep the empty TextObject in local state and open the editor. We DON'T persist the empty object — it's added to `objects[]` only on commit, so an Esc/blur-with-no-text leaves the dashboard untouched.
- **drawing-firestore-no-await**: Page-scoped sink: every command-stack apply (push / undo / redo) lands here. The hook hands us a new `objects[]` for the active page. Phase 2 PR 2.6 — post-migration, object writes route to the subcollection (one Firestore op per added/changed/removed object). Pre-migration, we still write the whole `pages[]` block to the dashboard doc so the widget stays functional during the migration window. The diff path matches React's reconciliation pattern: keyed by id, we compute the (added, updated, removed) sets and dispatch one mutator per. setDoc / deleteDoc are async but we don't await — Firestore's optimistic listener will surface the new state through the subscription anyway, and waiting would block the synchronous command-stack flow. On failure, the snapshot will revert the canvas to the pre-write state, so we surface an error toast so the user knows their change didn't persist.
- **drawing-subcollection-migration**: Before the migration flag is set we keep reading objects off the dashboard doc so the widget shows the user's existing canvas while the batch writes are in flight. Once `subcollectionMigrated` flips true, the subcollection becomes the source of truth.
- **drawing-object-storage**: Phase 2 PR 2.6: object content lives in a page-nested Firestore subcollection, not on the dashboard doc. The dashboard config still carries `pages[].id` + `pages[].background` (a denormalized cache so the page list is readable in one snapshot), but `objects[]` is sourced from this hook. AnnotationOverlay is intentionally NOT migrated to the subcollection — it keeps its single-doc annotation state on the dashboard (see context/DashboardContext.tsx).
- **drawing-migration-input-gate**: When this widget is mid-migration to the subcollection backing store (Phase 2 PR 2.6), gate user input so concurrent edits don't race the batched migration writes. The migration captures a snapshot, writes it to the subcollection, then flips `subcollectionMigrated: true` — any strokes that landed on the legacy `pages[].objects[]` during the multi-second migration window would otherwise be silently dropped when the widget switches to reading from the subcollection. We render a non-interactive overlay until the migration finishes.

## `components/widgets/DrawingWidget/commands.ts`

- **drawing-command-identity**: Forward = before -> after; Reverse = after -> before. We always match by id, never by reference, so out-of-band mutations (e.g. a remote sync) don't strand the undo. Runtime invariant: the two snapshots must describe the same object. A future caller building an `update` from two different objects (e.g. "convert this rect into an ellipse") would silently get a one-way command without this guard.
- **drawing-command-apply-single-place**: Pure: apply a single command in either direction. Returns a NEW `DrawableObject[]` array — never mutates the input. This is the only place that knows how each command kind translates into object-list changes; both `useCommandStack` and any future replay machinery must go through here.

## `components/widgets/DrawingWidget/exportCanvas.ts`

- **drawing-pdf-image-decode**: Trigger print only after every image has decoded. Otherwise the print dialog can snapshot the page before pixels are ready and produce blank PDFs on slower hardware.
- **drawing-print-afterprint-order**: Auto-close the print window once the user dismisses the print dialog (whether they printed or cancelled — Chrome fires `onafterprint` either way). We MUST set this BEFORE calling `print()` so the handler is in place when the dialog dismisses. A 30s fallback handles browsers that don't reliably fire `onafterprint` (some Safari/Firefox builds): worst case is a leaked tab if the user closes the print dialog within 30s and we never get a signal, which is a clean degradation.
- **drawing-pdf-no-library**: Open the browser's print dialog with one full-page image per page. The teacher uses the OS "Save as PDF" option to write the file. Why no `jspdf` (or similar): dep cost ~250KB minified for a feature most teachers reach for ~once a week. The browser print pipeline is universal across the supported browsers (per CLAUDE.md), produces correct PDFs, and also lets users print to a physical printer in one shot. Implementation: 1. Generate one PNG data URL per page via `exportAllPagesPng`. 2. Open a new browser window and write a minimal HTML doc with one <img> per page. Each image is full-page sized via `@page` + `width:100%`. 3. Wait for every <img> to decode in the new window, then call `print()`. 4. The print dialog is the user's exit ramp — they save to PDF or print.
- **drawing-export-offscreen**: Export a single page as a PNG data URL via the offscreen-render path. This intentionally does NOT just read `canvas.toDataURL()` off the live widget canvas: the live canvas's background sits on a sibling CSS div (for perf), so a naive `toDataURL` would lose the grid / lines / dots template. Going through `renderPageToPng` bakes the background into pixels and reuses the exact same renderer the live widget uses. Always clean — no selection chrome ever appears on the offscreen canvas, regardless of what the user has selected at the moment of export.

## `components/widgets/DrawingWidget/pageHelpers.ts`

- **drawing-page-helpers-immutable**: Pure page-list helpers for the DrawingWidget's multi-page model (Phase 2 PR 2.3). Mirrors the SmartNotebook API shape (`utils/notebookPages.ts`) so future readers see a consistent pattern across widgets. Invariants: - Every helper takes a readonly `pages` snapshot and returns a NEW array. No in-place mutation — the Widget passes results straight into `updateWidget`, which expects a stable referential delta. - The page list is never allowed to drop to zero. `deletePage` of the last page replaces it with a fresh empty page so the Widget can always render `pages[currentPage]`. - Page `id` is preserved across reorders (so per-page state keyed by id, e.g. the command stack, survives Move Left / Move Right).

## `components/widgets/DrawingWidget/renderers/dispatcher.ts`

- **drawing-export-live-parity**: Shared object-kind dispatcher. Owned in this module (not inside `useDrawingCanvas`) so the export pipeline can reuse the exact same kind → renderer mapping when painting to an offscreen canvas. Keeping a single dispatcher prevents the live canvas and exported PNG from drifting in how they paint any kind.

## `components/widgets/DrawingWidget/renderers/image.ts`

- **drawing-image-cors**: Pure Canvas 2D renderer for an ImageObject. - On first paint of a previously-unseen `src`, allocates an `HTMLImageElement` with `crossOrigin = 'anonymous'` (so the canvas stays exportable in Wave 7) and starts loading. Subsequent paints reuse the cached element. - While the image is still loading, the renderer paints nothing — the next re-render after `onload` will paint it. Callers wire `onLoad` to a redraw trigger so a freshly-pasted image appears as soon as bytes arrive. - If the image fails to load (e.g. CORS, 404), the renderer also paints nothing rather than leaving stale state. A future PR may surface a placeholder/error chip; for now we match the spec's "render nothing" guidance to keep the canvas clean for export. Rotation: when `obj.rotation` is non-zero, the canvas is rotated around the bbox center BEFORE `drawImage` so the image (and its bbox) rotate together. Lines/arrows ignore rotation (endpoint-defined) but image is a bbox + rotation pair like rect/ellipse/text.
- **drawing-image-load-hang**: `complete` is true but `naturalWidth === 0` — the load already terminated (success would have naturalWidth > 0; the only other way `complete` is true is after a load error or an aborted decode). The error event has already fired (or will never fire because the decode is done), so attaching new load/error listeners would hang the export indefinitely. Resolve immediately — the renderer's `cached.complete && cached.naturalWidth > 0` guard ensures we don't paint an empty image, so resolving here is safe.
- **drawing-image-cache-gc**: Ensure the given image source is in the module-level cache, optionally resolving when it finishes loading. Used by the export pipeline (`exportCanvas.preloadImages`) to populate the SAME cache the live renderer reads from — without this, the export's allocated Image elements would be GC'd before the offscreen paint runs and the rendered objects would silently appear empty in the exported PNG/PDF. Failed loads resolve (do not reject) so a single bad image doesn't block an export of an otherwise-fine page. The failed entry is dropped from the cache the same way `renderImage`'s own error path drops it.
- **drawing-image-cache-scope**: Module-level cache keyed on `src` so the renderer doesn't re-decode the same image every paint. The cache is process-wide intentionally: a teacher who places the same image in multiple widgets / pages / annotations gets a single decode. Stored values are either an in-flight `HTMLImageElement` (still loading) or a fully-loaded one.

## `components/widgets/DrawingWidget/renderers/selection.ts`

- **drawing-selection-inside-canvas**: Selection chrome renderer. Painted INSIDE the canvas after the object loop (not as a sibling SVG/DOM overlay) — keeps `useDrawingCanvas` the single rendering surface and means future PNG/PDF export can skip chrome by rendering with `selection: null`.

## `components/widgets/DrawingWidget/useCommandStack.ts`

- **drawing-undo-stack-ref**: Synchronously update the stacks ref so a subsequent push/undo/redo in the same tick sees the new history. We still apply via the ref-snapshot (NOT a functional updater) because we've already sourced the cur via the live ref. Two near-simultaneous push() calls correctly chain because the second reads the updated ref.
- **drawing-undo-stale-closure**: Live ref tracking the latest objects + stacks. Assigned in render so the closures in `push`/`undo`/`redo` always see the up-to-date snapshot — critical for rapid (synchronous) undo/redo calls (e.g. Cmd+Z auto-repeat) where two invocations in the same tick would otherwise share a stale closure-captured `objects` and apply the SAME reverse twice while the functional setStacks updater correctly chains past/future. The `react-hooks/refs` rule flags this on principle, but the pattern is intentional and the assignments are idempotent (same input → same ref value) so the StrictMode double-invoke is safe.
- **drawing-undo-per-page**: Undo/redo stack for DrawingWidget object mutations, scoped per page. Phase 2 PR 2.3 introduced multi-page widgets. Each page has its own independent undo history — undoing on page 2 must not replay an edit from page 1. We model that by storing `Record<pageKey, PerPageStack>` in a single `useState` and slicing the active page's stack on each render. Architectural notes: - State lives in `useState`, NOT `useRef`. The widget toolbar's Undo / Redo buttons disable on `!canUndo` / `!canRedo`; a `useRef` write wouldn't trigger the re-render those buttons need to stay accurate. Functional setters keep concurrent pushes from dropping each other. - `applyCommand` is pure — closures over Firestore live in `onObjectsChange`, not here. That keeps the stack trivially testable. - Commands are in-memory only; the hook does NOT persist them. They die on unmount (dashboard switch, page reload, widget delete) by design, matching every comparable whiteboard tool. - On page deletion, callers should invoke `forgetPage(deletedId)` to drop the GC'd page's history. Keeping it around is harmless (the Widget's `pageKey` will never address it again) but wastes memory.

## `components/widgets/DrawingWidget/useDrawingCanvas.ts`

- **drawing-dirty-set-reference**: Phase 2 PR 2.6 — incremental render bookkeeping. We remember the last-rendered objects keyed by id; on each new render we diff against the incoming list to identify which ids changed (added, removed, or mutated by reference). When the dirty set is small enough we clear ONLY the union bbox of the dirty objects (plus a stroke-width padding) and re-render only objects whose bbox intersects that region — instead of a full-canvas clear + N-object redraw. Reference-equality is the right comparator here because the command-stack/subcollection sinks always produce a new object on update; an unchanged object retains its identity through the reducer's `map(o => o.id === ... ? next : o)`.

## `components/widgets/DrawingWidget/useDrawingObjectsDoc.ts`

- **drawing-sub-share-persistence**: In a sub share the teacher's strokes are the content, and the sub's own are session-only — neither belongs in the signed-in user's Firestore tree.
- **drawing-listener-lifecycle**: Eviction within the LRU window is deferred to the next subscribe — keeping the listener around costs only a handful of bytes and lets back-navigation reuse the cached data. But if the entire widget has unmounted (no remaining refs across any page in this context), we must tear down all of its listeners so Firestore reads don't leak for the lifetime of the tab. Defer to a microtask so a back-to-back unmount + remount (e.g. a page switch) sees the new subscribe increment a ref BEFORE we check the total.
- **drawing-objects-subscribers**: Fan out to every live subscriber. Unmounted hook instances are removed from this set by their effect cleanup BEFORE unmount commits, so a setState on an unmounted component is impossible by construction.
- **drawing-objects-lru-eviction**: Map iteration order is insertion order. The oldest entry is the first key; evict the first entry whose refcount has dropped to 0 (no live consumer). If every entry still has consumers, abort the eviction pass — we never tear down a listener someone is actively reading from.
- **drawing-objects-subscribers**: Per-instance subscriber callbacks. Each hook instance currently subscribed to a cache entry registers a pair here; the entry's `onSnapshot` callback fans out to every registered subscriber. This means: - The shared listener can't accidentally call setState on an UNMOUNTED hook instance — cleanup unregisters before unmount completes. - Multiple live consumers of the same page (e.g. live-share viewer + host in the same tab, or React StrictMode's double-mount) all observe the latest data, not just the instance that opened the listener.
- **drawing-objects-subcollection**: Phase 2 PR 2.6 — Firestore subcollection hook for DrawingWidget objects. Subscribes to the page-nested `/objects` subcollection so a single drawn shape is one Firestore write rather than a full dashboard-doc rewrite. The path is page-scoped: /users/{uid}/dashboards/{dashboardId}/drawings/{widgetId}/pages/{pageId}/objects/{objectId} Page-level metadata (background template) lives on the parent `/pages/{pageId}` doc — see `useDrawingPageDoc` for that sibling hook (added when needed; not part of Wave 8's MVP). Subscription lifecycle: we keep an LRU of up to 2 active page subscriptions (current + previous) so fast forward/back navigation does not tear down the listener users just left and immediately rebuild it. Older listeners are torn down so a teacher who pages through a 20-page deck does not leak 20 listeners. AnnotationOverlay is intentionally NOT migrated to this hook: annotation objects remain on the dashboard document under `annotationOverlay`. See `context/DashboardContext.tsx` for the annotation persistence path. KNOWN LIMITATION (synced-board viewers — slice 1 N1): This hook always reads from `/users/{current-user-uid}/...`. For a synced board where the host has migrated to the subcollection, a viewer/ collaborator (under their own uid) will see an empty drawing — the Firestore rules at `firestore.rules` deny cross-user reads, and the mirrored dashboard doc's `pages[].objects[]` is stripped post-migration. Synced-share of drawing CONTENT is therefore broken after the host's migration runs. AnnotationOverlay (which IS mirrored through the shared_boards doc) is unaffected. TODO (post-2.6): either (a) include actual `objects[]` in the mirrored dashboard payload for synced boards (host serializes pre-migration shape into the mirror), or (b) extend Firestore rules + this hook with a `hostUid` option for cross-user reads under the shared-board contract. Tracked in PR #1685 review round 2 (slice 1 finding N1).

## `components/widgets/DrawingWidget/useImageInsertion.ts`

- **drawing-dragover-prevent-default**: Suppress default so the browser fires the subsequent `drop`. Without preventDefault here, drag-and-drop is a no-op in most browsers. We unconditionally preventDefault rather than gating on dataTransfer.types.includes('Files'): some browsers omit 'Files' from the type list until the `drop` event itself, which would cause cross-window file drags to silently no-op. Since the canvas only accepts files (handleDrop bails on non-image drops), the worst-case behavior on a non-file drag is a slightly different visual cursor.
- **drawing-paste-text-surface-bailout**: Window-level paste handler. Bails out when the paste target is a focusable text surface (`<input>`, `<textarea>`, or `contenteditable`). This is INTENTIONAL: while the user is editing text (the TextEditorOverlay's contenteditable, a search box, a chat input, etc.), Cmd/Ctrl+V should land inside that surface as text — not spawn an image on the whiteboard. Without this bail, a teacher who has an image on the clipboard would unexpectedly drop it on the canvas the moment they paste a URL into the editor.
- **drawing-image-no-bg-removal**: Shared image-insertion pipeline for the DrawingWidget and AnnotationOverlay. Exposes the three entry points the spec calls out (paste / drag-and-drop / file picker), all funnelling through `useImageUpload` with the background- removal pipeline disabled (whiteboard images should keep their original backgrounds — teachers paste diagrams and reference photos that need to stay intact). Uploads land in `users/{uid}/display_images/...` via `uploadDisplayImage` so they share storage policy with other display-grade imagery on the dashboard. The hook is intentionally stateless w.r.t. the resulting `ImageObject`: the caller assembles the final object (id + z + kind) so each consumer can pick the right z-index and id source.

## `components/widgets/DrawingWidget/useSelection.ts`

- **drawing-selection-state-sync**: Adjust-state-during-render: if the selected object has disappeared (deleted via remote sync, undo, or external mutation), clear the selection id and tear down any in-flight transform. React's docs explicitly endorse setState-in-render for state derived from external state — preferable to a useEffect here because it commits in the same render pass that observed the missing object, avoiding a flash of stale `data-selected-id` on the canvas wrapper.
- **drawing-transform-preview**: Selection + transform hook. Owns the transient `selectedId` and the in-flight `transformState`. Mutations to objects are split into a preview channel (per move, local-only) and a commit channel (one updateWidget on pointer-up). This split is the single most important invariant of Wave 4: without it a 2-second drag at 60fps produces ~120 Firestore writes/sec.
- **drawing-transform-preview**: Called per pointer-move with the in-flight transformed object. The consumer mirrors this into local-only React state — NEVER persists. A 60fps drag fires this ~120 times in 2s; routing each through updateWidget would flood Firestore.

## `components/widgets/DrawingWidget/useSubShareDrawingObjects.ts`

- **sub-share-drawing-pages**: Every page the sub has visited, because nothing here is persisted: one slot would lose their strokes the moment they flipped a page and back.
- **sub-share-drawing-strokes**: A Drawing's strokes inside a sub share: the teacher's, bundled at share time, plus whatever the sub draws on top, which stays in memory. The sub is a different signed-in user, so the ordinary path reads an empty canvas from their own account and writes their strokes there, where they outlive the share and survive Reset. Both halves are wrong for a sub.

## `components/widgets/Embed/EmbedVerifyControl.test.tsx`

- **embed-verify-stale-response**: Pins that an in-flight verify discards its result once the teacher has moved on to a different url — a stale Cloud Function response must never overwrite the newer url's isEmbeddable/blockedReason.

## `components/widgets/Embed/EmbedVerifyControl.tsx`

- **embed-verify-verdict**: The probe never reached the site, so leave the saved verdict alone rather than claiming either answer.

## `components/widgets/Embed/applyAutoplay.ts`

- **embed-autoplay-exclusions**: Appends `?autoplay=1&mute=1` to YouTube embed URLs so the browser will honor autoplay. Returns the original URL unchanged otherwise. Drive and Vids are intentionally excluded: their `/preview` endpoints treat `?autoplay=1` as a privileged action and route the request through `accounts.google.com` to verify the viewer. That redirect can't be framed cross-origin, so the embed hangs. Without the autoplay param, Drive serves the thumbnail anonymously and the user clicks play (which uses a gesture-gated auth path that works inside the iframe).

## `components/widgets/Embed/applyStartAt.ts`

- **embed-start-at-contract**: Appends `&start=N` to YouTube embed URLs so the player begins at the given offset (seconds). Returns the original URL unchanged otherwise. **Input contract:** the caller is expected to pass a URL that has already been normalized through `convertToEmbedUrl()` — i.e. in `https://www.youtube.com/embed/{id}` form. `youtu.be` short links and `youtube.com/watch?v=` URLs are intentionally NOT matched here because: 1. They never reach this helper in production — `convertToEmbedUrl` rewrites them to the `/embed/` form first (see Embed/Widget.tsx). 2. The `?start=N` parameter is only honored by the embed player. Short links and the watch player use `?t=N` instead, so naively appending `?start=N` to those would produce a non-functional URL. Drive and Vids are intentionally excluded — same rationale as applyAutoplay. Their `/preview` iframes don't honor any documented seek parameter.

## `components/widgets/Embed/trustedHostnames.ts`

- **embed-auth-hostnames**: Hostnames whose embed endpoints require the user's auth session to load (Google Drive content, YouTube/Vimeo private videos, etc.). The `checkUrlCompatibility` cloud function does a server-side HEAD without cookies, so for these providers it follows the auth-redirect chain to a sign-in page and reads `X-Frame-Options: DENY` from THAT page — not from the real embed endpoint. The verdict is meaningless for private content. Treating these hostnames as always-embeddable on the client bypasses the server check AND heals widgets whose config was poisoned with `isEmbeddable: false` by a prior Verify click.

## `components/widgets/Flashcards/FlashcardAssignStepper.tsx`

- **flashcard-check-rules-stamping**: Rows a flag hides are not stamped, as in Quiz; the district's raise-hand rule wins over the switch.

## `components/widgets/Flashcards/FlashcardSetEditorModal.tsx`

- **flashcard-set-write-policy**: Not saved yet: an untouched new set is never written, a prefilled one (paste, import) is.

## `components/widgets/Flashcards/FlashcardSetTargetsField.tsx`

- **flashcard-targets-key**: Receives undefined when the last tag is removed, so an untagged set stays free of the key.

## `components/widgets/Flashcards/Widget.tsx`

- **sub-share-flashcards-bundle**: A substitute can read neither the teacher's sets nor their assignments, so in a share the presented set comes from the bundle and no listener opens.

## `components/widgets/Flashcards/results/FlashcardResultsScreen.tsx`

- **flashcard-results-privacy**: Hidden names sort by the masked label so the order can't hint at real last names.

## `components/widgets/Flashcards/results/FlashcardResultsView.tsx`

- **flashcard-let-in-scope**: Only students with progress are listed, so one who never got in can't be let in from here. One row action (flag student-let-in): Reopen past a close, Let in now otherwise; Unlock after a focus lockout, Unsubmit otherwise.

## `components/widgets/Flashcards/speak/speakEditorState.ts`

- **flashcard-speak-refs**: Voice readings ride along with their accent's espeak reference, so they never change what the teacher confirmed.

## `components/widgets/Flashcards/useFlashcardLibraryController.tsx`

- **flashcard-plc-share-delete**: Already confirmed; a PLC share that can't be stopped keeps its assignment.
- **flashcard-autosave-sync**: Autosave never pushes a card whose definition may still be mid-typing.

## `components/widgets/Flashcards/useFlashcardPlcSharing.tsx`

- **flashcard-plc-share-order**: Clear the share first so a pending results sync can't recreate the doc after the delete.

## `components/widgets/Flashcards/useSubShareFlashcards.ts`

- **sub-share-flashcards-bundle**: The set a Flashcards widget was presenting, inside a sub share. The sets live in the teacher's `users/` tree, so a substitute can read neither the set nor the library listing it came from. The presented set is bundled at share time; assigning it to students waits for the launch work in PR 4 (D8).

## `components/widgets/Flashcards/utils/flashcardCheckSync.ts`

- **flashcard-check-fix-semantics**: Which cards can be spoken is fixed for the attempt, so a fix never changes it.
- **flashcard-check-fix-semantics**: A swap or a side cleared is a new card, not a fix, so it never reaches a Check.

## `components/widgets/Flashcards/utils/pastedDrafts.ts`

- **flashcard-pasted-drafts-storage**: Kept in memory so pasted cards never ride the board doc before the teacher saves.

## `components/widgets/Focus/focusWidgetState.ts`

- **focus-session-uniqueness**: The class's running session, if any; one per class is a server rule, so the newest wins a stale overlap.

## `components/widgets/GuidedLearning/SubShareWidget.test.tsx`

- **sub-share-building-sets**: A building set is world-readable and so was never bundled; the sub has to read it themselves, or this split would have broken what already worked.

## `components/widgets/GuidedLearning/SubShareWidget.tsx`

- **guided-learning-building-set-access**: No key of our own is the building-set case: either the share carried none (`missing`) or it does not name this reader (`denied`), and a building set is readable by any signed-in user either way.
- **guided-learning-sub-reset**: Reset while rendering rather than in an effect, so the widget never paints one frame of the previous set's answer under the new set's id.
- **sub-share-guided-learning**: The Guided Learning widget a substitute sees. The teacher's library is metadata in their own `users/` tree with the set itself in their Drive, and the widget's folders, assignments and live sessions are all theirs, so a sub reads none of it. What they get is the set the widget had open in its player, bundled at share time into the share's `keys/` collection, which only the subs the share names may read (plan §3.1 A2). It renders in the same player the teacher previews with, so the sub can step through the activity and see the answers; nothing is recorded, because no `onAnswer` or `onStepEvent` is passed. A sub can also start it for one of the shared classes, which runs in the teacher's own account (plan §3.6, D8). A building set is bundled too, because a sub with no district member doc cannot read that collection. Shares made before that still read it directly.

## `components/widgets/GuidedLearning/Widget.tsx`

- **guided-learning-sub-split**: A substitute gets a read-only copy from the share, never the teacher's library: splitting here rather than branching inside keeps the Drive service, the folder and assignment listeners and the live-session machinery from mounting for them at all.
- **gl-grader-canonical-set**: Resolve the canonical set so the grader sees the full `correctAnswer` / `matchingPairs` / `sortingItems` — `session.publicSteps` strips them for student safety.

## `components/widgets/GuidedLearning/components/GuidedLearningAIGenerator.tsx`

- **guided-learning-ai-image-order**: Snapshot the image order at kickoff so a late reorder or remove can't desync the `imageIndex` values Gemini sees from the final `imageUrls`.

## `components/widgets/GuidedLearning/components/GuidedLearningEditor.tsx`

- **gl-spotlight-radius-preview**: Live-renders the selected step's player visuals on the editor canvas: the spotlight overlay (image-relative radius once the load-time v2 conversion has run, legacy container-relative until/unless it does — so the preview always matches what save will persist) and a dashed outline approximating what a pan-zoom step will frame — exact only when the player container matches this canvas's aspect ratio.
- **gl-paste-order**: preventDefault + capture phase: Dock's global smart-paste handler respects `e.defaultPrevented`, and capture guarantees this listener runs first — otherwise a single paste would both add a slide here and open Dock's image-paste modal.
- **guided-learning-context-pane-memo**: Slice comparator for the context pane. The controller object from `useGuidedLearningEditorState` is rebuilt on every render (and the modal hosts the hook, so it re-renders on every editor state change), so the pane memoizes on the slices it actually consumes. The setters / step callbacks it uses are referentially stable. The upload callbacks are intentionally NOT compared: `useStorage` returns fresh function identities on every render, so they never compare equal, but they are functionally equivalent for the lifetime of the signed-in session — comparing them would defeat the memo entirely. If the pane starts consuming a new controller field, add it here or the pane will render stale data.

## `components/widgets/GuidedLearning/components/GuidedLearningManager.tsx`

- **gl-building-set-filing**: Building sets are filed privately (D22); own sets never go into a source folder.
- **gl-assigned-tab-precedence**: ASSIGNED_TAB.md D12/D19: Library and Assigned, behind the preview flag. ADR 0018: the assignment page design wins over the Assigned tab design when both are on (F2).

## `components/widgets/GuidedLearning/components/GuidedLearningPlayer.tsx`

- **gl-public-step-answer-keys**: In teacher mode set.steps is GuidedLearningStep[]; in student mode it is GuidedLearningPublicStep[] (via the student-app cast). We intentionally narrow to GuidedLearningPublicStep[] here so interaction components never accidentally read answer-key fields from steps. Answer keys are accessed through set.steps.find() only when teacherMode is true (see GuidedLearningStage). Reveal mode plays the student mirror; the keys stay behind Reveal answer.

## `components/widgets/GuidedLearning/components/GuidedLearningResults.tsx`

- **gl-results-class-scope**: A class removed from the assignment drops out of Results; its docs stay.

## `components/widgets/GuidedLearning/components/GuidedLearningStepEditor.tsx`

- **gl-av-upload-storage**: Inline file-upload row for a step's audio/video media. Uploads to the user's media path in Firebase Storage (Drive image links can't stream AV files) and hands back the download URL + storage path.

## `components/widgets/GuidedLearning/components/editorShared/CaptureMenuButton.tsx`

- **gl-popover-keydown-propagation**: Also stop React's synthetic bubble: this popover renders in the widget settings panel wrapped by DraggableWindow's onKeyDown, whose flipped-close branch would otherwise fire and close the whole settings panel along with this popover.

## `components/widgets/GuidedLearning/components/editorShared/SettingChip.tsx`

- **gl-popover-keydown-propagation**: Also stop React's synthetic bubble: this popover renders in the widget settings panel wrapped by DraggableWindow's onKeyDown, whose flipped-close branch would otherwise fire and close the whole settings panel along with this popover.

## `components/widgets/GuidedLearning/components/editorShared/WelcomeChip.tsx`

- **gl-popover-keydown-propagation**: Also stop React's synthetic bubble: this popover renders in the widget settings panel wrapped by DraggableWindow's onKeyDown, whose flipped-close branch would otherwise fire and close the whole settings panel along with this popover.

## `components/widgets/GuidedLearning/components/interactions/VideoInteraction.tsx`

- **gl-youtube-react-ownership**: The API swaps this div for its iframe, so React never owns it.

## `components/widgets/GuidedLearning/components/recorder/FrameReview.tsx`

- **tour-recorder-blur**: Blur already baked into `base`, which can't be edited.

## `components/widgets/GuidedLearning/components/recorder/RecordingSession.tsx`

- **tour-recorder-student-names**: Names at the start plus any class loaded since (a sub opens boards mid-recording); they never leave the matcher.

## `components/widgets/GuidedLearning/components/recorder/buildRecordedSet.ts`

- **live-tour-storage**: Live tours live only in the Help Center, never in the library (H1).

## `components/widgets/GuidedLearning/components/recorder/recordedLayouts.ts`

- **tour-layout-appearance-only**: The board's widgets as recorded layouts; appearance keys only, never content.

## `components/widgets/GuidedLearning/components/recorder/redaction.ts`

- **tour-recorder-student-names**: Drops a role-and-name fallback whose name is a student's, so it is never stored.

## `components/widgets/GuidedLearning/components/recorder/useTourCapture.ts`

- **tour-typed-field-secrets**: A text field whose typing becomes a `type` step; never a password.
- **tour-recorder-raw-frames**: Unblurred frames, kept in memory only so review can edit the blur; never uploaded.

## `components/widgets/GuidedLearning/components/studio/GuidedLearningStudio.tsx`

- **gl-studio-draft-token**: An edit made while it loaded must not be thrown away.
- **gl-studio-restored-revisions**: Revisions an Undo wrote, kept across reloads so the watch never reports them back.

## `components/widgets/GuidedLearning/components/studio/StudioPlayMode.tsx`

- **gl-preview-student-mirror**: Steps go through the same mirror an assignment uses, so preview can't show what students won't get.

## `components/widgets/GuidedLearning/components/studio/useCanvasTools.ts`

- **studio-shortcut-precedence**: Ahead of every other row, so typing into a selected callout never triggers a tool key.

## `components/widgets/GuidedLearning/components/studio/useCanvasViewport.ts`

- **canvas-wheel-passive**: Non-passive so the browser's page zoom never fires.

## `components/widgets/GuidedLearning/components/studio/useStudioShortcuts.ts`

- **studio-keyboard-propagation**: The one Studio keymap listener; handled keys stop propagating so dashboard shortcuts never fire.

## `components/widgets/GuidedLearning/components/useGuidedLearningEditorState.ts`

- **gl-radius-migration-undo**: The load-time radius conversion rewrites history too, so undo never restores legacy radii under v2 semantics.
- **guided-learning-undo-file-retention**: Queued on the delete's history entry, so undo keeps the file until save-and-close.

## `components/widgets/GuidedLearning/components/useSetDraftPersistence.ts`

- **gl-legacy-radius-stamp**: Unconverted legacy radii keep the legacy stamp even with callout styling, or spotlights resize.
- **gl-dirty-state-rebase**: State (not memo): the legacy radius conversion rebases it so an untouched-but-converted set still reads as clean.
- **gl-newer-schema-guard**: True when a newer client wrote the set, so this one must not save it.

## `components/widgets/GuidedLearning/guidedLearningAssign.ts`

- **gl-assign-cf-dependency**: Only per-student targeting calls the CF, so a Cloud Functions hiccup can't regress a plain assign.

## `components/widgets/GuidedLearning/useGuidedLearningAssignFlow.tsx`

- **gl-view-only-class-targeting**: ─── View-only Share modal state ──────────────────────────────────────── View-only "shares" deliberately bypass the assign stepper because class targeting has no functional effect on view-only sessions (Firestore rules don't gate views by class; sessions are filtered out of /my-assignments anyway). The teacher gets a single confirmation modal with a description + Create Share Link button.

## `components/widgets/GuidedLearning/useGuidedLearningLibrary.ts`

- **gl-drive-file-adoption**: Adopt what was written. Without this a new set keeps autosaving with no drive file id, so every retitled write orphans another .gl.json file.

## `components/widgets/GuidedLearning/utils/buildingIndexEntry.test.ts`

- **gl-building-index-mirror**: Same cases the server mirror runs (functions/src/glBuildingIndex.ts), so the fallback and the index agree.

## `components/widgets/GuidedLearning/utils/glToLiveTour.test.ts`

- **gl-storage-ownership**: The original owns its Storage files; deleting the tour must not remove them.

## `components/widgets/GuidedLearning/utils/glTransfer.ts`

- **gl-schema-version-passthrough**: Mint fresh identity; schemaVersion passes through so legacy files keep legacy semantics.

## `components/widgets/GuidedLearning/utils/imageUtils.ts`

- **gl-coordinate-spaces**: Converts image-relative percentage coordinates (0-100) back to container-relative percentage coordinates (0-100). Returns null when the image footprint has not been measured yet — callers must not treat image-% as container-%.

## `components/widgets/GuidedLearning/utils/narration.ts`

- **gl-shared-tts-cache**: Generated takes live in the TTS cache that quiz read-aloud shares; GL never deletes there.

## `components/widgets/GuidedLearning/utils/redactImage.ts`

- **gl-image-redaction**: The whole blur runs twice so text inside can't be recovered.

## `components/widgets/GuidedLearning/utils/richText.tsx`

- **gl-rich-text-injection**: Renders step text with `**bold**` and https links only; never injects HTML.

## `components/widgets/GuidedLearning/utils/setMigration.ts`

- **gl-schema-version-semantics**: Absent/1 = legacy semantics; existing sets are never rewritten.

## `components/widgets/HotspotImage/Widget.tsx`

- **react-escape-stop-propagation**: DraggableWindow's own pointerdown handler already moved DOM focus to its GlassCard root before this click fires (it focuses the ancestor on every pointerdown). Reclaim focus on the pin so a later Escape's keydown target is inside this widget's subtree — otherwise the event never reaches handleContentKeyDown and bubbles straight to DraggableWindow's ancestor handler instead.
- **react-escape-stop-propagation**: Escape closes the open popover. This must be a React onKeyDown (not a document listener) so it fires during React's synthetic bubble phase _before_ DraggableWindow's ancestor handleKeyDown, which also calls stopPropagation() on Escape and would otherwise minimize the widget — a synthetic stopPropagation() there halts the underlying native event too, so a document-level listener never sees it.

## `components/widgets/InstructionalRoutines/colorHelpers.ts`

- **tailwind-dynamic-classes**: Helper function to get Tailwind color classes for routine colors. This is needed because Tailwind's JIT compiler cannot detect dynamically constructed class names using template literals.

## `components/widgets/LunchCount/redesign/RedesignedLunchCount.test.tsx`

- **lunch-count-assignment-keys**: Regression test: dashboards saved before assignments were keyed by student id stored them under the display name instead (e.g. "John Doe": "hot"). Switching the read path to id-only would silently reset every pre-existing assignment to "unassigned" on load. The widget must still honor a name-keyed entry when no id-keyed one exists.

## `components/widgets/LunchCount/redesign/lunchCountFormat.ts`

- **lunch-count-notes-privacy**: A send as the board syncs it: when, and whether its notes were blank; never the notes.
- **lunch-count-sheet-row-key**: What a resend has to carry over, because it replaces the whole sheet row.
- **lunch-count-sheet-row-key**: The sheet's row key for a resend: a class with no roster adds the sender, so two teachers never share one row.

## `components/widgets/LunchCount/redesign/useLunchCountModel.ts`

- **lunch-count-report-totals**: Counted over the whole class, never the pool, so the cafeteria is never under-reported.

## `components/widgets/LunchCount/submitLunchReport.ts`

- **lunch-report-nan-payload**: The SDK can't send NaN; the old JSON body sent null for it.

## `components/widgets/LunchCount/useNutrislice.ts`

- **nutrislice-legacy-stub**: If we were trying to migrate a legacy-shape cache and the fetch failed, install a non-legacy stub so the migration check flips to false. Otherwise hasLegacyShape stays true and the effect would re-fire fetchNutrislice on the next render — pegging the proxy until the network recovers.
- **nutrislice-local-date**: Match against the same local-time date used to build the request URL. toISOString() is UTC, which can be a day ahead of the local date in the evening and would miss the menu entry.

## `components/widgets/LunchCount/useSentDetails.ts`

- **board-isolation-sent-details**: Notes read for another board never apply here, even when a copied board shares the widget id.

## `components/widgets/MaterialsWidget/index.tsx`

- **materials-snapshot-precedence**: Snapshots are a fallback only — a live definition always wins over the copy stored on the widget, so shared and imported boards still render.

## `components/widgets/MaterialsWidget/materialsCatalog.ts`

- **materials-building-allowlist**: Teacher-owned materials from the user profile. Never filtered by the building allowlist.

## `components/widgets/MiniApp/Widget.tsx`

- **board-isolation-miniapp-connections**: With Connections, a QR that Follows this app gets the new link instead of adding another. Only while this app's board is still the one on screen, so another board's connections are never replaced.
- **miniapp-qr-view-only**: --- QR SHARE --- Tap the QR icon to one-shot create a view-only share session and spawn a QR-code widget pre-loaded with the student URL. Always view-only, regardless of the widget's admin-configured assignmentMode — the QR flow is inherently a "students view on iPads" use case.
- **miniapp-title-source**: Snapshot the mini app so the saved widget keeps working even if the original library entry is renamed or deleted. Keep the original `title` on the MiniAppItem so the assignment flow, session names, and the in-widget chrome still show the app's real name — `values.title` is the _widget shortcut_ label, not the mini app's name.
- **sub-share-miniapp-listeners**: A substitute's own library and assignment archive have no place on the teacher's board, so neither listener opens in a share.

## `components/widgets/MiniApp/components/MiniAppEditorModal.tsx`

- **miniapp-key-save-gate**: Never save questions without their key: a failed key read blocks the save so it retries.
- **miniapp-key-write-after-read**: The key is written only after its read succeeds, so a slow or failed read never blanks it.

## `components/widgets/MiniApp/components/MiniAppManager.tsx`

- **mini-assignments-tab-precedence**: ASSIGNED_TAB.md D12/D19: Library and Assigned, behind the preview flag. ADR 0018: the assignment page design wins over the Assigned tab design when both are on (F2).
- **share-link-view-count-gate**: Admin-only by default — view-count display fires one Firestore aggregation per visible card on every dashboard tab-focus, so we gate it behind the `share-link-tracking` global permission. Users without it pass `enabled: false` to the hook → no Firestore read at all.
- **miniapp-dnd-ids**: Namespace so a personal + global row with identical ids never collide in dnd-kit's SortableContext (ids must be unique across the context).

## `components/widgets/MiniApp/components/MiniAppSubmissionsMonitor.tsx`

- **miniapp-not-started-roster**: Per-student assignments target part of a class, so the class roster can't say who hasn't started. On All classes, a section the lookup can't reach (LMS, PIN roster) would be missing from Not started.

## `components/widgets/MiniApp/components/SubmissionsModal.tsx`

- **miniapp-removed-class-lookup**: Submissions carry no class, so a removed class is found by its students' pseudonyms.
- **miniapp-submission-pii**: SubmissionsModal — teacher's view of student submissions for a single MiniApp assignment session. Reads `mini_app_sessions/{sessionId}/submissions/*` in real time. Submission doc IDs are opaque — either an opaque per-assignment pseudonym (studentRole launches) or an anonymous Firebase Auth UID (legacy shared-link launches). No PII is persisted; the payload is arbitrary JSON forwarded from the sandboxed mini-app iframe's postMessage. When the session was class-targeted (`classIds` non-empty), we call `getPseudonymsForAssignmentV1` per class to build a pseudonym -> name reverse map in teacher-browser memory so grading shows real names. Unmatched doc IDs (legacy shared-link launches) fall back to the opaque id.

## `components/widgets/MiniApp/useMiniAppAssignFlow.tsx`

- **miniapp-session-pins**: Resolve the picker selection against current rosters — dropped IDs (deleted) or rosters that failed to load students from Drive (`loadError`) are silently filtered so we never produce a session with zero PINs that no student can join.

## `components/widgets/MusicWidget/PersonalSpotifyAdaptiveLayout.tsx`

- **spotify-active-state-no-effect**: "Adjust state on prop change" — when the widget becomes active (false→true) reset to the player view with search closed. Done during render (comparing the previous isActive stored in state), NOT via useEffect, to avoid an extra render pass / flash of a stale view.

## `components/widgets/MusicWidget/PersonalSpotifyBrowser.tsx`

- **react-compiler-refs**: Mirror playback.deviceId into a ref so async paths (handlePlay's post-await check, the flush effect's post-await re-check) always read the current value rather than a closure-captured stale one. Synced via an effect, NOT a render-body `ref.current = ...` assignment: the active react-hooks/refs rule (React Compiler) reports "Cannot update ref during render" for ref writes in a fully-analysed component like this one, so the render-body form fails `lint --max-warnings 0`. (CLAUDE.md's "assign refs in the render body" guidance only holds where the compiler bails on the component and the rule never fires.) useLayoutEffect commits before any callback the next render queues, so the ref is fresh by the time a user-triggered handler runs.
- **spotify-sdk-ownership**: The Web Playback SDK is owned here (above the tabs) so the playback device survives view switches — a track tapped in a list plays even before the player view is shown, and leaving the player doesn't stop the music. Disabled for Free accounts (SDK requires Premium); they get the embed. currentUri is the target the device starts on first play (reload-resume).

## `components/widgets/MusicWidget/Widget.tsx`

- **music-source-gate-downgrade**: During the profile-load window, trust the stored source — users with access see no flicker, and the rare lost-access case briefly shows personal before being swapped to curated. We only "downgrade" to curated when profileLoaded is true AND the gate explicitly denies.

## `components/widgets/NextUp/Widget.tsx`

- **nextup-end-race**: Patch only lastUpdated, so a write finishing after End can't reopen the queue.
- **nextup-day-rollover**: Tick every minute so the auto-expiry check below re-evaluates across a midnight boundary even when `config` never changes (e.g. a queue with no student activity left open on a classroom display overnight). Without this ticker the effect only re-runs when config.isActive/createdAt change identity, so a session active before midnight would stay "active" indefinitely until some unrelated config write happened to occur — same class of bug as CountdownWidget (#1774) and CalendarWidget (#1955).
- **nextup-session-id**: Firestore session ID is [teacherUid]_[widgetId] to ensure ownership and avoid collisions/permission issues

## `components/widgets/NextUp/nextUpDrainLease.ts`

- **next-up-drain-lease-reload**: The first drain after mount, or a takeover whose first drain failed, reloads before writing.

## `components/widgets/NextUp/nextUpQueueStore.ts`

- **nextup-unsaved-joins**: Joins this tab took in that Drive doesn't hold yet; a download must not drop them.

## `components/widgets/PdfWidget/PdfWidget.tsx`

- **sub-share-pdf-board-bundle**: The library behind this widget is the substitute's own account, which has none of the teacher's PDFs in it. The open document rides the board.

## `components/widgets/PollWidget/PollWidget.results.test.tsx`

- **poll-owner-only-word**: The word goes to the owner-only doc; shared board config never holds it.

## `components/widgets/PollWidget/PollWidget.test.tsx`

- **poll-snapshot-not-live-binding**: Group-scoped snapshot import (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D21). Poll stays a hand-editable snapshot — the group only narrows what the one import pulls in, and the choice is deliberately not saved to config so the list never turns into a live class binding.
- **poll-options-locked-while-live**: Editing options mid-vote would desync the rules' fixed optionCount and remap index-keyed votes, so the controls are disabled (fieldset) + a notice is shown while a session is live.
- **poll-join-code-visibility**: The session is keyed on the teacher's uid, so a substitute reads no votes from it and cannot run it: showing its code would point students at a poll nobody in the room controls.

## `components/widgets/PollWidget/Widget.tsx`

- **poll-steer-ownership**: Reveal and lock steer the session, so only its owner sees them. On a linked board only the stamped session owner steers; an unstamped session's owner is unknown.
- **sub-share-poll-session**: A live session belongs to the teacher's account, so a substitute can neither read its votes nor run it: the widget shows the questions only.

## `components/widgets/PollWidget/settingsFields.tsx`

- **poll-roster-import-snapshot**: Group-scoped import (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D21). The scope is a one-shot import choice, not saved config — the list stays a hand-editable snapshot rather than becoming a live class binding.
- **poll-join-code-reservation**: Adopt any in-flight code reservation instead of letting startPollSession mint a second one: two codes would leave the panel showing the reserved code while the live session answers to the other.

## `components/widgets/Projects/Widget.tsx`

- **sub-share-projects-library**: In a sub share the library is the substitute's own, and there is nothing in it: the widget shows the teacher's project or says it did not come along.

## `components/widgets/Projects/components/ProjectBoardView.tsx`

- **projects-substitute-board-write**: A substitute can pick a class but must not write the teacher's board.
- **sub-share-projects-tracker**: A substitute can read neither the project nor its run, so in a share the bundled copy stands in and no listener is opened against either.
- **projects-shared-board-copy**: On a Synced or View-Only board the project may be another member's; their client keeps a copy of the tracker under the share.

## `components/widgets/Projects/components/ProjectEditorModal.tsx`

- **projects-rubric-snapshot**: A snapshot, not a reference: editing the library rubric later must not silently rescore work already graded.
- **project-step-identity**: Existing steps are passed through so an unchanged line keeps its id — and with it, every group's progress against that step.

## `components/widgets/Projects/components/ProjectGrader.tsx`

- **project-grader-pseudonyms**: The same HMAC pseudonyms `commitProjectGroupsV1` minted, so a member uid resolves to a real name here without any project-specific backend.

## `components/widgets/Projects/components/ProjectSetupGroupsModal.test.tsx`

- **projects-group-reimport**: D9 — a re-import lands alongside tracked work, never on top of it.
- **projects-group-names-privacy**: D11 — a Group Maker name must never reach a projected face by default.

## `components/widgets/Projects/components/ProjectsManager.tsx`

- **projects-run-snapshot**: D12/D13 — the run carries a snapshot so students never read the library, which makes pushing an edit onto a launched run part of saving it.

## `components/widgets/Projects/projectSteps.ts`

- **projects-firestore-rules-denorm**: Denormalized for `firestore.rules`, which cannot walk a nested list.

## `components/widgets/Projects/useSubShareProject.ts`

- **sub-share-project-tracker**: The teacher's project tracker inside a sub share. Both halves are closed to a substitute: the project lives under the teacher's `users/` tree, and a `project_runs` read wants the run's own teacher or a student in its classes. The run and its groups are bundled at share time so the tracker draws, read-only.

## `components/widgets/QRWidget/Widget.tsx`

- **qr-derived-no-writeback**: Link Repeater: derive URL live from the first Text widget when sync is enabled. Derived state only — never written back to Firestore (was causing a Firestore write on every dashboard mutation when sync was on). Two-step memoization: cheap find runs whenever widgets array reference changes, but the expensive DOMParser-based stripHtml only runs when the raw text content actually changes (prevents jank during drag/resize).

## `components/widgets/QRWidget/deriveSyncedUrl.ts`

- **qr-url-sanitize**: SSR-safe fallback: loop until stable to prevent partial-tag bypass (e.g. <scr<script>ipt>).

## `components/widgets/RevealGrid/settingsFields.tsx`

- **imported-widget-drive-file**: A file id that came with an imported widget is never overwritten; save a new set instead.

## `components/widgets/Schedule/ScheduleWidget.tsx`

- **schedule-persistence-items**: scheduleItems: full unfiltered list used for persistence writes so hidden one-off items (future dates) are never accidentally dropped.
- **schedule-focus-vs-active-index**: Which row renders its title in full. Display-only — deliberately separate from `activeIndex`, which drives the "Now" badge, auto-progress, and linked-widget auto-launch. `-1` disables expansion entirely.
- **schedule-persistence-items**: Full items from the active schedule — used for persistence writes so that hidden one-off items (future/expired) are never accidentally dropped.

## `components/widgets/Schedule/components/ScheduleRow.tsx`

- **tailwind-clamp-arbitrary-values**: Active rows get a thicker accent border; width set inline so it can use the same clamp()-based sizing (Tailwind arbitrary values can't hold the commas/spaces a clamp() expression needs). border-style:solid comes from Tailwind's preflight, so only the width + color need setting here.

## `components/widgets/Schedule/defaultSchedules.ts`

- **schedule-default-sentinel**: 'default' marks unsaved legacy items in the editor, so a stored schedule never keeps it.

## `components/widgets/Schedule/settingsFields.tsx`

- **schedule-default-sentinel**: 'default' is the legacy sentinel; a persisted schedule needs a real id.

## `components/widgets/Schedule/utils.ts`

- **schedule-focus-vs-active-index**: Derive which row should render its title in full. This is deliberately separate from `activeIndex`: `activeIndex` drives the "Now" badge, auto-scroll targeting, auto-progress, and linked-widget auto-launch, so redefining it would change behavior well beyond display. Focus is display-only. Resolution order: 1. The time-based active item, when it is not already checked off. 2. Otherwise the first not-done item — this covers both "the teacher finished early and checked it off" and "no event is active yet" (before the first event, or between gaps in the schedule). 3. `-1` when every item is done, or there are no items at all.
- **schedule-container-query-sizing**: Build a container-query size expression for Schedule widget content. The widget content area is a `container-type: size` container, so sizing can react to width (`cqw`) and height (`cqh`) independently. We want: • Autoscale _down_ with the smaller dimension — a short OR narrow widget shrinks text/rows so more content fits — but never below a floor. • Width growth alone must NOT enlarge anything: widening past a comfortable point should reveal more of each row (longer titles), not zoom it. • Making the widget taller still grows the content (the wanted scaling). Mechanism: `clamp(floor, min(coeff·cqw, coeff·HEIGHT_CAP·cqh), maxPx)`. The `cqw` term only binds when the widget is narrow (so narrowing shrinks); the `cqh` cap binds at normal/wide aspect ratios (so widening can't grow the size). `coeff`/`maxPx` mirror the previous `min(maxPx, coeff·cqmin)` values (already multiplied by any text-size preset scale).

## `components/widgets/Scoreboard/settingsFields.rosterGroups.test.tsx`

- **roster-group-seed-once**: Scoreboard × saved class groups (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D17/D20). Seed-once-then-independent is the whole point of the design, so the two assertions that matter are that an import never projects a group's private name by default, and that a re-sync moves membership without touching a score a team has already earned.

## `components/widgets/Scoreboard/settingsFields.tsx`

- **firestore-no-undefined**: The group was deleted. Keep the team and its score, drop the dead link — rebuilt explicitly so no `undefined` field reaches Firestore.
- **scoreboard-resync-members**: Seed once, then independent (D20). Membership is refreshed only here, and never the name or the score — a mid-competition rewrite of who earned what is exactly what the explicit action exists to avoid.
- **class-group-name-projection**: Default off: a group can be named "Tier 3 Intervention" and a team name is projected (D17).

## `components/widgets/SeatingChart/Widget.test.tsx`

- **seating-pool-assignments-rewrite**: A rewrite here would persist an assignments map built from the pooled list, quietly dropping everyone the pool hides.

## `components/widgets/SeatingChart/Widget.tsx`

- **seating-assignments-id-keys**: --- LEGACY MIGRATION: name-keyed → id-keyed assignments --- Prior to adding roster support, seating-chart assignments used student display names as keys. Now that class-mode uses the student UUID as the key (keeping PII out of Firestore), we remap any legacy name-string keys to their corresponding student IDs on first load.
- **seating-label-pool-privacy**: Build a label lookup map for fast id → display-name resolution. Keyed off the pooled list so a seat holding a pooled-out student renders nothing rather than printing their raw id on the projector.
- **seating-pool-preserves-assignments**: Pool: a saved class group narrows who is seatable and who renders in a seat. Assignments for students it hides stay in `config.assignments`.

## `components/widgets/SeatingChart/constants.ts`

- **seating-chrome-sizes**: UI chrome sizes — must match the Tailwind classes used in the layout (w-48 sidebar = 192px, h-12 toolbar = 48px). Named here so a future layout change only requires updating one place.

## `components/widgets/SmartNotebook/Widget.test.tsx`

- **smart-notebook-deleted-detection**: A colleague's library never holds the owner's notebook, so treating it as deleted would close it for everyone on the board.
- **notebook-share-read-only**: The editor autosaves page edits to the signed-in user's own notebook doc, which for a substitute is a write to their account of the teacher's pages. A share opens in the read-only view instead.
- **notebook-substitute-read-only**: The substitute is a different signed-in user: reading their own library would show them an empty widget where the teacher's notebook belongs.

## `components/widgets/SmartNotebook/Widget.tsx`

- **notebook-asset-drag-type**: Assets drag onto the notebook PAGE (not the board), so they stay contained in the widget and remain visible when maximized. A notebook-specific dataTransfer type means the board's sticker-drop handler ignores it.
- **smart-notebook-page-op-ordering**: Await the flush + re-read fresh state. A fire-and-forget flush would race against persistPageList's updateDoc — flushPage's late write (after its uploadFile round-trip) would land with the pre-swap pageUrls/pagePaths captured from React-state and silently revert the move while leaving objectLinks remapped (incoherent post-state).
- **smart-notebook-page-op-ordering**: An autosave that already _started_ (for this or any other page) can't be cancelled — await it so its updateDoc lands before ours and can't resurrect the page or undo the shift. Re-read only when one was in flight, so a concurrent save to a different page isn't clobbered either (and we don't spend a Firestore read in the common case).
- **notebook-page-op-flush-order**: Await the flush + re-read fresh state. Doing the flush concurrently with the page-op write would let flushPage's late updateDoc clobber the inserted blank.
- **notebook-objectlinks-write-gate**: Persist a new page list (urls/paths/sections/objectLinks) to Firestore. The objectLinks write is gated on `next.objectLinks` (set by the helper iff the input notebook had any) — NOT on the live React-state snapshot, which can lag the Firestore doc when a concurrent arrayUnion link save hasn't propagated yet. Gating on the helper result keeps the write aligned with the input the helper actually remapped against. When all links lived on a deleted page the helper returns `[]` (not undefined), so the empty array is written through to clear Firestore.
- **notebook-placed-assets-location**: Placed assets (Assets panel → page overlay) live in this widget's config, NOT in the Firestore notebook doc, so they're written via updateWidget rather than persistPageList. Their `page` field is a 0-based index into the active notebook's pageUrls, so the structural page ops must remap it the same way persistPageList remaps objectLinks.
- **smart-notebook-page-op-ordering**: Live mirror of the widget prop. The async page-op handlers below cross several `await` boundaries (flush, upload, persistPageList) before they write placedAssets back; their render-closure `config`/`placedAssets` snapshots can go stale across that gap (PageCanvas stays interactive during a page op, so a sticker can be dragged/removed mid-operation). Reading/writing the stale snapshot would silently clobber that concurrent edit, so those handlers read the freshest config from this ref instead. Assigned in the render body — same pattern as updateWidgetRef in DashboardContext (no effect, no staleness window).
- **smart-notebook-object-links-batch**: Persist many new object→page links in one Firestore write — used after paste / duplicate of linked objects so a clipboard with five hotspots doesn't fan out to five sequential round-trips. arrayUnion dedupes by deep equality, so two concurrent batches can't drop each other's links.
- **smart-notebook-page-op-ordering**: Flush any pending/in-flight edit for `page`, then return the freshest notebook state for the structural page op to mutate against. We first await any already-started autosave (awaitInFlightSaves) so its updateDoc can't resolve after the op's and clobber it. When nothing was pending or in flight we keep using the in-memory snapshot (no extra Firestore read — page ops happen on manual teacher action, and the budget here is school-district sensitive); otherwise we re-read via getDoc so the page-op sees the just-uploaded pageUrls instead of overwriting them.
- **smart-notebook-page-op-ordering**: Drop any pending autosave for `page` without uploading. Used by the delete handler: the page is about to disappear, so flushing would upload the edit to a soon-to-be-deleted storage blob (wasted bandwidth) and race against persistPageList's updateDoc.
- **smart-notebook-page-op-ordering**: Await every in-flight page-content upload (and the autosave timer, cleared first so it can't fire a fresh upload while we wait). Called before a structural page op so the op's updateDoc always lands AFTER any save and can't be reverted by one. Loops until the set drains in case a save starts mid-wait. Never throws — uploadEditedPage swallows its own errors.
- **notebook-switch-drops-edits**: Switching notebooks must drop in-memory edits for the previous one and land in edit mode again — anything else either leaks edits across notebooks or surprises the teacher with "present" on a fresh open.
- **smart-notebook-page-op-ordering**: In-flight page-content uploads, keyed by nothing (just tracked as a set of promises). A debounced autosave that has already _started_ (its timer fired and was cleared, so cancelPending/flushPending can no longer see it) must still be awaited before a structural page op writes the page list — otherwise its updateDoc can resolve AFTER the op's and overwrite the reordered/inserted/deleted pageUrls/pagePaths with the pre-op snapshot (resurrecting a deleted page or undoing a shift). See awaitInFlightSaves.
- **smart-notebook-failed-edits-keying**: Edits whose upload failed, keyed by page path so page ops can't move them to another page.
- **smart-notebook-svg-cache-ref**: Per-page cache of locally-edited SVGs. Lives in a ref because PageEditor's onChange fires on every stroke — promoting these to state would re-render the whole widget tree on each keystroke. Reset when the active notebook changes (see the "adjusting state during rendering" block below).

## `components/widgets/SmartNotebook/components/PageCanvas.tsx`

- **page-canvas-offset-geometry**: Layout (offset) geometry, not client rects: it is immune to the zoom transform, so `content` stays in the units absolute children use.
- **page-canvas-no-padding**: The positioned container has NO padding so absolute children share the same origin as getBoundingClientRect (the border box).

## `components/widgets/SmartNotebook/components/PageEditor.test.tsx`

- **notebook-paste-survives-remount**: PageEditorOverlay keys PageEditor on the page number, so a page turn remounts it. Engagement has to survive that or the teacher loses the paste exactly when she wants it: flip to a blank page, Ctrl+V.

## `components/widgets/SmartNotebook/components/PageEditor.tsx`

- **text-edit-cancel-ref-sync**: Signal applyTextEdit (via onBlur) to bail out. This ref write is synchronous and is therefore visible to the blur handler that fires in the same microtask before React commits the setEditing(null) state update below.
- **pointer-capture-release-throws**: releasePointerCapture throws NotFoundError when no active capture exists for this pointerId — and optional chaining short-circuits on null but does NOT swallow exceptions. Without this guard the throw aborts the rest of this handler (including `dragRef.current = null`) and the dragged object stays stuck to the cursor on every subsequent pointermove. Implicit capture can be released by browser-side pointercancel or by React reconciliation that briefly detaches the captured element, so we have to assume it may already be gone.
- **pageeditor-picker-pointerdown**: Stop the native event from bubbling to document. Otherwise the same pointerdown that mounts the LinkTargetPicker also fires useClickOutside's document listener (the picker's effect attaches it synchronously on mount, before this native event finishes bubbling), which then dismisses the picker as a "click outside". Both calls are required: React's stopPropagation only halts synthetic dispatch, while the native call halts the addEventListener-based listener at document.
- **text-edit-blur-pointerdown-race**: Suppress text-drop if we just closed a text editor in this same click sequence. Without this, the pointerdown that blurred the textarea ALSO ends up here with `editing` already cleared (React's setEditing(null) from onBlur committed between the blur and the pointerdown), and we'd drop a stray second text at the click location.
- **smart-text-in-group**: Open the text editor for any object that carries editable text runs — SMART often wraps a text block in a <g>, which classifies as a group, so gating on kind === 'text' would miss it. getTextLeaves finds the runs wherever they live, matching what read/writeTextLines operate on.
- **pageeditor-pointer-capture-dblclick**: Pointer capture (set on pointer-down to enable dragging) retargets this dblclick to the container, so e.target points outside the SVG. Hit-test by coordinates instead to find the object actually under the cursor.
- **pageeditor-focus-race**: Defer focus by one animation frame. When the editor opens via the text-tool drop, the SAME pointerdown event is still in flight — calling focus() synchronously can race with the pointer-up landing on the canvas (which steals focus back to document.body in some browsers). One rAF lets the pointer event settle before we grab focus; the textarea is already in the DOM by render-commit time.
- **pageeditor-paste-priority**: In-app clipboard wins. Cross-page object copy/paste is the dominant editor workflow; falling through to the OS clipboard first meant a stale screenshot in the OS clipboard would silently override the teacher's just-issued Cmd+C in the notebook.
- **pageeditor-keydown-capture**: Capture phase: the window listener fires before React's root onKeyDown, so we can stop a selection-delete from also deleting the host widget.
- **smart-notebook-keyboard-scope**: Same window-capture reach as the paste handler below, so the same engagement gate: undo/redo consume the event whether or not anything is selected, which let a notebook on a background board swallow the active board's Ctrl+Z — and Delete, once that notebook held a selection, remove objects the teacher could not see.
- **svg-image-href-both**: Both the xlink:href and href attrs are recognized by SVG 2 / SVG 1.1 viewers respectively. Setting both keeps older renderers happy (e.g. some Firefox versions still favor xlink).
- **pageeditor-escape-cancel-blur**: Synchronous cancel flag: set to true in the Escape keyDown handler BEFORE setEditing(null) so that the stale onBlur={applyTextEdit} closure can see it and bail out without persisting the discarded text. A ref is used (not state) because the write must be visible to the blur handler that fires in the same synchronous event-processing microtask — a queued state update would not be committed in time. Identical pattern to RandomGroups.GroupDropZone (PR #1965).
- **text-edit-blur-pointerdown-race**: Timestamp of the last text-edit commit (blur or Enter). The pointerdown that triggered the blur ALSO fires this component's onPointerDown a moment later — by then React has flushed the setEditing(null) from the blur handler, so the text-tool branch sees a stale `editing=null` and would happily drop a second text at the click point. This timestamp lets that branch recognize "we just closed an editor; this click is the same click that did it" and bail out.
- **smart-notebook-editor-ref-scope**: Per-editor-instance clipboard. Scoped to this PageEditor so two notebook widgets don't share state and copied content can't leak across sign-out within the SPA. Survives page-navigation remounts because PageEditor's host keys on currentPage and re-creates this ref fresh per page.
- **smart-notebook-svg-echo-skip**: The exact SVG string we last emitted upstream via onChange. When the host's autosave round-trips that same content back to us (as the new `svg` prop) we recognize it and skip resetting the DOM — otherwise the mid-flight drag would be wiped when its own resize's autosave lands a moment later. Reference equality is enough because the host stores and returns the same string instance via editedSvgsRef.

## `components/widgets/SmartNotebook/components/PageEditorOverlay.tsx`

- **notebook-edit-cache-wins**: Load the page SVG text — but only if we don't already have a local cached edit for this page. The cache wins so a mid-debounce page jump (or a jump-back) shows the user's latest work instead of stale Storage content.

## `components/widgets/SmartNotebook/components/pageEditorTypes.ts`

- **fast-refresh-plain-ts**: Shared types and tool constants for the SVG page editor. Kept in a plain `.ts` file so PageEditor's React Fast Refresh isn't broken by exporting non-component values alongside the component itself.

## `components/widgets/SmartNotebook/useSubShareNotebook.ts`

- **sub-share-notebook-gate**: Not `status !== 'off'`: a widget with no notebook chosen reads 'off' inside a share too, and must still not show the sub their own library.

## `components/widgets/SoundWidget/Widget.tsx`

- **sound-late-report-board**: A late report after a board switch must not score on the new board.

## `components/widgets/SpecialistSchedule/SpecialistScheduleWidget.tsx`

- **specialist-schedule-reference-viewport**: Place the new timer to the right of this widget. We pass both pixel and proportional overrides so the rect is self-consistent on the first render _and_ on the next hydration tick — passing only pixel coords would cause addWidget to derive proportions against the 1920×1080 reference viewport, then hydration would translate those wrong proportions back through the current viewport and jump/resize the widget on top of this one.

## `components/widgets/Stations/Widget.tsx`

- **shuffle-constraints-ungated**: Shuffle constraints (D15). Keep-apart comes straight off the roster and is honoured whether or not class groups are switched on — Shuffle has ignored `restrictedStudentIds` since it shipped. Keep-together is the class-group half, so it stays behind the gate.
- **stations-legacy-key-coalesce**: Opportunistically migrates legacy name-keyed entries to id-keyed ones for every roster student on every write — so persisted state converges to fully id-keyed over time no matter which action (drag, rotate, shuffle, reset) touched the map. Never drops a legacy value: it's copied to the id key first (unless an id-keyed value already takes precedence), then the legacy key is removed either way so it can't linger as a phantom entry that rotate/resetStation would otherwise carry forward independently.
- **station-pool-preserves-assignments**: Pool: a saved class group narrows who this board is working with. Same preserve-on-exit semantics as an absence — assignments for students the pool hides stay in `config.assignments` and come back when it widens.
- **station-assignments-keyed-by-id**: Each entry pairs a stable identity (`id`) with the display `name`. `assignments` is keyed by `id` — class-roster students use their roster `id` so two students who share a display name (e.g. two "Emma Smith"s) get independent assignments instead of colliding on the same key. Custom-list mode has no backing student record, so the typed name is the only identity available there — two identical custom-list entries still collide, same pre-existing limitation as LunchCount's custom-list mode.

## `components/widgets/Stations/components/IconOrImageInput.tsx`

- **stations-image-delete-after-persist**: Always called with the next (iconName, imageUrl) pair. Caller is responsible for persisting via updateWidget. The component asks the caller to delete the old Drive file via `onRequestDeletePreviousImage` only AFTER this resolves.

## `components/widgets/Stations/components/SavedPresetsPanel.tsx`

- **preset-image-shared-delete**: Determine which images on this preset are also referenced elsewhere (other presets) and skip deleting those — only delete URLs uniquely owned by this preset, so we don't break a sibling preset by mistake.

## `components/widgets/Stations/nexus.ts`

- **nexus-station-key-pii**: Prefer the roster student id (PII-safe, and disambiguates duplicate display names). Last write wins for names that still collide — either two roster students who resolve to the same key somehow, or two identical custom-list names with no roster to disambiguate them.

## `components/widgets/SyntaxFramer/Widget.tsx`

- **syntax-framer-cq-floor**: 1em floor: a token's height reads as 0 to container queries when crowded rows can't stretch.

## `components/widgets/TextWidget/FormattingToolbar.test.tsx`

- **text-widget-execcommand-lists**: The toolbar's list buttons used to call `execCommand('insertUnorderedList')`, which Chrome only applies to the cursor's paragraph when the selection spans multiple blocks. The toolbar now routes through our custom `toggleList` helper, so the assertion is the observable DOM change rather than an execCommand spy call.

## `components/widgets/TextWidget/FormattingToolbar.tsx`

- **toolbar-normalize-before-range-restore**: Normalize block structure BEFORE restoring the saved selection: `ensureTopLevelBlocks` reparents loose top-level text nodes into a wrapper `<div>`, which collapses a live Range that had just been installed in `window.getSelection()` — leaving `toggleList` with an empty selection so the button silently no-ops on inline-only content. The saved Range in `savedRangeRef` references the same text nodes (only moved, not cloned, per `ensureTopLevelBlocks`'s contract), so restoring it after the wrap puts the caret/highlight back where the user had it, now inside a stable block structure `toggleList` can act on.
- **text-widget-execcommand-lists**: Run a document.execCommand with styleWithCSS enabled. Used for block-level commands (justify, indent, fontName, createLink) that operate on block ancestors and work correctly across multi-block selections. `insertUnorderedList` / `insertOrderedList` are NOT routed through execCommand: Chrome's implementation only converts the cursor's current paragraph when the selection spans multiple blocks, so we delegate to our own `toggleList` helper which mutates the DOM directly and works across any selection shape.
- **execcommand-multi-block-silent-fail**: True if the range intersects two or more block-level elements within the editor — the case where execCommand for inline-style commands silently fails (formats only the first inline run) and we need to walk text nodes manually. Catches both flat Ctrl+A (editor's children) and nested cases (e.g. multiple <div>s inside a <blockquote>).
- **text-widget-range-clone**: Walk a Range and return the text nodes intersecting it. The start and end text nodes are split if the range only partially covers them, so the returned nodes correspond exactly to the selected text. Operates on a clone of the input range so the explicit setStart() call doesn't move the live selection's endpoints mid-operation. (splitText itself can still adjust live ranges per spec, but we no longer compound that with our own range mutation.)

## `components/widgets/TextWidget/Widget.test.tsx`

- **text-widget-input-normalization**: Reproduces the exact shape Chrome produces while typing: the user types "First", hits Enter (Chrome creates `<div><br></div>` for the new line), then types "Second" — leaving the first line as a bare text node. Without input-time normalization the editor is stuck in a mixed structure that breaks drag-selection across the boundary and confuses list commands. handleInput should rewrite the structure to uniform block children on the same event.

## `components/widgets/TextWidget/Widget.tsx`

- **text-widget-toolbar-pointerdown-focus**: The toolbar lives in a portal but React events still bubble through the component tree to the DraggableWindow ancestor, whose `handlePointerDown` calls `.focus()` on the widget chrome whenever the pointerdown target isn't inside a contentEditable. That focus shift pulls focus out of the editor mid-click, fires `onBlur`, and drops the live selection — execCommand calls (bold/italic, lists, foreColor) then run against a collapsed/stale selection and appear to do nothing. Stopping pointerdown propagation here keeps the editor focused while the toolbar's own `onMouseDown preventDefault` handlers (on the buttons) still prevent the click from changing focus to the button.
- **text-widget-execcommand-lists**: Ctrl/Cmd+Shift+8 → bulleted list, Ctrl/Cmd+Shift+7 → numbered list. Matches Google Docs / Word conventions; pairs the toolbar's new top-level Lists buttons with keyboard parity to B/I/U/K. Routed through our custom `toggleList` rather than `execCommand('insertUnorderedList' | 'insertOrderedList')`. Chrome's execCommand only formats the cursor's paragraph when the selection spans multiple blocks; toggleList mutates the DOM directly and handles any selection shape.
- **text-widget-first-line-bare**: Re-normalize the live editor structure so drag-selection and list commands keep working as the user edits. Chrome leaves the FIRST line as a bare text node and only wraps subsequent Enter-separated lines in <div> blocks — that mixed `text<div>line</div>` shape collapses drag selections at the paragraph boundary and makes `insertUnorderedList`/ `insertOrderedList` apply to only one line instead of the visible paragraph the cursor sits in. The helper is a fast no-op for already- uniform structures, and only moves nodes (never clones), so live Range references — including the caret — survive per the DOM spec.
- **text-widget-drag-selection**: Install the drag-select enhancer once the editor is mounted. Chrome's default drag-selection inside contenteditable anchors to the clicked text node and refuses to extend across block boundaries — clicking the first character of paragraph 1 and dragging through paragraph 3 only selects paragraph 1. The enhancer overrides extension on every mousemove using `caretPositionFromPoint` so the selection always reaches the pointer's actual position.
- **text-widget-paragraph-separator**: On first render, set initial content. On subsequent renders, sync external content changes into the DOM only when not actively editing and only when the content actually changed externally (e.g. template applied). After either path, normalize so every line is a block element — without that, drag-selection across mixed bare-text/<div>/<br> content terminates at the first paragraph boundary. We don't set `defaultParagraphSeparator`: it's deprecated and applies document-wide (would leak into other contentEditables like the quiz response editor). Chrome already defaults to <div> on Enter; if a Firefox user types with <br> separators, normalization on next mount or external sync corrects the structure. `normalizeEditorBlocks` is a no-op when nothing needs wrapping, so it's safe to run on every sync.

## `components/widgets/TimeTool/settings.schema.ts`

- **timer-start-length-profile**: `startLength` names the profile-backed field only; it is never written to widget config.

## `components/widgets/TimeTool/useHoldAccelerate.ts`

- **use-hold-accelerate-keyboard-click**: Keyboard activation: Enter/Space fire a single 1× step. We handle this explicitly because pointer events don't fire for keyboard activation, and we suppress the native click default to avoid a double-fire after pointerup synthesises a click. `e.repeat` guard: OS key-repeat re-fires keydown unbounded/un-throttled while held, unlike the ramped pointer-hold path.

## `components/widgets/TimeTool/useTimeTool.ts`

- **timetool-shown-board-only**: Only a timer on the shown board drives sister widgets; a hidden board's timer would otherwise act on the shown one. A migrated timer's end actions became Sequences, so its old fields are ignored.
- **timetool-raf-deps**: ── RAF tick loop ──────────────────────────────────────────────────── Deliberately narrow deps: only the timing-state values that should actually restart the loop (run state, mode, the captured base for the delta math). When the countdown reaches zero we stop the timer and raise a one-shot expiry signal — the broader auto-trigger work (sound, expectations/traffic/randomizer/nextup/stations) is handled in a separate effect below. Why split: `activeDashboard` is a fresh reference on every dashboard mutation (any widget add/edit/drag-end), and the timer-end config fields are user-tweakable mid-run. Putting either in this dep array tore down and re-scheduled the RAF on every unrelated change, which is wasteful even on a static board and pathological while a position-aware widget (catalyst*) is being dragged at 60fps.
- **timetool-hidden-board-isolation**: `isBoardActive` is false for a timer on a mounted but hidden board, which must not drive widgets on the shown board.

## `components/widgets/VideoActivityWidget/Widget.tsx`

- **va-substitute-read-only-split**: A substitute gets a read-only copy from the share, never the teacher's library: splitting here rather than branching inside keeps the Drive, assignment and live-session listeners from mounting for them at all.
- **classroom-token-user-gesture**: Publish = Push: pre-mint the Classroom final-grade token from THIS click (a user gesture) so the GIS popup isn't blocked after publish's awaits. A dismissed popup leaves it null → publish still proceeds, GC push is skipped. (Schoology pushes server-side.) Only partner-first attachments (SpartBoard owns the courseWork) with the feature enabled are eligible for the FINAL push — also keeps the restricted classroom.coursework.students scope request behind the flag.
- **va-view-state-persistence**: Normalize legacy `view: 'editor'` persisted by pre-Phase 2 dashboards back to 'manager' since editing now happens in a modal rather than a sub-view. `view` is not on the appearance allowlist, so it never persists account-wide and stale values clean themselves up without a proactive Firestore write.
- **va-session-fetch-before-listeners**: Fetch the session doc up-front so we can confirm it exists before arming the live listeners. Subscribing first would leak an open Firestore listener on every error / missing-session path here. The attempt token guards against a stale resolution clobbering a newer click for a different assignment.

## `components/widgets/VideoActivityWidget/components/Results.tsx`

- **va-push-denominator-match**: Push the SpartBoard video-activity scores into the linked Schoology gradebook over LTI AGS. Only available when this assignment was launched from a Schoology resource link — the first student launch sets `session.ltiAttachment` (presence ⇒ Schoology assignment). The server derives the resource link + clamps; we scale the displayed 0–100 percentage onto the SAME point total the deep-link froze into the Schoology line item (the activity's summed question points), so the pushed score's denominator matches the gradebook column exactly — mirroring the quiz path (which posts against quizMaxPoints) and the Classroom VA push (which scales onto the frozen attachment points). Students map to their Schoology grade by `r.studentUid` — whichever pseudonym their launch minted (`schoology-sub`, or their ClassLink uid when the section is linked); the launch writes the grade-sync key under that same uid, so either resolves.
- **va-grade-scaling-parity**: Build the PII-free entries once via the shared helper (same filter + scaling the Publish=Push chaining uses, so the two paths can't drift). Unscoreable/incomplete responses are excluded so we never pop a consent dialog for nothing — or PATCH a phantom 0 into the real gradebook.
- **google-scope-drive-file**: VA results export always CREATES a new sheet (solo branch — no plcMode passed below), so the non-sensitive `drive.file` login scope suffices — no `spreadsheets`. Silent for all signed-in users (drive.file is the login scope); this is a user gesture so it stays interactive.
- **va-results-multi-class-ids**: Use the multi-class variant — `session.classId` is a transitional mirror of `classIds[0]` only, so the single-class hook would miss SSO students from `classIds[1+]` on multi-class assignments and their export rows would fall back to the generic "Student" label. Mirrors the QuizLiveMonitor pattern.

## `components/widgets/VideoActivityWidget/components/Timeline.tsx`

- **timeline-manual-dom-race**: The target div is rendered in JSX with id=playerElementId; YT.Player takes ownership of it by id and replaces it with an iframe. We don't re-create it here — leaving DOM ownership to React first, then YT — because manual createElement() can race React's reconciliation when the component re-renders.
- **timeline-yt-player-id**: Each player instance gets a unique DOM id. React's StrictMode mounts effects twice in dev; reusing the same id collides because IFrame API takes ownership of the element by id. Lazy-initialized state (not a ref) so the id is read during render without triggering the refs-during-render lint.

## `components/widgets/VideoActivityWidget/components/VideoActivityAssignedTab.tsx`

- **va-self-paced-close-turn-in**: D6: a self-paced single line has no class turn-in, so its Close turns open attempts in itself. Armed for every row while the tab is open, so a row the split view hides still turns in.
- **va-question-cache-failure**: A failed load is retried next tick, never read as nothing to grade.

## `components/widgets/VideoActivityWidget/components/VideoActivityManager.tsx`

- **assigned-tab-precedence**: ASSIGNED_TAB.md D12/D19: Library and Assigned, behind the preview flag. ADR 0018: the assignment page design wins over the Assigned tab design when both are on (F2).
- **share-link-view-count-gate**: Admin-only by default — view-count display fires one Firestore aggregation per visible card per dashboard tab-focus, gated behind the `share-link-tracking` global permission.

## `components/widgets/VideoActivityWidget/components/questionAccuracyStats.ts`

- **va-first-occurrence-accuracy**: Teacher-facing "per question" and "per student" correctness stats for the VA Results view. `VideoActivityResponse.answers` can contain more than one entry for the same `questionId` (Firestore `arrayUnion` races, or a student re-answering a question after rewinding). The authoritative score (`computeVideoActivityScorePct` in `utils/videoActivityGrading.ts`) already credits only the FIRST answer per question. These display-only stats must use the same first-occurrence rule, or they silently disagree with the score shown right next to them — e.g. a duplicate correct answer can push a "X/Y correct" badge to X > Y, or a per-question accuracy bar above the percentage the student's own graded answer actually earned.

## `components/widgets/VideoActivityWidget/components/useVideoActivityEditorState.ts`

- **va-question-dedupe**: Dedupe by id: a Drive-sync/arrayUnion race can write a question twice (same guard as grading/session-creation).

## `components/widgets/VideoActivityWidget/videoActivityAssign.ts`

- **va-assign-cloud-function-isolation**: Call the CF strictly when the teacher chose per-student targeting (§3a-G) — a class-wide assignment, even with a Schedule window, never depends on this callable, so a Cloud Functions hiccup can't regress today's plain assign.
- **va-assignment-targets-sole-writer**: `targetMode`/`targetStudents` are deliberately absent — the client never writes them; `setAssignmentTargetsV1` is the sole writer (M17 §5 B3 canonical rules), avoiding a doc that claims students-targeting the CF never actually persisted.
- **va-assign-loading-unmount**: Use loadActivityData directly to avoid setting loadingActivity which would cause the Manager component to unmount and destroy the modal

## `components/widgets/Writing/components/WritingManager.tsx`

- **assigned-tab-precedence**: ASSIGNED_TAB.md D12/D19: Library and Assigned, behind the preview flag. ADR 0018: the assignment page design wins over the Assigned tab design when both are on (F2).

## `components/widgets/math-tools/mathToolUtils.ts`

- **css-reference-ppi-96**: Returns the CSS reference PPI (always 96). The CSS spec defines 1in = 96px regardless of devicePixelRatio. devicePixelRatio only converts CSS px to physical device pixels; it does not change the physical size of 1 CSS px. True physical calibration requires the user to measure a known object on screen and set pixelsPerInch manually via widget settings.

## `components/widgets/random/RandomClassContextButton.tsx`

- **static-chip-aria-role-img**: Static branch: aria-label on a bare <div> is ignored by AT. role="img" lets the aria-label become the accessible name; a visually-hidden span backs it up via accessible-name-from-content for AT that ignores the role override.
- **random-chip-name-privacy**: Custom-names mode intentionally ignores roster absence — keep the accessible name focused on class identity in that case so screen readers don't announce a "0 marked absent today" phrase for a widget that doesn't track absences. The pool's SIZE, never its name — a group can be called "Modified Assessments" and this widget is projected (plan §2).
- **escape-propagation-portal**: Portalled to <body>, outside any `.widget` ancestor — without stopping propagation an Escape here also bubbles up to DashboardView's global window-level Escape handler, which falls back to minimizing the topmost widget (same bug class already fixed for ToolDockItem, RemoteControlMenu, ClassRosterMenu, OverflowMenu, ActiveClassChip, and FolderPickerPopover).

## `components/widgets/random/RandomWidget.tsx`

- **random-nbsp-wrap**: Size the result text to fit the CURRENTLY DISPLAYED string so short winners ("1.") fill the widget instead of being pinned to whatever the longest student name in the roster happens to be. Horizontal fit: 75/N cqw guarantees an N-char single word fits inside the widget. The numerator comes from Lexend bold uppercase running ~1.13× font-size per char (wider than typical sans-serif because of letters like R/E/A/D/W) with a ~15 % safety margin — i.e. 100 % / (1.13 × 1.15) ≈ 75 cqw per character. Multi-word strings wrap at ASCII whitespace (white-space normal, no mid-word breaks) so the formula only needs to fit the longest single word. Caps: cqw clamps to [4, 80]. The 80 ceiling lets 1-2 char results ("1.", "X") grow into available vertical space without being clipped by an artificially tight horizontal cap. cqh cap of 60 gives single- word results room to fill ~60 % of widget height while still leaving two lines' worth of room for a typical FirstName-LastName pick that wraps (60×2 = 120 cqh; vertical clipping only kicks in on widgets shorter than ~83 % of the line-height-doubled font, which is rare for teacher-sized widgets). NBSP-joined names ("Mary[NBSP]Smith"): we split on ASCII whitespace only, NOT \s, because CSS `white-space: normal` does not wrap at NBSP — splitting on it would size the font for a single word but the browser would render the NBSP-joined string as one unbreakable unit and overflow horizontally. Falls back to `PLACEHOLDER_LENGTH` ("Ready?") when displayResult is empty / not a string (e.g. Groups mode), so the formula stays defined independently of roster contents (a 1-letter "Q" roster must not shrink the placeholder font formula).
- **random-groups-ids-not-preserved**: Ids are deliberately not preserved here: the output order is reshuffled (D11), so carrying slot colors across would pin the locked cohort to a recognisable colour instead.
- **firestore-no-nested-arrays**: Firestore doesn't support nested arrays (e.g., string[][]). If we have groups, we transform them into an array of objects.
- **firestore-no-undefined**: Clearing the override: drop the color field so SharedGroup doesn't leak undefined into Firestore.
- **roster-groups-gate-in-widget**: Gated here too, not only in the settings UI: a board saved while the feature was on must stop constraining draws the moment it is switched off.
- **random-roster-saved-id**: The saved choice, not the resolved one: a class this user can't see (a collaborator, a copied board) must not wipe the draw.

## `components/widgets/random/groupMaker.test.ts`

- **roster-group-restriction-symmetry**: Restriction lists are supposed to be symmetric (a teacher who checks "keep A away from B" should get the same protection whichever student's record actually stores the edge), but real roster data reaching these functions isn't guaranteed to be normalized — it's read straight from Firestore, not passed through the roster editor's `normalizeRestrictions` safeguard. The group makers must therefore treat a restriction as binding regardless of which side declared it, not just the side of the student being placed.

## `components/widgets/random/groupMaker.ts`

- **random-avoid-recent-keep-apart**: Runs `make` many times and keeps the result with the fewest recent pairs, never trading away keep-apart rules.
- **locked-cohorts-intact**: Group students while keeping saved cohorts intact (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D10–D13). Each cohort becomes one output group verbatim and is exempt from the sizing control, which governs the remainder only — silently splitting a cohort to hit a target size would defeat the point of locking it. Output order is reshuffled so a locked cohort has no positional tell across days, and a cohort that conflicts with `restrictedStudentIds` is kept together anyway and counted in `lockConflicts`.
- **locked-cohorts-group-count**: Count mode: target number of output groups, locked ones included. Locks win when the two disagree — the lock checkboxes and the count control are independent, so a teacher can lock more groups than the count asks for. Unlocked students still need somewhere to go, and D10 forbids folding them into a cohort, so the result is then `lockedCohorts.length + 1`.
- **jigsaw-round-robin-group-count**: Round-robin variant of {@link makeNameGroups} that distributes shuffled names into EXACTLY `numGroups` buckets. Preferred over `makeNameGroups` for jigsaw home groups, where teachers think in terms of a target group count ("4 home groups") rather than a target group size — chunk-by-size silently produces fewer groups than requested on awkward divisions (e.g. 30 names / 7 groups yields ⌈30/⌈30/7⌉⌉ = 6 groups). Group sizes differ by at most 1. If `numGroups` exceeds `names.length` we clamp to `names.length` so no empty groups are returned. A non-finite `numGroups` collapses to 1 group, matching the defensive guard in {@link makeJigsawExpertGroups}.
- **jigsaw-expert-rotation**: Build expert groups for the Jigsaw cooperative-learning structure. Distributes each home group's members across `numExpertGroups` buckets via round-robin assignment with a rotating offset per home group. The offset rotation prevents any single expert group from consistently absorbing the "extra" student when numExpertGroups does not evenly divide the home group size — collisions get spread evenly instead. When `numExpertGroups` equals the home group size this reduces to a straight transpose (position N from each home group → expert N), which is the classic jigsaw structure. When it is smaller, expert groups grow by absorbing wrapped positions; when larger, some expert groups receive fewer members. Home groups are shuffled at creation, so positional assignment is already random — no extra shuffle is needed here. If the result contains a size-1 "expert group" (no peer to compare notes with) AND a larger expert group exists, the orphan is merged into the smallest larger group so every expert has at least one peer. When every expert group is size 1 the caller's degenerate-jigsaw warning toast handles communication; we don't artificially merge in that case.
- **roster-group-restriction-symmetry**: Checks both directions — restriction data read from Firestore isn't guaranteed to be symmetric. `restricted` is built once per student by the caller, not once per bucket.

## `components/widgets/random/randomEditHelpers.ts`

- **roster-group-id-preservation**: Merge freshly randomized unlocked-students into the existing group skeleton, keeping locked names in their original groups (and preserving each group's `id` so dashboard.sharedGroups / Scoreboard linkages hold). Strategy: for each existing group, keep only its locked names. Then distribute the names from `freshGroups[i]` into existing group `i`, padding by index. If `freshGroups` has fewer groups than `currentGroups` (e.g. all students were locked) any unmatched current groups just keep their locked-only contents.

## `components/widgets/random/settingsFields.tsx`

- **random-save-class-groups**: "Save as class groups" — the write-back half of the two-way link (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D3/D18). Always creates; it never edits a saved group in place, so a teacher can't lose a hand-built group to a stray randomize. Saves `studentIds` rather than display names (D4), and writes through `appendRosterGroups` so a group another tab added in the meantime survives (D24).
- **roster-lock-vs-pool-controls**: "Keep these groups together" — the Lock role (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D6/D7). Deliberately separate from the pool control in the class picker: one checkbox meaning "include" or "keep together" depending on what else is ticked was rejected as unexplainable. Reuses the Randomizer's existing lock metaphor — the same idea as pinning a single name, applied to a saved group — rather than introducing the word "constraints". Teacher-facing surface, so group names are shown here.
- **random-group-numbering**: Keep each group's original position: the "Group N" fallback has to match what the Group Maker itself shows, so an empty group cannot renumber it.
- **random-projects-staged-snapshot**: A typed name list cannot resolve to students, so it is refused outright rather than importing groups nobody can sign in to (D7).
- **random-projects-staged-snapshot**: D7/A5 — the Group Maker pushes a group set over to Projects; Projects then confirms the import. The push stages a snapshot rather than committing it, because resolving students to district accounts can only be reported where the teacher can see who fell out (D8).

## `components/widgets/stickers/DraggableSticker.tsx`

- **sticker-delete-lock-guard**: A focused locked sticker absorbs EVERY Delete/Backspace variant (plain, Shift, Alt, Ctrl, …) so none can fall through to DashboardView's window keydown listener — which treats Shift/Alt+Delete as "Clear Board" and calls deleteAllWidgets(), a bulk delete with no per-widget lock guard. This guard runs before the specific branches, so the lock is honoured for any modifier combination, not just the two we act on.
- **sticker-gesture-cleanup-set**: Active per-gesture listener cleanups. A Set (not a single slot) so concurrent gestures — e.g. a body-drag whose first pointermove hasn't fired yet plus a second-finger rotate/resize — are each tracked and torn down independently; each gesture removes only its own entry on end.
