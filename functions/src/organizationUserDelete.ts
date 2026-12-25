import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { ALLOWED_ORIGINS } from './classlinkShared';
import './functionsInit';
import {
  OPERATOR_ORG_ID,
  STRICT_SUPER_ADMIN_ROLE_IDS,
  isStrictSuperAdmin,
} from './authz';
import { assertViewAsAllowed } from './viewAsGuard';
import { deleteAllCourseCopies } from './course/saveCourse';
import { safeErr } from './safeLog';

if (!admin.apps.length) {
  admin.initializeApp();
}

type Firestore = admin.firestore.Firestore;

export const DELETE_ROLE_IDS: readonly string[] = STRICT_SUPER_ADMIN_ROLE_IDS;

export { OPERATOR_ORG_ID };

export const MAX_BLOCKERS_REPORTED = 50;

const asString = (value: unknown): string =>
  typeof value === 'string' ? value : '';

export interface DeleteUserPayload {
  orgId: string;
  email: string;
  dryRun: boolean;
}

export interface DeleteUserBlocker {
  kind: 'shared_board' | 'plc' | 'org_membership';
  id: string;
  label: string;
}

export interface DeleteUserSummary {
  uid: string | null;
  userDocsFound: number;
  storageObjectsFound: number;
  quizSessionsPreserved: number;
  memberDocRemoved: boolean;
  adminDocRemoved: boolean;
  authAccountRemoved: boolean;
}

export interface DeleteUserResponse {
  deleted: boolean;
  email: string;
  blockers: DeleteUserBlocker[];
  summary: DeleteUserSummary;
}

export function parseDeletePayload(data: unknown): DeleteUserPayload {
  if (!data || typeof data !== 'object') {
    throw new HttpsError('invalid-argument', 'Payload must be an object.');
  }
  const raw = data as Record<string, unknown>;
  const orgId = typeof raw.orgId === 'string' ? raw.orgId.trim() : '';
  const email = typeof raw.email === 'string' ? raw.email.trim() : '';
  if (!orgId) throw new HttpsError('invalid-argument', 'orgId is required.');
  if (!email) throw new HttpsError('invalid-argument', 'email is required.');
  return { orgId, email: email.toLowerCase(), dryRun: raw.dryRun === true };
}

export async function assertCallerMayDelete(
  db: Firestore,
  callerEmailLower: string
): Promise<void> {
  if (await isStrictSuperAdmin(db, callerEmailLower)) return;
  throw new HttpsError(
    'permission-denied',
    'Deleting a user account requires super admin.'
  );
}

export function classifyBlockers(
  sharedBoards: Array<{ id: string; title?: unknown }>,
  plcs: Array<{ id: string; name?: unknown }>,
  otherOrgs: Array<{ id: string; name?: unknown }> = []
): DeleteUserBlocker[] {
  const out: DeleteUserBlocker[] = [];
  for (const o of otherOrgs) {
    out.push({
      kind: 'org_membership',
      id: o.id,
      label: typeof o.name === 'string' && o.name ? o.name : o.id,
    });
  }
  for (const b of sharedBoards) {
    out.push({
      kind: 'shared_board',
      id: b.id,
      label:
        typeof b.title === 'string' && b.title ? b.title : 'Untitled board',
    });
  }
  for (const p of plcs) {
    out.push({
      kind: 'plc',
      id: p.id,
      label: typeof p.name === 'string' && p.name ? p.name : 'Unnamed PLC',
    });
  }
  return out.slice(0, MAX_BLOCKERS_REPORTED);
}

export async function findOtherOrgMemberships(
  db: Firestore,
  orgId: string,
  emailLower: string
): Promise<Array<{ id: string; name?: unknown }>> {
  const orgs = await db.collection('organizations').get();
  const others = orgs.docs.filter((d) => d.id !== orgId);
  const hits = await Promise.all(
    others.map(async (o): Promise<{ id: string; name?: unknown } | null> => {
      const snap = await db
        .doc(`organizations/${o.id}/members/${emailLower}`)
        .get();
      return snap.exists ? { id: o.id, name: o.get('name') as unknown } : null;
    })
  );
  return hits.filter((h): h is { id: string; name?: unknown } => h !== null);
}

async function scanBlockers(
  db: Firestore,
  orgId: string,
  emailLower: string,
  uid: string
): Promise<DeleteUserBlocker[]> {
  const [boards, plcs, otherOrgs] = await Promise.all([
    db
      .collection('shared_boards')
      .where('originalAuthor', '==', uid)
      .limit(MAX_BLOCKERS_REPORTED)
      .get(),
    db
      .collection('plcs')
      .where('memberUids', 'array-contains', uid)
      .limit(MAX_BLOCKERS_REPORTED)
      .get(),
    findOtherOrgMemberships(db, orgId, emailLower),
  ]);
  return classifyBlockers(
    boards.docs.map((d) => ({ id: d.id, title: asString(d.get('title')) })),
    plcs.docs.map((d) => ({ id: d.id, name: asString(d.get('name')) })),
    otherOrgs
  );
}

