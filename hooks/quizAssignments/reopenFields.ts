import { deleteField, FieldPath } from 'firebase/firestore';
import type { PassHold, QuizAssignment } from '@/types';
import { closedRow } from '@/hooks/usePeriodAccess';
import { heldStudents } from '@/utils/assignedStatus';

const REOPEN_PASS_MS = 365 * 24 * 60 * 60 * 1000;

type FieldValues = [FieldPath, unknown, ...unknown[]];

export function reopenFields(
  live: Pick<QuizAssignment, 'passHold' | 'reopenedFor'> | undefined,
  periodAccess: NonNullable<QuizAssignment['periodAccess']>,
  { uids, letInUids }: { uids: string[]; letInUids: string[] }
): { session: FieldValues; assignment: FieldValues } {
  const now = Date.now();
  const until = now + REOPEN_PASS_MS;
  const rows = Object.entries(periodAccess)
    .filter(([, row]) => row.state !== 'closed' || row.closedAt == null)
    .flatMap(([key]) =>
      Object.entries(closedRow(now)).flatMap(([field, value]) => [
        new FieldPath('periodAccess', key, field),
        value,
      ])
    );
  const students: PassHold['students'] = {};
  for (const { uid, ...pass } of heldStudents(live?.passHold, now))
    students[uid] = pass;
  for (const uid of letInUids) students[uid] = { from: null, until };
  const hold: PassHold = { until, students };
  const assignment: FieldValues = [
    new FieldPath('reopenedFor'),
    [...new Set([...(live?.reopenedFor ?? []), ...uids])],
    new FieldPath('passHold'),
    hold,
    ...rows,
  ];
  const passes = letInUids.flatMap((uid) => [
    new FieldPath('studentAccess', uid),
    until,
    new FieldPath('studentAccessFrom', uid),
    deleteField(),
  ]);
  return { session: [...assignment, ...passes], assignment };
}
