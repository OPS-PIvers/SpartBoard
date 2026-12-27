import type { QuizSessionSection } from '@/types';
import { sectionAward } from '@/utils/quizSectionScoring';
import { formatScore } from '@/utils/formatScore';

export interface SectionSubtotal {
  id: string;
  title: string;
  earned: number;
  max: number;
  state: 'scored' | 'ungraded' | 'notScored';
}

export interface SubtotalItem {
  questionId: string;
  earned: number;
  max: number;
  ungraded: boolean;
}

const REST_ID = '';
const REST_TITLE = 'Other questions';

export function subtotalSections(
  sections: readonly QuizSessionSection[] | undefined,
  featureOn: boolean
): readonly QuizSessionSection[] | undefined {
  return featureOn || sections?.some((s) => s.notScored === true)
    ? sections
    : undefined;
}

export function sectionSubtotalTitles(
  sections: readonly QuizSessionSection[] | undefined,
  questionIds: readonly string[]
): { id: string; title: string }[] {
  if (!sections || sections.length < 2) return [];
  const inSection = new Set(sections.flatMap((s) => s.questionIds));
  return [
    ...(questionIds.some((id) => !inSection.has(id))
      ? [{ id: REST_ID, title: REST_TITLE }]
      : []),
    ...sections.map((s, i) => ({
      id: s.id,
      title: s.title?.trim() ? s.title.trim() : `Section ${i + 1}`,
    })),
  ];
}

export function sectionSubtotals(
  sections: readonly QuizSessionSection[] | undefined,
  items: readonly SubtotalItem[],
  submitted: boolean
): SectionSubtotal[] {
  const byId = new Map((sections ?? []).map((s) => [s.id, s]));
  const sectionOf = new Map(
    (sections ?? []).flatMap((s) =>
      s.questionIds.map((id) => [id, s.id] as const)
    )
  );
  return sectionSubtotalTitles(
    sections,
    items.map((i) => i.questionId)
  ).flatMap(({ id, title }): SectionSubtotal[] => {
    const own = items.filter(
      (i) => (sectionOf.get(i.questionId) ?? REST_ID) === id
    );
    const section = byId.get(id);
    if (section?.notScored) {
      const award = submitted ? sectionAward(section) : 0;
      if (own.length === 0 && award === 0) return [];
      return [
        {
          id,
          title,
          earned: award,
          max: award,
          state: award > 0 ? 'scored' : 'notScored',
        },
      ];
    }
    if (own.length === 0) return [];
    return [
      {
        id,
        title,
        earned: own.reduce((sum, i) => sum + i.earned, 0),
        max: own.reduce((sum, i) => sum + i.max, 0),
        state: own.some((i) => i.ungraded) ? 'ungraded' : 'scored',
      },
    ];
  });
}

export function sectionSubtotalScore(subtotal: SectionSubtotal): string {
  if (subtotal.state === 'notScored') return 'Not scored';
  if (subtotal.state === 'ungraded') return 'Ungraded';
  return `${formatScore(subtotal.earned)}/${formatScore(subtotal.max)}`;
}
