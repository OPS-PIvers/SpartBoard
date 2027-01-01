import { nonEmptyStringsIn } from './utils/guards';

export interface SessionClassTargets {
  classIds?: unknown;
  classId?: unknown;
  periodNames?: unknown;
  classPeriodByClassId?: unknown;
  periodAccess?: unknown;
  periodName?: unknown;
  removedClasses?: unknown;
}

export interface ResponseClassMarkers {
  classId?: unknown;
  classPeriod?: unknown;
}

const record = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};

const nonEmpty = (v: unknown): string =>
  typeof v === 'string' && v.length > 0 ? v : '';

export function sessionClassPredicate(
  session: SessionClassTargets | null | undefined
): (response: ResponseClassMarkers) => boolean {
  const removed = record(session?.removedClasses);
  const removedIds = new Set(nonEmptyStringsIn(removed.classIds));
  const removedPeriods = new Set(nonEmptyStringsIn(removed.periodNames));
  const labeledIds = new Set(nonEmptyStringsIn(removed.labeledClassIds));
  if (!session || (removedIds.size === 0 && removedPeriods.size === 0))
    return () => true;
  const classIds = nonEmptyStringsIn(session.classIds);
  const legacyClassId = nonEmpty(session.classId);
  const periodAccess = record(session.periodAccess);
  const activeIds = new Set<string>([
    ...(classIds.length > 0 ? classIds : legacyClassId ? [legacyClassId] : []),
    ...Object.keys(periodAccess),
  ]);
  const periodNames = nonEmptyStringsIn(session.periodNames);
  const legacyPeriod = nonEmpty(session.periodName);
  const activePeriods = new Set<string>(
    periodNames.length > 0 ? periodNames : legacyPeriod ? [legacyPeriod] : []
  );
  for (const row of Object.values(periodAccess)) {
    const label = nonEmpty(record(row).label);
    if (label) activePeriods.add(label);
  }
  return (response) => {
    const classId = nonEmpty(response.classId);
    const period = nonEmpty(response.classPeriod);
    const named =
      (classId && removedIds.has(classId)) ||
      (period && removedPeriods.has(period));
    if (!named) return true;
    const inSeveralClasses = !period && labeledIds.has(classId);
    if (inSeveralClasses) return true;
    return (
      (!!classId && activeIds.has(classId)) ||
      (!!period && activePeriods.has(period))
    );
  };
}
