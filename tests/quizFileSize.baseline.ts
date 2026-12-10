// Line limits for tests/quizFileSize.test.ts (QUIZ_WIDGET_STRUCTURE.md D18): lower one when a move shrinks its file; raise one only with a reason on the line above.
export const QUIZ_FILE_LINE_LIMITS: Record<string, number> = {
  // AB-461: +2 for the bulk publish confirm hook (import and call).
  // Folder link: +1 to hand the quiz copy link to the folder share (shareQuiz and the bank loader).
  // Passage tools: +1 to pass the quiz-passage-tools flag into Student View.
  'components/widgets/QuizWidget/Widget.tsx': 5442,

  'components/widgets/QuizWidget/components/QuizManager.tsx': 4195,

  // PR 7587: +20 for the Absent hold on a first join (state lives in useAbsentHold).
  'hooks/useQuizSession.ts': 4465,

  // Passage tools: +12 to stamp the highlight and reading guide switches like the quote switch.
  'hooks/useQuizAssignments.ts': 3479,

  // Shared components: +41 from props one per line after moving raw buttons and labels onto Button and SectionLabel.
  // PR 7587: +3 for the shared Absent screen while the join waits.
  // Passage tools: +13 for the shared selection toolbar (state lives in useQuizPassageTools).
  'components/quiz/QuizStudentApp.tsx': 8436,

  // Shared components: +46 from props one per line after moving raw buttons and labels onto Button and SectionLabel.
  'components/widgets/QuizWidget/components/QuizResults.tsx': 5862,
};
