import { stripTagsOnce } from './shared/writingResponseState';

export interface ChooseSection {
  id?: string;
  chooseCount?: number;
  notScored?: boolean;
  awardPoints?: number;
  questionIds: string[];
  partGroups?: Record<string, string>;
}

export function sectionAward(
  section: Pick<ChooseSection, 'notScored' | 'awardPoints'>
): number {
  const award = section.awardPoints;
  return section.notScored === true &&
    typeof award === 'number' &&
    Number.isInteger(award) &&
    award > 0 &&
    award <= 100
    ? award
    : 0;
}

export function sectionsAward(
  sections: readonly ChooseSection[] | undefined
): number {
  return (sections ?? []).reduce((sum, s) => sum + sectionAward(s), 0);
}

export function notScoredIds(
  sections: readonly ChooseSection[] | undefined
): Set<string> {
  return new Set(
    (sections ?? []).flatMap((s) => (s.notScored ? s.questionIds : []))
  );
}

export function hasNothingScored(session: {
  sections?: unknown;
  publicQuestions?: unknown;
}): boolean {
  const sections = parseChooseSections(session.sections);
  const unscored = notScoredIds(sections);
  if (unscored.size === 0 || sectionsAward(sections) > 0) return false;
  const questions = Array.isArray(session.publicQuestions)
    ? (session.publicQuestions as { id?: unknown }[])
    : [];
  return (
    questions.length > 0 &&
    questions.every((q) => typeof q?.id === 'string' && unscored.has(q.id))
  );
}

export interface SectionAnswer {
  questionId: string;
  answer?: string;
  unresponded?: unknown;
  paperTranscript?: unknown;
  artifacts?: unknown;
}

export function parseChooseSections(raw: unknown): ChooseSection[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((s): ChooseSection[] => {
    if (typeof s !== 'object' || s === null) return [];
    const r = s as Record<string, unknown>;
    const ids = Array.isArray(r.questionIds)
      ? r.questionIds.filter((id): id is string => typeof id === 'string')
      : [];
    const count =
      typeof r.chooseCount === 'number' &&
      Number.isInteger(r.chooseCount) &&
      r.chooseCount > 0
        ? r.chooseCount
        : undefined;
    return ids.length > 0
      ? [
          {
            ...(typeof r.id === 'string' ? { id: r.id } : {}),
            questionIds: ids,
            ...(count ? { chooseCount: count } : {}),
            ...parsePartGroups(r.partGroups, ids),
            ...(r.notScored === true ? { notScored: true } : {}),
            ...(r.notScored === true && typeof r.awardPoints === 'number'
              ? { awardPoints: r.awardPoints }
              : {}),
          },
        ]
      : [];
  });
}

export function parsePartGroups(
  raw: unknown,
  ids: readonly string[]
): Pick<ChooseSection, 'partGroups'> {
  if (typeof raw !== 'object' || raw === null) return {};
  const groups = raw as Record<string, unknown>;
  const kept = ids.flatMap((id) => {
    const group = Object.hasOwn(groups, id) ? groups[id] : undefined;
    return typeof group === 'string' && group ? [[id, group]] : [];
  });
  return kept.length > 0
    ? { partGroups: Object.fromEntries(kept) as Record<string, string> }
    : {};
}

function choicesOf(section: ChooseSection, ids: readonly string[]): string[][] {
  const choices: string[][] = [];
  const byGroup = new Map<string, string[]>();
  for (const id of ids) {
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

export const hasContent = (a: SectionAnswer): boolean => {
  if (a.unresponded) return false;
  if (a.paperTranscript === 'blank') return false;
  if (
    Array.isArray(a.artifacts) &&
    a.artifacts.some(
      (x: unknown) =>
        (typeof x === 'object' && x !== null
          ? (x as { uploadState?: unknown }).uploadState
          : undefined) !== 'failed'
    )
  )
    return true;
  return stripTags(a.answer ?? '').trim().length > 0;
};

function stripTags(html: string): string {
  let text = html;
  let prev;
  do {
    prev = text;
    text = stripTagsOnce(text, true);
  } while (text !== prev);
  return text;
}

export function parseCountedChoices(
  response: Record<string, unknown>
): Record<string, string[]> | undefined {
  const raw = response.countedChoices;
  if (response.status !== 'completed') return undefined;
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  const attempt =
    typeof response.completedAttempts === 'number'
      ? response.completedAttempts
      : 0;
  if (r.attempt !== attempt) return undefined;
  if (typeof r.bySection !== 'object' || r.bySection === null) return undefined;
  const out = Object.create(null) as Record<string, string[]>;
  for (const [id, ids] of Object.entries(r.bySection)) {
    if (!Array.isArray(ids)) continue;
    const list = ids.filter((x): x is string => typeof x === 'string');
    if (list.length > 0) out[id] = list;
  }
  return out;
}

function picksFor(
  picked: Record<string, unknown> | undefined,
  sectionId: string | undefined
): string[] | undefined {
  if (!picked || !sectionId || !Object.hasOwn(picked, sectionId))
    return undefined;
  const list: unknown = picked[sectionId];
  if (!Array.isArray(list)) return undefined;
  const ids = list.filter((x): x is string => typeof x === 'string');
  return ids.length === list.length ? ids : undefined;
}

export function notChosenIds(
  sections: readonly ChooseSection[] | undefined,
  answers: readonly SectionAnswer[],
  servedIds?: readonly string[],
  picked?: Record<string, string[]>
): Set<string> {
  const out = new Set<string>();
  const served =
    servedIds && servedIds.length > 0 ? new Set(servedIds) : undefined;
  for (const section of sections ?? []) {
    const ids = served
      ? section.questionIds.filter((id) => served.has(id))
      : section.questionIds;
    if (section.notScored) {
      for (const id of ids) out.add(id);
      continue;
    }
    const count = section.chooseCount;
    const choices = choicesOf(section, ids);
    if (!count || count >= choices.length) continue;
    const answered = choices.filter((parts) =>
      answers.some((a) => parts.includes(a.questionId) && hasContent(a))
    );
    const chosen = new Set<string[]>();
    const add = (list: readonly string[][]) => {
      for (const parts of list) {
        if (chosen.size >= count) return;
        chosen.add(parts);
      }
    };
    const teacherPicks = picksFor(picked, section.id);
    if (teacherPicks) {
      add(
        answered.filter((parts) =>
          parts.some((id) => teacherPicks.includes(id))
        )
      );
    }
    add(answered);
    add(choices);
    for (const parts of choices)
      if (!chosen.has(parts)) for (const id of parts) out.add(id);
  }
  return out;
}
