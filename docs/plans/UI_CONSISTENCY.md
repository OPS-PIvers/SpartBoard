# UI consistency: ten recommendations

Goal: every screen follows the same few rules for badges, rows, dialogs, loading and page layout, because one shared piece does the work and a test guards it.

Audited 2026-12-24 at `dev-paul` `4b1314f` against ten recommendations Paul chose: no colored left borders, delete extra text, never nest modals, write plain copy, critique it then delete more, badges are for exceptions, no layout shift, make the full row clickable, study real apps, use one skeleton. Most findings come from reading code. Line numbers are hints.

## Decisions (Paul, 2026-12-24)

- **U1. Left borders are gone.** No colored or gray strip down the left of a card, row or quote. A strip that carried a category color becomes a tinted card (`categoryTint`). This replaces the earlier TalkingTool exception. The rail in the Activity Wall timeline layout stays, because the line is the timeline.
- **U2. Badges are for exceptions.** A badge shows only what needs attention: Paused, Needs answers, Overdue, Locked, Missing, Failed, Not saved. Normal states, counts, types and folders are plain gray text in the subtitle, or nothing.
- **U3. Live now** is a small green dot and plain text in the subtitle, still a button that opens the monitor.
- **U4. The full row opens the item.** Buttons, checkboxes and the menu keep their own action. A row with no main view stays unclickable.
- **U5. No working dialog over another.** A short yes or no confirm may sit on top. Pickers become a step in the same dialog. Editor tools (targets, rubric, stimulus, bank) open in one shared side panel. Results and the class editor become pages.
- **U6. One page frame** for teacher pages: Library, Gradebook, Analysis, Student Supports, Professional Learning, Teams, My Teams, Getting Started and Web tours. Admin Settings keeps its own side menu.
- **U7. Release.** Tag cleanup, clickable rows and layout shift fixes ship directly. The page frame, and results or the class editor as a page, ship behind a preview flag.
- **U8. Guards.** Tests block new nested dialogs, left borders and hand-made badges. Existing cases go in a baseline that only shrinks.
- **U9. Mockups first** for the page frame and the dialog replacements. Paul approved both on 2026-12-24 (PT-603): https://claude.ai/artifact/CXrr4ef1wmFw7s95gYrCGj
- **U10. Teams keeps two things the mockup dropped.** The "Newer results" line with Show latest stays. Members moves to the side menu and still shows who is online, which the green rings show today.
- **U11. Library folders** sit under their type in the side menu, in a list that collapses or stops at a limit. A long list never pushes the other types off the screen.
- **U12. The rubric panel** lists levels under each category. A button opens the full table, and the panel remembers which view was used last.
- **U13. Saving.** Targets, and the questions step in Assign, save as they change. Assign's Cancel still drops everything. A rubric saves only when it is complete, and the panel says what is missing until then.

## Order

| Step | Work                                                                                                                                                                                                                            | Item                        |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| 1    | Quick fixes: hidden page loader, Enter on library rows, loading buttons, messages over the settings panel, menu closing behind its dialogs, left borders                                                                        | done                        |
| 2    | Guards                                                                                                                                                                                                                          | AB-786                      |
| 3    | Badges                                                                                                                                                                                                                          | AB-787                      |
| 4    | Rows                                                                                                                                                                                                                            | AB-788                      |
| 5    | Layout shift                                                                                                                                                                                                                    | AB-789                      |
| 6    | Page frame and loading: `PageFrame`, Getting Started, My Teams, Web tours, Student Supports, Professional Learning, Gradebook, Analysis, Teams and Library are built behind `page-frame` (PT-611). Other loading spinners to go | AB-790                      |
| 7    | Dialogs                                                                                                                                                                                                                         | AB-791                      |
| 8    | Deletion pass                                                                                                                                                                                                                   | AB-792, after steps 3 and 6 |

## Findings: badges

Copy the plain colored words in `AssignedRow` and the gray subtitle on Rubrics rows.

| Where                                                                                                                                                                                                                            | Today                                                                       | Change                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `common/library/AssignmentArchiveCard.tsx` with `QuizManager`, `VideoActivityManager`, `MiniAppManager`                                                                                                                          | Live, Shared, Paused, Ended, Closed or Paper on every row                   | Badge for Paused. Live per U3                                                                       |
| `QuizManager.tsx` library cards, `common/library/LibraryItemCard.tsx`                                                                                                                                                            | Up to 4 or 5: Live now, Assigned, Results, Synced, District library, folder | Keep Needs answers, Review before assigning, Sync available. Assigned and Results become text links |
| `GuidedLearningManager`, `wallLibraryShared.ts`, `ProjectsManager`, `VideoActivityManager`                                                                                                                                       | Mode, Building, Shared, Open, Closed, counts                                | Plain text                                                                                          |
| `QuizResults.tsx` student row                                                                                                                                                                                                    | About 10 can stack                                                          | Keep warnings, Locked, Provisional. Level, version, Paper and Manual in one gray line               |
| `monitor/RosterParts.tsx` score, `assignmentsHub/AssignmentStatusChip.tsx`                                                                                                                                                       | A pill on every student                                                     | Bold number, plain status. Keep Skipped                                                             |
| `admin/access/AccessFeatureRow.tsx`, `admin/WidgetPermissionCardBody.tsx`                                                                                                                                                        | "All grades" on most rows                                                   | Show grades only when limited, as text                                                              |
| `admin/Organization/views/*`                                                                                                                                                                                                     | Active, Verified, role, building                                            | Badge for Invited, Pending, Inactive, Trial                                                         |
| `plc/assessments/PlcAssessmentList.tsx`, `plc/tabs/PlcAssignmentIndexRow.tsx`, PLC bodies                                                                                                                                        | Active, Synced, View only, In your library                                  | Plain text. Keep Paused                                                                             |
| `professionalLearning/learn/ModuleRow.tsx`                                                                                                                                                                                       | Four states                                                                 | Badge for Overdue                                                                                   |
| `admin/Announcements/Widget.tsx`, `classroomAddon/TeacherReviewRoute.tsx`, Video Activity `Results.tsx`, `QuizBanksTab.tsx`, `SidebarNavRow.tsx`, `HelpGuidesTab.tsx`, `MusicManager.tsx`, `DockSection.tsx`, `StudentCards.tsx` | Normal states, types, counts                                                | Plain text                                                                                          |

