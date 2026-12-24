import { stripTagsOnce } from '@/utils/writingResponseState';
import type {
  QuizCountedChoices,
  QuizData,
  QuizOrderEntry,
  QuizQuestion,
  QuizResponseAnswer,
  QuizSection,
  QuizSessionBankSlot,
  QuizSessionSection,
} from '@/types';
import { NOT_CHOSEN, SECTION_SCORING, type SectionScoring } from '@/types';
import { sectionAward } from '@/utils/quizSectionScoring';

type SectionAnswer = Pick<
  QuizResponseAnswer,
  'questionId' | 'answer' | 'unresponded' | 'artifacts'
> &
  Partial<Pick<QuizResponseAnswer, 'paperTranscript'>>;

export function sessionSectionsFor(
  quiz: Pick<QuizData, 'questions'> &
    Partial<Pick<QuizData, 'order' | 'sections'>>,
  sessionSlots: readonly Pick<
    QuizSessionBankSlot,
    'id' | 'poolQuestionIds'
  >[] = []
): QuizSessionSection[] {
  const records = new Map((quiz.sections ?? []).map((s) => [s.id, s]));
  if (records.size === 0) return [];
  const questionIds = new Set(quiz.questions.map((q) => q.id));
  const groupOf = new Map(
    quiz.questions.flatMap((q) =>
      q.partGroup ? [[q.id, q.partGroup] as const] : []
    )
  );
  const pools = new Map(sessionSlots.map((s) => [s.id, s.poolQuestionIds]));
  const out: QuizSessionSection[] = [];
  const claimed = new Set<string>();
  let current: QuizSessionSection | null = null;
  const claim = (id: string) => {
    if (!current || claimed.has(id) || !questionIds.has(id)) return;
    claimed.add(id);
    current.questionIds.push(id);
  };
  for (const entry of quiz.order ?? []) {
    if (entry.kind === 'section') {
      const record = records.get(entry.id);
      current = record ? { ...cleanSection(record), questionIds: [] } : null;
      if (current) out.push(current);
    } else if (entry.kind === 'question') {
      claim(entry.id);
    } else {
      for (const id of pools.get(entry.id) ?? []) claim(id);
    }
  }
  return out
    .filter((s) => s.questionIds.length > 0)
    .map((s) => withCountInQuestions(withPartGroups(s, groupOf)));
}

export function countInWholeQuestions(
  count: number | undefined,
  questions: number,
  parts: number
): number | undefined {
  if (count === undefined || questions < 2) return count;
  if (count < questions || count >= parts) return count;
  const whole = Math.round((count * questions) / parts);
  return Math.min(Math.max(whole, 1), questions - 1);
}

function withCountInQuestions(section: QuizSessionSection): QuizSessionSection {
  const chooseCount = countInWholeQuestions(
    section.chooseCount,
    sectionChoices(section).length,
    section.questionIds.length
  );
  return chooseCount === section.chooseCount
    ? section
    : { ...section, chooseCount };
}

export function withCurrentParts(
  section: QuizSessionSection,
  questions: readonly Pick<QuizQuestion, 'id' | 'partGroup'>[]
): QuizSessionSection {
  const { partGroups, ...rest } = section;
  const groupOf = new Map(Object.entries(partGroups ?? {}));
  for (const q of questions) {
    if (q.partGroup) groupOf.set(q.id, q.partGroup);
    else groupOf.delete(q.id);
  }
  return withCountInQuestions(withPartGroups(rest, groupOf));
}

function withPartGroups(
  section: QuizSessionSection,
  groupOf: ReadonlyMap<string, string>
): QuizSessionSection {
  const sizes = new Map<string, number>();
  for (const id of section.questionIds) {
    const group = groupOf.get(id);
    if (group) sizes.set(group, (sizes.get(group) ?? 0) + 1);
  }
  const partGroups = Object.fromEntries(
    section.questionIds.flatMap((id) => {
      const group = groupOf.get(id);
      return group && (sizes.get(group) ?? 0) > 1 ? [[id, group]] : [];
    })
  );
  return Object.keys(partGroups).length > 0
    ? { ...section, partGroups }
    : section;
}

function cleanSection(section: QuizSection): QuizSection {
  const count = section.chooseCount;
  return {
    id: section.id,
    title: section.title.trim(),
    ...(section.directions?.trim()
      ? { directions: section.directions.trim() }
      : {}),
    ...(count !== undefined && Number.isInteger(count) && count > 0
      ? { chooseCount: count }
      : {}),
    ...(section.stopAfter === true ? { stopAfter: true } : {}),
    ...(section.keepOrder === true ? { keepOrder: true } : {}),
    ...(section.notScored === true ? { notScored: true } : {}),
    ...(sectionAward(section) > 0
      ? { awardPoints: sectionAward(section) }
      : {}),
  };
}

