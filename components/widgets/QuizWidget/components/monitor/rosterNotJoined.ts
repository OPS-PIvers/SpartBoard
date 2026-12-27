import type {
  ClassRoster,
  QuizResponse,
  QuizSession,
  StudentTargetRef,
} from '@/types';
import {
  formatStudentName,
  type StudentName,
} from '@/hooks/useAssignmentPseudonyms';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';
import { periodKeyForRoster } from '@/utils/periodPlan';
import { paperSeatKey } from '@/utils/paperCopySeats';
import { byRawClassId, rawClassIdSet } from '@/utils/districtClassMatch';

export interface NotJoinedStudent {
  key: string;
  name: string;
  studentUid: string | null;
  period: string;
  periodKey: string | null;
  absent: boolean;
  rosterId: string | null;
  studentId: string | null;
  onPaper: boolean;
}

export interface MonitorRosterTargets {
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[];
  excludedTargets?: StudentTargetRef[];
  studentTargetClassIds?: string[];
  paperCopyBatchIds?: string[];
}

const nameKey = (s: string): string =>
  s.trim().replace(/\s+/g, ' ').toLowerCase();

interface Candidate {
  key: string;
  uid: string | null;
  name: string;
  pin: string;
  period: string;
  periodKey: string | null;
  absent: boolean;
  rosterId: string | null;
  studentId: string | null;
}

type JoinedResponse = Pick<QuizResponse, 'studentUid'> &
  Partial<Pick<QuizResponse, 'pin' | 'classPeriod' | 'classId'>>;

export function buildNotJoined<R extends JoinedResponse>(params: {
  session: Pick<
    QuizSession,
    | 'rosterIds'
    | 'individualTargeting'
    | 'classIds'
    | 'classId'
    | 'classPeriodByClassId'
    | 'periodNames'
  >;
  rosters: ClassRoster[];
  responses: readonly R[];
  targets: MonitorRosterTargets | null;
  byStudentUid: Map<string, StudentName>;
  targetRefKeyByStudentUid: Map<string, string>;
  lookupReady: boolean;
  responseName: (r: R) => string;
  today: string;
  paperSeats?: ReadonlySet<string>;
  orgId?: string | null;
}): NotJoinedStudent[] {
  const {
    session,
    rosters,
    responses,
    targets,
    byStudentUid,
    targetRefKeyByStudentUid,
    lookupReady,
    responseName,
    today,
    paperSeats,
    orgId,
  } = params;
  const studentsMode = targets?.targetMode === 'students';
  if (!targets || (session.individualTargeting && !studentsMode)) return [];

  const matched = (session.rosterIds ?? [])
    .map((id) => rosters.find((r) => r.id === id))
    .filter((r): r is ClassRoster => !!r);
  const lookedUp = rawClassIdSet(
    session.classIds?.length
      ? session.classIds
      : session.classId
        ? [session.classId]
        : [],
    orgId
  );

  const uidByRefKey = new Map<string, string>();
  for (const [uid, refKey] of targetRefKeyByStudentUid)
    uidByRefKey.set(refKey, uid);

  const skip = new Set(
    (targets?.excludedTargets ?? []).map(studentTargetRefKey)
  );
  const targetKeys = new Set(
    (targets?.targetStudents ?? []).map(studentTargetRefKey)
  );
  const targeted = studentsMode ? targetKeys : null;
  const narrowedClassIds = rawClassIdSet(
    targets?.studentTargetClassIds ?? [],
    orgId
  );
  const isNarrowed = (roster: ClassRoster): boolean =>
    [roster.classlinkClassId, roster.testClassId].some(
      (id) => !!id?.trim() && narrowedClassIds.has(id.trim())
    );

  const candidates: Candidate[] = [];
  const seen = new Set<string>();
  const rosterIds = session.rosterIds ?? [];
  const savedNames = session.periodNames ?? [];
  const periodByClassId = byRawClassId(session.classPeriodByClassId, orgId);
  const savedPeriod = (roster: ClassRoster, periodKey: string): string =>
    periodByClassId[periodKey] ??
    (savedNames.length === rosterIds.length
      ? savedNames[rosterIds.indexOf(roster.id)]
      : undefined) ??
    roster.name;
  for (const roster of matched) {
    const periodKey = periodKeyForRoster(roster);
    const period = savedPeriod(roster, periodKey);
    const absentIds = new Set(
      today && roster.absent?.date === today ? roster.absent.studentIds : []
    );
    const only = targeted ?? (isNarrowed(roster) ? targetKeys : null);
    for (const student of roster.students) {
      const ref = resolveStudentTargetRef(student, roster);
      const refKey = ref ? studentTargetRefKey(ref) : null;
      if (only && (!refKey || !only.has(refKey))) continue;
      if (refKey && skip.has(refKey)) continue;
      const rowKey = `${roster.id}:${student.id}`;
      const dedupe = refKey ?? rowKey;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      if (refKey && (!lookupReady || !lookedUp.has(periodKey))) continue;
      const uid = refKey ? (uidByRefKey.get(refKey) ?? null) : null;
      candidates.push({
        key: uid ?? rowKey,
        uid,
        name:
          (uid ? formatStudentName(byStudentUid.get(uid)) : '') ||
          `${student.firstName} ${student.lastName}`.trim() ||
          'Student',
        pin: student.pin ?? '',
        period,
        periodKey,
        absent: absentIds.has(student.id),
        rosterId: roster.id,
        studentId: student.id,
      });
    }
  }
  if (targeted && lookupReady) {
    for (const refKey of targeted) {
      if (seen.has(refKey) || skip.has(refKey)) continue;
      seen.add(refKey);
      const uid = uidByRefKey.get(refKey);
      if (!uid) continue;
      candidates.push({
        key: uid,
        uid,
        name: formatStudentName(byStudentUid.get(uid)) || 'Student',
        pin: '',
        period: '',
        periodKey: null,
        absent: false,
        rosterId: null,
        studentId: null,
      });
    }
  }

  const periodOf = (r: R): string =>
    r.classPeriod ??
    (r.classId ? session.classPeriodByClassId?.[r.classId] : undefined) ??
    '';
  const singleClass = matched.length <= 1;
  const unclaimed = new Set(responses);
  const joined = new Set<Candidate>();
  const byUid = new Map(responses.map((r) => [r.studentUid, r]));
  for (const c of candidates) {
    const r = c.uid ? byUid.get(c.uid) : undefined;
    if (r) {
      joined.add(c);
      unclaimed.delete(r);
    }
  }
  for (const c of candidates) {
    if (joined.has(c) || !c.pin) continue;
    const r = [...unclaimed].find(
      (x) =>
        x.pin === c.pin &&
        (periodOf(x) === c.period || (!periodOf(x) && singleClass))
    );
    if (r) {
      joined.add(c);
      unclaimed.delete(r);
    }
  }
  for (const c of candidates) {
    if (joined.has(c)) continue;
    const r = [...unclaimed].find(
      (x) =>
        nameKey(responseName(x)) === nameKey(c.name) &&
        (periodOf(x) === c.period || !periodOf(x))
    );
    if (r) {
      joined.add(c);
      unclaimed.delete(r);
    }
  }

  return candidates
    .filter((c) => !joined.has(c))
    .map((c) => ({
      key: c.key,
      name: c.name,
      studentUid: c.uid,
      period: c.period,
      periodKey: c.periodKey,
      absent: c.absent,
      rosterId: c.rosterId,
      studentId: c.studentId,
      onPaper:
        !!c.rosterId &&
        !!c.studentId &&
        !!paperSeats?.has(paperSeatKey(c.rosterId, c.studentId)),
    }));
}
