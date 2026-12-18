import type { AssignmentMode, QuizSessionMode, QuizWidgetKind } from '@/types';

export function getAssignmentWidgetKind(doc: {
  widgetKind?: QuizWidgetKind;
  sessionMode?: QuizSessionMode;
  mode?: AssignmentMode;
}): QuizWidgetKind {
  if (doc.widgetKind === 'quiz' || doc.widgetKind === 'review') {
    return doc.widgetKind;
  }
  if (doc.mode === 'view-only') return 'quiz';
  return doc.sessionMode === 'teacher' ||
    doc.sessionMode === 'auto' ||
    doc.sessionMode === 'game'
    ? 'review'
    : 'quiz';
}

export function isReviewGame(
  doc: Parameters<typeof getAssignmentWidgetKind>[0]
) {
  return getAssignmentWidgetKind(doc) === 'review';
}
