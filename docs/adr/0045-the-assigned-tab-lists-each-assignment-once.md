# The Assigned tab lists each assignment once, with its classes inside

Replaces the layout in [ADR 0018](0018-assigned-work-is-one-list-in-date-order.md). The Assigned tab lists each active assignment once, with one line per class inside it. Open, Monitor, Resume and Close sit on the class line because only those are per class. Anything for the whole assignment, such as Grade or Import, sits beside its title. Closed work that still needs grading or publishing sits under Grading. Every assignment is one tap further, under All quizzes in date order. An assignment opens to numbered steps (Take quiz, Grade, Publish scores) instead of a class picker with Students and Results views. We chose this because the single dated list, with two ways to view it and a second set of views inside each assignment, was still too much for non-technical staff. A version that opened on one class with a period switcher was tried and dropped on 2026-12-25: an assignment is shared by its classes, and the switcher hid it. Teachers had trouble finding their quiz, had too many choices, and couldn't tell what was left after class.

## Consequences

- Still true from 0018: an assignment has no status of its own, teachers see Open, Paused and Closed, and the bell reminder and make-up step prompt a teacher to close a class.
- No longer true from 0018: a card can move or leave the first screen when its classes open or close. All quizzes keeps the fixed date order.
- The "Move to Finished" that 0018 removed comes back as Dismiss, only to take a row out of Grading. It uses the stored `doneAt` and changes nothing for students.
- Bulk Select is not in this design. The `assigned-tab` design keeps it.
- Button color carries meaning: green opens or resumes for students, blue is the teacher's grading and publishing, and everything else is outlined. All row buttons are one width. This replaces 0018's amber and blue rule.
- The first `assignment-page` build is deleted, not kept as an option. The `assigned-tab` design stays until both flags retire together.