export function sectionOfQuestion(
  sections: readonly QuizSessionSection[] | undefined,
  questionId: string
): QuizSessionSection | undefined {
  return sections?.find((s) => s.questionIds.includes(questionId));
}

export function servedSectionQuestionIds(
  section: Pick<QuizSessionSection, 'questionIds'>,
  servedIds?: readonly string[]
): string[] {
  if (!servedIds || servedIds.length === 0) return [...section.questionIds];
  const served = new Set(servedIds);
  return section.questionIds.filter((id) => served.has(id));
}

export function sectionChoices(
  section: Pick<QuizSessionSection, 'questionIds' | 'partGroups'>,
  servedIds?: readonly string[]
): string[][] {
  const choices: string[][] = [];
  const byGroup = new Map<string, string[]>();
  for (const id of servedSectionQuestionIds(section, servedIds)) {
    const group = section.partGroups?.[id];
    const choice = group ? byGroup.get(group) : undefined;
    if (choice) {
      choice.push(id);
      continue;
    }
    const started = [id];
    if (group) byGroup.set(group, started);
    choices.push(started);
  }
  return choices;
}

export function effectiveChooseCount(
  section: QuizSessionSection,
  servedIds?: readonly string[]
): number | undefined {
  const total = sectionChoices(section, servedIds).length;
  const count = section.chooseCount;
  return count !== undefined && count < total ? count : undefined;
}

const hasContent = (answer: SectionAnswer): boolean => {
  if (answer.unresponded) return false;
  if (answer.paperTranscript === 'blank') return false;
  if (
    Array.isArray(answer.artifacts) &&
    answer.artifacts.some((a) => a?.uploadState !== 'failed')
  )
    return true;
  return stripTags(answer.answer ?? '').trim().length > 0;
};

const stripTags = (html: string): string => {
  let text = html;
  let prev;
  do {
    prev = text;
    text = stripTagsOnce(text, true);
  } while (text !== prev);
  return text;
};

export function isSectionAnswered(
  answers: readonly SectionAnswer[],
  questionId: string
): boolean {
  return answers.some((a) => a.questionId === questionId && hasContent(a));
}

function answeredChoices(
  choices: readonly string[][],
  answers: readonly SectionAnswer[]
): string[][] {
  return choices.filter((ids) =>
    ids.some((id) => isSectionAnswered(answers, id))
  );
}

export function chosenQuestionIds(
  section: QuizSessionSection,
  answers: readonly SectionAnswer[],
  servedIds?: readonly string[],
  picked?: readonly string[]
): string[] {
  const served = servedSectionQuestionIds(section, servedIds);
  const count = effectiveChooseCount(section, servedIds);
  if (count === undefined) return served;
  const choices = sectionChoices(section, servedIds);
  const chosen = new Set<string[]>();
  const add = (list: readonly string[][]) => {
    for (const choice of list) {
      if (chosen.size >= count) return;
      chosen.add(choice);
    }
  };
  const answered = answeredChoices(choices, answers);
  if (picked) {
    add(answered.filter((ids) => ids.some((id) => picked.includes(id))));
  }
  add(answered);
  add(choices);
  const kept = new Set([...chosen].flat());
  return served.filter((id) => kept.has(id));
}

export function pickedForSection(
  response: {
    countedChoices?: QuizCountedChoices;
    completedAttempts?: number;
  },
  sectionId: string
): string[] | undefined {
  const choices = response.countedChoices;
  if (!choices || choices.attempt !== (response.completedAttempts ?? 0)) {
    return undefined;
  }
  const bySection = choices.bySection;
  if (!bySection || !Object.hasOwn(bySection, sectionId)) return undefined;
  const ids: unknown = bySection[sectionId];
  if (!Array.isArray(ids) || ids.length === 0) return undefined;
  const list = ids.filter((id): id is string => typeof id === 'string');
  return list.length === ids.length ? list : undefined;
}

export function overAnsweredResponseSections(
  response: {
    answers?: readonly SectionAnswer[];
    servedQuestionIds?: readonly string[];
    status?: string;
  },
  sections: readonly QuizSessionSection[] | undefined
): {
  section: QuizSessionSection;
  count: number;
  answeredIds: string[];
  answeredPartIds: string[];
}[] {
  if (response.status !== 'completed') return [];
  const answers = response.answers ?? [];
  return (sections ?? []).flatMap((section) => {
    if (section.notScored) return [];
    const count = effectiveChooseCount(section, response.servedQuestionIds);
    if (count === undefined) return [];
    const choices = sectionChoices(section, response.servedQuestionIds).filter(
      (ids) =>
        answers.some(
          (a) =>
            ids.includes(a.questionId) &&
            (!a.unresponded || a.unresponded === 'passed') &&
            hasContent({ ...a, unresponded: undefined })
        )
    );
    return choices.length > count
      ? [
          {
            section,
            count,
            answeredIds: choices.map(([first]) => first),
            answeredPartIds: choices.flat(),
          },
        ]
      : [];
  });
}

