export const QUIZ_FILE_LINE_LIMITS: Record<string, number> = {
  'components/widgets/QuizWidget/Widget.tsx': 1102,

  'components/widgets/QuizWidget/components/QuizManager.tsx': 3574,

  'hooks/useQuizSession.ts': 2877,

  'hooks/useQuizAssignments.ts': 3004,

  // Shared components: +41 from props one per line after moving raw buttons and labels onto Button and SectionLabel.
  // PR 7587: +3 for the shared Absent screen while the join waits.
  // Passage tools: +13 for the shared selection toolbar (state lives in useQuizPassageTools).
  // Quiz navigation: +27 to keep unsaved edits on a skip, stop Next and the timeout at a Stop, and lock jumps while saving.
  // Second district: +3 to stamp the session's district on student uploads.
  // Quiz passwords: +50 to show the password screen and retry the join (screen lives in QuizPasswordScreen).
  // Student results link: +3 to open a submitted attempt read-only (logic lives in utils/quizResultsLink.ts).
  'components/quiz/QuizStudentApp.tsx': 8515,

  'components/widgets/QuizWidget/components/QuizResults.tsx': 5862,
};
