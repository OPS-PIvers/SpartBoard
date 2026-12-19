# Assigned work is one list in date order

Replaces [ADR 0011](0011-an-assignment-has-no-status-of-its-own.md)'s Active and Finished. An assignment still has no status of its own: each Class is Open, Paused or Closed. But the Assigned list no longer sorts or groups assignments by anything derived from those states. It is one list, newest assignment first, and a row never moves when a Class opens, closes or is graded. We chose this over Active and Finished sections, and over groups named by status, because teachers testing them couldn't find the quiz they had just used: it had moved to another section, and they had to tell apart words that read as synonyms (Open and Ready, Closed and Finished). With rows fixed in date order, what needs the teacher comes to them instead: a row shows a button only when something is due now, and a reminder card appears on the board when a Class's bell rings while an assignment is still open for it. Decided 2026-12-03; the plan is [ASSIGNED_LIST_AND_PAGE.md](../plans/ASSIGNED_LIST_AND_PAGE.md).

## Consequences

- There is no Finished state, section or "Move to Finished". An assignment whose Classes are all Closed is closed, whatever is left to grade or publish; its row says what is left.
- Teachers see three status words: Open, Paused, Closed. A Class not opened yet shows when it opens, not a status.
- Closing a Class is prompted by the bell (or, with no bell schedule, the next time a board opens), not tracked as a state, so a quiz left open by mistake is caught without a status to read.
- Finding work is done with filters (Class, and Show: Open now, To grade, To publish), which keep the date order.
- The stored overall status is still kept in step for the PLC list, the substitute portal and My Assignments, as 0011 said.
- Amended 2026-12-14: a filled button still means "due now" (amber Resume or Close, blue Grade or Open), but an Open Class row also keeps an outlined Monitor button so the way to student progress is always visible. A Class row also shows its status as a pill, not a word on its own line.
- Ships behind its own preview flag, `assignment-page`, beside 0011's `assigned-tab` design until both retire together.
