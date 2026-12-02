// C25: a held student's quiz waits for an adult's Start. The hold doc is the only thing the join rule reads.
import { HttpsError } from 'firebase-functions/v2/https';
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import {
  SUPPORT_ACCOMMODATIONS_COLLECTION,
  SUPPORT_STAFF_FEATURE_ID,
  SUPPORT_STAFF_LOG_COLLECTION,
  SUPPORT_STAFF_RUN_FEATURE_ID,
  SUPPORT_START_HOLDS_COLLECTION,
  schoolYearOf,
  supportAccommodationsId,
  type SupportStartHoldDoc,
} from './shared.gen';
import {
  authorizeSave,
  liveGrantsForStudent,
  readAccommodationsDoc,
  type SupportCaller,
} from './accommodations';
import type { ClassLive } from './classLive';

type Doc = Record<string, unknown>;

const MAX_ID = 200;
const cleanId = (v: unknown): string =>
  typeof v === 'string' && v.length > 0 && v.length <= MAX_ID ? v : '';

const refuse = (reason: string) =>
  new HttpsError('failed-precondition', 'Cannot do that now.', { reason });

export const startHoldRef = (db: Firestore, uid: string): DocumentReference =>
  db.collection(SUPPORT_START_HOLDS_COLLECTION).doc(uid);

/** A stored hold read back defensively; a doc from an earlier school year holds nobody. */
export function readStartHold(
  data: unknown,
  now: number
): SupportStartHoldDoc | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Doc;
  if (d.schoolYear !== schoolYearOf(now)) return null;
  const classes: Record<string, true> = {};
  for (const [k, v] of Object.entries((d.classes ?? {}) as Doc))
    if (v === true) classes[k] = true;
  const started: Record<string, number> = {};
  for (const [k, v] of Object.entries((d.started ?? {}) as Doc))
    if (typeof v === 'number') started[k] = v;
  return {
    studentSourcedId:
      typeof d.studentSourcedId === 'string' ? d.studentSourcedId : '',
    classes,
    started,
    updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : 0,
    schoolYear: schoolYearOf(now),
  };
}

/** The ClassLink class ids a quiz session reaches, as the join rule reads them. */
export const sessionClassIds = (session: Doc): string[] =>
  (Array.isArray(session.classIds) ? session.classIds : []).filter(
    (c): c is string => typeof c === 'string'
  );

/** True while this student must wait for a Start on this quiz. */
export const isWaitingForStart = (
  hold: SupportStartHoldDoc | null,
  session: Doc,
  sessionId: string
): boolean =>
  hold !== null &&
  hold.started[sessionId] === undefined &&
  sessionClassIds(session).some((c) => hold.classes[c] === true);

export interface StartHoldDeps {
  now: number;
  isLive: ClassLive;
  studentUid: (sourcedId: string) => string;
  featureOn: (featureId: string) => Promise<boolean>;
}

export interface SetStartHoldInput {
  studentSourcedId: string;
  classlinkClassId: string;
  /** The Class's teacher; null when the caller is that teacher. */
  teacherUid: string | null;
  on: boolean;
}

export function parseSetStartHold(raw: unknown): SetStartHoldInput {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Doc;
  const studentSourcedId = cleanId(r.studentSourcedId);
  const classlinkClassId = cleanId(r.classlinkClassId);
  const teacherUid = r.teacherUid == null ? null : cleanId(r.teacherUid);
  if (
    !studentSourcedId ||
    !classlinkClassId ||
    teacherUid === '' ||
    typeof r.on !== 'boolean'
  )
    throw new HttpsError('invalid-argument', 'Invalid request.');
  return { studentSourcedId, classlinkClassId, teacherUid, on: r.on };
}

