# Plan 026: Flashcard sets show a preview card inside the Claude chat

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`, unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**:
> `git diff --stat c3263d47..HEAD -- functions/src/mcp/apps.ts functions/src/mcp/tools.ts functions/src/mcp/toolKit.ts functions/src/mcp/mcpEndpoint.ts functions/src/mcp/config.ts mcpApps/ config/featureDefaults.ts functions/src/featureMissingDoc.ts`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (the connector is in daily use by teachers; a mistake in the tool listing reaches all of them)
- **Depends on**: none
- **Category**: direction
- **Planned at**: commit `c3263d47`, 2026-11-28

## Why this matters

SpartBoard's Claude connector (a remote MCP server in `functions/src/mcp/`) lets teachers ask Claude to make library items. When Claude saves a quiz, question bank or rubric, the teacher sees a **preview card** drawn inside the chat (an MCP Apps `ui://` page), with a box to ask for changes. When Claude saves a flashcard set, the teacher sees only Claude's text. Flashcards are the simplest and most common thing a teacher makes, so this is the first card to add. After this plan, `get_flashcard_set`, `create_flashcard_set` and `update_flashcard_set` draw a card: the cards as a flip viewer and a list, an "Updated" mark on changed cards, and a box that sends a change request back to Claude.

The connector is live for teachers, so the new card ships behind a new feature flag that starts on for admins only (repo rule: every teacher-visible change reaches `main` switched off for teachers).

## Current state

Files and their roles:

- `functions/src/mcp/apps.ts` (215 lines): the card's server side. Registers the `ui://` page and builds the data ("view") each card draws.
- `functions/src/mcp/rubricTools.ts`: the exemplar of a tool family that already draws a card. Match it.
- `functions/src/mcp/tools.ts` (840 lines): registers the flashcard tools and `hiddenToolsFor`.
- `functions/src/mcp/toolKit.ts`: `run`, `slimTool`, `slimToolListing`.
- `functions/src/mcp/mcpEndpoint.ts`: builds the MCP server per request and calls `slimToolListing`.
- `functions/src/mcp/pictureUploads.ts:73-81`: the exemplar of a per-user feature-flag check on the server.
- `mcpApps/quizPreview/`: the card's client side (React, built by `vite.mcp-app.config.ts` into `dist/mcp-app`). `main.tsx` is the entry, `types.ts` the view types, `RubricCard.tsx` the simplest card, `messages.ts` the chat messages a card sends.
- `tests/mcpAppsPreview.test.tsx`: card component tests. `functions/src/mcp/quizPreview.test.ts`: server view tests.

How a tool draws a card today (`functions/src/mcp/rubricTools.ts:250-271`):

```ts
server.registerTool(
  'get_rubric',
  {
    title: 'Get a rubric',
    description: 'Returns a rubric with criterion and level ids.',
    inputSchema: { rubric_id: z.string().min(1) },
    annotations: READ_ONLY,
    _meta: previewMeta,
  },
  ({ rubric_id }) =>
    runWithPreview('get_rubric', ctx, async () => {
      const rubric = await readRubric(ctx, rubric_id);
      return {
        result: {/* what Claude reads */},
        view: rubricView(rubric),
      };
    })
);
```

`functions/src/mcp/apps.ts:72-76` and `:113-129`:

```ts
/** Tool `_meta` that points Claude at the preview page (both the nested and the legacy flat key). */
export const previewMeta: Record<string, unknown> = {
  ui: { resourceUri: PREVIEW_URI },
  'ui/resourceUri': PREVIEW_URI,
};
```

```ts
export async function runWithPreview(
  name: string,
  ctx: ToolContext,
  body: () => Promise<{
    result: Record<string, unknown>;
    view: Record<string, unknown>;
  }>
): Promise<CallToolResult> {
  let view: Record<string, unknown> | null = null;
  const out = await run(name, ctx, async () => {
    const made = await body();
    view = made.view;
    return { ...made.result, preview_shown: PREVIEW_NOTE };
  });
  return out.isError || !view ? out : { ...out, structuredContent: view };
}
```

The flashcard tools use plain `run` and have no `_meta` (`functions/src/mcp/tools.ts:540-558`):

