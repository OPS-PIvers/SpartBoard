# Plan 029: Starter prompts for boards, question banks, Activity Walls and mini-apps

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report; do not improvise. When done, update the status row for this plan
> in `plans/README.md`, unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**:
> `git diff --stat c3263d47..HEAD -- functions/src/mcp/prompts.ts functions/src/mcp/pr4.test.ts`
> If either file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: direction
- **Planned at**: commit `c3263d47`, 2026-11-28

## Why this matters

SpartBoard's Claude connector (a remote MCP server in `functions/src/mcp/`) offers "starter prompts": ready-made requests a teacher picks from Claude's "+" menu. There are five, written when the connector could make only quizzes, flashcards, video activities and rubrics. Since then it gained tools for classroom boards, question banks, Activity Walls and mini-apps, and none of those has a starter. A teacher who doesn't already know Claude can build a board has no hint that it can. This plan adds four starters so the menu covers what teachers can create.

## Current state

- `functions/src/mcp/prompts.ts` (107 lines): the whole feature. `registerPrompts(server)` registers five prompts with `server.registerPrompt(name, { title, description, argsSchema }, handler)`.
- `functions/src/mcp/pr4.test.ts:134-160`: the test that lists the prompt names in order.

The shared wording every content starter ends with (`prompts.ts:10-11`):

```ts
export const REVIEW_LOOP =
  'Use the SpartBoard skill if you have it. Before saving, show me a short plan (count, question types, depth-of-knowledge mix, and one line: "Align to MN standards? (optional)") and wait for my OK. Then save once, and finish with the 2-3 things I should double-check and where to find it in SpartBoard. Don\'t paste the full content back to me.';
```

One existing prompt, as the pattern (`prompts.ts:40-54`):

```ts
server.registerPrompt(
  'flashcards_from_vocab',
  {
    title: 'Flashcards from vocabulary',
    description: 'Make a SpartBoard flashcard set from a word list or unit.',
    argsSchema: {
      words: opt('Words or topic, e.g. "cell organelles".'),
      grade: opt('Grade level, e.g. 5.'),
    },
  },
  ({ words, grade }) =>
    message(
      `Make a SpartBoard flashcard set for these words.${line('Words or topic', words)}${line('Grade', grade)}\n\n${REVIEW_LOOP}`
    )
);
```

`opt`, `line` and `message` are small helpers at the top of the same file. Every argument is optional.

The rubric prompt does not use `REVIEW_LOOP` (it has no question types or depth-of-knowledge mix); it writes its own short "show me … and wait for my OK. Then save once" sentence. Follow that for prompts where `REVIEW_LOOP`'s wording does not fit.

What the server tells Claude about boards (`functions/src/mcp/tools.ts:101`, part of `SERVER_INSTRUCTIONS`): "When the board tools are available, read get_board_guide before building or changing a board: ask only for what you can't infer, state a short plan, then build, and check the wireframe picture each board tool returns."

The test today (`pr4.test.ts:135-143`):

```ts
  it('lists five prompts and carries the review loop and the inputs', async () => {
    const client = await connect(registerPrompts);
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name)).toEqual([
      'quiz_from_reading',
      'flashcards_from_vocab',
      'video_activity_from_youtube',
      'rubric_for_assignment',
      'how_did_my_class_do',
    ]);
```

Conventions that apply:

- **On-screen text**: prompt titles, descriptions and argument hints are shown to teachers. Run the `ui-copy` skill before writing them and use the words in `.claude/rules/ui-copy.md`. Keep each description to one short sentence, like the existing five.
- **Comments**: one short line at most.
- Prompts are listed for every connected teacher, with no per-user filtering (`registerPrompts(server)` takes no user context). So add starters only for tools every connected teacher has. That is why this plan has no Guided Learning, meeting notes, live tour or Writing starter: those tools are limited to some users.

## Commands you will need

| Purpose | Command                                                 | Expected on success |
| ------- | ------------------------------------------------------- | ------------------- |
| Install | `pnpm run install:all`                                  | exit 0              |
| Tests   | `pnpm -C functions exec vitest run src/mcp/pr4.test.ts` | all pass            |
| Types   | `pnpm -C functions run type-check`                      | exit 0              |

Never run `pnpm run validate`, full `pnpm run lint` or full `pnpm run test`.

## Scope

