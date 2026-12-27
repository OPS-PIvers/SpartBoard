# Implementation plans

Written by the improve skill on 2026-12-24, against commit `06edf1874`
(`dev-paul`). Each executor: read the whole plan first, honor its STOP
conditions, and update your row when done.

The numbering is the recommended order. No plan depends on another, and no two
edit the same file, so they can run in parallel as separate PRs into `dev-paul`.

| Plan                                                       | Title                                                                | Priority | Effort | Executor       | Depends on | Status |
| ---------------------------------------------------------- | -------------------------------------------------------------------- | -------- | ------ | -------------- | ---------- | ------ |
| [001](001-class-list-saves-cannot-lose-students.md)        | Class list saves can't silently lose students                        | P1       | M      | Opus at medium | none       | DONE   |
| [002](002-video-activity-student-score-matches-teacher.md) | Students see the same Video Activity percent as their teacher        | P1       | S      | Sonnet at high | none       | DONE   |
| [003](003-extension-benchmark-runs-only-when-needed.md)    | The extension benchmark runs only when its inputs change             | P2       | S      | Sonnet at high | none       | DONE   |
| [004](004-account-deletion-stops-when-files-remain.md)     | Account deletion stops and can be retried when files weren't deleted | P2       | S      | Sonnet at high | none       | DONE   |
| [005](005-writing-log-purge-remembers-failures.md)         | The yearly writing-log purge remembers failures between nights       | P2       | S      | Sonnet at high | none       | DONE   |

Status values: TODO, IN PROGRESS, DONE, BLOCKED (with a reason), REJECTED (with a reason).

All five are bug fixes or internal tooling, so none needs a feature flag.

## Confirmed but not planned

Each was checked in the code. None was selected this round.

- **Google Tasks duplicates**: turning sync off deletes the item map but leaves the tasks, so turning it on again adds every open item twice (`functions/src/googleTasks.ts:547`).
- **Mini App "I'm Done"** gives no message when the save fails (`components/miniApp/MiniAppStudentApp.tsx:814`).
- **Student pages load all of `en.json`**, 72 KB gzipped, mostly staff text (`i18n/index.ts:5`).
- **No tests** import `functions/src/supportStaff/purge.ts`, `functions/src/plAttempts.ts`, `functions/src/plEvents.ts` or `hooks/useStudentPause.ts`. Tests only mock `hooks/useDistrictLibraryAdmin.ts`.
- **The board loads importers, Help and tour code up front** (`components/layout/DashboardView.tsx:30`, `:48`, `:106`).
- **SMART Notebook autosaves can overlap** and write back an older page link (`components/widgets/SmartNotebook/Widget.tsx:548`). Whether the page then fails to load is unproven.
- **`docs/ADMIN_SETUP.md`**: its rules deploy goes to production by default (`:23`), its `useAuth` import path is wrong (`:85`), and its login alert filters on the wrong log type (`:181`).
- **16 modules nothing in the app imports**, about 1,970 lines, including `components/plc/teams/notes/NotesDocsPage.tsx`. `components/admin/StarterPackConfigModal.tsx` was deleted 2026-12-25.
- **Analytics rescans all boards and all `ai_usage` rows for each district** (`functions/src/adminAnalyticsCompute.ts:308`, `:542`). Cheap with one district.

## Feature options raised

- Undo a Claude edit from Settings, reusing the connector's restore.
- Class summaries for Flashcards and Guided Learning through the connector.
- CSV export for Flashcards and Video Activities.

## Considered and rejected

- **Paging the assignment lists**: saves roughly $12 a year in reads and risks breaking lookups of older assignments by id.
- **Replacing `fluent-ffmpeg`**: it works, and the swap risks the student recording archives.
- **Question bank delete order** (Drive file first): the same order quizzes use.
- **Transaction for LTI launch context**: the lost entry comes back on the next launch.
- **`generateWithAI` reading its model config after the charge**: that read handles its own errors, so a teacher can't be left charged.

## Not audited

Most of `AuthContext.tsx`, `QuizStudentApp.tsx`, the gradebook and quiz import;
parts of `DashboardContext.tsx`; several `functions/src/mcp/` tools; and
`firestore.rules` and `storage.rules` beyond targeted searches.