```ts
server.registerTool(
  'get_flashcard_set',
  {
    title: 'Get a flashcard set',
    description: 'Returns a flashcard set with card ids.',
    inputSchema: { set_id: z.string().min(1) },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
  },
  ({ set_id }) =>
    run('get_flashcard_set', ctx, async () => {
      const set = await readSet(db, uid, set_id);
      if (!set) throw new ToolError(`Flashcard set ${set_id} was not found.`);
      return fullSet(set);
    })
);
```

`create_flashcard_set` (`tools.ts:560-634`) ends with `return { ...summarizeSet(set), where_to_find_it: ..., ...speakSummary(speak) }`. `update_flashcard_set` (`tools.ts:636-704`) loads `loaded = await readSetForSave(db, uid, input.set_id)`, keeps `existing = loaded.set`, and returns `await saveFlashcardEdit(ctx, loaded, speak, 'update')`.

The tool listing filter (`functions/src/mcp/toolKit.ts:283-301`):

```ts
export function slimToolListing(
  server: McpServer,
  hidden?: () => Promise<ReadonlySet<string>>
): void {
  ...
  handlers.set('tools/list', async (request, extra) => {
    const result = (await original(request, extra)) as { tools?: ListedTool[] };
    if (!Array.isArray(result.tools)) return result;
    const skip = hidden ? await hidden() : new Set<string>();
    return {
      ...result,
      tools: result.tools.filter((t) => !skip.has(t.name ?? '')).map(slimTool),
    };
  });
}
```

called from `functions/src/mcp/mcpEndpoint.ts:269` as `slimToolListing(server, () => hiddenToolsFor(ctx));`.

The server flag check to copy (`functions/src/mcp/pictureUploads.ts:73-81`):

```ts
export async function picturesOn(ctx: ToolContext): Promise<boolean> {
  const { isGlobalFeatureGranted } = await import('../featureGrant');
  return isGlobalFeatureGranted(
    ctx.db,
    PICTURE_UPLOAD_FEATURE_ID,
    ctx.email,
    ctx.uid
  );
}
```

The card client picks a component by `view.view` (`mcpApps/quizPreview/main.tsx:160-175`) and only accepts known views (`mcpApps/quizPreview/types.ts:82-86`):

```ts
export type PreviewView = QuizView | RubricView;

export function isPreviewView(value: unknown): value is PreviewView {
  if (!value || typeof value !== 'object') return false;
  const view = (value as { view?: unknown }).view;
  return view === 'quiz' || view === 'rubric';
}
```

A flashcard card in the data model (`types.ts:10120-10128`): `{ id, term, definition, termImageUrl?, definitionImageUrl?, speak? }`. `definition` may be an empty string (term-only cards).

Conventions that apply:

- **Comments**: one short line at most. No multi-line comment blocks or docstrings.
- **On-screen text**: run the `ui-copy` skill before writing any string, and use the words in `.claude/rules/ui-copy.md`. Card text is hard-coded English, as in `RubricCard.tsx` (no `t()` calls there).
- **Tour anchors**: controls inside the card carry the comment `{/* no-tour-anchor: inside Claude */}` instead of a `tourAttr`, exactly as `RubricCard.tsx` does.
- **Feature flags**: a non-widget flag is an id in `GlobalFeature` (`types.ts`), an entry in `FEATURE_DEFAULTS` (`config/featureDefaults.ts`) and an id in the list in `functions/src/featureMissingDoc.ts`. Copy the `'claude-picture-uploads'` entry at `config/featureDefaults.ts:941-952`.
- **No `useEffect` for derived state**; compute during render.

## Commands you will need

| Purpose                  | Command                                                                                  | Expected on success |
| ------------------------ | ---------------------------------------------------------------------------------------- | ------------------- |
| Install                  | `pnpm run install:all`                                                                   | exit 0              |
| Card and config tests    | `pnpm exec vitest related --run tests/mcpAppsPreview.test.tsx config/featureDefaults.ts` | all pass            |
| Functions tests          | `pnpm -C functions exec vitest run src/mcp`                                              | all pass            |
| Types (once, at the end) | `pnpm run type-check && pnpm -C functions run type-check`                                | exit 0              |
| Card build               | `pnpm exec vite build --config vite.mcp-app.config.ts`                                   | exit 0              |

Never run `pnpm run validate`, full `pnpm run lint` or full `pnpm run test`. The pre-commit hook lints and formats staged files; a successful commit is the lint gate.

## Scope

**In scope** (the only files you should modify):

