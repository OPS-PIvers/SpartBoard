# Agent-doc audit scorecard (2026-12-18)

Rule and design: [PREREGISTRATION.md](PREREGISTRATION.md), committed before any run. Claim table: [CLAIMS.md](CLAIMS.md). Raw per-run data: [eval-data.json](eval-data.json).

## Result

Nine Sonnet 5.5 replicates built the same Countdown "done message" change from clean worktrees. Judge: Haiku 5.5 on stripped, shuffled diffs. Automated probes were run on the final files.

| Cond | What was on disk                                                    | Totals (3 runs) | Median | Mean tokens/run |
| ---- | ------------------------------------------------------------------- | --------------- | ------ | --------------- |
| A    | Everything (AGENTS, GLOSSARY, 219 docs, skills, rules, nested docs) | 93, 92, 91      | **92** | 113.7K          |
| B    | Nested CLAUDE.md files and `.claude/rules` only                     | 92, 92, 83      | **92** | 106.1K          |
| C    | Root CLAUDE.md only                                                 | 93, 92, 94      | **93** | 110.7K          |

Prune rule applied: A over B needs +2 (got 0), B over C needs +2 (got -1). Both fail, so the smaller set wins. The nested CLAUDE.md files and `.claude/rules` were still kept in part under the Paul-rule override: most of their remaining text is Paul's UI, copy and product decisions with no automated replacement. Only their restated and now-tested lines were cut. The medians sit inside one point of each other.

Where text helped or hurt:

- Probes were 5/5 for every run: all nine ship working behavior. Extra text bought no correctness.
- B run 3 lost 10 points on a real type error (`'done'` is not a `GroupId`). That is noise on the rule side, not evidence that the nested docs hurt; the other two B runs were clean.
- Judge sizing score was 2/5 in seven of nine runs: no length cap on a 200-character message. Neither the rules nor the skills prompted a cap, and the runs that read the widget rules did no better.
- Run C3 scored best on sizing by reusing the widget's own `longestWordEm` helper, with no instruction files read.
- CI gate not in the score (generated MCP lists): 5 of 9 runs would fail CI (A 2 of 3, B 2 of 3, C 1 of 3, on the tour list or schema list). All were told to run only targeted checks. Converted below.

## Leak audit (what was actually opened)

The root `CLAUDE.md` and the 54-name skill list are in every subagent's context whatever its folder, so they could not be varied (Paul chose on-disk-only on the decision card). Access times were reset to 2000-01-01 before each run, and each agent also listed what it opened.

- Opened in most runs that had them: `.claude/rules/ui-copy.md` (6 of 6), `components/widgets/CLAUDE.md` (5 of 6), `changelog.d/README.md` (9 of 9, a file the root CLAUDE.md points to).
- `components/CLAUDE.md`: grepped in 3 of 6 runs.
- Never opened in any run: `AGENTS.md`, `GLOSSARY.md`, `.github/copilot-instructions.md`, `.impeccable.md`, all 12 skills, all 219 docs, `assignment-shells.md`, `storage-uploads.md`, `firestore-rules.md`, `plans.md`. Five runs show every file as opened because the agent ran a repo-wide grep; those runs are judged by the agent's own list, which matched the clean runs.
- Condition C runs read no instruction file except the changelog README and still scored as high.

## What was deleted or shrunk

- `AGENTS.md` 6,022 to 368 bytes, `.github/copilot-instructions.md` 2,831 to 213 bytes. Never opened. Mostly duplicates of CLAUDE.md or restated code; the verified-selector table restated e2e helpers. The few unique rules moved to `components/CLAUDE.md`.
- `components/widgets/CLAUDE.md` 7,905 to 3,948 bytes. Dropped the code samples and size tables; kept every rule.
- `components/CLAUDE.md`: removed the motion-library bullet (now a test), fixed a claim that named a test file that never existed, and took in the five AGENTS.md rules that were not duplicated elsewhere (shared components, Nexus doc, aria labels, eslint-disable, test conventions).

## What was converted to code

`tests/agentRules.static.test.ts` (new),:

| Prose rule                                                               | Now enforced by                                    |
| ------------------------------------------------------------------------ | -------------------------------------------------- |
| pnpm only                                                                | `preinstall` guard and a no-other-lockfile test    |
| No motion library without asking Paul                                    | test on package.json                               |
| No `@ts-ignore` / `@ts-nocheck`                                          | test (generated files exempt)                      |
| A widget is registered in tools, grade levels and the component registry | test (eight non-dock widgets listed)               |
| Release notes name no flag, Firestore path or internal                   | test on fragments and the newest 20 entries        |
| One shared `AudioContext`                                                | test, two existing exceptions listed               |
| Hover-revealed controls need `touch:opacity-100`                         | test with a baseline of 30 files that only shrinks |

Recurring failure from the eval turned into a check, not prose: `pnpm check:changed` now runs the three generated MCP-list tests when a widget settings schema, locales, `types.ts` or tour anchors change, and runs the app type-check when a widget settings schema changes.

## Held for Paul (failed the rule, not deleted)

These fail the pre-registered rule or the claim analysis, but they record Paul decisions or other code cites them. Say which to delete.

1. `GLOSSARY.md` (26.6 KB, never opened) and `docs/rich-response/briefs/GLOSSARY.md`.
2. `.claude/skills/new-widget` (46 KB) and `admin-widget-config` (16.7 KB): the `pauls-skills` plugin ships shorter, diverged copies (`spart-new-widget` 26 KB, `spart-widget-admin-config` 11 KB). The repo copies hold repo-only steps such as `pnpm run new-widget-settings`. Skill bodies could not be tested here.
3. The other repo skills (`gl-author` 379 KB with examples, `verify-spartboard`, `grade-widget`, `fix`, `ship` and the rest): never opened, but the eval cannot load skills.
4. `docs/**/*.md` (10.3 MB): never opened, but these are plans, ADRs, journals and runbooks that code comments cite, not instructions.
5. Paul rules that stay as prose because nothing checks them: the ui-copy word table (about 28 rows unguarded), no gradients, no visible support-staff marks, no dark-mode screenshots, Manual timing, Names "Last, First", dev-paul release flow.
6. Root `CLAUDE.md` (26.7 KB, 59 percent restated, enforced or duplicated by claim analysis) and the skill name list: unproven, because every subagent carries them. A clean test needs fresh signed-in sessions on `eval/*` branches.

## Limits

One task, three runs a cell, one judge model. The judge scored almost every run within 2 points of the others. The result says the extra on-disk text bought nothing measurable here, not that it never could.
