// Line limits for tests/quizFileSize.test.ts (QUIZ_WIDGET_STRUCTURE.md D18): lower one when a move shrinks its file; raise one only with a reason on the line above.
export const QUIZ_FILE_LINE_LIMITS: Record<string, number> = {
  // AB-461: +2 for the bulk publish confirm hook (import and call).
  // Folder link: +1 to hand the quiz copy link to the folder share (shareQuiz and the bank loader).
  // Passage tools: +1 to pass the quiz-passage-tools flag into Student View.
  // Grade from monitor: +6 to wire useGradeFromMonitor into the results and monitor views.
  // Preview passage tools: +6 to pass the quiz-passage-tools flag into Preview.
  // Preview written answers: +1 to pass the quiz-stimulus-quotes flag into Preview.
  // Export quiz: +5 to wire useQuizExport (menu, dialog) into the widget.
  'components/widgets/QuizWidget/Widget.tsx': 5460,

  // Export quiz: +5 for the onExport prop and its menu row from useQuizExport.
  // Quiz passwords: +23 for the password state, reset and stepper props (rows live in QuizPasswordRows).
  'components/widgets/QuizWidget/components/QuizManager.tsx': 4223,

  // PR 7587: +20 for the Absent hold on a first join (state lives in useAbsentHold).
  // Quiz passwords: +6 to stop a join that still needs the password.
  'hooks/useQuizSession.ts': 4471,

  // Passage tools: +5 to read the quiz-passage-tools flag and stamp the tools on new sessions.
  // Second district: +5 to stamp the district on new sessions and shares.
  'hooks/useQuizAssignments.ts': 3477,

  // Shared components: +41 from props one per line after moving raw buttons and labels onto Button and SectionLabel.
  // PR 7587: +3 for the shared Absent screen while the join waits.
  // Passage tools: +13 for the shared selection toolbar (state lives in useQuizPassageTools).
  // Quiz navigation: +27 to keep unsaved edits on a skip, stop Next and the timeout at a Stop, and lock jumps while saving.
  // Second district: +3 to stamp the session's district on student uploads.
  // Quiz passwords: +50 to show the password screen and retry the join (screen lives in QuizPasswordScreen).
  // Student results link: +3 to open a submitted attempt read-only (logic lives in utils/quizResultsLink.ts).
  'components/quiz/QuizStudentApp.tsx': 8515,

  // Shared components: +46 from props one per line after moving raw buttons and labels onto Button and SectionLabel.
  'components/widgets/QuizWidget/components/QuizResults.tsx': 5862,
};
