# Library page: every library and assigned work on one page

Approved by Paul 2026-12-07 (option B of the rubric-home prototypes, PR #7435). Flag `library-page` (admin preview, `afterLaunch: 'retire'`). Route `/library`, opened from the sidebar menu.

## Decisions

- **L1. One sidebar Library page.** Sections in a left nav (a top row on phones): Rubrics, Assigned, then each library type. Rubrics shipped in #7435.
- **L2. Everything opened from the Library page opens as a page in it**, with a back arrow to the list, never a modal (Paul, Dec 7). Shared editors get a page mode, as `RubricTableModal` has `asPage`. Inside widgets and the grader they stay modals.
- **L3. Back goes where the teacher came from.** The header arrow and browser back return to the board with the sidebar open when the page was opened from the sidebar (`LIBRARY_FROM_SIDEBAR` history state). An item open in a section closes on browser back (`useLibraryPageItem`).
- **L4. Assigned replaces the Assignments hub** once Paul has tried it. Until then the hub stays where it is.
- **L5. No new support-only widgets.** Rubrics and assigned work live here, not in a Rubric or Assignments widget.

## How a section is built

- One `components/libraryPage/<Kind>Section.tsx`, one entry in `SECTIONS` in `LibraryPage.tsx`.
- Reuse the widget's own library list (`LibraryShell`, `LibraryGrid`, `LibraryItemCard`, its hooks and delete policy). Never copy it.
- Pass `pageTitle` to the manager's `LibraryShell`: a white title row with the section name replaces the widget's tab bar.
- Open items with `useLibraryPageItem`, inside a `fixed inset-0 z-modal` page like `RubricsSection`.
- Assignment kinds reuse the Quiz shared shells for monitor, Live view, results and grader (`.claude/rules/assignment-shells.md`).
- Every new control gets a tour anchor; the section's files go on the `board.library-page` surface.
- A section with fixtures goes on `/library-page-dev` for screenshots.

## Slices

Each runs in its own thread from `dev-paul`. `SECTIONS` is the one shared line: on a conflict, merge `dev-paul` and keep every entry.

1. **Assigned.** Every kind's assigned work in one list (reuse `components/common/library/assigned/` and the hub's `HubAssignedList`), rows open the assignment page as a page. `/library?section=assigned` opens it directly.
2. **Quizzes and question banks.** Built: one Quiz widget run on the page (`QuizzesSection`, `LocalWidgetConfigScope`), both nav entries driving its Library and Question banks views. A section whose manager needs its widget's whole wiring reuses it this way.
3. **Video Activities.**
4. **Guided Learning.**
5. **Flashcards.**
6. **Mini Apps.**
7. **Activity Walls.**
8. **Writing and Projects.**
