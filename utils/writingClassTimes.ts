import type {
  AccessMode,
  ClassRoster,
  PeriodAccess,
  AssignmentWindowFields,
} from '@/types';
import type {
  AssignAvailability,
  PeriodAccessWindowEdits,
} from '@/utils/assignAvailability';
import {
  assignmentWindowEdit,
  windowBaselineFor,
  type WindowBaseline,
} from '@/utils/assignmentWindowEdit';
import { byRawClassId, sameClassId } from '@/utils/districtClassMatch';
import { dueAtByClassIdFromRosters } from '@/utils/perClassDueDates';

export interface WritingStoredWindow {
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
  dueAtByClassId?: Record<string, number>;
  createdAt: number;
  accessMode?: AccessMode;
  classIds?: string[];
  periodAccess?: Record<string, PeriodAccess>;
}

export interface WritingClassTimesEdit {
  window: AssignmentWindowFields;
  rows?: PeriodAccessWindowEdits;
  classDues?: Record<string, number> | null;
}

export function writingHasClassTimes(
  stored: WritingStoredWindow,
  rosters: readonly ClassRoster[]
): boolean {
  const rows = Object.values(stored.periodAccess ?? {});
  return (
    stored.accessMode === 'assignment' &&
    rosters.length > 1 &&
    rosters.every((r) => rows.some((row) => row.rosterId === r.id))
  );
}

function duesByRosterId(
  dueAtByClassId: Record<string, number> | undefined,
  rosters: readonly ClassRoster[],
  orgId: string | null | undefined
): Record<string, number> | undefined {
  const dues = byRawClassId(dueAtByClassId, orgId);
  const entries = rosters.flatMap((r) => {
    const due = [r.classlinkClassId, r.testClassId]
      .map((id) => (id ? dues[id] : undefined))
      .find((at) => at != null);
    return due == null ? [] : [[r.id, due] as const];
  });
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

export function writingClassTimesBaseline(
  stored: WritingStoredWindow,
  rosters: readonly ClassRoster[],
  orgId?: string | null
): WindowBaseline {
  return windowBaselineFor(
    {
      ...stored,
      dueAtByRosterId: duesByRosterId(stored.dueAtByClassId, rosters, orgId),
    },
    rosters
  );
}

function sessionTime(
  stored: WritingStoredWindow,
  rows: PeriodAccessWindowEdits,
  field: 'openAt' | 'closeAt'
): number | null | undefined {
  if (stored[field] == null) return undefined;
  const times = Object.entries(stored.periodAccess ?? {}).map(([key, row]) => {
    const edit = rows[key];
    return edit && field in edit ? edit[field] : row[field];
  });
  const set = times.filter((at): at is number => at != null);
  if (field === 'closeAt' && set.length < times.length) return null;
  if (set.length === 0) return null;
  return field === 'openAt' ? Math.min(...set) : Math.max(...set);
}

function currentClassDues(
  stored: WritingStoredWindow,
  rosterDues: Record<string, number>,
  orgId: string | null | undefined
): Record<string, number> {
  const current = [
    ...new Set([
      ...(stored.classIds ?? []),
      ...Object.keys(stored.periodAccess ?? {}),
    ]),
  ];
  const storedForm = (id: string) =>
    current.includes(id)
      ? id
      : (current.find((other) => sameClassId(other, id, orgId)) ?? id);
  const dues = {
    ...stored.dueAtByClassId,
    ...Object.fromEntries(
      Object.entries(rosterDues).map(([id, at]) => [storedForm(id), at])
    ),
  };
  return Object.fromEntries(
    Object.entries(dues).filter(([id]) => current.includes(id))
  );
}

export function writingClassTimesEdit({
  stored,
  baseline,
  availability,
  rosters,
  orgId,
}: {
  stored: WritingStoredWindow;
  baseline: WindowBaseline;
  availability: AssignAvailability;
  rosters: readonly ClassRoster[];
  orgId?: string | null;
}): WritingClassTimesEdit {
  const edit = assignmentWindowEdit({
    periodAccess: stored.periodAccess,
    perPeriod: true,
    baseline,
    availability,
    rosters,
    orgId,
  });
  const out: WritingClassTimesEdit = { window: {} };
  const rows = edit.periodAccessEdits;
  if (rows) {
    out.rows = rows;
    for (const field of ['openAt', 'closeAt'] as const) {
      const next = sessionTime(stored, rows, field);
      if (next !== undefined && next !== stored[field])
        out.window[field] = next;
    }
  }
  if (!edit.due) return out;
  const { perClass } = edit.due;
  const dueAt = perClass
    ? Math.max(...Object.values(perClass))
    : edit.due.dueAt;
  if (dueAt !== (stored.dueAt ?? null)) out.window.dueAt = dueAt;
  out.classDues = perClass
    ? currentClassDues(
        stored,
        dueAtByClassIdFromRosters(perClass, rosters),
        orgId
      )
    : null;
  return out;
}
