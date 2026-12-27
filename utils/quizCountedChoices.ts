import type {
  QuizCountedChoices,
  QuizData,
  QuizQuestion,
  QuizResponse,
  QuizResponseAnswer,
  QuizSection,
  QuizSessionSection,
} from '@/types';
import { stableStringify } from '@/utils/stableStringify';
import { sectionAward } from '@/utils/quizSectionScoring';
import {
  notChosenQuestionIds,
  overAnsweredResponseSections,
  sectionChoices,
  withCurrentParts,
} from '@/utils/quizSections';

export function restorePassedAnswers(
  response: Pick<
    QuizResponse,
    'answers' | 'countedChoices' | 'completedAttempts' | 'status'
  >
): QuizResponseAnswer[] | null {
  if (response.status !== 'completed') return null;
  const current = response.countedChoices;
  if (current?.attempt !== (response.completedAttempts ?? 0)) return null;
  const revived = new Set(current.revived ?? []);
  if (revived.size === 0) return null;
  return (response.answers ?? []).map((a) =>
    revived.has(a.questionId) ? { ...a, unresponded: 'passed' as const } : a
  );
}

export function countedChoicesPatch(
  response: Pick<
    QuizResponse,
    | 'answers'
    | 'servedQuestionIds'
    | 'status'
    | 'countedChoices'
    | 'completedAttempts'
  >,
  sections: readonly QuizSessionSection[] | undefined,
  sectionId: string,
  picked: readonly string[] | null
): {
  countedChoices: QuizCountedChoices | null;
  answers: QuizResponseAnswer[];
} | null {
  const over = overAnsweredResponseSections(response, sections).find(
    (o) => o.section.id === sectionId
  );
  if (!over) return null;
  const attempt = response.completedAttempts ?? 0;
  const current =
    response.countedChoices?.attempt === attempt
      ? response.countedChoices
      : undefined;
  const kept = { ...(current?.bySection ?? {}) };
  delete kept[sectionId];
  let ids: string[] = [];
  if (picked !== null) {
    ids = over.answeredIds.filter((id) => picked.includes(id));
    if (ids.length !== over.count || new Set(picked).size !== ids.length) {
      return null;
    }
  }
  const inSection = new Set(over.section.questionIds);
  const pickedSet = new Set(
    sectionChoices(over.section, response.servedQuestionIds)
      .filter((choice) => choice.some((id) => ids.includes(id)))
      .flat()
  );
  const revived = new Set(current?.revived ?? []);
  const answers = (response.answers ?? []).map((a) => {
    if (!inSection.has(a.questionId)) return a;
    if (pickedSet.has(a.questionId) && a.unresponded === 'passed') {
      revived.add(a.questionId);
      const { unresponded: _passed, ...rest } = a;
      void _passed;
      return rest;
    }
    if (!pickedSet.has(a.questionId) && revived.has(a.questionId)) {
      revived.delete(a.questionId);
      return { ...a, unresponded: 'passed' as const };
    }
    return a;
  });
  const bySection = picked === null ? kept : { ...kept, [sectionId]: ids };
  const empty = Object.keys(bySection).length === 0 && revived.size === 0;
  return {
    countedChoices: empty
      ? null
      : {
          attempt,
          bySection,
          ...(revived.size > 0 ? { revived: [...revived] } : {}),
        },
    answers,
  };
}

export function sectionsWithTeacherPick(
  response: Pick<QuizResponse, 'countedChoices' | 'completedAttempts'>
): string[] {
  const choices = response.countedChoices;
  if (!choices || choices.attempt !== (response.completedAttempts ?? 0)) {
    return [];
  }
  return Object.keys(choices.bySection ?? {});
}

export type SaveCountedChoices = (
  responseKey: string,
  sectionId: string,
  picked: string[] | null
) => Promise<void>;

