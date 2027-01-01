import * as admin from './firebaseAdmin';
import { ownTimesMark, type OwnTimesChanges } from './quizOwnTimes';
import { setStudentTimeDocs } from './quizStudentTimes';
import {
  readsStudentTimeDocs,
  sessionPassHold,
  type StudentTimePatch,
} from './shared/studentTimeDocs';

const RESPONSE_IN_LIMIT = 30;

export async function writePassChanges(
  tx: admin.firestore.Transaction,
  sessionRef: admin.firestore.DocumentReference,
  assignmentRef: admin.firestore.DocumentReference,
  session: { reopenedFor?: unknown; studentTimesHidden?: unknown } | undefined,
  {
    passes,
    hold,
    opens,
    taken,
    records,
    letInsDone,
    worked,
  }: Omit<OwnTimesChanges, 'checkAt'>
): Promise<void> {
  const hidden = readsStudentTimeDocs(session);
  const reopened = session?.reopenedFor;
  const changed =
    passes.size +
    opens.size +
    taken.size +
    records.size +
    letInsDone.size +
    worked.size;
  if (changed === 0 && hold === undefined) return;
  const endedReopens = [...passes]
    .filter(
      ([uid, pass]) =>
        pass === null && Array.isArray(reopened) && reopened.includes(uid)
    )
    .map(([uid]) => uid);
  const reopenUnlocks: admin.firestore.DocumentReference[] = [];
  for (let i = 0; i < endedReopens.length; i += RESPONSE_IN_LIMIT) {
    const found = await tx.get(
      sessionRef
        .collection('responses')
        .where('studentUid', 'in', endedReopens.slice(i, i + RESPONSE_IN_LIMIT))
    );
    for (const d of found.docs)
      if (d.get('unlocked') === true && d.get('unlockKind') === 'reopen')
        reopenUnlocks.push(d.ref);
  }
  const del = admin.firestore.FieldValue.delete();
  const FieldPath = admin.firestore.FieldPath;
  const studentAccess: Record<string, unknown> = {};
  const studentAccessFrom: Record<string, unknown> = {};
  const studentOwnTimes: Record<string, unknown> = {};
  const ownTimesTaken: Record<string, unknown> = {};
  const studentLetIn: Record<string, unknown> = {};
  const studentWorked: Record<string, unknown> = {};
  const ownTimesByStudentUid: Record<string, unknown> = {};
  const times: Record<string, StudentTimePatch> = {};
  const timesOf = (uid: string): StudentTimePatch => (times[uid] ??= {});
  const sessionFields: admin.firestore.FieldPath[] = [];
  const assignmentFields: admin.firestore.FieldPath[] = [];
  for (const [uid, openAt] of opens) {
    studentOwnTimes[uid] = openAt === null ? del : ownTimesMark(openAt);
    timesOf(uid).studentOwnTimes = studentOwnTimes[uid];
    sessionFields.push(new FieldPath('studentOwnTimes', uid));
  }
  for (const [uid, openAt] of taken) {
    ownTimesTaken[uid] = openAt ?? del;
    timesOf(uid).ownTimesTaken = ownTimesTaken[uid];
    sessionFields.push(new FieldPath('ownTimesTaken', uid));
  }
  for (const [uid, pass] of passes) {
    studentAccess[uid] = pass ? pass.until : del;
    studentAccessFrom[uid] = pass ? pass.from : del;
    timesOf(uid).studentAccess = studentAccess[uid];
    timesOf(uid).studentAccessFrom = studentAccessFrom[uid];
    sessionFields.push(
      new FieldPath('studentAccess', uid),
      new FieldPath('studentAccessFrom', uid)
    );
  }
  for (const [uid, done] of letInsDone) {
    studentLetIn[uid] = { done };
    timesOf(uid).letInDone = done;
    sessionFields.push(new FieldPath('studentLetIn', uid, 'done'));
  }
  for (const [uid, spans] of worked) {
    studentWorked[uid] = spans;
    timesOf(uid).studentWorked = spans;
    sessionFields.push(new FieldPath('studentWorked', uid));
  }
  for (const [uid, record] of records) {
    ownTimesByStudentUid[uid] = record ?? del;
    assignmentFields.push(new FieldPath('ownTimesByStudentUid', uid));
  }
  for (const uid of endedReopens) timesOf(uid).reopenedFor = del;
  const shared: Record<string, unknown> = {
    ...(hold === undefined ? {} : { passHold: hold ?? del }),
    ...(endedReopens.length > 0
      ? {
          reopenedFor: admin.firestore.FieldValue.arrayRemove(...endedReopens),
        }
      : {}),
  };
  for (const key of Object.keys(shared)) {
    sessionFields.push(new FieldPath(key));
    assignmentFields.push(new FieldPath(key));
  }
  if (hidden) {
    if (hold !== undefined)
      tx.set(
        sessionRef,
        { passHold: hold ? sessionPassHold(session, hold) : del },
        { mergeFields: [new FieldPath('passHold')] }
      );
  } else if (sessionFields.length > 0)
    tx.set(
      sessionRef,
      {
        ...(passes.size > 0 ? { studentAccess, studentAccessFrom } : {}),
        ...(opens.size > 0 ? { studentOwnTimes } : {}),
        ...(taken.size > 0 ? { ownTimesTaken } : {}),
        ...(letInsDone.size > 0 ? { studentLetIn } : {}),
        ...(worked.size > 0 ? { studentWorked } : {}),
        ...shared,
      },
      { mergeFields: sessionFields }
    );
  setStudentTimeDocs(tx, sessionRef, times);
  if (assignmentFields.length > 0)
    tx.set(
      assignmentRef,
      { ...(records.size > 0 ? { ownTimesByStudentUid } : {}), ...shared },
      { mergeFields: assignmentFields }
    );
  for (const ref of reopenUnlocks)
    tx.update(ref, { unlocked: false, unlockKind: del });
}
