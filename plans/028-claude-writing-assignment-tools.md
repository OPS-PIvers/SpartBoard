# Plan 028: Claude can create and edit Writing assignments in a teacher's library

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`, unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**:
> `git diff --stat c3263d47..HEAD -- functions/src/mcp/tools.ts functions/src/mcp/toolKit.ts functions/src/mcp/activity.ts functions/src/mcp/rubricTools.ts functions/src/mcp/boardConfig.ts utils/writingAssignments.ts hooks/useWritingAssignmentLibrary.ts firestore.rules`
> If any of these changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition. (Plans 026 and 027 touch
> `tools.ts` and `toolKit.ts` on purpose; their changes are not a mismatch.)

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (writes into a teacher's library; the connector is in daily use)
- **Depends on**: none (can run in parallel with 026 and 027; expect a small merge in `functions/src/mcp/tools.ts`)
- **Category**: direction
- **Planned at**: commit `c3263d47`, 2026-11-28

## Why this matters

SpartBoard's Claude connector (a remote MCP server in `functions/src/mcp/`) lets a teacher ask Claude to make library items: flashcards, quizzes, question banks, video activities, rubrics, Activity Walls, mini-apps and Guided Learning. Writing assignments are the one assignment type it cannot touch, even though Claude can already make the rubric a Writing assignment is graded with. After this plan, Claude can list, read, create and edit Writing assignments in the teacher's own library, with the same undo and activity log as every other type. Claude still cannot assign work to students; the teacher does that in SpartBoard.

## Current state

A Writing assignment is a small Firestore document at `users/{uid}/writing_assignments/{id}` (doc id equals `id`). `types.ts:10808-10835`:

```ts
export type WritingGrading =
  | { mode: 'ungraded' }
  | { mode: 'points'; points: number }
  | { mode: 'rubric'; rubricId: string; rubricSnapshot: Rubric };

