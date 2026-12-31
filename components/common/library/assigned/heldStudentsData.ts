import { createContext, useContext, useMemo } from 'react';
import type { HeldStudent } from '@/utils/assignedStatus';
import {
  useAssignmentPseudonymsMulti,
  type StudentName,
} from '@/hooks/useAssignmentPseudonyms';
import { useAuth } from '@/context/useAuth';
import type { ClassRoster, StudentTargetRef } from '@/types';
import { formatStudentTime } from '@/components/widgets/QuizWidget/components/monitor/studentTimeFormat';
import { UNKNOWN_STUDENT_LABEL } from '@/components/widgets/QuizWidget/utils/resolveDisplayName';
import {
  compareLastFirst,
  lastFirst,
} from '@/functions/src/shared/studentName';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';

export function heldTimeText(s: Pick<HeldStudent, 'from' | 'until'>): string {
  if (s.from != null)
    return formatStudentTime({ from: s.from, until: s.until });
  const now = new Date();
  const end = new Date(s.until);
  const until = end.toLocaleString(undefined, {
    ...(end.toDateString() === now.toDateString()
      ? {}
      : { weekday: 'short', month: 'short', day: 'numeric' }),
    ...(end.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  });
  return `Let in until ${until}`;
}

export function heldRows(
  students: readonly HeldStudent[],
  names: ReadonlyMap<string, StudentName> | null
): { uid: string; name: string; time: string }[] {
  return students
    .map((s) => ({ s, name: names?.get(s.uid) }))
    .sort((a, b) => compareLastFirst(a.name, b.name))
    .map(({ s, name }) => ({
      uid: s.uid,
      name: lastFirst(name) || UNKNOWN_STUDENT_LABEL,
      time: heldTimeText(s),
    }));
}

export function heldCountLabel(
  students: readonly Pick<HeldStudent, 'from'>[],
  nowMs: number
): string {
  const later = students.filter((s) => s.from != null && s.from > nowMs).length;
  const letIn = students.length - later;
  return [
    ...(letIn > 0 ? [`${letIn} let in`] : []),
    ...(later > 0 ? [`${later} scheduled for later`] : []),
  ].join(' · ');
}

export const HeldNamesFixture = createContext<ReadonlyMap<
  string,
  StudentName
> | null>(null);

export const HeldRefKeysFixture = createContext<ReadonlyMap<
  string,
  string
> | null>(null);

export interface HeldRun {
  id: string;
  classIds?: readonly string[] | null;
  targetMode?: 'class' | 'students';
  targetStudents?: readonly StudentTargetRef[] | null;
}

export function useHeldStudentNames(
  run: HeldRun | null,
  enabled: boolean
): ReadonlyMap<string, StudentName> | null {
  return useHeldLookup(run, enabled).names;
}

function useHeldLookup(
  run: HeldRun | null,
  enabled: boolean
): {
  names: ReadonlyMap<string, StudentName> | null;
  refKeys: ReadonlyMap<string, string>;
} {
  const fixture = useContext(HeldNamesFixture);
  const fixtureKeys = useContext(HeldRefKeysFixture);
  const { orgId } = useAuth();
  const picked = run?.targetMode === 'students';
  const { byStudentUid, targetRefKeyByStudentUid, loading } =
    useAssignmentPseudonymsMulti(
      enabled && !fixture ? (run?.id ?? null) : null,
      run?.classIds ?? null,
      orgId,
      picked ? run?.targetStudents : undefined
    );
  if (fixture) return { names: fixture, refKeys: fixtureKeys ?? new Map() };
  return {
    names: loading ? null : byStudentUid,
    refKeys: targetRefKeyByStudentUid,
  };
}

export interface HeldPerson extends HeldStudent {
  name: string;
  time: string;
  classKey: string | null;
  rosterName: string | null;
}

export function useHeldPeople(
  run: HeldRun | null,
  students: readonly HeldStudent[],
  rosters: readonly ClassRoster[],
  classRosters: Readonly<Record<string, string | undefined>>
): { people: HeldPerson[] | null; names: ReadonlyMap<string, StudentName> } {
  const { names, refKeys } = useHeldLookup(run, students.length > 0);
  const { people, merged } = useMemo(() => {
    const out = new Map(names ?? []);
    if (names == null) return { people: null, merged: out };
    const keyOfRoster = (rosterId: string): string | null => {
      for (const [key, id] of Object.entries(classRosters))
        if ((id ?? key) === rosterId) return key;
      return null;
    };
    const inRun = rosters.filter((r) => keyOfRoster(r.id) != null);
    const byRef = new Map<
      string,
      { rosterId: string; name: StudentName; label: string }
    >();
    for (const r of [...inRun, ...rosters])
      for (const s of r.students) {
        const ref = resolveStudentTargetRef(s, r);
        if (!ref) continue;
        const key = studentTargetRefKey(ref);
        if (!byRef.has(key))
          byRef.set(key, {
            rosterId: r.id,
            name: { givenName: s.firstName, familyName: s.lastName },
            label: lastFirst(s),
          });
      }
    const keys = Object.keys(classRosters);
    const list = students
      .map((s) => {
        const ref = refKeys.get(s.uid);
        const entry = ref ? byRef.get(ref) : undefined;
        const name = names.get(s.uid) ?? entry?.name;
        if (name && !out.has(s.uid)) out.set(s.uid, name);
        const classKey = entry
          ? keyOfRoster(entry.rosterId)
          : keys.length === 1
            ? keys[0]
            : null;
        return { s, name, classKey, rosterName: entry?.label ?? null };
      })
      .sort((a, b) => compareLastFirst(a.name, b.name))
      .map(({ s, name, classKey, rosterName }) => ({
        ...s,
        name: lastFirst(name) || UNKNOWN_STUDENT_LABEL,
        time: heldTimeText(s),
        classKey,
        rosterName,
      }));
    return { people: list, merged: out };
  }, [names, refKeys, rosters, classRosters, students]);
  return { people, names: merged };
}
