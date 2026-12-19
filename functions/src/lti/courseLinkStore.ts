import { HttpsError } from 'firebase-functions/v2/https';
import type * as admin from '../firebaseAdmin';
import { deriveRole } from './jwt';
import type { NrpsMember } from './nrps';

export const LTI_COURSE_LINKS_COLLECTION = 'lti_course_links';

const MAX_SECTION_LINKS = 20;

type Db = admin.firestore.Firestore;
type DocData = Record<string, unknown>;

const str = (v: unknown): string | null =>
  typeof v === 'string' && v ? v : null;

export function isActiveInstructor(
  members: NrpsMember[],
  email: string
): boolean {
  const lower = email.toLowerCase();
  return members.some(
    (m) =>
      (!m.status || m.status.toLowerCase() === 'active') &&
      m.email === lower &&
      deriveRole(m.roles) === 'teacher'
  );
}

export function coTeacherLinkId(contextId: string, uid: string): string {
  return `${contextId}~${uid}`;
}

export function linkContextId(id: string, data: DocData | undefined): string {
  return str(data?.contextId) ?? id.split('~')[0];
}

export async function readTeacherLink(
  db: Db,
  contextId: string,
  uid: string,
  orSection = false
): Promise<DocData | null> {
  const col = db.collection(LTI_COURSE_LINKS_COLLECTION);
  const primary = await col.doc(contextId).get();
  const primaryData = primary.exists ? (primary.data() ?? null) : null;
  if (primaryData && primaryData.teacherUid === uid) return primaryData;
  if (uid) {
    const co = await col.doc(coTeacherLinkId(contextId, uid)).get();
    if (co.exists && co.data()?.teacherUid === uid) return co.data() ?? null;
  }
  return orSection ? primaryData : null;
}

export async function readCoTeacherLinks(
  db: Db,
  contextId: string
): Promise<DocData[]> {
  const snap = await db
    .collection(LTI_COURSE_LINKS_COLLECTION)
    .where('contextId', '==', contextId)
    .limit(MAX_SECTION_LINKS)
    .get();
  return snap.docs.filter((d) => d.id !== contextId).map((d) => d.data());
}

export interface TeacherLinkFields {
  classlinkClassId: string | null;
  testClassId: string | null;
  classlinkOrgId: string | null;
  rosterId: string | null;
  contextTitle: string | null;
  linkedBy?: 'url' | 'sis';
}

export async function writeTeacherLink(
  db: Db,
  uid: string,
  contextId: string,
  fields: TeacherLinkFields,
  coTeacher: boolean
): Promise<string | null> {
  const col = db.collection(LTI_COURSE_LINKS_COLLECTION);
  return db.runTransaction(async (tx) => {
    const primaryRef = col.doc(contextId);
    const coRef = col.doc(coTeacherLinkId(contextId, uid));
    const [primary, co] = await Promise.all([
      tx.get(primaryRef),
      tx.get(coRef),
    ]);
    const owner = str(primary.data()?.teacherUid);
    const ownsPrimary = !primary.exists || !owner || owner === uid;
    if (!ownsPrimary && !coTeacher) {
      throw new HttpsError(
        'already-exists',
        'This Schoology section is already linked by another teacher.'
      );
    }
    const target = ownsPrimary ? primary : co;
    const title =
      fields.contextTitle ??
      str(target.data()?.contextTitle) ??
      str(primary.data()?.contextTitle);
    const now = Date.now();
    const payload: DocData = {
      teacherUid: uid,
      contextId,
      classlinkClassId: fields.classlinkClassId,
      testClassId: fields.testClassId,
      classlinkOrgId: fields.classlinkOrgId,
      contextTitle: title,
      rosterId: fields.rosterId,
      updatedAt: now,
    };
    if (fields.linkedBy) payload.linkedBy = fields.linkedBy;
    if (!target.exists) payload.createdAt = now;
    tx.set(ownsPrimary ? primaryRef : coRef, payload, { merge: true });
    if (ownsPrimary && co.exists) tx.delete(coRef);
    return title;
  });
}

export async function deleteTeacherLink(
  db: Db,
  uid: string,
  contextId: string
): Promise<boolean> {
  const col = db.collection(LTI_COURSE_LINKS_COLLECTION);
  const primaryRef = col.doc(contextId);
  const coRef = col.doc(coTeacherLinkId(contextId, uid));
  const othersQuery = col
    .where('contextId', '==', contextId)
    .limit(MAX_SECTION_LINKS);
  return db.runTransaction(async (tx) => {
    const [primary, co, others] = await Promise.all([
      tx.get(primaryRef),
      tx.get(coRef),
      tx.get(othersQuery),
    ]);
    const ownsPrimary = primary.exists && primary.data()?.teacherUid === uid;
    if (!ownsPrimary && !co.exists) return !primary.exists;
    if (co.exists) tx.delete(coRef);
    if (ownsPrimary) {
      const next = others.docs.find(
        (d) =>
          d.id !== contextId &&
          d.id !== coRef.id &&
          !!str(d.data().teacherUid) &&
          d.data().teacherUid !== uid
      );
      if (next) {
        tx.set(primaryRef, next.data());
        tx.delete(next.ref);
      } else {
        tx.delete(primaryRef);
      }
    }
    return true;
  });
}

export async function deleteLegacyLink(
  db: Db,
  contextId: string
): Promise<boolean> {
  const ref = db.collection(LTI_COURSE_LINKS_COLLECTION).doc(contextId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return true;
    if (str(snap.data()?.teacherUid)) return false;
    tx.delete(ref);
    return true;
  });
}
