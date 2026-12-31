import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import type * as admin from '../firebaseAdmin';
import { qualifyClassId } from '../shared/districtClassId';
import { normalizeQuizCode } from '../quizCode';
import { quizJoinCodeOwner } from '../quizJoinCodeOwner';
import { readTeacherLink } from './courseLinkStore';
import { safeErr } from '../safeLog';

type Db = admin.firestore.Firestore;

export const QUIZ_SESSIONS_COLLECTION = 'quiz_sessions';
export const VIDEO_ACTIVITY_SESSIONS_COLLECTION = 'video_activity_sessions';
export const USERS_COLLECTION = 'users';
export const QUIZ_ASSIGNMENTS_SUBCOLLECTION = 'quiz_assignments';
export const LTI_SESSION_MEMBERSHIPS_COLLECTION = 'lti_session_memberships';
const RESPONSES_SUBCOLLECTION = 'responses';

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? (value as unknown[]).filter(
        (v): v is string => typeof v === 'string' && !!v
      )
    : [];
}

const sessionClassId = (
  sessionData: admin.firestore.DocumentData,
  classId: string
): string =>
  qualifyClassId(
    typeof sessionData.orgId === 'string' ? sessionData.orgId : null,
    classId
  );

export function sectionPairedOnSession(
  sessionData: admin.firestore.DocumentData,
  classlinkClassId: unknown,
  rosterId: unknown
): boolean {
  const classIds = stringList(sessionData.classIds);
  const rosterIds = stringList(sessionData.rosterIds);
  return (
    (typeof classlinkClassId === 'string' &&
      !!classlinkClassId &&
      (classIds.includes(classlinkClassId) ||
        classIds.includes(sessionClassId(sessionData, classlinkClassId)))) ||
    (typeof rosterId === 'string' && !!rosterId && rosterIds.includes(rosterId))
  );
}

function periodMap(
  sessionData: admin.firestore.DocumentData
): Record<string, string> {
  return sessionData.classPeriodByClassId &&
    typeof sessionData.classPeriodByClassId === 'object'
    ? (sessionData.classPeriodByClassId as Record<string, string>)
    : {};
}

function pairedPeriodLabel(
  sessionData: admin.firestore.DocumentData,
  pairedClassId: unknown
): string | null {
  if (typeof pairedClassId !== 'string' || !pairedClassId) return null;
  const map = periodMap(sessionData);
  const label =
    map[pairedClassId] ?? map[sessionClassId(sessionData, pairedClassId)];
  return typeof label === 'string' && label ? label : null;
}

export interface DedupeLinkedSectionPeriodArgs {
  kind: LtiSessionKind;
  sessionId: string;
  sessionData: admin.firestore.DocumentData;
  contextTitle: string | null;
  classlinkClassId: unknown;
  rosterId: unknown;
}

export async function dedupeLinkedSectionPeriod(
  db: Db,
  args: DedupeLinkedSectionPeriodArgs
): Promise<string[] | null> {
  const { kind, sessionId, sessionData, contextTitle } = args;
  if (!contextTitle) return null;
  if (
    !sectionPairedOnSession(sessionData, args.classlinkClassId, args.rosterId)
  )
    return null;
  const periods = stringList(sessionData.periodNames);
  if (!periods.includes(contextTitle)) return null;
  const used = await db
    .collection(sessionCollectionForKind(kind))
    .doc(sessionId)
    .collection(RESPONSES_SUBCOLLECTION)
    .where('classPeriod', '==', contextTitle)
    .limit(1)
    .get();
  if (!used.empty) return null;
  return periods.filter((p) => p !== contextTitle);
}

export interface DropLinkedSectionPeriodArgs {
  kind: LtiSessionKind;
  sessionId: string;
  contextId: string;
  contextTitle: string | null;
  classlinkClassId: unknown;
  rosterId: unknown;
}