## Findings: rows

Copy `plc/assessments/PlcAssessmentList.tsx`: a real button with `after:absolute after:inset-0`, other controls at `relative z-10`. Keep each tour anchor on the button it is on.

- `common/library/AssignmentArchiveCard.tsx`: only Monitor or Results opens it.
- `monitor/RosterList.tsx`, `WritingMonitor.tsx`: only the eye icon opens Live view. Add `onOpen` to `RosterRow`.
- `MiniAppSubmissionsMonitor.tsx`, `CaseloadWorkView.tsx`: only the name or arrow expands.
- `layout/sidebar/SidebarClassRow.tsx`: only the pencil opens the class.
- `plc/tabs/PlcAssignmentIndexRow.tsx`, `plc/teams/data/DataOverviewSections.tsx`, `tours/web/WebTourList.tsx`, `ProjectsManager.tsx` runs, `ManageModules.tsx`, `CompletedList.tsx`, `StudentCards.tsx`.
- `LibraryItemCard` outside a sortable list has no keyboard way to open. The sortable one opens on Enter since step 1.

## Findings: layout shift

- **Selection bars.** The first tick pushes the list down, 60px in the Quiz library. `common/library/BulkActionBar.tsx` (10 users), `QuizResults.tsx`, `WritingResultsView.tsx`, `FlashcardResultsScreen.tsx`. Put the bar in the toolbar or header row.
- **Student quiz.** Pictures with no reserved space (`QuizStimulusView.tsx`, `passage/PassageBlocks.tsx`, `paper/StudentPaperCrop.tsx`, `paper/StudentPaperPages.tsx`), the math box arriving late (`QuizStudentApp.tsx`, `FibMultiBlankInput.tsx`), save errors and the word limit moving Submit (`QuizStudentApp.tsx`).
- **Assignments hub.** `AssignmentDetailPane.tsx` swaps the whole pane for four bars on each row click. Keep the header, load only the roster.
- **Quiz editor.** Banners in `QuizEditor.tsx` push questions down.
- **Buttons.** `EditorModalShell.tsx` Save, and about 25 `{busy && <Spinner/>}Label` buttons. Use `Button` with `isLoading`, which holds its width since step 1.
- **Smaller.** Agenda arriving late on `StudentLandingV2.tsx`, tab counts going from 0, bold on the selected row in `AssignedSplit.tsx`, the late Getting Started row in the menu.

## Findings: page frame and loading

- `PageHeader`, `PageNavRail` and `FullPageDialog` are shared, and `SupportPageShell` is the closest whole frame. Library, Gradebook and Analysis copy the header by hand. Teams has its own gradient header, Web tours its own dark bar with no way back, and My Teams and Getting Started have no bar.
- **Target,** built as `components/common/PageFrame.tsx`: `FullPageDialog` on slate-50, `PageHeader`, optional `PageNavRail`, a scrolling `main` with `px-4 py-5 md:px-8 pb-24`, a title row (h2 `text-xl`, search, primary button on the right), tabs under it, one empty state, and a `PageSkeleton` that matches the rail.
- About 188 page, dialog, list and widget bodies draw their own spinner. `PageSkeleton` needs a dark tone, an unpadded dialog layout and a container-scaled widget version before it can replace them.
- Worst sequences: Teams (three spinners), Library Quizzes (placeholder, spinner, text), the substitute portal, the student class page (placeholder in a different layout), Admin Settings tabs.

## Findings: dialogs

16 cases over ordinary dialogs and 7 over full-screen editors. The Modifications view in `assignStepper/AssignStepper.tsx` is the step pattern to copy.

- **Steps:** questions picker (`QuestionsMenu.tsx`), passwords (`QuizPasswordRows.tsx`), student picker (`AssignTargetingSection.tsx`), Set time (`HeldStudents.tsx`), PLC share from the hub and settings, routine editor in Admin, rubric in `GroupViewModal.tsx`, paper import target picker.
- **Side panel:** targets, rubric, stimulus, bank picker and previews in the Quiz, Writing, Project, Video Activity, Mini App, Flashcards and Guided Learning editors. The grader's rubric builder goes 4 deep (`FreeResponseGrader.tsx`, `RubricBuilderPanel.tsx`).
- **Pages:** the class editor (4 deep, 5 with the menu open: `RosterEditorModal.tsx`, `SidebarClasses.tsx`) and quiz results opened from the Gradebook or a PLC (`GradebookResultsModal.tsx`, `PlcAssignmentSessionModal.tsx`).
- **Menu:** the Classes and Teams dialogs still open over the main menu.
- Messages can still cover the Close button of a wide centered dialog on a small screen.

## Findings: extra text

Internal ids under widget names in Admin Settings, "Showing content for all buildings." and "Showing all grades." in Profile, zero counts in the menu, "Welcome! Board created", "Not started" beside "0 of 7 parts done" in a module, "please" in 26 English strings, and tinted icon tiles on every menu and library row.