/** Switches the mark for one student in one Class: the Class's teacher or Support staff attached there. */
export async function handleSetStartHold(
  db: Firestore,
  caller: SupportCaller,
  raw: unknown,
  deps: StartHoldDeps
): Promise<{ on: boolean }> {
  const input = parseSetStartHold(raw);
  // Switching it off needs only the first flag, so nobody is left held if run controls are switched off.
  const flags = input.on
    ? [SUPPORT_STAFF_FEATURE_ID, SUPPORT_STAFF_RUN_FEATURE_ID]
    : [SUPPORT_STAFF_FEATURE_ID];
  for (const id of flags)
    if (!(await deps.featureOn(id)))
      throw new HttpsError('permission-denied', 'Run controls are not on.');
  const auth = await authorizeSave(
    db,
    caller,
    {
      studentSourcedId: input.studentSourcedId,
      classlinkClassId: input.classlinkClassId,
      teacherUid: input.teacherUid,
      patch: { set: {}, clear: [] },
      carryIn: false,
    },
    deps.now,
    deps.isLive
  );
  const now = deps.now;
  const setRef = db
    .collection(SUPPORT_ACCOMMODATIONS_COLLECTION)
    .doc(
      supportAccommodationsId(input.studentSourcedId, input.classlinkClassId)
    );
  const holdRef = startHoldRef(db, deps.studentUid(input.studentSourcedId));
  const changed = await db.runTransaction(async (tx) => {
    const [setSnap, holdSnap] = await Promise.all([
      tx.get(setRef),
      tx.get(holdRef),
    ]);
    const stored = readAccommodationsDoc(setSnap.data());
    const prev =
      stored && stored.schoolYear === schoolYearOf(now) ? stored : null;
    const hold = readStartHold(holdSnap.data(), now);
    const held = hold?.classes[input.classlinkClassId] === true;
    if ((prev?.startHold === true) === input.on && held === input.on)
      return false;
    tx.set(setRef, {
      studentSourcedId: input.studentSourcedId,
      classlinkClassId: input.classlinkClassId,
      override: prev?.override ?? {},
      cleared: prev?.cleared ?? [],
      changes: prev?.changes ?? {},
      carriedIn: prev?.carriedIn ?? false,
      startHold: input.on,
      startHoldChange: { byEmail: caller.email, at: now },
      updatedAt: now,
      schoolYear: schoolYearOf(now),
    });
    const classes = { ...(hold?.classes ?? {}) };
    if (input.on) classes[input.classlinkClassId] = true;
    else delete classes[input.classlinkClassId];
    const next: SupportStartHoldDoc = {
      studentSourcedId: input.studentSourcedId,
      classes,
      started: hold?.started ?? {},
      updatedAt: now,
      schoolYear: schoolYearOf(now),
    };
    tx.set(holdRef, next);
    return true;
  });
  if (changed)
    await db
      .collection(SUPPORT_STAFF_LOG_COLLECTION)
      .doc()
      .set({
        action: 'start-hold-changed',
        actorEmail: caller.email,
        at: now,
        staffEmail: auth.role === 'staff' ? caller.email : null,
        teacherUid: auth.teacherUid,
        classlinkClassId: input.classlinkClassId,
        studentSourcedId: input.studentSourcedId,
        detail: { on: input.on },
        schoolYear: schoolYearOf(now),
      });
  return { on: input.on };
}

/** Records an adult's Start for one student on one quiz; returns the held Class it answered and the student's id. */
export async function recordStart(
  db: Firestore,
  uid: string,
  sessionId: string,
  session: Doc,
  /** The Class the caller acts in; null lets any held Class of the session count (the teacher). */
  onlyClassId: string | null,
  now: number
): Promise<{ classlinkClassId: string; studentSourcedId: string }> {
  if (session.status === 'ended') throw refuse('ended');
  const ref = startHoldRef(db, uid);
  return db.runTransaction(async (tx) => {
    const hold = readStartHold((await tx.get(ref)).data(), now);
    const classId = sessionClassIds(session).find(
      (c) =>
        hold?.classes[c] === true && (onlyClassId === null || c === onlyClassId)
    );
    if (!hold || !classId) throw refuse('not-held');
    if (hold.started[sessionId] !== undefined) throw refuse('no-change');
    tx.set(ref, {
      ...hold,
      started: { ...hold.started, [sessionId]: now },
      updatedAt: now,
    });
    return {
      classlinkClassId: classId,
      studentSourcedId: hold.studentSourcedId,
    };
  });
}