export async function dropLinkedSectionPeriod(
  db: Db,
  args: DropLinkedSectionPeriodArgs
): Promise<boolean> {
  const { kind, sessionId } = args;
  const ref = db.collection(sessionCollectionForKind(kind)).doc(sessionId);
  const snap = await ref.get();
  if (!snap.exists) return false;
  const sessionData = snap.data() ?? {};
  const teacherUid =
    typeof sessionData.teacherUid === 'string' ? sessionData.teacherUid : '';
  const archiveRef =
    kind === 'quiz' && teacherUid
      ? db
          .collection(USERS_COLLECTION)
          .doc(teacherUid)
          .collection(QUIZ_ASSIGNMENTS_SUBCOLLECTION)
          .doc(sessionId)
      : null;
  const relabeled = await moveSectionIntoPairedPeriod(db, {
    ...args,
    sessionData,
    sessionRef: ref,
    archiveRef,
  });
  const next = await dedupeLinkedSectionPeriod(db, { ...args, sessionData });
  if (!next) return relabeled;
  const batch = db.batch();
  batch.set(ref, { periodNames: next }, { merge: true });
  if (archiveRef) batch.set(archiveRef, { periodNames: next }, { merge: true });
  await batch.commit();
  return true;
}

const RELABEL_CHUNK = 400;

async function moveSectionIntoPairedPeriod(
  db: Db,
  args: DropLinkedSectionPeriodArgs & {
    sessionData: admin.firestore.DocumentData;
    sessionRef: admin.firestore.DocumentReference;
    archiveRef: admin.firestore.DocumentReference | null;
  }
): Promise<boolean> {
  const { sessionData, contextId, contextTitle } = args;
  if (
    !sectionPairedOnSession(sessionData, args.classlinkClassId, args.rosterId)
  )
    return false;
  const target = pairedPeriodLabel(sessionData, args.classlinkClassId);
  if (!target) return false;
  const sectionClassId = `schoology:${contextId}`;
  const responses = await args.sessionRef
    .collection(RESPONSES_SUBCOLLECTION)
    .where('classId', '==', sectionClassId)
    .get();
  const toMove = responses.docs.filter(
    (d) => !!contextTitle && d.data().classPeriod === contextTitle
  );
  const mapChanged = periodMap(sessionData)[sectionClassId] !== target;
  if (toMove.length === 0 && !mapChanged) return false;

  for (let i = 0; i < toMove.length; i += RELABEL_CHUNK) {
    const batch = db.batch();
    for (const d of toMove.slice(i, i + RELABEL_CHUNK)) {
      batch.update(d.ref, { classPeriod: target });
    }
    await batch.commit();
  }
  if (mapChanged) {
    const nextMap = { ...periodMap(sessionData), [sectionClassId]: target };
    const batch = db.batch();
    batch.set(
      args.sessionRef,
      { classPeriodByClassId: nextMap },
      { merge: true }
    );
    if (args.archiveRef) {
      batch.set(
        args.archiveRef,
        { classPeriodByClassId: nextMap },
        { merge: true }
      );
    }
    await batch.commit();
  }
  return true;
}
export const LTI_SEEN_SECTIONS_SUBCOLLECTION = 'lti_seen_sections';

export type LtiSessionKind = 'quiz' | 'va';

const JOINABLE_QUIZ_STATUSES = new Set(['waiting', 'active', 'paused']);

export type LtiTargetSessionArgs =
  | {
      kind: 'quiz';
      quizCode: string;
      teacherUid: string | null;
      contextId: string | null;
    }
  | { kind: 'va'; sessionId: string; teacherUid?: string | null };

export type PersistLtiLaunchContextArgs = {
  contextId: string;
  contextTitle: string | null;
  resourceLinkId: string | null;
  membershipUrl?: string | null;
  deploymentId: string;
  bridgedClassId?: string | null;
} & (
  | {
      kind: 'quiz';
      quizCode: string;
      teacherUid: string | null;
    }
  | {
      kind: 'va';
      sessionId: string;
      teacherUid?: string | null;
    }
);