export function countedChoiceSections(
  response: Pick<
    QuizResponse,
    | 'answers'
    | 'servedQuestionIds'
    | 'status'
    | 'countedChoices'
    | 'completedAttempts'
  >,
  sections: readonly QuizSessionSection[] | undefined,
  questions: readonly { id: string; text: string }[]
): {
  sectionId: string;
  title: string;
  count: number;
  options: { questionId: string; number: number; text: string }[];
  counted: string[];
  teacherPicked: boolean;
}[] {
  const numberOf = new Map(questions.map((q, i) => [q.id, i + 1]));
  const textOf = new Map(questions.map((q) => [q.id, q.text]));
  const notChosen = new Set(notChosenQuestionIds(response, sections));
  const picked = new Set(sectionsWithTeacherPick(response));
  return overAnsweredResponseSections(response, sections).map((o) => ({
    sectionId: o.section.id,
    title: o.section.title,
    count: o.count,
    options: o.answeredIds.map((id) => ({
      questionId: id,
      number: numberOf.get(id) ?? 0,
      text: textOf.get(id) ?? '',
    })),
    counted: o.answeredIds.filter((id) => !notChosen.has(id)),
    teacherPicked: picked.has(o.section.id),
  }));
}

export type SectionRuleChange = Partial<
  Pick<QuizSection, 'chooseCount' | 'notScored' | 'awardPoints'>
>;

export type SectionRuleChanges = ReadonlyMap<string, SectionRuleChange>;

export function sectionRuleChanges(
  before: Pick<QuizData, 'sections'> | null | undefined,
  after: Pick<QuizData, 'sections'> | null | undefined
): Map<string, SectionRuleChange> {
  const out = new Map<string, SectionRuleChange>();
  const old = new Map((before?.sections ?? []).map((s) => [s.id, s]));
  for (const s of after?.sections ?? []) {
    const prev = old.get(s.id);
    if (!prev) continue;
    const change: SectionRuleChange = {};
    if (prev.chooseCount !== s.chooseCount) change.chooseCount = s.chooseCount;
    const scoringChanged = (prev.notScored === true) !== (s.notScored === true);
    if (scoringChanged) change.notScored = s.notScored === true;
    if (scoringChanged || sectionAward(prev) !== sectionAward(s))
      change.awardPoints = sectionAward(s);
    if (Object.keys(change).length > 0) out.set(s.id, change);
  }
  return out;
}

export function changesSectionScoring(changes: SectionRuleChanges): boolean {
  return [...changes.values()].some(
    (c) => 'notScored' in c || 'awardPoints' in c
  );
}

export function sectionsWithRules(
  sections: readonly QuizSessionSection[] | undefined,
  changes: SectionRuleChanges,
  questions: readonly Pick<QuizQuestion, 'id' | 'partGroup'>[]
): QuizSessionSection[] | null {
  let changed = false;
  const next = (sections ?? []).map((s) => {
    const change = changes.get(s.id);
    if (!change) return s;
    const { chooseCount, notScored, awardPoints, ...rest } = s;
    const wanted = { chooseCount, notScored, awardPoints, ...change };
    const want = wanted.chooseCount;
    const count =
      want !== undefined && Number.isInteger(want) && want > 0
        ? want
        : undefined;
    const award = sectionAward(wanted);
    const updated: QuizSessionSection = {
      ...rest,
      ...(count === undefined ? {} : { chooseCount: count }),
      ...(wanted.notScored === true ? { notScored: true } : {}),
      ...(award > 0 ? { awardPoints: award } : {}),
    };
    const ruled =
      'chooseCount' in change && count !== undefined
        ? withCurrentParts(updated, questions)
        : updated;
    if (
      ruled.chooseCount === chooseCount &&
      stableStringify(ruled.partGroups) === stableStringify(s.partGroups) &&
      (wanted.notScored === true) === (notScored === true) &&
      award === sectionAward(s)
    )
      return s;
    changed = true;
    return ruled;
  });
  return changed ? next : null;
}
