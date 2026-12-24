import type { QuizResponse, QuizSession } from '@/types';
import type { ReopenStudentOption } from '../ReopenStudentsDialog';
import type { NotJoinedStudent } from './rosterNotJoined';

export interface ReopenPick extends ReopenStudentOption {
  uid: string;
  responseKey?: string;
}

export function buildReopenOptions(
  names: readonly { key: string; name: string; response: QuizResponse }[],
  notJoined: readonly NotJoinedStudent[],
  session: Pick<QuizSession, 'classPeriodByClassId' | 'periodAccess'>,
  classKey?: string | null
): ReopenPick[] {
  const className = classKey
    ? (session.classPeriodByClassId?.[classKey] ??
      session.periodAccess?.[classKey]?.label)
    : undefined;
  const inClass = (classId: string | undefined, period: string | undefined) =>
    !classKey || (classId ? classId === classKey : period === className);
  const out: ReopenPick[] = [];
  const seen = new Set<string>();
  for (const { key, name, response: r } of names) {
    if (!r.studentUid || key !== r.studentUid || seen.has(r.studentUid))
      continue;
    seen.add(r.studentUid);
    if (!inClass(r.classId, r.classPeriod)) continue;
    const done = r.status === 'completed';
    out.push({
      key,
      uid: r.studentUid,
      name,
      className:
        r.classPeriod ??
        (r.classId ? (session.classPeriodByClassId?.[r.classId] ?? '') : ''),
      status: done
        ? 'turned-in'
        : r.status === 'in-progress'
          ? 'in-progress'
          : 'not-started',
      ...(done ? { responseKey: key } : {}),
    });
  }
  for (const s of notJoined) {
    if (!s.studentUid || seen.has(s.studentUid)) continue;
    if (s.periodKey !== classKey && !inClass(undefined, s.period)) continue;
    seen.add(s.studentUid);
    out.push({
      key: `roster:${s.key}`,
      uid: s.studentUid,
      name: s.name,
      className: s.period,
      status: s.absent ? 'absent' : s.onPaper ? 'on-paper' : 'not-started',
    });
  }
  return out;
}