export async function contextOwnedBy(
  db: Db,
  sessionId: string,
  sessionData: Record<string, unknown>,
  contextId: string,
  contextData: Record<string, unknown>,
  ownerUid: string
): Promise<boolean> {
  if (!ownerUid) return false;
  const stamped = contextData.teacherUid;
  if (typeof stamped === 'string') return stamped === ownerUid;
  try {
    const att = sessionData.ltiAttachment as
      { contextId?: unknown } | undefined;
    let evidence = att?.contextId === contextId;
    if (!evidence) {
      const seen = await db
        .collection(USERS_COLLECTION)
        .doc(ownerUid)
        .collection(LTI_SEEN_SECTIONS_SUBCOLLECTION)
        .doc(contextId)
        .get();
      evidence = seen.exists && seen.data()?.sessionId === sessionId;
    }
    if (!evidence) return false;
  } catch (err) {
    console.warn('[lti] context owner check failed', safeErr(err));
    return false;
  }
  try {
    await db
      .collection(LTI_SESSION_MEMBERSHIPS_COLLECTION)
      .doc(sessionId)
      .collection('contexts')
      .doc(contextId)
      .set({ teacherUid: ownerUid }, { merge: true });
  } catch (err) {
    console.warn('[lti] context owner stamp failed', safeErr(err));
  }
  return true;
}

export async function resolveLtiTargetSession(
  db: Db,
  args: LtiTargetSessionArgs
): Promise<{
  sessionId: string;
  sessionData: admin.firestore.DocumentData;
} | null> {
  const collectionName = sessionCollectionForKind(args.kind);
  if (args.kind === 'va') {
    const sid = args.sessionId.trim();
    if (!sid) return null;
    const snap = await db.collection(collectionName).doc(sid).get();
    if (!snap.exists) return null;
    const sessionData = snap.data() ?? {};
    const owner =
      typeof sessionData.teacherUid === 'string' ? sessionData.teacherUid : '';
    if (!owner) return null;
    if (args.teacherUid) {
      if (owner !== args.teacherUid) return null;
    } else {
      const ctxs = await db
        .collection(LTI_SESSION_MEMBERSHIPS_COLLECTION)
        .doc(snap.id)
        .collection('contexts')
        .get();
      const foreign = ctxs.docs.some((d) => {
        const t: unknown = d.data().teacherUid;
        return typeof t === 'string' && t !== owner;
      });
      if (foreign) return null;
    }
    return { sessionId: snap.id, sessionData };
  }
  const codeSessions = await quizSessionsByCode(db, args.quizCode);
  const { docs } = codeSessions;
  const owner = await quizLinkOwner(
    db,
    codeSessions,
    args.teacherUid,
    args.contextId
  );
  if (!owner) return null;
  const joinable = docs
    .filter(
      (d) =>
        d.data().teacherUid === owner &&
        JOINABLE_QUIZ_STATUSES.has((d.data().status as string) ?? '')
    )
    .sort(
      (a, b) =>
        ((b.data().startedAt as number) ?? 0) -
        ((a.data().startedAt as number) ?? 0)
    );
  const sessionDoc = joinable[0];
  if (!sessionDoc) return null;
  return { sessionId: sessionDoc.id, sessionData: sessionDoc.data() ?? {} };
}

interface CodeSessions {
  docs: admin.firestore.QueryDocumentSnapshot[];
  owner: string | null;
}

async function quizSessionsByCode(
  db: Db,
  quizCode: string
): Promise<CodeSessions> {
  const normCode = normalizeQuizCode(quizCode);
  if (!normCode) return { docs: [], owner: null };
  const [snap, owner] = await Promise.all([
    db.collection(QUIZ_SESSIONS_COLLECTION).where('code', '==', normCode).get(),
    quizJoinCodeOwner(db, normCode),
  ]);
  return { docs: snap.docs, owner };
}

function soleTeacher(
  docs: admin.firestore.QueryDocumentSnapshot[]
): string | null {
  const uids = new Set(docs.map((d) => d.data().teacherUid as unknown));
  const [uid] = [...uids];
  return uids.size === 1 && typeof uid === 'string' && uid ? uid : null;
}

