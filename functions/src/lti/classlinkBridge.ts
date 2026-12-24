import type * as admin from '../firebaseAdmin';

import {
  computeStudentUid,
  DEFAULT_CLASSLINK_ORG_ID,
} from '../classlinkShared';
import { classroomAddonNet } from '../classroomAddonAuth';
import {
  LTI_COURSE_LINKS_COLLECTION,
  readCoTeacherLinks,
} from './courseLinkStore';
import { safeErr } from '../safeLog';

export const LTI_IDENTITY_BRIDGE_COLLECTION = 'lti_identity_bridge';

const MAX_BRIDGE_CLASSES = 3;

const ID_RE = /^[A-Za-z0-9:_.-]{1,256}$/;

export interface ClasslinkCredentials {
  tenantUrl: string;
  clientId: string;
  clientSecret: string;
}

export interface BridgeInput {
  contextId: string | null;
  email: string | null;
  subUid: string;
  hmacSecret: string;
  classlink: ClasslinkCredentials;
}

export interface BridgedIdentity {
  uid: string;
  classlinkClassId: string;
  live: boolean;
}

interface StickyBridgeDoc {
  classlinkUid?: unknown;
  classlinkClassId?: unknown;
}

async function readSticky(
  db: admin.firestore.Firestore,
  subUid: string
): Promise<BridgedIdentity | null> {
  const snap = await db
    .doc(`${LTI_IDENTITY_BRIDGE_COLLECTION}/${subUid}`)
    .get();
  if (!snap.exists) return null;
  const d = (snap.data() ?? {}) as StickyBridgeDoc;
  if (typeof d.classlinkUid !== 'string' || !d.classlinkUid) return null;
  const classlinkClassId =
    typeof d.classlinkClassId === 'string' ? d.classlinkClassId : '';
  if (!classlinkClassId) return null;
  return { uid: d.classlinkUid, classlinkClassId, live: false };
}

export async function resolveClasslinkIdentity(
  db: admin.firestore.Firestore,
  input: BridgeInput
): Promise<BridgedIdentity | null> {
  const { contextId, email, subUid, hmacSecret, classlink } = input;
  try {
    const live = await resolveLive(db, contextId, email, hmacSecret, classlink);
    if (live) {
      await persistSticky(db, subUid, live);
      return live;
    }
  } catch (err) {
    console.warn(
      '[ltiClasslinkBridge] live resolve failed; falling back:',
      safeErr(err)
    );
  }

  try {
    return await readSticky(db, subUid);
  } catch (err) {
    console.warn('[ltiClasslinkBridge] sticky read failed:', safeErr(err));
    return null;
  }
}

async function resolveLive(
  db: admin.firestore.Firestore,
  contextId: string | null,
  email: string | null,
  hmacSecret: string,
  classlink: ClasslinkCredentials
): Promise<BridgedIdentity | null> {
  if (!contextId || !ID_RE.test(contextId) || !email) return null;
  const { tenantUrl, clientId, clientSecret } = classlink;
  if (!tenantUrl || !clientId || !clientSecret) return null;

  const lower = email.toLowerCase();
  const tried = new Set<string>();
  const tryClass = async (
    classlinkClassId: unknown
  ): Promise<BridgedIdentity | null> => {
    if (typeof classlinkClassId !== 'string' || !classlinkClassId) return null;
    if (tried.has(classlinkClassId) || tried.size >= MAX_BRIDGE_CLASSES) {
      return null;
    }
    tried.add(classlinkClassId);
    try {
      const uid = (
        await oneRosterUidsByEmail(classlink, classlinkClassId, hmacSecret)
      ).get(lower);
      return uid ? { uid, classlinkClassId, live: true } : null;
    } catch (err) {
      console.warn(
        '[ltiClasslinkBridge] OneRoster fetch failed:',
        safeErr(err)
      );
      return null;
    }
  };

  const linkSnap = await db
    .doc(`${LTI_COURSE_LINKS_COLLECTION}/${contextId}`)
    .get();
  if (!linkSnap.exists) return null;
  const first = await tryClass((linkSnap.data() ?? {}).classlinkClassId);
  if (first) return first;
  for (const link of await readCoTeacherLinks(db, contextId)) {
    const hit = await tryClass(link.classlinkClassId);
    if (hit) return hit;
  }
  if (tried.size > 0) {
    console.warn(
      '[ltiClasslinkBridge] linked section but launch email not in the ' +
        'OneRoster roster; per-student overrides will not reach this student.'
    );
  }
  return null;
}

export async function oneRosterUidsByEmail(
  classlink: ClasslinkCredentials,
  classlinkClassId: string,
  hmacSecret: string
): Promise<Map<string, string>> {
  const students = await classroomAddonNet.fetchClassStudents(
    classlink.tenantUrl,
    classlink.clientId,
    classlink.clientSecret,
    classlinkClassId
  );
  const out = new Map<string, string>();
  for (const s of students) {
    const email = (s.email ?? '').toLowerCase();
    if (email && s.sourcedId && !out.has(email)) {
      out.set(
        email,
        computeStudentUid(s.sourcedId, hmacSecret, DEFAULT_CLASSLINK_ORG_ID)
      );
    }
  }
  return out;
}

export async function oneRosterUidsByUniqueEmail(
  classlink: ClasslinkCredentials,
  classlinkClassId: string,
  hmacSecret: string
): Promise<Map<string, string>> {
  const students = await classroomAddonNet.fetchClassStudents(
    classlink.tenantUrl,
    classlink.clientId,
    classlink.clientSecret,
    classlinkClassId
  );
  const out = new Map<string, string>();
  const shared = new Set<string>();
  for (const s of students) {
    const email = (s.email ?? '').toLowerCase();
    if (!email || shared.has(email)) continue;
    const uid = s.sourcedId
      ? computeStudentUid(s.sourcedId, hmacSecret, DEFAULT_CLASSLINK_ORG_ID)
      : null;
    if (uid === null || (out.has(email) && out.get(email) !== uid)) {
      out.delete(email);
      shared.add(email);
      continue;
    }
    out.set(email, uid);
  }
  return out;
}

async function persistSticky(
  db: admin.firestore.Firestore,
  subUid: string,
  bridged: BridgedIdentity
): Promise<void> {
  try {
    await db.doc(`${LTI_IDENTITY_BRIDGE_COLLECTION}/${subUid}`).set(
      {
        classlinkUid: bridged.uid,
        classlinkClassId: bridged.classlinkClassId,
        updatedAt: Date.now(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn(
      '[ltiClasslinkBridge] sticky write failed (non-fatal):',
      safeErr(err)
    );
  }
}
