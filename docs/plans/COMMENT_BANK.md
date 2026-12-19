# Comment bank

Goal: a teacher keeps one reusable set of named comments ("Passive voice", "Word choice", "Clarity") and puts them on highlighted passages of any written, spoken or paper answer, across every assignment, alongside the rubric criterion chips that exist today. The items need not match the rubric.

Settled with Paul on 2026-12-16 in a grill-me session (all 20 decisions below). One PR. Supersedes the "A saved comment bank" non-goal in [WRITING_ASSIGNMENT.md](WRITING_ASSIGNMENT.md).

**Code references** were taken at `dev-paul` `36e42527`. Symbol names are authoritative; line numbers are hints.

## Starting facts

- **Highlights already take a comment and rubric chips.** `WrittenAnswerAnnotation` (`types.ts`) has `highlightColor` (yellow, green, pink, blue), `comment` and `rubricCriteria: { criterionId, name }[]`. Typed answers, audio timestamp notes and whiteboard notes all use it (`AnnotatedResponseView`, `TimedNotesList`, `WhiteboardAnnotatedResponseView`).
- **The rubric chip rule.** `utils/rubricStrandTags.ts` keeps chips in rubric order, shows the live name while the criterion exists and the saved `name` after it is gone (`strandLabel`). `FreeResponseGrader` counts highlights per criterion and walks them on click.
- **Students already see chips.** `RubricStrandPills` renders on published feedback (`ResponsePlaybackCard`, `WhiteboardPlaybackCard`, `QuizStudentApp`).
- **Paper markup has saved comments.** Up to 30 plain strings (`QUIZ_MARKUP_COMMENTS_MAX`) in the profile's `savedWidgetPresets.quiz.markupComments`, read by `components/quiz/paper/markup/useSavedMarkupComments.ts` and offered on paper `pin` items (`PaperMarkupItem`, `comment` up to `PAPER_MARKUP_MAX_COMMENT_CHARS` = 500).
- **The Library has a section rail.** `components/libraryPage/LibraryPage.tsx` lists sections, Rubrics first.
- **Owner collections under `/users/{userId}`** are allowlisted by name in the shared `match /{coll}/{collDocId}` (`firestore.rules`, the `coll in [...]` lines).

## Decisions

### What it is

- **C1. An item** is a name (required, 40 characters max) plus optional comment text (500 max, the paper cap) and an optional highlight colour from the existing four.
- **C2. Groups.** Items may sit in an optional named group ("Writing style"); the picker shows groups as headings and ungrouped items on their own. Caps: 200 items, 20 groups.
- **C3. One bank per teacher**, used by every assignment kind that grades through the shared grader (Quiz, Writing, Video Activity, Guided Learning, Flashcards, Mini Apps and any later `AssignmentKind`).
- **C4. Name and place.** "Comment bank": its own Library section directly under Rubrics, for adding, renaming, recolouring, grouping, reordering and deleting.

### Grading

- **G1. Picker.** A highlight's popover gets a searchable Comment bank picker beside the rubric chips. A highlight can carry several bank items and rubric criteria together.
- **G2. Text is copied.** Applying an item with text copies it into the highlight's `comment` (appended if one is already typed). The teacher can tailor it; later bank edits never change saved or published feedback.
- **G3. Colour.** Applying an item with a colour sets that colour on a fresh highlight; the teacher can still change it.
- **G4. Save from a comment.** Under a highlight's typed comment, "Save to Comment bank" asks for a name (prefilled from the first words) and an optional group, saves the item and puts its chip on the highlight.
- **G5. Overall feedback.** A Comment bank button on the whole-response feedback box inserts an item's text at the cursor. No chip.
- **G6. Counts.** The grader counts highlights per bank item on the response and walks them on click, as it does for rubric criteria. A class-wide tally is a later Analysis card, not this PR.
- **G7. Surfaces.** Typed highlights, audio timestamp notes, whiteboard notes and paper pins all take bank chips.

### Data

- **D1. On a highlight:** `WrittenAnswerAnnotation.bankComments?: { itemId: string; name: string }[]`, mirroring `rubricCriteria` and omitted when empty. Paper `pin` items gain the same optional field.
- **D2. Renames and deletes** follow the rubric chip rule: live name while the item exists, the saved `name` after it is deleted. Deleting never touches past feedback.
- **D3. Students** see bank chips next to the rubric chips wherever `RubricStrandPills` shows today.
- **D4. Storage.** One doc per teacher, `users/{uid}/comment_bank/bank`: `{ groups: { id, name }[], items: { id, name, text?, color?, groupId? }[] }`, array order is display order. Loaded only when the grader or the Library section opens, never with the profile. 200 × 500 characters stays near 100 KB.
- **D5. Rules.** Add `comment_bank` to the owner `read, write` + `ownsUserTeacher` allowlist line in `firestore.rules`. Size caps are enforced in the client.
- **D6. Sharing.** Personal only. PLC sharing and importing a colleague's bank are later work.

### Release

- **R1. Flag.** New `GlobalFeature` `comment-bank` in `config/featureDefaults.ts`: `defaultAccessLevel: 'admin'`, `defaultEnabled: true`, `missingDocPublic: false`, `stage: 'preview'`, `afterLaunch: 'retire'`; add it to `functions/src/featureMissingDoc.ts`. Every entry point checks `canAccessFeature('comment-bank')`.
- **R2. Paper snippets.** Flag off: paper grading keeps `markupComments` exactly as today. Flag on: the first load with no bank doc copies each snippet into the bank as an ungrouped item (name from its first words, text the whole snippet), and paper pins read the bank from then on. `markupComments` is left in place until the flag retires.
- **R3. Empty bank.** The Library section and picker offer "Add starter comments", which adds a "Writing" group of names only: Passive voice, Word choice, Clarity, Wordiness, Run-on. Nothing is added automatically.

## Work (one PR)

1. Types: `bankComments` on `WrittenAnswerAnnotation` and paper `pin`; bank doc type and caps in `types.ts`.
2. `hooks/useCommentBank.ts`: load, save, caps, R2 migration, starter set. Pure helpers (toggle, label, name-from-text) in `utils/commentBank.ts`, modelled on `utils/rubricStrandTags.ts`.
3. Rules allowlist (D5) and a rules test.
4. Grader: picker and "Save to Comment bank" in the shared annotation popover (`AnnotatedResponseView`, `TimedNotesList`, whiteboard view), counts and walking in `FreeResponseGrader`, insert button on overall feedback, paper pins via `useSavedMarkupComments` reading the bank when flagged.
5. Student view: bank chips beside `RubricStrandPills`.
6. Library: `components/libraryPage/CommentBankSection.tsx` and the rail entry, gated.
7. Flag (R1), tour anchors for every new control (`config/tourAnchors.ts`), copy through the `ui-copy` skill.
8. PR description names the flag, its admin start and the path to open it: Admin Settings > Access > Previews > Comment bank > Public. The changelog fragment waits for the flag to open.
