# Analysis: what to reteach, and who

Status: shipped to dev-paul 2026-12-09 (#7618, #7623, #7621, #7624, #7625, #7626, landed by #7627) behind the admin-only `analysis` preview flag. Grilled and settled with Paul 2026-12-09 (grill-with-docs, cloud). Revised the same day: it opens on an Overview, not the reteach list (D6, D14, D18). Terms (Analysis, Reteach group, Course, Class, Score, Student team) are in [`GLOSSARY.md`](../../../GLOSSARY.md). Decision records: [ADR 0021](../../adr/0021-analysis-stands-apart-from-the-gradebook.md) and [ADR 0022](../../adr/0022-the-proficiency-scale-belongs-to-the-course.md).

## 1. Intent

Give teachers one private page of charts that shows how their students are doing across assignments, by Course, Class, student and standard or learning target, and opens on an Overview the teacher slices by Class, assignment, student and standard.

Most of the machinery exists: the Gradebook's Data analysis tab ([`shipped/GRADEBOOK.md`](GRADEBOOK.md) D26 to D32), its student view, its charts (`components/gradebook/charts/`, `analysis/`) and the server-built score index (`grade_index`, `functions/src/gradebookCore.ts`). The Gradebook is admin-only preview (PT-50) and Paul hasn't decided whether SpartBoard should have one at all. Analysis must stand on its own so it can be judged without the Gradebook, and so it helps answer whether the Gradebook is wanted.

Non-goals for v1:

- Teams, Support staff or admins seeing Analysis. Each needs its own privacy rules; cross-teacher comparison stays in the anonymized PLC data pages.
- PIN-roster Classes (see D7).
- Tagging Rubric criteria with standards (later, its own plan; D10).
- CSV or Sheets export (stays with the Gradebook).
- A board widget. Boards are projected to the class.

## 2. Decisions

### Where it lives

- **D1. A full page, not a widget.** `/analysis`, opened from the sidebar's Workspace section right after Library. It uses the RouteHost overlay pattern (`StudentSupportsRouteHost`, `GradebookRouteHost`). Private to the teacher; a widget would put student scores on the classroom screen.
- **D2. One view, two doors.** The Gradebook's Data analysis tab renders the same Analysis view. There is one implementation of the cards and charts, moved out of `components/gradebook/analysis/` into a shared home both routes mount.
- **D3. The Gradebook tab is renamed "Analysis"** (header reads Grades | Analysis). Help, tours and release notes say Analysis everywhere; update the tour anchor labels in `config/tourAnchors.ts`.
- **D4. Its own preview flag, `analysis`**, separate from `gradebook`: `GlobalFeature` id, `FEATURE_DEFAULTS` entry (`defaultAccessLevel: 'admin'`, `defaultEnabled: true`, `missingDocPublic: false`, `stage: 'preview'`, `afterLaunch: 'keep'`), and `functions/src/featureMissingDoc.ts`. Analysis works with the Gradebook off. With both on, the tab shows the view; with only `gradebook` on, the tab keeps working as today.
- **D5. Only the Class's own teacher sees it.** Same scope as GRADEBOOK D32: never another teacher's students.

### Scope and data

- **D6. It opens on All my Classes**, every time. The filter bar narrows it to a Course (its linked sections combined) or a Class. Cards that read a whole-selection standards level (Progress over time) wait for a Course or Class, since mixed subjects don't add up; per-standard cards show every standard, each on its own row. Compare classes stays for side by side. Until Course linking ships (`COURSE_AND_AGENDA.md`), each Class is a Course of one.
- **D7. PIN-roster Classes are left out of v1**, with a one-line note in the picker. The score index never stores PIN responses (`studentUidFor` in `functions/src/gradebook/gradeIndex.ts`), and they can't be matched across assignments. Revisit if PIN-roster teachers ask.
- **D8. The numbers come from the score index** (`grade_index`, with `targetEvidence`). This needs the index switch (`admin_settings/gradebook_index.enabled`) on in prod and PT-61's backfill run, even while the Gradebook stays off (PT-435).
- **D9. Each piece of work counts at its Score**: auto-graded percent, replaced by a Score the teacher typed or a rubric grade, as Results shows it. Every submitted attempt counts, whether its Class is Open or Closed; an assignment still Open is marked as still coming in. Unpublished Scores count (the page is the teacher's own).
- **D10. Standards evidence.** Quiz, video activity and guided learning questions count through their own targets tags (`QuestionTargetTag`). Flashcards, projects, writing and mini-apps count when the whole assignment is tagged: from Analysis's assignment list, and from a Standards field in the assign step for those kinds. Both write the same stored column tag the Gradebook uses (GRADEBOOK D29, `gradebook_columns/{sessionId}.targets`), so the index needs no new shape. Rubric criterion tagging is later, in its own plan.

### Levels

- **D11. Analysis owns the proficiency setting, per Course** ([ADR 0022](../../adr/0022-the-proficiency-scale-belongs-to-the-course.md)). A Course (or unlinked Class) keeps a scale (district, a PLC's `masteryCutoffs`, or custom level names and two cutoffs) and a Combine evidence method (mean, most recent, highest, decaying average; default decaying average). It starts from the district scale (Admin Settings, default Proficient 80, Approaching 60). PLC targets read their PLC's scale.
- **D12. The Gradebook reads the same setting.** Its settings configuration no longer holds a scale or method; the settings modal shows the Course's setting read-only with a link to change it in Analysis. A student's level never disagrees between the two places. This replaces the scale half of GRADEBOOK D16 and D17.
- **D13. Seed, then drop.** On first read, each Course's setting is seeded from the scale its Classes' gradebook configuration used (district scale if none or mixed). Only admins have configurations today (preview flag), so this is a one-time client-side seed, not a migration script.

### The page

- **D14. It opens on an Overview of arrangeable cards.** The card library from GRADEBOOK D27 (show, hide, reorder, saved per teacher). Default layout: Levels by standard (one bar per standard, share at each level; click to slice to it) and Progress over time (D17). In the library but off by default: headline numbers, Reteach, score distribution, missing work, assignment averages, Explore. Reteach is a card: standards ranked by how many students are below the top level, each with its Reteach group.
- **D15. A Reteach group is every student below the top level** on that standard. Actions: Save as a Student team on the Class roster (roster groups, so the Randomizer, seating and assign pickers can use it), and click a name to open that student.
- **D16. One student.** Reuses the Gradebook's student view (GRADEBOOK D26). Cards that need the Gradebook (overall grade, what-if calculator, categories) appear only when `gradebook` is on.
- **D17. Progress over time** per standard is a stacked area of the share of the Course or Class at each level, one point per assessment date; growth reads as the top band widening. The student view has the per-student version.
- **D18. One filter bar drives every card**: Course or Class, assignments (multi-pick), students or Student teams, standard or target, activity type, date range and grading period (admin building periods, GRADEBOOK D18). Category appears only with the Gradebook on. Clicking a mark (a bar, a student, a standard) adds it as a filter, and every card animates to the new numbers (D19).
- **D19. Motion: enter and morph.** Bars and lines draw in on first load and change smoothly when the teacher switches Course, Class, standard or dates, so they can see what moved. No looping or decorative motion. Respects `prefers-reduced-motion`. Use the `dataviz` and `animate` skills when building.
- **D20. Print only** in v1: a print layout of the current view, names included.
- **D21. Every new control gets a tour anchor** (`tourAttr`, `config/tourAnchors.ts`, `config/tourSurfaces/`); on-screen words go through the `ui-copy` skill.

## 3. Build phases

1. **Separate the view from the Gradebook.** Move the analysis cards, charts and math to a shared home; `/analysis` RouteHost and sidebar item behind `analysis`; the Gradebook tab mounts the same view and is renamed Analysis. Filter bar (All my Classes first; Course of one until linking ships); card library with the default Overview layout; PIN Classes noted and skipped.
2. **Course proficiency setting.** Store and edit per Course; seed from gradebook configurations; the Gradebook settings modal reads it read-only. Update `utils/gradebook` level math to take the Course setting.
3. **Levels by standard and Reteach cards.** Level bars, click-to-filter, ranking, Reteach groups, Save as Student team, open a student (shared student view with grade cards hidden when the Gradebook is off).
4. **Whole-assignment tagging.** Tag from Analysis's assignment list and from the assign step for flashcards, projects, writing and mini-apps.
5. **Progress over time and motion.** Level-share area chart (Course, Class, student), enter and morph transitions across the page, reduced-motion path.
6. **Print layout.**

Prod prerequisites (Paul): PT-435, turn the score index switch on in prod; then PT-61, the backfill.

### PRs, order and model

Each phase is one PR into `integration/analysis`, cut from `dev-paul`. When all six have merged there, one PR takes `integration/analysis` into `dev-paul` (CLAUDE.md, sliced work). Order:

- **First, in parallel:** PR 1 and PR 4. PR 4 touches the targets picker, the assign step and column tags, none of which PR 1 moves.
- **Then:** PR 2, which changes the level math that PR 1 moves.
- **Then:** PR 3, then PR 5 (both change the same cards). PR 6 can run beside PR 5.

The model is the cheapest one that gets each PR right the first time. A redo costs more than the price gap. Prices per million tokens, input / output: Fable 5.2 $8 / $40, Opus 5.5 $4 / $20, Sonnet 5.5 $2 / $10, Haiku 5.5 $0.10 / $0.50.

| PR  | Phase                        | Model      | Effort | Why                                                                                                                                                                 |
| --- | ---------------------------- | ---------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Separate view from Gradebook | Opus 5.5   | medium | Moves shared code that a live preview feature uses, adds a route, a flag (three registries) and tour anchors. A missed import or gate breaks the Gradebook quietly. |
| 2   | Course proficiency setting   | Opus 5.5   | medium | New stored setting, Firestore rules under the size budget, a seed from old configurations, and the Gradebook reading it. Mistakes here change students' levels.     |
| 3   | Levels by standard, Reteach  | Sonnet 5.5 | high   | Cards on math and charts that exist after PR 1 and 2; saving a Student team reuses roster groups.                                                                   |
| 4   | Whole-assignment tagging     | Sonnet 5.5 | high   | Reuses the targets picker and the existing column tag in two places; the pattern is already in the Gradebook header popover.                                        |
| 5   | Progress over time, motion   | Opus 5.5   | medium | Chart and motion quality is the point of the feature and Sonnet's first pass needs more redo here.                                                                  |
| 6   | Print layout                 | Sonnet 5.5 | high   | Print CSS for cards that already exist.                                                                                                                             |
| —   | Integration PR review        | Opus 5.5   | medium | One adversarial read of the whole branch before it reaches `dev-paul`.                                                                                              |

Two settings only: Opus 5.5 at medium, or Sonnet 5.5 at high.

- **Not Fable 5.2:** twice Opus's price, and nothing here needs it. Use it only if an Opus PR fails review twice.
- **Haiku 5.5 only for read-only search subagents** (finding call sites, listing anchors). Not for writing: this repo's rules (flags, tour anchors, ui-copy, comment length) are too dense for it to get right the first time.

## 4. Release

Ships behind `analysis` at admin level. The PR says so, with the path to open it: Admin Settings > Access > Previews > Analysis > set to Public. Paul tests it in prod on his own Classes, then opens it. Its What's New entry is written when the flag opens.
