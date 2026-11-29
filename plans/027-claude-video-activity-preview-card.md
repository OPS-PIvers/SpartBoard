# Plan 027: Video activities show a preview card inside the Claude chat

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`, unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**:
> `git diff --stat c3263d47..HEAD -- functions/src/mcp/videoTools.ts functions/src/mcp/videoStore.ts`
> Plan 026 changes `functions/src/mcp/apps.ts` and `mcpApps/quizPreview/` on purpose; for those, confirm plan 026's additions are present (see "Depends on") instead of expecting no change.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED (the connector is in daily use by teachers)
- **Depends on**: `plans/026-claude-flashcard-preview-card.md` (must be merged)
- **Category**: direction
- **Planned at**: commit `c3263d47`, 2026-11-28

## Why this matters

SpartBoard's Claude connector (a remote MCP server in `functions/src/mcp/`) draws a preview card inside the Claude chat when it saves a quiz, a rubric or, after plan 026, a flashcard set. A video activity (a YouTube video that pauses to ask questions) still comes back as text only, so the teacher cannot see the questions against their timestamps without opening SpartBoard. After this plan, `get_video_activity`, `create_video_activity` and `update_video_activity` draw a card listing each question at its time in the video, with its answer key and a box to ask Claude for a change.

## Current state

- `functions/src/mcp/videoTools.ts` (396 lines): registers the four video tools. None has `_meta`, and all use plain `run`.
- `functions/src/mcp/videoStore.ts`: `toFriendlyVideoQuestion` (line 127) turns a stored question into the shape Claude reads, adding `timestamp_seconds`.
- `functions/src/mcp/apps.ts`: after plan 026 it exports `previewMeta`, `runWithPreview(name, ctx, body, enabled?)`, `moreCardsOn(ctx)`, `FLAGGED_CARD_TOOLS`, `uncardedToolsFor(ctx)` and `flashcardView`.
- `mcpApps/quizPreview/`: the card client. After plan 026 it has `FlashcardsCard.tsx` and a three-way switch in `main.tsx`.

`functions/src/mcp/videoTools.ts:269-287` today:

```ts
server.registerTool(
  'get_video_activity',
  {
    title: 'Get a video activity',
    description:
      'Returns a video activity with its link, answer key, timestamps and question ids.',
    inputSchema: { activity_id: z.string().min(1) },
    annotations: READ_ONLY,
  },
  ({ activity_id }) =>
    run('get_video_activity', ctx, async () => {
      const { meta, content } = await loadActivity(ctx, activity_id);
      return {
        ...summarize(activity_id, meta),
        youtube_url: content.youtubeUrl,
        questions: content.questions.map(toFriendlyVideoQuestion),
      };
    })
);
```

`create_video_activity` (lines 289-335) builds `questions`, calls `saveActivity(ctx, { id: randomUUID(), title, youtubeUrl, questions, createdAt: now, updatedAt: now }, {...})` and returns `{ ...result, where_to_find_it }`. `update_video_activity` (lines 337-395) calls `loadActivity`, refuses PLC-shared items with `assertNotSynced(meta)`, then returns `saveActivity(ctx, { ...content, title, youtubeUrl, questions }, { ..., previous: content, action: 'update' })`.

`functions/src/mcp/videoStore.ts:127-139`:

```ts
export function toFriendlyVideoQuestion(q: VideoQuestion) {
  const base = toFriendlyQuestion({ ...q, type: asQuizType(q.type), ... });
  return q.type === 'SA'
    ? { ...base, type: 'short_answer' as const, timestamp_seconds: q.timestamp }
    : { ...base, timestamp_seconds: q.timestamp };
}
```

Question types a video activity can hold: `multiple_choice` (`correct_answer`, `incorrect_answers`), `choose_all` (`correct_answers`, `incorrect_answers`), `fill_in_blank` (`correct_answer`, `accepted_alternates`), `short_answer` (no key).

Conventions that apply:

- **Comments**: one short line at most.
- **On-screen text**: run the `ui-copy` skill before writing any string; use the words in `.claude/rules/ui-copy.md`. Card text is hard-coded English, as in `mcpApps/quizPreview/RubricCard.tsx`.
- **Tour anchors**: controls inside the card carry `{/* no-tour-anchor: inside Claude */}`, as `RubricCard.tsx` does.
- **Flag**: this card uses plan 026's flag `claude-preview-cards`. Do not add a new flag.

## Commands you will need

| Purpose                  | Command                                                        | Expected on success |
| ------------------------ | -------------------------------------------------------------- | ------------------- |
| Install                  | `pnpm run install:all`                                         | exit 0              |
| Card tests               | `pnpm exec vitest related --run tests/mcpAppsPreview.test.tsx` | all pass            |
| Functions tests          | `pnpm -C functions exec vitest run src/mcp`                    | all pass            |
| Types (once, at the end) | `pnpm run type-check && pnpm -C functions run type-check`      | exit 0              |
| Card build               | `pnpm exec vite build --config vite.mcp-app.config.ts`         | exit 0              |

Never run `pnpm run validate`, full `pnpm run lint` or full `pnpm run test`.

## Scope

**In scope**:

- `functions/src/mcp/apps.ts`
- `functions/src/mcp/videoTools.ts`
- `functions/src/mcp/videoPreview.test.ts` (create)
- `mcpApps/quizPreview/types.ts`, `messages.ts`, `main.tsx`
- `mcpApps/quizPreview/VideoCard.tsx` (create)
- `tests/mcpAppsPreview.test.tsx`
- `PAUL_TODO.md` (extend the test text on the `claude-preview-cards` row plan 026 added)
- `plans/README.md` (status row)

**Out of scope**:

- `functions/src/mcp/videoStore.ts` and what `saveActivity` writes.
- Playing the video inside the card. The card links out; an embedded YouTube player needs a frame permission the card's content policy does not grant today.
- A video thumbnail. Leave it out; it needs a new image host in the card's content policy.
- `changelog.d/` (the flag is not open to everyone yet).

## Git workflow

- Branch from `origin/dev-paul`; the PR targets `dev-paul`.
- Commit style: `feat(connector): video activity preview card`.
- Do NOT push or open a PR unless the operator instructed it. A PR description must name the flag `claude-preview-cards` (admin to start; Admin Settings > Access > Previews > Public).

## Steps

### Step 1: Confirm plan 026 landed

**Verify**: `grep -n "FLAGGED_CARD_TOOLS\|moreCardsOn\|uncardedToolsFor" functions/src/mcp/apps.ts` → all three names present. If any is missing, STOP.

### Step 2: Build the video view

In `functions/src/mcp/apps.ts`, add `videoView(activityId, content, meta, previous?)` returning:

```ts
{
  view: 'video',
  activity_id: activityId,
  title: content.title,
  youtube_url: content.youtubeUrl,
  shared_with_plc: Boolean(meta.sync),
  updated_at: content.updatedAt,
  open_url: publicOrigin(),
  questions: content.questions.map((q, i) => ({
    n: i + 1,
    ...toFriendlyVideoQuestion(q),
    points: typeof q.points === 'number' ? q.points : 1,
    changed: /* see below */,
  })),
}
```

`changed` is `false` everywhere when `previous` is absent. With `previous` (the content before the edit), a question is changed when its `id` is not in `previous.questions`, or when the friendly form of the old and new question differ in `text`, `type`, `timestamp_seconds`, `correct_answer`, `correct_answers`, `incorrect_answers` or `accepted_alternates`. Compare those fields one by one (arrays by joined value), not with `JSON.stringify` of the whole object.

Add the three video tool names to `FLAGGED_CARD_TOOLS`, and update the resource description to end "…rubrics, flashcard sets and video activities."

Use the content and meta types `videoTools.ts` already imports; do not invent new ones.

### Step 3: Wire the three tools

In `functions/src/mcp/videoTools.ts`, for `get_video_activity`, `create_video_activity` and `update_video_activity`: add `_meta: previewMeta`, switch `run(` to `runWithPreview(` with `() => moreCardsOn(ctx)` as the fourth argument, and return `{ result, view }` where `result` is exactly today's return value.

- get: `view: videoView(activity_id, content, meta)`.
- create: build the content object once in a variable, pass it to `saveActivity`, and use it for `view: videoView(id, content, metaYouPassed ?? {})`.
- update: build the next content object once in a variable, pass it to `saveActivity`, and return `view: videoView(input.activity_id, next, meta, content)`. Read `saveActivity` first: if it changes `updatedAt` or reorders questions by timestamp before saving (`orderByTimestamp` in `videoStore.ts`), apply the same to the object the view is built from, so the card matches what was saved.

**Verify**: `pnpm -C functions exec vitest run src/mcp/videoTools.test.ts` → all pass. If a test fails only because of the new `preview_shown` key in a result, update that assertion and nothing else.

### Step 4: Draw the card

1. `mcpApps/quizPreview/types.ts`: add `VideoQuestionView` and `VideoView` (`view: 'video'`) matching Step 2, add it to `PreviewView`, accept `'video'` in `isPreviewView`.
2. `mcpApps/quizPreview/messages.ts`: add, in the style of the existing functions (start with `PREFIX`, wrap in `cleanMessage`):
   - `videoQuestionMessage(v, q, ask)` → `From the preview card: in the video activity "<title>" (activity_id <id>), change question <n> at <m:ss>: <ask>`
   - `wholeVideoMessage(v, ask)` → `From the preview card: change the video activity "<title>" (activity_id <id>): <ask>`
3. Create `mcpApps/quizPreview/VideoCard.tsx`, modelled on `RubricCard.tsx` and plan 026's `FlashcardsCard.tsx`:
   - header bar: title, "N questions", an "Open video" button (`actions.open(view.youtube_url)`) and the "Open SpartBoard" button.
   - "A newer version is below." when `superseded`.
   - when `shared_with_plc` is true, a note that this activity is shared with a PLC and is edited in SpartBoard, and no ask box (the server refuses those edits).
   - a list in time order. Each row: the time as `m:ss` (or `h:mm:ss` past an hour), the question type in words, the text, the correct answer or answers marked as the key, the other choices, accepted alternates for fill in the blank, "Marked by the teacher" for `short_answer`, and "Updated" when `changed`.
   - the ask box: a select with "Whole activity" plus one option per question, a textarea and Send, sending `videoQuestionMessage` or `wholeVideoMessage`; statuses "Sending…", "Sent to Claude.", "Not sent."
   - `{/* no-tour-anchor: inside Claude */}` on every control.
4. `mcpApps/quizPreview/main.tsx`: render `VideoCard` for `view.view === 'video'` and announce the supersession key `video:${data.activity_id}`.

**Verify**: `pnpm exec vite build --config vite.mcp-app.config.ts` → exit 0.

### Step 5: Tests, types, and the note for Paul

Write the tests in "Test plan", run the type checks once, and extend the `claude-preview-cards` row in `PAUL_TODO.md` with one sentence: ask Claude for a video activity and check the card lists each question at its time.

**Verify**: `pnpm run type-check && pnpm -C functions run type-check` → exit 0.

## Test plan

- `functions/src/mcp/videoPreview.test.ts` (new; model on `functions/src/mcp/pr3Stores.test.ts`, which already builds video questions with `toStoredVideoQuestion`):
  - `videoView` numbers questions from 1 and carries `timestamp_seconds`.
  - with `previous`: a new question, a changed timestamp and a changed answer are `changed: true`; an untouched question is `false`.
  - `shared_with_plc` follows `meta.sync`.
- `tests/mcpAppsPreview.test.tsx` (extend):
  - times render as `0:42` and `1:02:05`.
  - the answer key is marked for a multiple choice question.
  - a PLC-shared activity shows the note and no Send button.
  - Send with a question chosen calls `actions.ask` with `videoQuestionMessage`'s text.
  - `isPreviewView` accepts a video view.

## Done criteria

- [ ] `pnpm -C functions exec vitest run src/mcp` exits 0, including the new `videoPreview.test.ts`
- [ ] `pnpm exec vitest related --run tests/mcpAppsPreview.test.tsx` exits 0
- [ ] `pnpm run type-check && pnpm -C functions run type-check` exit 0
- [ ] `pnpm exec vite build --config vite.mcp-app.config.ts` exits 0
- [ ] `grep -c "video_activity" functions/src/mcp/apps.ts` shows the three tool names in `FLAGGED_CARD_TOOLS`
- [ ] `git diff --name-only` lists only in-scope files
- [ ] `plans/README.md` status row updated

## STOP conditions

- Plan 026's exports are missing (Step 1).
- `saveActivity` changes the content in ways you cannot reproduce for the view without editing `videoStore.ts`. Report what it changes.
- The excerpts in "Current state" do not match the code.
- A verification fails twice after a reasonable fix.

## Maintenance notes

- If a question type is added to video activities, `VideoCard.tsx` needs a row for it; an unknown type should fall back to showing the text only, never crash.
- Activity Walls and mini-apps still have no card. An Activity Wall card is small (prompt and settings). A mini-app card would have to run teacher-authored HTML inside Claude's frame, which needs its own design before any build.
- Retiring the flag is described in plan 026's maintenance notes and covers this card too.
