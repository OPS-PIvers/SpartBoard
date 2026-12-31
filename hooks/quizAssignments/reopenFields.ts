import { deleteField, doc, FieldPath, writeBatch } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { StudentTimePatches } from '@/functions/src/shared/studentTimeDocs';
import { QUIZ_SESSIONS_COLLECTION } from '@/hooks/quizSession/collections';
import type { PassHold, QuizAssignment } from '@/types';
import { closedRow } from '@/hooks/usePeriodAccess';
import { heldStudents } from '@/utils/assignedStatus';
import { setStudentTimeDocs } from '@/utils/studentTimeDocs';
import { QUIZ_ASSIGNMENTS_COLLECTION } from './writers';

type FieldValues = [FieldPath, unknown, ...unknown[]];

interface ReopenFields {
  session: FieldValues;
  assignment: FieldValues;
  times: StudentTimePatches;
}

export function reopenFields(
  live: Pick<QuizAssignment, 'passHold' | 'reopenedFor'> | undefined,
  periodAccess: NonNullable<QuizAssignment['periodAccess']>,
  {
    uids,
    letInUids,
    until,
  }: { uids: string[]; letInUids: string[]; until: number }
): ReopenFields {
  const now = Date.now();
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
  const letIn = new Set(letInUids);
  const times: StudentTimePatches = Object.fromEntries(
    [...new Set([...uids, ...letInUids])].map((uid) => [
      uid,
      {
        ...(uids.includes(uid) ? { reopenedFor: [uid] } : {}),
        ...(letIn.has(uid)
          ? { studentAccess: until, studentAccessFrom: deleteField() }
          : {}),
      },
    ])
  );
  return { session: [...assignment, ...passes], assignment, times };
}

export async function commitReopen(
  userId: string,
  assignmentId: string,
  fields: ReopenFields
): Promise<void> {
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId);
  const batch = writeBatch(db);
  batch.update(sessionRef, ...fields.session);
  setStudentTimeDocs(batch, sessionRef, fields.times);
  batch.update(
    doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId),
    ...fields.assignment
  );
  await batch.commit();
}
