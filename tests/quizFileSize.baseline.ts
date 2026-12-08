// Line limits for tests/quizFileSize.test.ts (QUIZ_WIDGET_STRUCTURE.md D18): lower one when a move shrinks its file; raise one only with a reason on the line above.
export const QUIZ_FILE_LINE_LIMITS: Record<string, number> = {
  // AB-461: +2 for the bulk publish confirm hook (import and call).
  'components/widgets/QuizWidget/Widget.tsx': 5440,

  'components/widgets/QuizWidget/components/QuizManager.tsx': 4195,

  'hooks/useQuizSession.ts': 4445,

  'hooks/useQuizAssignments.ts': 3467,

  // Shared components: +41 from props one per line after moving raw buttons and labels onto Button and SectionLabel.
  'components/quiz/QuizStudentApp.tsx': 8420,

  // Shared components: +46 from props one per line after moving raw buttons and labels onto Button and SectionLabel.
  'components/widgets/QuizWidget/components/QuizResults.tsx': 5862,
};