export function notChosenQuestionIds(
  response: {
    answers?: readonly SectionAnswer[];
    servedQuestionIds?: readonly string[];
    status?: string;
    countedChoices?: QuizCountedChoices;
    completedAttempts?: number;
  },
  sections: readonly QuizSessionSection[] | undefined
): string[] {
  if (!sections?.some((s) => !!s.chooseCount || s.notScored)) return [];
  const answers = response.answers ?? [];
  return sections.flatMap((section) => {
    if (section.notScored)
      return servedSectionQuestionIds(section, response.servedQuestionIds);
    const count = effectiveChooseCount(section, response.servedQuestionIds);
    if (
      response.status !== 'completed' &&
      count !== undefined &&
      answeredChoices(
        sectionChoices(section, response.servedQuestionIds),
        answers
      ).length < count
    ) {
      return [];
    }
    const chosen = new Set(
      chosenQuestionIds(
        section,
        answers,
        response.servedQuestionIds,
        response.status === 'completed'
          ? pickedForSection(response, section.id)
          : undefined
      )
    );
    return servedSectionQuestionIds(section, response.servedQuestionIds).filter(
      (id) => !chosen.has(id)
    );
  });
}

export function withNotChosen<
  R extends {
    answers?: readonly SectionAnswer[];
    status?: string;
    servedQuestionIds?: readonly string[];
    countedChoices?: QuizCountedChoices;
    completedAttempts?: number;
    [NOT_CHOSEN]?: string[];
    [SECTION_SCORING]?: SectionScoring;
  },
>(
  responses: readonly R[],
  sections: readonly QuizSessionSection[] | undefined
): R[] {
  if (!sections?.some((s) => !!s.chooseCount || s.notScored))
    return responses as R[];
  return responses.map((r) => {
    const ids = notChosenQuestionIds(r, sections);
    const scoring = sectionScoringFor(r, sections);
    return ids.length > 0 || scoring
      ? {
          ...r,
          ...(ids.length > 0 ? { [NOT_CHOSEN]: ids } : {}),
          ...(scoring ? { [SECTION_SCORING]: scoring } : {}),
        }
      : r;
  });
}

export function notScoredSectionsOf(
  sections: readonly QuizSessionSection[] | undefined
): QuizSessionSection[] {
  return (sections ?? []).filter((s) => s.notScored === true);
}

export function sectionScoringFor(
  response: { servedQuestionIds?: readonly string[]; status?: string },
  sections: readonly QuizSessionSection[] | undefined
): SectionScoring | undefined {
  const notScored = notScoredSectionsOf(sections);
  if (notScored.length === 0) return undefined;
  return {
    notScored: notScored.flatMap((s) =>
      servedSectionQuestionIds(s, response.servedQuestionIds)
    ),
    award:
      response.status === 'completed'
        ? notScored.reduce((sum, s) => sum + sectionAward(s), 0)
        : 0,
  };
}

export function isCountedFor(
  response: {
    servedQuestionIds?: readonly string[];
    [NOT_CHOSEN]?: readonly string[];
  },
  questionId: string
): boolean {
  if (response[NOT_CHOSEN]?.includes(questionId)) return false;
  const served = response.servedQuestionIds;
  return !served || served.length === 0 || served.includes(questionId);
}

export function sectionAwareMaxPoints(
  questions: readonly { id: string; points?: number }[],
  sections: readonly QuizSessionSection[] | undefined
): number {
  const pts = (q: { points?: number }) => q.points ?? 1;
  const inCounted = new Map<string, QuizSessionSection>();
  for (const s of sections ?? []) {
    if (effectiveChooseCount(s) !== undefined) {
      for (const id of s.questionIds) inCounted.set(id, s);
    }
  }
  let total = (sections ?? []).reduce((sum, s) => sum + sectionAward(s), 0);
  const unscored = new Set(
    (sections ?? []).flatMap((s) => (s.notScored ? s.questionIds : []))
  );
  const bySection = new Map<QuizSessionSection, Map<string, number>>();
  for (const q of questions) {
    if (unscored.has(q.id)) continue;
    const section = inCounted.get(q.id);
    if (!section) {
      total += pts(q);
      continue;
    }
    const choices = bySection.get(section) ?? new Map<string, number>();
    const [choice] = sectionChoices(section).find((ids) =>
      ids.includes(q.id)
    ) ?? [q.id];
    choices.set(choice, (choices.get(choice) ?? 0) + pts(q));
    bySection.set(section, choices);
  }
  for (const [section, choices] of bySection) {
    total += [...choices.values()]
      .sort((a, b) => b - a)
      .slice(0, section.chooseCount)
      .reduce((a, b) => a + b, 0);
  }
  return total;
}

