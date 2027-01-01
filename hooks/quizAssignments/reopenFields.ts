import { deleteField, doc, FieldPath, writeBatch } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { letInRecord } from '@/functions/src/shared/passWindows';
import {
  readsStudentTimeDocs,
  sessionPassHold,
  type StudentTimePatches,
} from '@/functions/src/shared/studentTimeDocs';
import { getServerNow } from '@/utils/serverTime';
import { QUIZ_SESSIONS_COLLECTION } from '@/hooks/quizSession/collections';
import type { PassHold, QuizAssignment, QuizSession } from '@/types';
import { closedRow } from '@/utils/periodAccess';
import { heldStudents } from '@/utils/assignedStatus';
import {
  readSessionUnlessOffline,
  setStudentTimeDocs,
  withAllStudentTimes,
} from '@/utils/studentTimeDocs';
import { QUIZ_ASSIGNMENTS_COLLECTION } from './writers';

type FieldValues = [FieldPath, unknown, ...unknown[]];

interface ReopenPicks {
  uids: string[];
  letInUids: string[];
  until: number;
}

interface ReopenFields {
  session: FieldValues;
  assignment: FieldValues;
  times: StudentTimePatches;
}

export function reopenFields(
  live: Pick<QuizAssignment, 'passHold' | 'reopenedFor'> | undefined,
  periodAccess: NonNullable<QuizAssignment['periodAccess']>,
  { uids, letInUids, until }: ReopenPicks,
  stored?: QuizSession
): ReopenFields {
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
  const letIns = new Map(
    letInUids.map((uid) => [
      uid,
      letInRecord(stored, uid, until, getServerNow()),
    ])
  );
  const passes = [...letIns].flatMap(([uid, letIn]) => [
    new FieldPath('studentAccess', uid),
    until,
    new FieldPath('studentAccessFrom', uid),
    deleteField(),
    new FieldPath('studentLetIn', uid),
    letIn,
  ]);
  const times: StudentTimePatches = Object.fromEntries(
    [...new Set([...uids, ...letInUids])].map((uid) => [
      uid,
      {
        ...(uids.includes(uid) ? { reopenedFor: [uid] } : {}),
        ...(letIns.has(uid)
          ? {
              studentAccess: until,
              studentAccessFrom: deleteField(),
              studentLetIn: letIns.get(uid),
            }
          : {}),
      },
    ])
  );
  const session: FieldValues = readsStudentTimeDocs(stored)
    ? [new FieldPath('passHold'), sessionPassHold(stored, hold), ...rows]
    : [...assignment, ...passes];
  return { session, assignment, times };
}

export async function commitReopen(
  userId: string,
  assignmentId: string,
  live: Parameters<typeof reopenFields>[0],
  periodAccess: NonNullable<QuizAssignment['periodAccess']>,
  picks: ReopenPicks
): Promise<void> {
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId);
  const stored = await withAllStudentTimes(
    sessionRef,
    (await readSessionUnlessOffline(sessionRef)) as QuizSession | undefined
  );
  const fields = reopenFields(live, periodAccess, picks, stored);
  const batch = writeBatch(db);
  batch.update(sessionRef, ...fields.session);
  setStudentTimeDocs(batch, sessionRef, fields.times);
  batch.update(
    doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId),
    ...fields.assignment
  );
  await batch.commit();
}
