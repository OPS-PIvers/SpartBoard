import { deleteField, FieldPath } from 'firebase/firestore';
import type { PassHold, QuizAssignment } from '@/types';
import { closedRow } from '@/utils/periodAccess';
import { heldStudents } from '@/utils/assignedStatus';

type FieldValues = [FieldPath, unknown, ...unknown[]];

export function reopenFields(
  live: Pick<QuizAssignment, 'passHold' | 'reopenedFor'> | undefined,
  periodAccess: NonNullable<QuizAssignment['periodAccess']>,
  {
    uids,
    letInUids,
    until,
  }: { uids: string[]; letInUids: string[]; until: number }
): { session: FieldValues; assignment: FieldValues } {
  const now = Date.now();
  const rows = Object.entries(periodAccess)
    .filter(([, row]) => row.state !== 'closed' || row.closedAt == null)
    .flatMap(([key, row]) =>
      Object.entries(closedRow(row, now)).flatMap(([field, value]) => [
        new FieldPath('periodAccess', key, field),
        value,
      ])
    );
  const students: PassHold['students'] = {};
  for (const { uid, ...pass } of heldStudents(live?.passHold, now))
    students[uid] = pass;
  for (const uid of letInUids) students[uid] = { from: null, until };
  const hold: PassHold = {
    until: Math.max(until, ...Object.values(students).map((s) => s.until)),
    students,
  };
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