export interface WritingAssignmentDefinition {
  id: string;
  title: string;
  /** Prompt in the quiz prompt's text marks (bold, italic, underline, lists). */
  prompt: string;
  /** Stimulus tabs shown beside the editor (D6). */
  stimuli?: QuizStimulus[];
  minWords?: number;
  maxWords?: number;
  /** Turn in is refused outside the word limits. */
  enforceWordLimit?: boolean;
  grading: WritingGrading;
  folderId?: string | null;
  order?: number;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number | null;
}
```

The client saves through `normalizeWritingAssignment` (`utils/writingAssignments.ts:42-67`), which is the shape the server must reproduce:

```ts
export function normalizeWritingAssignment(assignment, now) {
  const { min, max } = wordLimitBounds(assignment);
  const validRange = !isInvalidWordRange(min, max);
  const next: WritingAssignmentDefinition = {
    id: assignment.id,
    title: assignment.title.trim() || UNTITLED_WRITING_ASSIGNMENT,
    prompt: assignment.prompt ?? '',
    stimuli: (assignment.stimuli ?? []).slice(0, MAX_WRITING_STIMULI), // 10
    grading: normalizeGrading(assignment.grading),
    folderId: assignment.folderId ?? null,
    createdAt: assignment.createdAt,
    updatedAt: now,
  };
  if (min !== undefined) next.minWords = min;
  if (max !== undefined && validRange) next.maxWords = max;
  if (assignment.enforceWordLimit && (min !== undefined || max !== undefined))
    next.enforceWordLimit = true;
  if (assignment.order !== undefined) next.order = assignment.order;
  if (assignment.archivedAt !== undefined)
    next.archivedAt = assignment.archivedAt;
  return next;
}
```

`normalizeGrading` (same file, lines 21-40) clamps points to a whole number from 1 to 1000 (`MAX_WRITING_POINTS`) and turns a rubric grading with no snapshot into `{ mode: 'ungraded' }`. `wordLimitBounds` and `isInvalidWordRange` are in `utils/wordLimit.ts`; read them before mirroring.

A reading source the server can write is a `text` stimulus (`types.ts:4511-4526`): `{ id: <uuid>, type: 'text', url: '', text: <the passage>, label: <authoring name> }`.

The Firestore rule for client writes (`firestore.rules:5622-5629`) needs `id == docId`, a string `title`, a map `grading`, at most 10 `stimuli` and an integer `updatedAt`. The server uses the Admin SDK and bypasses rules, but must write a document the client can re-save.

The library folder collection is `writing_folders` (`hooks/useFolders.ts:42-43`). The connector's folder map does not list it yet (`functions/src/mcp/toolKit.ts:36-44`):

```ts
export const FOLDER_COLLECTIONS = {
  flashcards: 'flashcard_folders',
  quizzes: 'quiz_folders',
  question_banks: 'question_bank_folders',
  video_activities: 'video_activity_folders',
  mini_apps: 'miniapp_folders',
  guided_learning: 'guided_learning_folders',
  projects: 'projects_folders',
} as const;
```

**The exemplar to copy is `functions/src/mcp/rubricTools.ts` (362 lines).** Rubrics are also small Firestore documents under the teacher. It shows every piece this plan needs: `list_rubrics` with `pageByUpdatedAt` and `titleAndFolderFilter` (lines 225-248), `get_rubric`, `create_rubric` (reserve a write, batch the doc and `logActivity`, commit), `update_rubric`, `saveRubricEdit` (lines 143-173: `snapshotRevision` of the previous doc, write the next one, `logActivity` with the `revisionId`, in one batch) and `restoreRubricRevision` (lines 176-190). Read the whole file before writing code.

The write log and undo helpers (`functions/src/mcp/activity.ts`): `ItemType` (line 8) is a closed union that does not include Writing; `reserveWrite(ctx)` enforces the 300-a-day cap; `logActivity` and `snapshotRevision` are batch helpers.

`restore_revision` dispatches by `itemType` in `functions/src/mcp/tools.ts:767-785`:

```ts
if (itemType === 'rubric') return restoreRubricRevision(ctx, rev);
if (itemType === 'activity_wall') return restoreWallRevision(ctx, rev);
```

Tools a teacher should not see are left out of the listing by `hiddenToolsFor` (`functions/src/mcp/tools.ts:827-840`), and each handler still checks access itself:

```ts
export async function hiddenToolsFor(
  ctx: ToolContext
): Promise<ReadonlySet<string>> {
  const [admin, resultsOn, pictures] = await Promise.all([
    isAdmin(ctx).catch(() => false),
    miniAppResultsOn(ctx).catch(() => false),
    picturesOn(ctx).catch(() => false),
  ]);
  return new Set([
    ...(admin ? [] : [...ADMIN_ONLY_TOOLS, ...WEB_TOUR_TOOLS]),
    ...(resultsOn ? [] : RESULTS_ONLY_TOOLS),
    ...(pictures ? [] : PICTURE_TOOLS),
  ]);
}
```

**Who may use the Writing widget** is decided by the widget's permission record, not by a connector flag. The server already mirrors the client's check: `loadWidgetAccessContext(db, uid, email)` and `canUseWidget(ctx, type)` in `functions/src/mcp/boardConfig.ts:34` and `:76`. `canUseWidget` returns `{ ok: true }` or `{ ok: false, reason, message }`. That existing permission is this feature's flag: a teacher without the Writing widget gets no Writing tools.

How a quiz question attaches a rubric by id (the pattern to reuse for `grading`): `functions/src/mcp/quizTools.ts:360-395` reads the teacher's rubric and stores `rubricDoc(rubric)` as the snapshot.

The teacher's Connected apps panel labels each activity row by item type (`components/settingsModal/sections/ConnectedAppsSection.tsx:47-48` has `activity_wall: 'Activity Wall'`, `mini_app: 'mini-app'`).

Conventions that apply:

- **"Mirrors …" comments**: a server function that reproduces client logic carries one line naming the client function, for example `/** Mirrors normalizeWritingAssignment in utils/writingAssignments.ts. */`. Functions cannot import client code.
- **Comments**: one short line at most.
- **Words**: work is "submitted", never "turned in" (a test enforces it). Run the `ui-copy` skill before writing any tool description, error message or label; tool descriptions are read by Claude and shown to teachers.
- **Tool descriptions are short.** Every chat pays for the tool list in tokens. Match the length of the rubric tools' descriptions.
- **Decision CC-D4** (`docs/plans/shipped/CLAUDE_CONNECTOR.md`): "Write scope: create and edit own items. No delete, assign, launch or share tools."

## Commands you will need

| Purpose                  | Command                                                                                     | Expected on success |
| ------------------------ | ------------------------------------------------------------------------------------------- | ------------------- |
| Install                  | `pnpm run install:all`                                                                      | exit 0              |
| Functions tests          | `pnpm -C functions exec vitest run src/mcp`                                                 | all pass            |
| Client test              | `pnpm exec vitest related --run components/settingsModal/sections/ConnectedAppsSection.tsx` | all pass            |
| Types (once, at the end) | `pnpm run type-check && pnpm -C functions run type-check`                                   | exit 0              |

Never run `pnpm run validate`, full `pnpm run lint` or full `pnpm run test`. The pre-commit hook lints and formats staged files.

## Scope

**In scope**:

- `functions/src/mcp/writingTools.ts` (create)
- `functions/src/mcp/writingTools.test.ts` (create)
- `functions/src/mcp/activity.ts` (add one `ItemType` member)
- `functions/src/mcp/toolKit.ts` (add one `FOLDER_COLLECTIONS` entry)
- `functions/src/mcp/tools.ts` (register the tools, one restore branch, `hiddenToolsFor`, one sentence in `SERVER_INSTRUCTIONS` only if needed)
- `components/settingsModal/sections/ConnectedAppsSection.tsx` (one label)
- any existing test that lists every tool name or every content type and fails because of the additions (update the list only)
- `plans/README.md` (status row)

**Out of scope** (do NOT touch):

- `firestore.rules`, `utils/writingAssignments.ts`, `hooks/useWritingAssignmentLibrary.ts`, and anything under `components/widgets/Writing/`.
- Assigning, sessions, student responses, grading or results. Nothing under `writing_assignment_sessions`.
- The "Review before assigning" mark. Writing is not one of its collections (`hooks/useClaudeReview.ts:20-26`), the Writing type has no field for it, and the client's save would drop it. It is a follow-up (see Maintenance notes).
- File stimuli (image, PDF, audio, video). This plan writes `text` reading sources only and preserves the others untouched.
- A preview card for Writing.
- `changelog.d/` and the companion skill in the separate `claude-skills` repo.

## Git workflow

- Branch from `origin/dev-paul`; the PR targets `dev-paul`, never `main`.
- Commit style from `git log`: `feat(connector): Writing assignment tools`.
- Do NOT push or open a PR unless the operator instructed it. A PR description must say: no new flag; the tools follow the Writing widget's own access setting (Admin Settings > Access > Widgets > Writing), so only people who have the Writing widget get them, and admins always do.

## Steps

### Step 1: Plumbing

1. `functions/src/mcp/activity.ts`: add `| 'writing_assignment'` to `ItemType`.
2. `functions/src/mcp/toolKit.ts`: add `writing: 'writing_folders',` to `FOLDER_COLLECTIONS`. `list_folders` and `create_folder` take their content types from this map, so they now accept `writing`.
3. `components/settingsModal/sections/ConnectedAppsSection.tsx`: add `writing_assignment: 'Writing assignment'` to the label map at lines 40-50 (match the casing style of its neighbours).

**Verify**: `pnpm -C functions exec vitest run src/mcp/tools.test.ts` → pass, or fail only on an assertion that lists content types; fix that list.

### Step 2: The access check

In `functions/src/mcp/writingTools.ts`, export `writingOn(ctx: ToolContext): Promise<boolean>`: call `loadWidgetAccessContext(ctx.db, ctx.uid, ctx.email)` then `canUseWidget(accessCtx, 'writing')` and return `.ok`. Cache the answer per `uid` in a module-level `Map` for `STATUS_CACHE_MS` (60 seconds, from `./config`), because the access context reads the whole `feature_permissions` collection and `hiddenToolsFor` runs on every tool listing.

Export `assertWritingOn(ctx)` that throws `new ToolError("The Writing widget isn't turned on for this account yet.")` when it is off (run the `ui-copy` skill on the sentence).

**Verify**: in the test file, a unit test with a stubbed access context (Step 6).

### Step 3: Store helpers

In `writingTools.ts`, write pure, exported functions (so tests need no Firestore):

- `normalizeWriting(input, now)`: mirrors `normalizeWritingAssignment` field for field, including the word-limit rules from `utils/wordLimit.ts` and `normalizeGrading`. Carry the "Mirrors" comment.
- `toFriendly(doc)`: the shape Claude reads:
  ```
  { assignment_id, title, prompt, folder_id, updated_at (ISO, via iso()),
    min_words?, max_words?, enforce_word_limit,
    grading: { mode: 'ungraded' } | { mode: 'points', points } | { mode: 'rubric', rubric_id, rubric_title },
    reading_sources: [{ id, label, text }]        // text stimuli only
    other_sources: <count of non-text stimuli>,
    archived: boolean }
  ```
- `mergeSources(existing, inputs, newId)`: `inputs` is the full list of text sources to keep, each `{ id?, label, text }`. Keep every existing non-text stimulus unchanged and in place; replace the text stimuli with the inputs (an input with a known `id` keeps that id; one without gets `newId()`). Refuse with a `ToolError` when the total would exceed 10.

Limits for the zod schemas: `title` 1-200 characters, `prompt` up to 10,000, each source `label` 1-100 and `text` 1-20,000, at most 10 sources, `min_words` and `max_words` whole numbers from 1 to 10,000, `points` whole number 1-1000.

### Step 4: The four tools

Register in `registerWritingTools(server, ctx)`, copying the structure of `registerRubricTools`. Every handler starts with `await assertWritingOn(ctx)`.

| Tool                        | Annotations  | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `list_writing_assignments`  | `READ_ONLY`  | `pageByUpdatedAt` over `users/{uid}/writing_assignments`, with `search` and `folder_id` through `titleAndFolderFilter`. Returns id, title, folder, grading summary, `updated_at`, `archived`.                                                                                                                                                                                                                                                                |
| `get_writing_assignment`    | `READ_ONLY`  | Returns `toFriendly(doc)`; `ToolError` "Writing assignment <id> was not found." when missing.                                                                                                                                                                                                                                                                                                                                                                |
| `create_writing_assignment` | `CREATES`    | Inputs: `title`, `prompt`, optional `folder_id` (checked with `assertFolder(ctx, 'writing', …)`), optional `reading_sources`, `min_words`, `max_words`, `enforce_word_limit`, `grading`. New id from `randomUUID()`. `reserveWrite`, then one batch: the normalized doc plus `logActivity({ action: 'create', itemType: 'writing_assignment', … })`. Returns the friendly doc plus `where_to_find_it: 'SpartBoard > Writing widget > library'`.              |
| `update_writing_assignment` | `OVERWRITES` | Only passed fields change. `reading_sources`, when passed, replaces the text sources (send every one to keep, with its id). `folder_id: null` moves to the top level. Saves through a `saveWritingEdit` that mirrors `saveRubricEdit`: `snapshotRevision` of the previous doc, the next doc and `logActivity` with the `revisionId` in one batch. Keeps `createdAt`, `order` and `archivedAt`. Returns the friendly doc plus `previous_version_revision_id`. |

`grading` input is one of `{ mode: 'ungraded' }`, `{ mode: 'points', points }`, `{ mode: 'rubric', rubric_id }`. For `rubric`, read the teacher's rubric the way `quizTools.ts:360-395` does and store `{ mode: 'rubric', rubricId, rubricSnapshot: rubricDoc(rubric) }`; a rubric id that does not exist is a `ToolError` telling Claude to use `list_rubrics`. On update, when `grading` is omitted the existing grading (and its snapshot) is kept as is.

Write `min_words` greater than `max_words` as a `ToolError`, not a silent drop.

Add `restoreWritingRevision(ctx, rev)` mirroring `restoreRubricRevision`.

**Verify**: `pnpm -C functions run type-check` → exit 0.

### Step 5: Wire into `tools.ts`

1. Import and call `registerWritingTools(server, ctx)` after `registerRubricTools(server, ctx)` (line 811).
2. In `restore_revision`, add `if (itemType === 'writing_assignment') return restoreWritingRevision(ctx, rev);` beside the rubric branch.
3. Export `WRITING_TOOLS` (the four names) from `writingTools.ts` and extend `hiddenToolsFor`: add `writingOn(ctx).catch(() => false)` to the `Promise.all` and `...(writing ? [] : WRITING_TOOLS)` to the set.
4. `SERVER_INSTRUCTIONS` (lines 90-102) already says nothing here can assign work. Do not add a sentence unless a test requires one.

**Verify**: `pnpm -C functions exec vitest run src/mcp/tools.test.ts src/mcp/mcpEndpoint.test.ts` → all pass (update any assertion that lists every tool name).

### Step 6: Tests and types

Write the tests in "Test plan", then run the type checks once.

**Verify**: `pnpm -C functions exec vitest run src/mcp && pnpm run type-check && pnpm -C functions run type-check` → all pass, exit 0.

## Test plan

`functions/src/mcp/writingTools.test.ts` (new). Model the pure-function tests on `functions/src/mcp/pr3Stores.test.ts` and any handler tests on `functions/src/mcp/quizPreview.test.ts`, which shows the in-memory `fakeDb` this folder uses.

- `normalizeWriting`: trims the title and falls back to "Untitled writing assignment"; caps stimuli at 10; drops `maxWords` when the range is invalid; sets `enforceWordLimit` only with a limit; clamps points; a rubric grading without a snapshot becomes ungraded; keeps `order` and `archivedAt`.
- **Parity**: for three sample assignments, `normalizeWriting(x, now)` deep-equals what the client's `normalizeWritingAssignment(x, now)` returns. Check whether a functions test may import from `utils/` (look for an existing functions test that imports `../../utils/…`, or a root test in `tests/` that imports from `functions/src/mcp/`, such as `tests/pronunciation/connectorSpeakParity.test.ts`). Put the parity test wherever the repo already does this.
- `mergeSources`: keeps non-text stimuli in place; keeps ids of known text sources; gives new ones an id; refuses an eleventh source.
- `toFriendly`: counts non-text stimuli in `other_sources` and never returns their URLs; a rubric grading shows `rubric_id` and `rubric_title` only.
- Create writes the doc and one `claude_activity` entry; update writes a `claude_revisions` snapshot of the previous doc; restore puts the previous content back and keeps `createdAt`.
- A user for whom the access check is off gets the "isn't turned on" `ToolError` from every tool, and `hiddenToolsFor` contains all four names.

## Done criteria

- [ ] `pnpm -C functions exec vitest run src/mcp` exits 0, including `writingTools.test.ts`
- [ ] `pnpm run type-check && pnpm -C functions run type-check` exit 0
- [ ] `grep -n "writing_assignment" functions/src/mcp/activity.ts functions/src/mcp/tools.ts components/settingsModal/sections/ConnectedAppsSection.tsx` shows all three files
- [ ] `grep -rn "turn in\|turned in\|turn-in" functions/src/mcp/writingTools.ts` returns nothing
- [ ] `git diff --name-only` lists only in-scope files; `firestore.rules` is not among them
- [ ] `plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- `canUseWidget(ctx, 'writing')` returns `reason: 'unknown'` for an admin. That means the server's widget list or schema map does not know the Writing widget, and the gate cannot be built this way.
- The Writing document needs a field this plan does not list for the client to open it (check by reading `components/widgets/Writing/components/WritingEditorModal.tsx`; do not edit it).
- The excerpts in "Current state" do not match the code.
- You find that a Writing assignment with open sessions must also update those sessions on save (the plan assumes not: `firestore.rules:5621` says "students see a session copy, never the library"). If the client's save path does more than `setDoc` on the library doc, report it.
- A verification fails twice after a reasonable fix.

## Maintenance notes

- **Follow-up, needs a client change**: the "Review before assigning" mark for Writing. It needs `claudeReviewPendingAt` on `WritingAssignmentDefinition`, `'writing_assignments'` in `ClaudeReviewCollection` (`hooks/useClaudeReview.ts`), the badge and assign confirm in the Writing widget, and the server setting the field. Until then a Claude-made Writing assignment shows no badge.
- **Follow-ups**: a starter prompt for Writing (plan 029 leaves it out because prompts are listed for every teacher and Writing is not open to all yet); a `writing.md` reference in the `spartboard` skill in the `claude-skills` repo; picture and file sources.
- If `normalizeWritingAssignment` changes on the client, the server mirror must change with it; the parity test is what catches a drift.
- A reviewer should check on dev that a Claude-made assignment opens in the Writing editor, saves again from there without an error, and can be assigned.
