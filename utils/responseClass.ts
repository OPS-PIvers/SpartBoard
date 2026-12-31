import { isLinkedSection } from '@/utils/sessionClassFilter';

export interface ResponseClassSession {
  classIds?: unknown;
  classId?: unknown;
  periodNames?: unknown;
  classPeriodByClassId?: unknown;
}

const strings = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];

function sessionClassIds(session: ResponseClassSession): string[] {
  const listed = strings(session.classIds);
  return listed.length > 0 ? [...new Set(listed)] : strings([session.classId]);
}

const rosterClassesFirst = (classIds: string[]): string[] => {
  const rosterClasses = classIds.filter((id) => !isLinkedSection(id));
  return rosterClasses.length > 0 ? rosterClasses : classIds;
};

function claimedClasses(
  session: ResponseClassSession,
  claimClassIds: unknown
): string[] {
  const claimed = new Set(strings(claimClassIds));
  return sessionClassIds(session).filter((id) => claimed.has(id));
}

export function ownSessionClasses(
  session: ResponseClassSession,
  claimClassIds: unknown
): string[] {
  return rosterClassesFirst(claimedClasses(session, claimClassIds));
}

export function sessionClassLabel(
  session: ResponseClassSession,
  classId: string
): string | undefined {
  const labels = session.classPeriodByClassId;
  if (typeof labels !== 'object' || labels === null) return undefined;
  const label = (labels as Record<string, unknown>)[classId];
  return typeof label === 'string' && label.length > 0 ? label : undefined;
}

function labelByPosition(
  session: ResponseClassSession,
  classId: string
): string | undefined {
  if (session.classPeriodByClassId) return undefined;
  const rosterClasses = sessionClassIds(session).filter(
    (id) => !isLinkedSection(id)
  );
  const names = strings(session.periodNames);
  return names.length === rosterClasses.length
    ? names[rosterClasses.indexOf(classId)]
    : undefined;
}

export function classesInPeriod(
  session: ResponseClassSession,
  classIds: string[],
  classPeriod: string | null | undefined
): string[] {
  const picked = classPeriod
    ? classIds.filter(
        (id) =>
          (sessionClassLabel(session, id) ?? labelByPosition(session, id)) ===
          classPeriod
      )
    : [];
  return picked.length > 0 ? picked : classIds;
}

export function pickResponseClass(
  session: ResponseClassSession,
  claimClassIds: unknown,
  hints: {
    classPeriod?: string | null;
    preferred?: readonly (string | null | undefined)[];
  } = {}
): string | undefined {
  const candidates = classesInPeriod(
    session,
    claimedClasses(session, claimClassIds),
    hints.classPeriod
  );
  return (
    hints.preferred?.find(
      (id): id is string => !!id && candidates.includes(id)
    ) ?? rosterClassesFirst(candidates)[0]
  );
}
