- [ ] **PT-451 🤖 Release 2026.12.11b prod checks.** Two checks after the release:
  1. #7690 gives every multi-class Scheduled assign its own class rows, for every assignment kind, with no bell schedule needed. Quiz and bell-schedule assigns already worked this way. Assign a Video Activity to two classes as Scheduled and have one student join.
  2. #7692 removed the grader anchors `quiz-grading.full-credit` and `quiz-grading.no-credit`. Paste to an agent:

  > Read-only on prod: list live tours whose steps target `quiz-grading.full-credit` or `quiz-grading.no-credit`. Report tour names and step numbers only.
