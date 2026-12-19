import type {
  QuizPartsOpen,
  QuizResponse,
  QuizSession,
  QuizSessionSection,
} from '@/types';

type Sections = readonly Pick<QuizSessionSection, 'id' | 'stopAfter'>[];

function stopIds(sections: Sections | undefined): Set<string> {
  const list = sections ?? [];
  return new Set(
    list
      .slice(0, -1)
      .filter((s) => s.stopAfter === true)
      .map((s) => s.id)
  );
}

export function totalParts(sections: Sections | undefined): number {
  return stopIds(sections).size + 1;
}

export function sessionHasStops(
  session: Pick<QuizSession, 'sessionMode' | 'sections'>
): boolean {
  return session.sessionMode === 'student' && totalParts(session.sections) > 1;
}

export function partOfQuestion(
  sections:
    | readonly Pick<QuizSessionSection, 'id' | 'stopAfter' | 'questionIds'>[]
    | undefined,
  questionId: string
): number {
  const stops = stopIds(sections);
  let part = 1;
  for (const section of sections ?? []) {
    if (section.questionIds.includes(questionId)) return part;
    if (stops.has(section.id)) part++;
  }
  return 1;
}

export function periodOfResponse(
  session: Pick<QuizSession, 'classPeriodByClassId'>,
  response: Pick<QuizResponse, 'classPeriod' | 'classId'>
): string | undefined {
  return (
    response.classPeriod ??
    (response.classId
      ? session.classPeriodByClassId?.[response.classId]
      : undefined)
  );
}

const asPart = (v: unknown): number =>
  typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 1;

export function partGrantKey(
  response: Pick<QuizResponse, 'studentUid' | '_responseKey'>
): string | undefined {
  return response.studentUid || undefined;
}

export function partGrantKeys(
  response: Pick<QuizResponse, 'studentUid' | '_responseKey'>
): (string | undefined)[] {
  return [partGrantKey(response), response._responseKey];
}

export function openedPartFor(
  partsOpen: QuizPartsOpen | undefined,
  period: string | undefined,
  studentKeys: string | readonly (string | undefined)[] | undefined
): number {
  if (!partsOpen) return 1;
  const keys = typeof studentKeys === 'string' ? [studentKeys] : studentKeys;
  return Math.max(
    asPart(partsOpen.all),
    period ? asPart(partsOpen.periods?.[period]) : 1,
    ...(keys ?? []).map((k) => (k ? asPart(partsOpen.students?.[k]) : 1))
  );
}

export function partsDoneOf(response: Pick<QuizResponse, 'partsDone'>): number {
  const n = response.partsDone;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0;
}

export function isWaitingAtStop(
  response: Pick<QuizResponse, 'partsDone' | 'partHeld' | 'status'>,
  openedPart: number,
  parts: number
): boolean {
  const done = partsDoneOf(response);
  return (
    response.status !== 'completed' &&
    response.partHeld === true &&
    done > 0 &&
    done < parts &&
    openedPart <= done
  );
}

export function nextPartToOpen(
  waiting: readonly Pick<QuizResponse, 'partsDone'>[]
): number | null {
  if (waiting.length === 0) return null;
  return Math.min(...waiting.map((r) => partsDoneOf(r) + 1));
}
