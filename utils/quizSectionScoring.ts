import {
  SECTION_SCORING,
  type QuizData,
  type QuizSection,
  type QuizSessionSection,
  type SectionScoring,
} from '@/types';

export const MAX_SECTION_AWARD = 100;

export function withoutNotScoredReveals<
  S extends {
    sections?: readonly QuizSessionSection[];
    revealedAnswers?: Record<string, string>;
  },
>(session: S): S {
  const hidden = (session.sections ?? []).flatMap((s) =>
    s.notScored ? s.questionIds : []
  );
  const revealed = session.revealedAnswers;
  if (!revealed || !hidden.some((id) => id in revealed)) return session;
  return {
    ...session,
    revealedAnswers: Object.fromEntries(
      Object.entries(revealed).filter(([id]) => !hidden.includes(id))
    ),
  };
}

interface SectionScored {
  [SECTION_SCORING]?: SectionScoring;
}

export function sectionAward(
  section: Pick<QuizSection, 'notScored' | 'awardPoints'>
): number {
  const award = section.awardPoints;
  return section.notScored === true &&
    typeof award === 'number' &&
    Number.isInteger(award) &&
    award > 0 &&
    award <= MAX_SECTION_AWARD
    ? award
    : 0;
}

export function awardFor(response: SectionScored): number {
  return response[SECTION_SCORING]?.award ?? 0;
}

export function isNotScoredFor(
  response: SectionScored,
  questionId: string
): boolean {
  return response[SECTION_SCORING]?.notScored.includes(questionId) === true;
}

export function hasNotScored(response: SectionScored): boolean {
  return (response[SECTION_SCORING]?.notScored.length ?? 0) > 0;
}

export function notScoredQuestionIds(
  quiz: Partial<Pick<QuizData, 'order' | 'sections'>>
): Set<string> {
  const out = new Set<string>();
  const notScored = new Set(
    (quiz.sections ?? []).filter((s) => s.notScored === true).map((s) => s.id)
  );
  if (notScored.size === 0) return out;
  let inside = false;
  for (const entry of quiz.order ?? []) {
    if (entry.kind === 'section') inside = notScored.has(entry.id);
    else if (entry.kind === 'question' && inside) out.add(entry.id);
  }
  return out;
}
