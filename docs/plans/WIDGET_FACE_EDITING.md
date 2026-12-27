# Edit content on the widget

Goal: a teacher changes the words, times and links on a widget where they sit on the board, without opening the settings drawer and without changing what a tap does.

Settled with Paul on 2026-12-24 in a grill-me session. Flag: `widget-face-edit` (starts at Admin).

## Starting facts

Five patterns existed: Note (type in it), Tasks (a pencil that is always visible), Random groups (pencil or double-click), Scoreboard (click the name, `scoreboard-face-edit`) and Need / Do / Put / Then (select, then edit, `need-do-put-then-redesign`). Everything else needed the drawer. Boards containing each widget, of 566 on prod on 2026-10-05 (`docs/widget-rubric/usage.json`): Embed 121, Links 39, Specialist Schedule 33, Schedule 32, Stations 5, Poll 4, Countdown 3, Reveal 0.

## Decisions

- **F1. Select, then edit.** Nothing extra shows until the widget is selected. Then plain text is click-to-edit and tappable tiles or rows show a pencil.
- **F2. Selecting never changes a tap.** Links still open and rows still check off while the widget is selected.
- **F3. Fields.** One piece of text edits in place. An item with several fields opens a popover beside it with its fields and Delete.
- **F4. Saving.** Enter, Done or clicking away saves. Escape cancels.
- **F5. Depth.** Edit, add and delete. Colors, icons, images, reordering and behavior stay in the drawer.
- **F6. Delete** happens right away with an Undo toast. Undo puts the item back in its place and never writes to another board.
- **F7. Locked, view-only and substitute boards** show no edit controls. Need / Do / Put / Then changes to match on a locked widget.
- **F7a.** Only an admin starter pack can lock a widget. Teachers have Pin, which stops a widget from moving. A pinned widget can still be edited.
- **F8. Empty widgets** show Add (or a paste box on Embed) without being selected first, unless F7 applies.
- **F9. Schedule.** A change goes into the schedule itself, for every day it runs, and the popover names those days. Add offers "Today only" (`oneOffDate`).
- **F10. Specialist Schedule.** Editing changes the item where it lives. Add defaults to the rotation day shown, with a Repeats menu for daily or weekly. On a non-school day it defaults to weekly.
- **F11. Embed.** Paste box when empty, then an Edit link pencil in the existing toolbar. Code embeds are still edited in the drawer.
- **F12. Tasks, Random and Scoreboard** move to F1. Tasks also gets F6.
- **F13. One flag** covers Links, Embed, Schedule, Specialist Schedule, Stations, Countdown, Tasks, Random and Scoreboard. It replaces `scoreboard-face-edit` (PT-479).
- **F15. Selecting never moves the content.** Add floats just outside the widget (`FloatingControls` with `hug`), below it or beside it when there is no room. A maximized widget shows no Add, because nothing is outside it. Paul asked for this on 2026-12-24 after seeing the Links clips.
- **F14. Poll and Reveal** come later under their own flag, if still wanted.

## Shared pieces

In `components/widgets/faceEdit/`: `useWidgetFaceEdit` (F1, F7), `InlineText` (click-to-edit text), `EditPencil`, `FaceActionButton`, `useOpenItem`, `ItemEditPopover` (F3, F4), `FloatingControls` (F15) and `useListFaceEdit` (add, patch, and delete with Undo, always against the latest saved list). Flag off renders the widget as before.

## Slices

1. Shared pieces and Links. **Built.**
2. Embed, Countdown and Stations. **Built.**
3. Schedule and Specialist Schedule. **Built.**
4. Tasks, Random, Scoreboard and the Need / Do / Put / Then lock, with `scoreboard-face-edit` retired. **Built.** The flag can open after Paul's prod test (PT-565).

## Known limits

Deleting a link or a station on the widget leaves its image in the teacher's Drive, because Undo may need it. The drawer still deletes the image.