export interface SectionProgress {
  section: QuizSessionSection;
  total: number;
  required: number;
  answered: number;
}

export function sectionProgress(
  section: QuizSessionSection,
  answers: readonly SectionAnswer[],
  servedIds?: readonly string[]
): SectionProgress {
  const required = effectiveChooseCount(section, servedIds);
  const items =
    required === undefined
      ? servedSectionQuestionIds(section, servedIds).map((id) => [id])
      : sectionChoices(section, servedIds);
  return {
    section,
    total: items.length,
    required: required ?? items.length,
    answered: answeredChoices(items, answers).length,
  };
}

export function isLockedByChooseCount(
  sections: readonly QuizSessionSection[] | undefined,
  answers: readonly SectionAnswer[],
  questionId: string,
  servedIds?: readonly string[]
): boolean {
  const section = sectionOfQuestion(sections, questionId);
  if (!section) return false;
  const count = effectiveChooseCount(section, servedIds);
  if (count === undefined || isSectionAnswered(answers, questionId)) {
    return false;
  }
  const answered = answeredChoices(sectionChoices(section, servedIds), answers);
  return (
    answered.length >= count &&
    !answered.some((ids) => ids.includes(questionId))
  );
}

export function overAnsweredSections(
  sections: readonly QuizSessionSection[] | undefined,
  answeredIds: ReadonlySet<string>
): { section: QuizSessionSection; answered: number }[] {
  return (sections ?? []).flatMap((section) => {
    const count = effectiveChooseCount(section);
    if (count === undefined) return [];
    const answered = sectionChoices(section).filter((ids) =>
      ids.some((id) => answeredIds.has(id))
    ).length;
    return answered > count ? [{ section, answered }] : [];
  });
}

export function chooseLineFor(
  section: QuizSessionSection,
  servedIds?: readonly string[]
): string | null {
  const count = effectiveChooseCount(section, servedIds);
  const total = sectionChoices(section, servedIds).length;
  return count === undefined
    ? null
    : `Answer any ${count} of these ${total} questions.`;
}

export function shuffleWithinSections<T extends { id: string }>(
  questions: readonly T[],
  sections: readonly QuizSessionSection[] | undefined,
  shuffle: (items: T[], key: string) => T[]
): T[] {
  if (!sections || sections.length === 0) return shuffle([...questions], '');
  const groups: { key: string; items: T[] }[] = [];
  for (const q of questions) {
    const key = sectionOfQuestion(sections, q.id)?.id ?? '';
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(q);
    else groups.push({ key, items: [q] });
  }
  const kept = new Set(
    sections.filter((s) => s.keepOrder === true).map((s) => s.id)
  );
  return groups.flatMap((g, i) =>
    kept.has(g.key) ? g.items : shuffle(g.items, `${g.key}:${i}`)
  );
}

export function sectionQuestionCounts(
  order: readonly { kind: string; id: string }[],
  slotCounts: ReadonlyMap<string, number>,
  partGroupOf?: ReadonlyMap<string, string | undefined>
): Map<string, number> {
  const counts = new Map<string, number>();
  let current: string | null = null;
  let seen = new Set<string>();
  for (const entry of order) {
    if (entry.kind === 'section') {
      current = entry.id;
      counts.set(current, 0);
      seen = new Set();
    } else if (current) {
      const group =
        entry.kind === 'question' ? partGroupOf?.get(entry.id) : undefined;
      if (group && seen.has(group)) continue;
      if (group) seen.add(group);
      const add = entry.kind === 'slot' ? (slotCounts.get(entry.id) ?? 0) : 1;
      counts.set(current, (counts.get(current) ?? 0) + add);
    }
  }
  return counts;
}

export function sectionsForQuestions(
  quiz: Pick<QuizData, 'questions' | 'order' | 'sections'>
): Pick<QuizData, 'order' | 'sections'> {
  if (!quiz.sections?.length || !quiz.order) {
    return { order: quiz.order, sections: quiz.sections };
  }
  const kept = new Set(quiz.questions.map((q) => q.id));
  const order: QuizOrderEntry[] = [];
  let heading: QuizOrderEntry | null = null;
  for (const entry of quiz.order) {
    if (entry.kind === 'section') heading = entry;
    else if (entry.kind === 'slot' || kept.has(entry.id)) {
      if (heading) order.push(heading);
      heading = null;
      order.push(entry);
    }
  }
  const placed = new Set(
    order.filter((e) => e.kind === 'section').map((e) => e.id)
  );
  const sections = quiz.sections.filter((s) => placed.has(s.id));
  return {
    order:
      sections.length > 0 || order.some((e) => e.kind === 'slot')
        ? order
        : undefined,
    sections: sections.length > 0 ? sections : undefined,
  };
}
