- [ ] **PT-698 You: check a reopened student's time limit on dev** (live on prod since release 2027.01.01, behind the `quiz-time-limit` preview; #8460; automated tests only). The time limit now runs for a reopened student, as it does after Let in.
  1. On spartboard-dev, assign a quiz with a 10 minute time limit to a class. Open the class and have two test students start it. One submits and the other keeps working.
  2. Close the class and wait 2 minutes.
  3. Reopen it for only the student who was still working, with a closing time at least 30 minutes away.
  4. Compare the countdown on the student's screen with the time left for that student on the monitor. Both should say the same, and the 2 minutes the class was closed should not count.
  5. Let the countdown reach zero. The quiz should be submitted, and the other student should stay submitted.
