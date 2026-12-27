import type { QuizWidgetController } from '../controller/useQuizWidgetController';

type PendingHandoff = QuizWidgetController['imports']['pendingHandoff'];

export type QuizImportScreenId =
  'schoology' | 'bankCartridge' | 'quizCartridge' | 'bank' | 'quiz';

export function importHandoffFor(
  controller: QuizWidgetController
): PendingHandoff {
  const { view } = controller;
  const { bankImportOpen, pendingHandoff } = controller.imports;
  const { editingBank } = controller.bankLibrary;
  const { editingQuiz } = controller.editor;
  return pendingHandoff &&
    view === 'manager' &&
    !editingQuiz &&
    !editingBank &&
    !bankImportOpen
    ? pendingHandoff
    : null;
}

export function openImportScreen(
  controller: QuizWidgetController
): QuizImportScreenId | null {
  const { schoologyReviewOpen, bankCartridge, quizCartridge, bankImportOpen } =
    controller.imports;
  const importHandoff = importHandoffFor(controller);
  if (schoologyReviewOpen && controller.can.canImportFromSchoology)
    return 'schoology';
  if (bankCartridge) return 'bankCartridge';
  if (quizCartridge) return 'quizCartridge';
  if (bankImportOpen || importHandoff?.target === 'questionBank') return 'bank';
  if (controller.view === 'import' || importHandoff?.target === 'quiz')
    return 'quiz';
  return null;
}

export function sharedImportDepsOf(controller: QuizWidgetController) {
  const { isReview, ensureGoogleScope } = controller;
  const { canUseQuizAi } = controller.can;

  const { importFromSheet, importFromCSV, createQuizTemplate } =
    controller.quizLibrary;

  const { pickSheet } = controller.pickers;

  return {
    importFromSheet,
    importFromCSV,
    createQuizTemplate: async (token?: string | null) =>
      createQuizTemplate(token),
    ensureDriveScope: () =>
      ensureGoogleScope('drive.file', { interactive: true }),
    pickSheet,
    canUseAi: canUseQuizAi,
    aiTimeLimits: isReview,
  };
}
