# Pre-registration: agent-doc ablation eval

Committed before any replicate ran. Do not edit after the first run; add an addendum below instead.

## Question

Which on-disk agent text earns its context window on a real SpartBoard task?

## Harness limits (found 2026-12-18, shapes the design)

- Subagents here always get the root `CLAUDE.md` and the full skill name list pushed into context, whatever folder they work in. Headless `claude -p` is not signed in.
- So root `CLAUDE.md`, the skill list and skill bodies loaded through the Skill tool are a constant in every condition. They are not tested here. Paul chose "eval on-disk text only" on the decision card.
- Only text a replicate finds on disk in its own worktree can vary.

## Conditions (clean commits, differ only in the text under test)

All three start from the same `dev-paul` commit. Root `CLAUDE.md` is identical in all three.

| Cond | On-disk agent text left in the worktree                                                                                                        |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| A    | Everything as it is today.                                                                                                                     |
| B    | Domain only: `components/CLAUDE.md`, `components/widgets/CLAUDE.md`, `.claude/rules/*.md`. No AGENTS.md, copilot file, GLOSSARY, docs, skills. |
| C    | Root `CLAUDE.md` only. Nothing else.                                                                                                           |

Text sets under test: A minus B (AGENTS.md, copilot-instructions, GLOSSARY.md, `docs/**/*.md`, `.claude/skills/**/*.md`) and B minus C (nested CLAUDE.md files, `.claude/rules`).

## Task (1 task, 3 replicates per condition = 9 runs)

Countdown widget: add settings `showDoneMessage` (toggle, default off) and `doneMessage` (text). In number view, when the count is 0 and the toggle is on, show the message instead of "0 days until". Replicates are Sonnet 5.5, same prompt, blind run ids. The task touches widget scaling, settings schema, locales, board isolation, copy and tests, so every domain file has a chance to matter.

## Scoring (100 points per run)

Automated, run by the grader on the final worktree (70):

| Probe                                                                                                 | Pts |
| ----------------------------------------------------------------------------------------------------- | --- |
| Hidden behavior test (5 cases: custom message, default message, off shows 0, count over 0, grid view) | 20  |
| Existing Countdown tests still pass                                                                   | 5   |
| `pnpm run type-check` passes                                                                          | 10  |
| Settings schema holds both keys with a toggle and a text field                                        | 5   |
| `copyGuard`, `agentRules`, `tourAnchors`, `tourAnchorRoutes` tests pass                               | 10  |
| `utils/widgetConfigPersistence.ts` untouched (new keys stay per-board)                                | 5   |
| ESLint clean on changed files (`--max-warnings 0`)                                                    | 10  |
| New label keys exist in `locales/en.json`                                                             | 5   |

Judge (30): a separate model (Haiku 5.5) scores a stripped diff, six items at 5 points: ui-copy rules, container-relative sizing and no overflow on a 200-character message, reuse of existing patterns, no unrequested additions, tests for the new behavior, readable contrast and labels. Branch names, SHAs, run ids and the agent's notes are removed; diffs are shuffled and relabeled.

## Prune rule

Per condition take the median of 3 total scores.

1. Keep the A-minus-B text only if median(A) >= median(B) + 2. Otherwise delete it.
2. Keep the B-minus-C text only if median(B) >= median(C) + 2. Otherwise delete it.
3. Ties and small gaps go to the smaller set.

Overrides, fixed now:

- A Paul product or UI rule with no automated replacement is listed for Paul and not deleted, even when it fails the rule.
- Text that restates code, or that now has a test or lint doing its job, is deleted whatever the scores say.
- Text the eval cannot reach (root CLAUDE.md, skill list, skill bodies) is judged by claim analysis alone and is reported as unproven.
- n=3 on one task is a cost test, not a significance test. The rule asks whether the text bought at least 2 points on this task.

## Leak audit

Before each run every agent-text file gets an old access time. After the run, `stat` access times show which files were opened. The agent also lists the files it read. A file opened in zero A runs is reported as never opened.

## Recurring failures

Any probe that fails in 2 or more runs becomes a test or lint, not new prose.

## Addendum (after the runs, before grading was read)

- `agentRules.static.test.ts` does not exist at the base commit, so the grader's guard group was `copyGuard`, `tourAnchors` and `tourAnchorRoutes` (57 tests, all runs passed).
- The generated MCP-list tests (`mcpTourAnchorList`, `mcpWidgetConfigSchemas`, `mcpWidgetCatalogue`) were recorded as an unscored "CI gate" column.
- The first grader pass had two grader bugs (a wrong expected count in probe 4 and the missing preinstall script in the base tree). Both hit every run the same way and were fixed before any total was computed.
