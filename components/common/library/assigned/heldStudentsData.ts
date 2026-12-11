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
import { compareLastFirst, lastFirst } from '@/utils/studentName';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';

/** The line a held student's time reads as: their scheduled window, or a Let in running now. */
export function heldTimeText(s: Pick<HeldStudent, 'from' | 'until'>): string {
  if (s.from != null)
    return formatStudentTime({ from: s.from, until: s.until });
  const until = new Date(s.until).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `Let in until ${until}`;
}

/** Held students as "Last, First" with their time, sorted by last name. */
export function heldRows(
  students: readonly HeldStudent[],
  names: ReadonlyMap<string, StudentName> | null
): { uid: string; name: string; time: string }[] {
  return students
    .map((s) => ({ s, name: names?.get(s.uid) }))
    .sort((a, b) => compareLastFirst(a.name, b.name))
    .map(({ s, name }) => ({
      uid: s.uid,
      // A name still loading shows the live-list label.
      name: lastFirst(name) || UNKNOWN_STUDENT_LABEL,
      time: heldTimeText(s),
    }));
}

/** "N scheduled for later". */
export const heldCountLabel = (n: number): string => `${n} scheduled for later`;

/** Dev harness names, standing in for the lookup. */
export const HeldNamesFixture = createContext<ReadonlyMap<
  string,
  StudentName
> | null>(null);

/** Dev harness uid to class-list student keys, standing in for the lookup. */
/** Where held students' times and actions sit; the harness switches it to compare layouts. */
export type HeldLayout = 'rows' | 'count';
export const HeldLayoutFixture = createContext<HeldLayout>('rows');

export const HeldRefKeysFixture = createContext<ReadonlyMap<
  string,
  string
> | null>(null);

/** The targeting a run's name lookup needs. */
export interface HeldRun {
  /** The session id names are looked up under. */
  id: string;
  classIds?: readonly string[] | null;
  targetMode?: 'class' | 'students';
  targetStudents?: readonly StudentTargetRef[] | null;
}

/** Resolves held students' names for a run outside the monitor; skips the lookup when nobody is held. */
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
  // A run that went to assigned students looks them up by their refs, as the monitor does.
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

/** One held student with their name and the class row they belong to. */
export interface HeldPerson extends HeldStudent {
  name: string;
  time: string;
  /** The run's class key, or null when no class list of the run names them. */
  classKey: string | null;
  /** The name as the class list spells it, to match the row's assigned-student names. */
  rosterName: string | null;
}

/** Held students named and placed in their class, from the run's class lists. */
export function useHeldPeople(
  run: HeldRun | null,
  students: readonly HeldStudent[],
  rosters: readonly ClassRoster[],
  /** The run's class rows: key to the class list it reads. */
  classRosters: Readonly<Record<string, string | undefined>>
): { people: HeldPerson[] | null; names: ReadonlyMap<string, StudentName> } {
  const { names, refKeys } = useHeldLookup(run, students.length > 0);
  const { people, merged } = useMemo(() => {
    const out = new Map(names ?? []);
    if (names == null) return { people: null, merged: out };
    const byRef = new Map<
      string,
      { rosterId: string; name: StudentName; label: string }
    >();
    for (const r of rosters)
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
    const keyOfRoster = (rosterId: string): string | null => {
      for (const [key, id] of Object.entries(classRosters))
        if ((id ?? key) === rosterId) return key;
      return null;
    };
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