async function quizLinkOwner(
  db: Db,
  { docs, owner }: CodeSessions,
  teacherUid: string | null,
  contextId: string | null
): Promise<string | null> {
  if (teacherUid) return teacherUid;
  const fallback = owner ?? soleTeacher(docs);
  if (!contextId) return fallback;
  const filed = await Promise.all(
    docs.map((d) =>
      db
        .collection(LTI_SESSION_MEMBERSHIPS_COLLECTION)
        .doc(d.id)
        .collection('contexts')
        .doc(contextId)
        .get()
    )
  );
  const anchored = docs.filter((_, i) => filed[i].exists);
  if (anchored.length === 0) return fallback;
  const filedTeacher = soleTeacher(anchored);
  return owner && filedTeacher !== owner ? null : filedTeacher;
}

export async function ltiQuizOwner(
  db: Db,
  quizCode: string,
  teacherUid: string | null,
  contextId: string | null
): Promise<string | null> {
  if (teacherUid) return teacherUid;
  return quizLinkOwner(
    db,
    await quizSessionsByCode(db, quizCode),
    null,
    contextId
  );
}

export async function persistLtiLaunchContext(
  db: Db,
  args: PersistLtiLaunchContextArgs
): Promise<string | null> {
  const { kind, contextId } = args;
  if (!contextId) return null;

  const collectionName = sessionCollectionForKind(kind);

  const target = await resolveLtiTargetSession(db, args);
  if (!target) return null;
  const { sessionId, sessionData } = target;

  const batch = db.batch();
  let hasWrites = false;

  const membershipUrl = args.membershipUrl ?? null;
  if (membershipUrl) {
    const ctxRef = db
      .collection(LTI_SESSION_MEMBERSHIPS_COLLECTION)
      .doc(sessionId)
      .collection('contexts')
      .doc(contextId);
    const existing = await ctxRef.get();
    const ex = existing.data();
    const ctxOwner =
      typeof sessionData.teacherUid === 'string' ? sessionData.teacherUid : '';
    const storedCtxTitle =
      typeof ex?.contextTitle === 'string' ? ex.contextTitle : null;
    const nextCtxTitle = args.contextTitle ?? storedCtxTitle;
    if (
      !existing.exists ||
      ex?.teacherUid !== ctxOwner ||
      ex?.contextMembershipsUrl !== membershipUrl ||
      ex?.contextTitle !== nextCtxTitle
    ) {
      batch.set(
        ctxRef,
        {
          contextMembershipsUrl: membershipUrl,
          contextTitle: nextCtxTitle,
          deploymentId: args.deploymentId,
          teacherUid: ctxOwner,
          updatedAt: Date.now(),
        },
        { merge: true }
      );
      hasWrites = true;
    }
  }

  const update: Record<string, unknown> = {};
  const archive: Record<string, unknown> = {};

  const classId = `schoology:${contextId}`;
  const listedClassIds = stringList(sessionData.classIds);
  const legacyClassIds = Array.isArray(sessionData.classIds)
    ? []
    : stringList([sessionData.classId]).map((id) =>
        sessionClassId(sessionData, id)
      );
  const currentClassIds = [...listedClassIds, ...legacyClassIds];
  const admittedByBridge =
    !!args.bridgedClassId &&
    (currentClassIds.includes(args.bridgedClassId) ||
      currentClassIds.includes(
        sessionClassId(sessionData, args.bridgedClassId)
      ));
  const addsSection = !currentClassIds.includes(classId) && !admittedByBridge;
  const addedClassIds = [...legacyClassIds, ...(addsSection ? [classId] : [])];
  if (addedClassIds.length > 0) {
    update.classIds = FieldValue.arrayUnion(...addedClassIds);
    archive.classIds = FieldValue.arrayUnion(
      ...new Set([...currentClassIds, ...addedClassIds])
    );
  }

  if (args.contextTitle) {
    const sessionTeacher =
      typeof sessionData.teacherUid === 'string' ? sessionData.teacherUid : '';
    const link =
      (await readTeacherLink(db, contextId, sessionTeacher, true)) ?? {};
    const pairedClassId: unknown = link.classlinkClassId ?? link.testClassId;
    const paired = sectionPairedOnSession(
      sessionData,
      pairedClassId,
      link.rosterId
    );
    if (paired) {
      const deduped = await dedupeLinkedSectionPeriod(db, {
        kind,
        sessionId,
        sessionData,
        contextTitle: args.contextTitle,
        classlinkClassId: pairedClassId,
        rosterId: link.rosterId,
      });
      if (deduped) {
        update.periodNames = FieldValue.arrayRemove(args.contextTitle);
        archive.periodNames = FieldValue.arrayRemove(args.contextTitle);
      }
    } else {
      const currentPeriods = stringList(sessionData.periodNames);
      if (!currentPeriods.includes(args.contextTitle)) {
        update.periodNames = FieldValue.arrayUnion(args.contextTitle);
        archive.periodNames = FieldValue.arrayUnion(
          ...currentPeriods,
          args.contextTitle
        );
      }
    }

    const currentMap = periodMap(sessionData);
    const periodLabel =
      (paired && pairedPeriodLabel(sessionData, pairedClassId)) ||
      args.contextTitle;
    if (currentMap[classId] !== periodLabel) {
      update.classPeriodByClassId = { [classId]: periodLabel };
      archive.classPeriodByClassId = {
        ...currentMap,
        [classId]: periodLabel,
      };
    }
  }

  if (args.resourceLinkId && !sessionData.ltiAttachment) {
    update.ltiAttachment = {
      resourceLinkId: args.resourceLinkId,
      contextId,
    };
  }

  if (membershipUrl && sessionData.ltiNrps !== true) {
    update.ltiNrps = true;
  }

  if (Object.keys(update).length > 0) {
    batch.set(db.collection(collectionName).doc(sessionId), update, {
      merge: true,
    });
    hasWrites = true;
  }

  if (kind === 'quiz' && Object.keys(archive).length > 0) {
    const teacherUid =
      typeof sessionData.teacherUid === 'string' ? sessionData.teacherUid : '';
    if (teacherUid) {
      batch.set(
        db
          .collection(USERS_COLLECTION)
          .doc(teacherUid)
          .collection(QUIZ_ASSIGNMENTS_SUBCOLLECTION)
          .doc(sessionId),
        archive,
        { merge: true }
      );
      hasWrites = true;
    }
  }

  const teacherUid =
    typeof sessionData.teacherUid === 'string' ? sessionData.teacherUid : '';
  if (teacherUid && membershipUrl) {
    const seenRef = db
      .collection(USERS_COLLECTION)
      .doc(teacherUid)
      .collection(LTI_SEEN_SECTIONS_SUBCOLLECTION)
      .doc(contextId);
    const seenExisting = await seenRef.get();
    const se = seenExisting.data();
    const storedTitle =
      typeof se?.contextTitle === 'string' ? se.contextTitle : null;
    const nextTitle = args.contextTitle ?? storedTitle;
    if (
      !seenExisting.exists ||
      se?.contextTitle !== nextTitle ||
      se?.sessionId !== sessionId ||
      se?.kind !== kind
    ) {
      batch.set(
        seenRef,
        {
          contextId,
          contextTitle: nextTitle,
          sessionId,
          kind,
          updatedAt: Date.now(),
        },
        { merge: true }
      );
      hasWrites = true;
    }
  }

  if (hasWrites) await batch.commit();

  return sessionId;
}

export function sessionCollectionForKind(kind: LtiSessionKind): string {
  return kind === 'va'
    ? VIDEO_ACTIVITY_SESSIONS_COLLECTION
    : QUIZ_SESSIONS_COLLECTION;
}

export function parseKind(kind: unknown): LtiSessionKind {
  if (kind === undefined || kind === 'quiz') return 'quiz';
  if (kind === 'va') return 'va';
  throw new HttpsError('invalid-argument', "kind must be 'quiz' or 'va'.");
}