- `functions/src/mcp/config.ts`
- `functions/src/mcp/apps.ts`
- `functions/src/mcp/toolKit.ts`
- `functions/src/mcp/tools.ts`
- `functions/src/mcp/mcpEndpoint.ts`
- `functions/src/mcp/flashcardPreview.test.ts` (create)
- `functions/src/featureMissingDoc.ts`
- `types.ts` (one union member)
- `config/featureDefaults.ts` (one entry)
- `mcpApps/quizPreview/types.ts`, `messages.ts`, `main.tsx`
- `mcpApps/quizPreview/FlashcardsCard.tsx` (create)
- `tests/mcpAppsPreview.test.tsx`
- `PAUL_TODO.md` (one flags-table row and the "Next free ID" line)
- `plans/README.md` (status row)

**Out of scope** (do NOT touch):

- `functions/src/mcp/flashcardStore.ts` and how a set is saved. This plan changes what the tools return, never what they write.
- The quiz and rubric cards' behaviour.
- `changelog.d/`: a flagged feature gets its release note when the flag opens to everyone, not now.
- The companion skill in the separate `claude-skills` repo.
- Reusing the student flashcard player inside the card. The card has its own small flip viewer.

## Git workflow

- Branch from `origin/dev-paul`; the PR targets `dev-paul`, never `main`.
- Commit message style, from `git log`: `fix(admin): AI limit field no longer marks unsaved on a no-op blur`. Use `feat(connector): …` here.
- Do NOT push or open a PR unless the operator instructed it. If you do open one, the description must say: flag `claude-preview-cards`, starting access level admin, opened at Admin Settings > Access > Previews > set to Public.

## Steps

### Step 1: Add the flag

1. `types.ts`: add `| 'claude-preview-cards'` to the `GlobalFeature` union, next to `'claude-picture-uploads'` (line 11950), with a one-line comment.
2. `config/featureDefaults.ts`: add an entry after `'claude-picture-uploads'`, copying its fields: `label: 'Claude connector: more preview cards'`, `icon: Bot`, a one-sentence `description` (run the `ui-copy` skill), `stage: 'preview'`, `afterLaunch: 'retire'`, `defaultAccessLevel: 'admin'`, `defaultEnabled: true`, `missingDocPublic: false`. Do not add `category` (only `afterLaunch: 'keep'` entries name one; if the type requires it, mirror what another `'retire'` entry does).
3. `functions/src/featureMissingDoc.ts`: add `'claude-preview-cards'` to the same list that holds `'claude-picture-uploads'` (line 31).
4. `functions/src/mcp/config.ts`: add `export const PREVIEW_CARDS_FEATURE_ID = 'claude-preview-cards';` with a one-line comment, next to `PICTURE_UPLOAD_FEATURE_ID`.

**Verify**: `pnpm exec vitest related --run config/featureDefaults.ts functions/src/featureMissingDoc.ts` → all pass (a test fails if the two lists drift).

### Step 2: Make the card optional per user on the server

In `functions/src/mcp/apps.ts`:

1. Add `moreCardsOn(ctx)`, a copy of `picturesOn` that checks `PREVIEW_CARDS_FEATURE_ID`.
2. Give `runWithPreview` a fourth, optional parameter `enabled: () => Promise<boolean> = () => Promise.resolve(true)`. When it resolves `false`, return `run(name, ctx, async () => (await body()).result)`: no `preview_shown` note and no `structuredContent`. When `true`, behave exactly as today. Existing callers pass three arguments and must not change.
3. Export `FLAGGED_CARD_TOOLS = ['get_flashcard_set', 'create_flashcard_set', 'update_flashcard_set'] as const`.
4. Export `async function uncardedToolsFor(ctx): Promise<ReadonlySet<string>>` that returns an empty set when `moreCardsOn(ctx)` is true and `new Set(FLAGGED_CARD_TOOLS)` otherwise (on a thrown error, return the full set).
5. Update the resource description at line 87 to `'Preview card for quizzes, question banks, rubrics and flashcard sets.'`.

In `functions/src/mcp/toolKit.ts`: give `slimToolListing` a third optional parameter `uncarded?: () => Promise<ReadonlySet<string>>`. In the handler, for each listed tool whose name is in that set, return a copy without the `_meta` key, then apply `slimTool`. A user without the flag must see the three tools exactly as they are listed today.

In `functions/src/mcp/mcpEndpoint.ts:269`: pass the third argument, `() => uncardedToolsFor(ctx)`. `registerAppResources` is already imported from `./apps` in the lazy import at line 242; add `uncardedToolsFor` to that same destructure.

