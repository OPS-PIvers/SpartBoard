# Board arranging: boards that look right without moving anything

Built 2027-01-01: #8493 (Auto text size), #8496 (arranging, sizes, self-check, guide, sample boards) and the PR that
moved this file (Connections). Left: Paul's review of the sizes, opening the two flags, and the `spartboard` skill's
wording (PT-706, PT-707).

Grilled and settled with Paul on 2027-01-01. Builds on `shipped/AI_BOARDS.md` and replaces its fixed
template zones (D9, D12).

## Problem

Claude built a board with a timer stretched across the top, small text in a wide empty middle and a
randomizer stretched across the bottom. The causes:

- `get_board_guide` lists zone ids with no sizes, and nothing says what shape or size a widget needs.
- A Text note stays at 18px (`min(18px, 9cqmin)`), however big its box is.
- Every widget shares one generic range in `config/widgetEnvelopes.ts` (150x100 minimum, 0.25 to 4 aspect).
- The picture Claude gets back shows only labelled boxes, so the board looked finished to it.

No snap layout gives the exact strips Paul saw, so how that board was made is unknown. A mock-up of
it with the real widgets looked as he described, and the closest template still had tiny text.

## Decisions

- **B1. Spartboard arranges.** Claude names the widgets and which matters most; the engine in
  `functions/src/shared/boardLayout/` picks places and sizes. Claude can still place one by hand.
- **B2. Auto text size.** A Text note can size its words to its box. Every new note starts on it, however
  it is added. Notes already on boards don't change, and picking a size turns Auto off.
- **B3. Fill, within limits.** Widgets grow until they reach their widest or tallest good shape, then the
  group is centered with even margins.
- **B4. One engine** behind boards Claude builds, Magic Layout and `tidy_board`. The snap zones teachers
  drag onto stay as they are.
- **B5. Adding to a full board** uses open space first, then resizes the board with every widget in roughly
  the same place. Locked and pinned widgets never move.
- **B6. Tidy** keeps who is left, right, above and below, lines up edges and gives each widget a good size.
- **B7. Templates suggest widgets only** and which one matters most. They stop fixing sizes.
- **B8. The teacher's words win.** "Timer across the top" is done as asked, the rest is arranged around it,
  and Claude adds one line if the result will look small or stretched.
- **B9. Widget sizes:** an agent measures every widget with the widget grader and drafts its good shapes,
  smallest readable size and share of the board. Paul reviews one page of pictures.
- **B10. Too many widgets:** Claude says which won't be readable before building and offers a second board
  or dropping the least important. It builds the crowded board if told to.
- **B11. Self-check:** the sketch draws note text at its real size, and `layout_check` flags widgets that are
  stretched, too small to read or mostly empty. No screenshot service.
- **B12. Content and look:** notes are a bold heading and a few short steps, background and note colors go
  together, and Claude offers to connect widgets that work together and sets that up only after a yes.
- **B13. Two preview flags:** `note-auto-text` and `board-arranging`, both on for admins and off for teachers.
- **B14. Done when** Paul has judged about 12 real requests, built before and after, on one page. They stay as
  automatic tests.

## Slices

1. **Auto text size** (`note-auto-text`). Built first; stands alone.
2. **Widget sizes.** Measure, draft into `functions/src/shared/boardLayout/widgetSizes.ts`, publish the
   review page. Can run beside slice 1.
3. **Arranging engine** (`board-arranging`) for `create_board`, `edit_board`, `tidy_board` and Magic Layout.
   Needs slice 2.
4. **Self-check.** Real text in the sketch and the new `layout_check` lines. Needs slices 1 and 2.
5. **Guide and skill.** `get_board_guide`, the connector instructions and the `spartboard` skill cover B1, B8,
   B10 and B12's notes and colors.
6. **Sample boards** page for Paul, kept as tests.
7. **Connections** from the connector. Writes board Connections (ADR 0002), not the old `timerEnd*` toggles.
