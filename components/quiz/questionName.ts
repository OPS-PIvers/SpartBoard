import type { TFunction } from 'i18next';

export const questionName = (
  t: TFunction,
  row: { index: number; part?: string }
): string =>
  row.part
    ? t('quizItemParts.questionN', 'Question {{n}}, Part {{letter}}', {
        n: row.index + 1,
        letter: row.part,
      })
    : t('quizReview.questionN', 'Question {{n}}', { n: row.index + 1 });