**Verify**: `pnpm -C functions exec vitest run src/mcp/mcpEndpoint.test.ts src/mcp/quizPreview.test.ts` → all pass (nothing changed for existing cards).

### Step 3: Build the flashcard view

In `functions/src/mcp/apps.ts`, add `flashcardView(set: FlashcardSet, previous?: FlashcardSet)` returning:

```ts
{
  view: 'flashcards',
  set_id: set.id,
  title: set.title,
  description: set.description ?? '',
  term_language: set.termLanguage,
  definition_language: set.definitionLanguage,
  updated_at: set.updatedAt,          // the saved number, not an ISO string
  open_url: publicOrigin(),
  cards: set.cards.map((c, i) => ({
    n: i + 1,
    id: c.id,
    term: c.term,
    definition: c.definition,
    term_image_url: c.termImageUrl ?? null,
    definition_image_url: c.definitionImageUrl ?? null,
    changed: /* see below */,
  })),
}
```

`changed` is `false` for every card when `previous` is absent. With `previous`, a card is changed when no card with the same `id` exists in `previous.cards`, or its `term`, `definition`, `termImageUrl` or `definitionImageUrl` differs. Compare field by field, not with `JSON.stringify` (key order makes that unreliable; a known bug in the quiz card, backlog AB-196). Leave `speak` data out of the view.

Import the `FlashcardSet` type from wherever `functions/src/mcp/tools.ts` imports it.

**Verify**: covered by Step 6's tests.

### Step 4: Wire the three tools

In `functions/src/mcp/tools.ts`, for each of the three tools:

- add `_meta: previewMeta` to the registration object,
- replace `run(` with `runWithPreview(`, passing `() => moreCardsOn(ctx)` as the fourth argument,
- return `{ result, view }`, where `result` is exactly what the tool returns today.

Views:

- `get_flashcard_set`: `view: flashcardView(set)`.
- `create_flashcard_set`: `view: flashcardView(set)` using the `set` variable already in scope after the batch commits.
- `update_flashcard_set`: after `saveFlashcardEdit` resolves, re-read the saved set with `readSet(db, uid, input.set_id)` and return `view: flashcardView(saved, existing)`. If the re-read returns nothing, throw nothing: return the result with `view: flashcardView({ ...next, updatedAt: Date.now() }, existing)`. The `try/catch` that calls `discardPictures()` must keep wrapping the save, not the re-read.

Do not change `restore_revision`.

**Verify**: `pnpm -C functions exec vitest run src/mcp/tools.test.ts src/mcp/flashcardStore.test.ts` → all pass. If an existing test asserted the exact shape of a flashcard tool result, it should still pass because `result` is unchanged; if one fails only because of the new `preview_shown` key, update that assertion and nothing else.

### Step 5: Draw the card

1. `mcpApps/quizPreview/types.ts`: add `FlashcardCardView` and `FlashcardsView` matching Step 3 (`view: 'flashcards'`), add it to `PreviewView`, and accept `'flashcards'` in `isPreviewView`.
2. `mcpApps/quizPreview/messages.ts`: add two functions in the style of `criterionMessage` and `wholeRubricMessage`, both starting with the existing `PREFIX` and passed through `cleanMessage`:
   - `flashcardMessage(v, card, ask)` → `From the preview card: in the flashcard set "<title>" (set_id <id>), change card <n> ("<term clipped to 80>"): <ask clipped to MAX_ASK>`
   - `wholeSetMessage(v, ask)` → `From the preview card: change the flashcard set "<title>" (set_id <id>): <ask>`
3. Create `mcpApps/quizPreview/FlashcardsCard.tsx`, modelled on `RubricCard.tsx` (same props: `view`, `actions`, `openUrl`, `superseded`; same header bar, "A newer version is below." banner, and ask box with a select plus textarea and Send button). Body:
   - a flip viewer: one large card showing the current card's term (and its picture when `term_image_url` is set); pressing it flips to the definition; Previous and Next buttons and "3 of 20". A card with an empty `definition` does not flip.
   - below it, a list of every card: number, term, definition, and an "Updated" badge when `changed` is true.
   - the select offers "All cards" plus one option per card; Send calls `actions.ask` with `flashcardMessage` or `wholeSetMessage`, and shows "Sending…", then "Sent to Claude." or "Not sent.", as `RubricCard` does. Disable the controls when `superseded`.
   - every button, select and textarea gets the `{/* no-tour-anchor: inside Claude */}` comment and an accessible name.
