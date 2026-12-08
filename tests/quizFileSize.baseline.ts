// Line limits for tests/quizFileSize.test.ts (QUIZ_WIDGET_STRUCTURE.md D18): lower one when a move shrinks its file; raise one only with a reason on the line above.
export const QUIZ_FILE_LINE_LIMITS: Record<string, number> = {
  'components/widgets/QuizWidget/Widget.tsx': 5438,

  'components/widgets/QuizWidget/components/QuizManager.tsx': 4195,

  'hooks/useQuizSession.ts': 4445,

  'hooks/useQuizAssignments.ts': 3467,

  'components/quiz/QuizStudentApp.tsx': 8379,

  'components/widgets/QuizWidget/components/QuizResults.tsx': 5816,
};