async function countUserDocs(db: Firestore, uid: string): Promise<number> {
  const root = db.doc(`users/${uid}`);
  const rootSnap = await root.get();
  const total = rootSnap.exists ? 1 : 0;
  const subs = await root.listCollections();
  const counts = await Promise.all(
    subs.map(async (c) => (await c.count().get()).data().count)
  );
  return counts.reduce((sum, n) => sum + n, total);
}

async function countStorageObjects(uid: string): Promise<number> {
  try {
    const [files] = await admin
      .storage()
      .bucket()
      .getFiles({ prefix: `users/${uid}/` });
    return files.length;
  } catch (err) {
    console.error('[deleteOrganizationUser] Storage scan failed', safeErr(err));
    return 0;
  }
}

async function countQuizSessions(db: Firestore, uid: string): Promise<number> {
  try {
    const agg = await db
      .collection('quiz_sessions')
      .where('teacherUid', '==', uid)
      .count()
      .get();
    return agg.data().count;
  } catch (err) {
    console.error(
      '[deleteOrganizationUser] quiz_sessions scan failed',
      safeErr(err)
    );
    return 0;
  }
}

export const deleteOrganizationUser = onCall(
  {
    cors: ALLOWED_ORIGINS,
    memory: '512MiB',
    timeoutSeconds: 300,
  },
  async (request): Promise<DeleteUserResponse> => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    await assertViewAsAllowed(request, { outward: true });
    const callerEmail = request.auth.token.email;
    if (!callerEmail) {
      throw new HttpsError('invalid-argument', 'Caller must have an email.');
    }
    if (request.auth.token.email_verified !== true) {
      throw new HttpsError(
        'permission-denied',
        'Caller email must be verified.'
      );
    }
    const callerEmailLower = callerEmail.toLowerCase();
    const { orgId, email, dryRun } = parseDeletePayload(request.data);

    const db = admin.firestore();
    await assertCallerMayDelete(db, callerEmailLower);

    if (email === callerEmailLower) {
      throw new HttpsError(
        'failed-precondition',
        'You cannot delete your own account.'
      );
    }

    const memberRef = db.doc(`organizations/${orgId}/members/${email}`);
    const memberSnap = await memberRef.get();
    if (!memberSnap.exists) {
      throw new HttpsError(
        'not-found',
        `No member record for ${email} in this organization.`
      );
    }

    let uid: string | null = null;
    try {
      uid = (await admin.auth().getUserByEmail(email)).uid;
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code !== 'auth/user-not-found') {
        console.error(
          '[deleteOrganizationUser] Auth lookup failed',
          safeErr(err)
        );
        throw new HttpsError('internal', 'Failed to look up the Auth account.');
      }
    }

    const blockers = uid ? await scanBlockers(db, orgId, email, uid) : [];
    const [userDocsFound, storageObjectsFound, quizSessionsPreserved] = uid
      ? await Promise.all([
          countUserDocs(db, uid),
          countStorageObjects(uid),
          countQuizSessions(db, uid),
        ])
      : [0, 0, 0];

    const adminRef = db.doc(`admins/${email}`);
    const adminExists = (await adminRef.get()).exists;

    const summary: DeleteUserSummary = {
      uid,
      userDocsFound,
      storageObjectsFound,
      quizSessionsPreserved,
      memberDocRemoved: false,
      adminDocRemoved: false,
      authAccountRemoved: false,
    };

    if (dryRun || blockers.length > 0) {
      return { deleted: false, email, blockers, summary };
    }

    if (uid) {
      await deleteAllCourseCopies(db, uid);
      await db.recursiveDelete(db.doc(`users/${uid}`));
      await db.doc(`verified_classes/${uid}`).delete();
      try {
        await admin
          .storage()
          .bucket()
          .deleteFiles({ prefix: `users/${uid}/` });
      } catch (err) {
        console.error(
          '[deleteOrganizationUser] Storage delete failed',
          safeErr(err)
        );
        throw new HttpsError(
          'internal',
          `Removed ${email}'s data. Their files could not be deleted. They are still on the roster. Run Delete again.`
        );
      }
    }

    if (adminExists) {
      await adminRef.delete();
      summary.adminDocRemoved = true;
    }

    if (uid) {
      try {
        await admin.auth().deleteUser(uid);
        summary.authAccountRemoved = true;
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === 'auth/user-not-found') {
          summary.authAccountRemoved = true;
        } else {
          console.error(
            '[deleteOrganizationUser] Auth delete failed',
            safeErr(err)
          );
          throw new HttpsError(
            'internal',
            `Removed ${email}'s data, but their sign-in account could not be deleted. They are still on the roster — run Delete again.`
          );
        }
      }
    }

    await db.doc(`organizations/${orgId}/removedMembers/${email}`).delete();
    await memberRef.delete();
    summary.memberDocRemoved = true;

    await db
      .collection('admin_audit_log')
      .add({
        action: 'user_account_deleted',
        email: callerEmailLower,
        targetEmail: email,
        targetUid: uid,
        orgId,
        userDocsDeleted: userDocsFound,
        storageObjectsDeleted: storageObjectsFound,
        quizSessionsPreserved,
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
      })
      .catch((err) => {
        console.error(
          '[deleteOrganizationUser] Audit write failed',
          safeErr(err)
        );
      });

    return { deleted: true, email, blockers: [], summary };
  }
);
