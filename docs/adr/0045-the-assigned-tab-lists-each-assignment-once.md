# The Assigned tab lists each assignment once, with its classes inside

Replaces the layout in [ADR 0018](0018-assigned-work-is-one-list-in-date-order.md). The Assigned tab is a plain list: one line per assignment, newest first, with its title and one short status. There are no buttons, sections or class switcher on it. An assignment opens to a page with one line per class and at most one button on each, Open or Monitor. A box at the top appears only when something is due for the whole assignment, such as Grade, Publish, Import or Copy link. Pause and Close are in Monitor, for the class on screen. Everything else is in the ⋯ menu.

We chose this because teachers had trouble finding their quiz, had too many choices, and couldn't tell what was left after class. Two versions were tried and dropped on 2026-12-25. One opened on a single class with a period switcher, which hid assignments shared by several classes. The other listed each assignment as a card with buttons for every class, which was a wall of buttons.

## Consequences

- Still true from 0018: one list in date order, rows never move, an assignment has no status of its own, teachers see Open, Paused and Closed, and the bell reminder and make-up step prompt a teacher to close a class.
- A teacher closes a class from Monitor or the bell reminder. A class with no per-class controls in its monitor keeps Pause and Close in the ⋯ menu, so it can always be closed.
- All six monitors need a Close button. `MonitorClose` adds it to the shared `PeriodBar`, only when `assignment-page` is on. The Quiz monitor has its own.
- Bulk Select is not in this design. The `assigned-tab` design keeps it.
- Button color carries meaning: green opens for students, blue is the teacher's grading and publishing, and everything else is outlined. All page buttons are one width. This replaces 0018's amber and blue rule.
- The first `assignment-page` build is deleted, not kept as an option. The `assigned-tab` design stays until both flags retire together.