4. `mcpApps/quizPreview/main.tsx`: render `FlashcardsCard` when `view.view === 'flashcards'`, and in `app.ontoolresult` announce the supersession key `flashcards:${data.set_id}` (the current code is a two-way ternary on quiz or rubric; make it handle three views).

**Verify**: `pnpm exec vite build --config vite.mcp-app.config.ts` → exit 0.

### Step 6: Tests

See "Test plan". Then run the type checks once.

**Verify**: `pnpm run type-check && pnpm -C functions run type-check` → exit 0.

### Step 7: Record the flag for Paul

In `PAUL_TODO.md`, take the "Next free ID" from the header (it read `PT-340` when this plan was written), bump that line, and add one row to the flags table in the same format as the `PT-256` row: `| PT-<n> | Claude connector: more preview cards (`claude-preview-cards`) | <how to test> |`. The test text: save its Previews row once on prod; in Claude, ask for a flashcard set; a card appears in the chat with the cards, flips on press, and a change typed in its box reaches Claude; a teacher who is not an admin sees no card until the flag is Public. Run the `ui-copy` skill on the wording.

**Verify**: `grep -n "claude-preview-cards" PAUL_TODO.md` → one row.

## Test plan

- `functions/src/mcp/flashcardPreview.test.ts` (new; model the imports and style on `functions/src/mcp/pr3Stores.test.ts`, pure functions only):
  - `flashcardView` numbers cards from 1, copies pictures, sets every `changed` to false with no `previous`.
  - with `previous`: a new card, an edited term, an edited definition and a changed picture are each `changed: true`; an untouched card is `false`; reordering alone does not mark a card.
  - `runWithPreview` with `enabled` resolving `false` returns no `structuredContent` and no `preview_shown` in the text; with `true` it returns both.
  - `slimToolListing`'s new parameter: test the smallest unit you can export (for example a `withoutMeta(tool)` helper) so a listed tool in the set loses `_meta` and others keep it.
- `tests/mcpAppsPreview.test.tsx` (extend, following its `RubricCard` cases):
  - the card shows the title and card count, flips on press, and Next moves to card 2.
  - a term-only card does not flip.
  - a `changed` card shows "Updated".
  - Send with "All cards" calls `actions.ask` with `wholeSetMessage`'s text; with a card chosen, with `flashcardMessage`'s text.
  - `superseded` disables Send.
  - `isPreviewView` accepts a flashcards view.

## Done criteria

- [ ] `pnpm -C functions exec vitest run src/mcp` exits 0, including the new `flashcardPreview.test.ts`
- [ ] `pnpm exec vitest related --run tests/mcpAppsPreview.test.tsx config/featureDefaults.ts` exits 0
- [ ] `pnpm run type-check && pnpm -C functions run type-check` exit 0
- [ ] `pnpm exec vite build --config vite.mcp-app.config.ts` exits 0
- [ ] `grep -rn "claude-preview-cards" types.ts config/featureDefaults.ts functions/src/featureMissingDoc.ts functions/src/mcp/config.ts` shows four files
- [ ] `git diff --name-only` lists only in-scope files
- [ ] `plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- The excerpts in "Current state" do not match the code.
- A test in `src/mcp` fails for a reason other than the new `preview_shown` key.
- You find the MCP SDK rejects a tool result that has `_meta` on the tool but no `structuredContent`, or strips `_meta` in a way that makes the per-user listing impossible. Report what you saw; do not ship a card that non-flagged teachers see as "Nothing to preview."
- Making the card work appears to need a change to how flashcard sets are saved.

## Maintenance notes

- Plan 027 (video activity card) builds on this plan's `enabled` parameter, `FLAGGED_CARD_TOOLS` and flag. Land this first.
- The card page is cached for five minutes and loads hashed assets (`cardHtml` in `apps.ts`); backlog item AB-196 covers a blank card just after a deploy. That is unchanged here.
- When Paul opens `claude-preview-cards` to Public and asks for it to be retired: delete the flag, `moreCardsOn`, `uncardedToolsFor` and the `enabled` arguments, and add the release note then.
- A reviewer should check the tool listing for a non-admin by hand on dev: the three flashcard tools must have no `_meta`.
- Deferred: showing Speak (pronunciation) status on the card, and a card for `restore_revision`.