**In scope**:

- `functions/src/mcp/prompts.ts`
- `functions/src/mcp/pr4.test.ts`
- `plans/README.md` (status row)

**Out of scope**:

- Tool descriptions, `SERVER_INSTRUCTIONS` and every other file in `functions/src/mcp/`.
- The wording of the five existing prompts and of `REVIEW_LOOP`.
- `changelog.d/`: this is a small addition to a menu, not a feature with its own release note. If the operator wants one, they will ask.
- The companion skill in the separate `claude-skills` repo.

## Git workflow

- Branch from `origin/dev-paul`; the PR targets `dev-paul`, never `main`.
- Commit style from `git log`: `feat(connector): starter prompts for boards, banks, walls and mini-apps`.
- Do NOT push or open a PR unless the operator instructed it. No flag: the starters only suggest requests for tools teachers already have. Say so in the PR description.

## Steps

### Step 1: Add four prompts

Add these after `rubric_for_assignment` and before `how_did_my_class_do`, so the results prompt stays last. Names are fixed; titles, descriptions and hints below are drafts to pass through the `ui-copy` skill.

| Name                       | Title                          | Arguments (all optional)                                                 | Message body                                                                                                                                                                                        |
| -------------------------- | ------------------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `board_for_lesson`         | Board for a lesson             | `lesson` (what the class is doing), `grade`                              | Asks Claude to build a SpartBoard board for the lesson. Ends with: read the board guide first, tell me your short plan, then build it and tell me what to check. Do not use `REVIEW_LOOP`.          |
| `question_bank_for_unit`   | Question bank for a unit       | `topic` (unit or standards), `grade`, `questions` (how many; default 20) | Asks for a SpartBoard question bank on the topic. Ends with `REVIEW_LOOP`.                                                                                                                          |
| `activity_wall_discussion` | Activity Wall for a discussion | `prompt` (the question for students), `grade`                            | Asks for a SpartBoard Activity Wall for the discussion. Ends with its own sentence: show me the prompt and settings and wait for my OK, then save once and tell me where to find it.                |
| `mini_app_for_practice`    | Mini-app for practice          | `skill` (what students practice), `grade`                                | Asks for a SpartBoard mini-app for practicing the skill. Ends with its own sentence: describe what the app will do and wait for my OK, then save once and tell me where to find it and what to try. |

Use the `line('Label', value)` helper for each argument, as the existing prompts do, so an empty argument adds nothing.

**Verify**: `pnpm -C functions run type-check` → exit 0.

### Step 2: Update the test

In `functions/src/mcp/pr4.test.ts`:

- rename the test to say nine prompts and extend the expected name list to the nine names in registration order;
- add assertions: `question_bank_for_unit` with `{ topic: 'Fractions', grade: '4' }` contains `REVIEW_LOOP`, `Fractions` and `Grade: 4`; `board_for_lesson` with no arguments returns a non-empty message that does not contain `REVIEW_LOOP`.

**Verify**: `pnpm -C functions exec vitest run src/mcp/pr4.test.ts` → all pass.

## Test plan

Covered by Step 2: the name list, argument substitution for one `REVIEW_LOOP` prompt, and the no-argument case for one prompt with its own ending. Model the new assertions on the existing `quiz_from_reading` ones in the same test.

## Done criteria

- [ ] `pnpm -C functions exec vitest run src/mcp/pr4.test.ts` exits 0
- [ ] `pnpm -C functions run type-check` exits 0
- [ ] `grep -c "server.registerPrompt(" functions/src/mcp/prompts.ts` prints `9`
- [ ] `git diff --name-only` lists only the in-scope files
- [ ] `plans/README.md` status row updated

## STOP conditions

- The excerpts in "Current state" do not match the code (for example, someone already added prompts).
- You find that one of the four tool families (boards, question banks, Activity Walls, mini-apps) is hidden from some connected teachers in `hiddenToolsFor` in `functions/src/mcp/tools.ts`. Leave that prompt out and report it.

## Maintenance notes

- When Writing tools (plan 028) are open to every teacher, add a `writing_assignment_from_prompt` starter here.
- If prompts ever need per-user filtering, `registerPrompts` would have to take the request context the way `registerTools(server, ctx)` does.
- A reviewer should read the four titles in Claude's "+" menu on dev; that menu is the only place they appear.
