import type { RemovedClasses } from '@/types';
import { rawClassId } from '@/functions/src/shared/districtClassId';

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

const LINKED_SECTION_PREFIXES = ['schoology:', 'classroom:'];

export const isLinkedSection = (id: string): boolean =>
  LINKED_SECTION_PREFIXES.some((p) => id.startsWith(p));

const strings = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];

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
  const removedIds = new Set(strings(removed.classIds));
  const removedPeriods = new Set(strings(removed.periodNames));
  const labeledIds = new Set(strings(removed.labeledClassIds));
  if (!session || (removedIds.size === 0 && removedPeriods.size === 0))
    return () => true;
  const classIds = strings(session.classIds);
  const legacyClassId = nonEmpty(session.classId);
  const periodAccess = record(session.periodAccess);
  const activeIds = new Set<string>([
    ...(classIds.length > 0 ? classIds : legacyClassId ? [legacyClassId] : []),
    ...Object.keys(periodAccess),
  ]);
  const periodNames = strings(session.periodNames);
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

export function targetingKey(
  session: SessionClassTargets | null | undefined
): string {
  if (!session) return '';
  const labels: Record<string, unknown> = {};
  for (const [key, row] of Object.entries(record(session.periodAccess)))
    labels[key] = { label: record(row).label ?? null };
  return JSON.stringify([
    session.classIds ?? null,
    session.classId ?? null,
    session.periodNames ?? null,
    session.classPeriodByClassId ?? null,
    labels,
    session.periodName ?? null,
    session.removedClasses ?? null,
  ]);
}

export function targetsFromKey(key: string): SessionClassTargets | null {
  if (!key) return null;
  const [
    classIds,
    classId,
    periodNames,
    classPeriodByClassId,
    periodAccess,
    periodName,
    removedClasses,
  ] = JSON.parse(key) as unknown[];
  return {
    classIds,
    classId,
    periodNames,
    classPeriodByClassId,
    periodAccess,
    periodName,
    removedClasses,
  };
}

export interface LinkedSectionTargets {
  classIds: string[];
  periodNames: string[];
  classPeriodByClassId: Record<string, string>;
}

export function withLinkedSections(
  current: SessionClassTargets | null | undefined,
  next: LinkedSectionTargets
): LinkedSectionTargets {
  const currentIds = strings(current?.classIds);
  const linked = currentIds.filter(isLinkedSection);
  if (linked.length === 0) return next;
  const currentMap = record(current?.classPeriodByClassId);
  const currentPeriods = new Set(strings(current?.periodNames));
  const classIds = [...next.classIds];
  const periodNames = [...next.periodNames];
  const classPeriodByClassId = { ...next.classPeriodByClassId };
  for (const id of linked) {
    const label = nonEmpty(currentMap[id]);
    const pairedIds = label
      ? currentIds.filter(
          (c) => !isLinkedSection(c) && nonEmpty(currentMap[c]) === label
        )
      : [];
    if (pairedIds.length > 0 && !pairedIds.some((c) => classIds.includes(c)))
      continue;
    if (!classIds.includes(id)) classIds.push(id);
    if (!label) continue;
    if (pairedIds.length > 0) {
      const keptLabel = nonEmpty(
        classPeriodByClassId[pairedIds.find((c) => classIds.includes(c)) ?? '']
      );
      classPeriodByClassId[id] = keptLabel || label;
      continue;
    }
    classPeriodByClassId[id] = label;
    if (currentPeriods.has(label) && !periodNames.includes(label))
      periodNames.push(label);
  }
  return { classIds, periodNames, classPeriodByClassId };
}

export function nextRemovedClasses(
  current: SessionClassTargets | null | undefined,
  next: {
    classIds: string[];
    periodNames: string[];
    periodAccessKeys: string[];
  },
  removedRosterNames: readonly string[],
  uncheckedClassIds: readonly string[],
  orgId: string | null = null
): RemovedClasses {
  const prior = record(current?.removedClasses);
  const currentMap = record(current?.classPeriodByClassId);
  const currentRows = record(current?.periodAccess);
  const nextIds = new Set([...next.classIds, ...next.periodAccessKeys]);
  const nextPeriods = new Set(next.periodNames);
  const unchecked = new Set(
    uncheckedClassIds.map((id) => rawClassId(id, orgId))
  );
  const droppedIds = [
    ...strings(current?.classIds),
    ...Object.keys(currentRows),
  ].filter(
    (id) =>
      !nextIds.has(id) &&
      !isLinkedSection(id) &&
      unchecked.has(rawClassId(id, orgId))
  );
  const droppedPeriods = [
    ...removedRosterNames,
    ...droppedIds.map((id) => nonEmpty(currentMap[id])),
    ...droppedIds.map((id) => nonEmpty(record(currentRows[id]).label)),
  ];
  const classIds = [
    ...new Set([...strings(prior.classIds), ...droppedIds]),
  ].filter((id) => !nextIds.has(id));
  const periodNames = [
    ...new Set([...strings(prior.periodNames), ...droppedPeriods]),
  ].filter((n) => n.length > 0 && !nextPeriods.has(n));
  const labeledClassIds = [
    ...new Set([
      ...strings(prior.labeledClassIds),
      ...droppedIds.filter((id) => nonEmpty(currentMap[id]) !== ''),
    ]),
  ].filter((id) => !nextIds.has(id));
  return {
    classIds,
    periodNames,
    ...(labeledClassIds.length > 0 ? { labeledClassIds } : {}),
  };
}