/** The teacher's own Start for one student on their own quiz; it needs no grant. */
export async function handleTeacherStart(
  db: Firestore,
  caller: SupportCaller,
  raw: unknown,
  deps: Pick<StartHoldDeps, 'now' | 'featureOn'>
): Promise<{ ok: true }> {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Doc;
  const sessionId = cleanId(r.sessionId);
  // The monitor names a student by their pseudonymous uid, which is also the hold's id.
  const studentUid = cleanId(r.studentUid);
  if (!sessionId || !studentUid || studentUid.includes('/'))
    throw new HttpsError('invalid-argument', 'Invalid request.');
  if (!(await deps.featureOn(SUPPORT_STAFF_FEATURE_ID)))
    throw new HttpsError('permission-denied', 'Support staff is not on.');
  const session = (
    await db.collection('quiz_sessions').doc(sessionId).get()
  ).data();
  if (!session || session.teacherUid !== caller.uid)
    throw new HttpsError('permission-denied', 'Not your assignment.');
  const { classlinkClassId, studentSourcedId } = await recordStart(
    db,
    studentUid,
    sessionId,
    session,
    null,
    deps.now
  );
  await db
    .collection(SUPPORT_STAFF_LOG_COLLECTION)
    .doc()
    .set({
      action: 'run-start',
      actorEmail: caller.email,
      at: deps.now,
      staffEmail: null,
      teacherUid: caller.uid,
      classlinkClassId,
      studentSourcedId,
      detail: { kind: 'quiz', sessionId },
      schoolYear: schoolYearOf(deps.now),
    });
  return { ok: true };
}

/** The held student's own check: drops a hold nobody can release any more, then says whether they still wait. */
export async function handleCheckStartHold(
  db: Firestore,
  uid: string,
  raw: unknown,
  now: number,
  /** Whether the quiz's teacher can see Start; a hold never bites a quiz whose teacher can't press it. */
  teacherCanStart: (teacherUid: string) => Promise<boolean> = () =>
    Promise.resolve(true)
): Promise<{ waiting: boolean; released: boolean }> {
  const sessionId = cleanId((raw as Doc | null)?.sessionId);
  if (!sessionId) throw new HttpsError('invalid-argument', 'Invalid request.');
  const ref = startHoldRef(db, uid);
  const snap = await ref.get();
  const hold = readStartHold(snap.data(), now);
  if (!hold) {
    // The join rule reads any stored doc, so one from an earlier school year must go.
    if (snap.exists) {
      await ref.delete();
      return { waiting: false, released: true };
    }
    return { waiting: false, released: false };
  }
  const session =
    (await db.collection('quiz_sessions').doc(sessionId).get()).data() ?? {};
  const mine = sessionClassIds(session).filter((c) => hold.classes[c]);
  if (mine.length === 0 || hold.started[sessionId] !== undefined)
    return { waiting: false, released: false };
  const teacherUid =
    typeof session.teacherUid === 'string' ? session.teacherUid : '';
  if (!teacherUid || !(await teacherCanStart(teacherUid))) {
    await db.runTransaction(async (tx) => {
      const fresh = readStartHold((await tx.get(ref)).data(), now);
      if (!fresh || fresh.started[sessionId] !== undefined) return;
      tx.set(ref, {
        ...fresh,
        started: { ...fresh.started, [sessionId]: now },
        updatedAt: now,
      });
    });
    return { waiting: false, released: true };
  }
  const grants = hold.studentSourcedId
    ? await liveGrantsForStudent(db, hold.studentSourcedId, now)
    : [];
  const stale: string[] = [];
  for (const classId of mine) {
    const set = readAccommodationsDoc(
      (
        await db
          .collection(SUPPORT_ACCOMMODATIONS_COLLECTION)
          .doc(supportAccommodationsId(hold.studentSourcedId, classId))
          .get()
      ).data()
    );
    const marked =
      set?.startHold === true && set.schoolYear === schoolYearOf(now);
    const supported = grants.some((g) => g.classlinkClassId === classId);
    if (!marked || !supported) stale.push(classId);
  }
  if (stale.length > 0)
    await db.runTransaction(async (tx) => {
      const fresh = readStartHold((await tx.get(ref)).data(), now);
      if (!fresh) return;
      const classes = { ...fresh.classes };
      for (const c of stale) delete classes[c];
      tx.set(ref, { ...fresh, classes, updatedAt: now });
    });
  const waiting = stale.length < mine.length;
  return { waiting, released: !waiting };
}
