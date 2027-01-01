import {
  onDocumentCreated,
  onDocumentWritten,
} from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { hasDeactivatedClaim } from './authz';
import { isDistrictStaffEmail } from './districtStaff';
import { isGlobalFeatureGranted } from './featureGrant';
import {
  CHECKED_REQUIREMENTS,
  FOLD_PART_ID,
  RESPONSE_PATHS,
  foldSession,
  readModule,
  responseSubmitted,
} from './plProgressLogic';
import { recordPart } from './plProgress';
import { sessionLinkedToPart } from './plSessions';
import { staffNameForUser } from './staffName';

type OwnerLookup = (
  db: admin.firestore.Firestore,
  uid: string
) => Promise<{ email: string; name: string }>;

const ownerFromAuth: OwnerLookup = async (db, uid) => {
  try {
    const user = await admin.auth().getUser(uid);
    return {
      email: (user.email ?? '').toLowerCase(),
      name: await staffNameForUser(db, user),
    };
  } catch (err) {
    logger.warn('plStaffFold owner lookup failed', { uid, err: String(err) });
    return { email: '', name: '' };
  }
};

type LearnerLookup = (
  db: admin.firestore.Firestore,
  uid: string
) => Promise<{ email: string; name: string } | null>;

export const learnerFromAuth: LearnerLookup = async (db, uid) => {
  try {
    const user = await admin.auth().getUser(uid);
    if (
      user.disabled ||
      !user.emailVerified ||
      !user.email ||
      user.customClaims?.studentRole === true ||
      hasDeactivatedClaim(user.customClaims)
    )
      return null;
    return {
      email: user.email.trim().toLowerCase(),
      name: await staffNameForUser(db, user),
    };
  } catch (err) {
    logger.warn('plStaffFold learner lookup failed', { uid, err: String(err) });
    return null;
  }
};

const alreadyExists = (err: unknown) =>
  !!err &&
  typeof err === 'object' &&
  'code' in err &&
  (err.code === 6 || err.code === 'already-exists');

export async function foldNewSession(
  db: admin.firestore.Firestore,
  kind: string,
  sessionId: string,
  session: unknown,
  lookupOwner: OwnerLookup
): Promise<string | null> {
  const s: Record<string, unknown> =
    session && typeof session === 'object' ? { ...session } : {};
  if (s.audience !== 'staff' || typeof s.teacherUid !== 'string') return null;
  if (s.teacherUid.startsWith('pl:')) return null;
  const owner = await lookupOwner(db, s.teacherUid);
  const fold = foldSession(kind, sessionId, s, owner, Date.now());
  if (!fold) return null;
  const moduleRef = db.doc(`pl_modules/${fold.moduleId}`);
  if ((await moduleRef.get()).exists) return fold.moduleId;
  const batch = db.batch();
  batch.create(moduleRef, fold.module);
  batch.set(db.doc(`pl_sessions/${fold.moduleId}`), {
    parts: { activity: fold.entry },
    updatedAt: Date.now(),
  });
  batch.set(
    db.doc(`${RESPONSE_PATHS[kind][0]}/${sessionId}`),
    { plModuleId: fold.moduleId, plPartId: 'activity' },
    { merge: true }
  );
  try {
    await batch.commit();
  } catch (err) {
    if (!alreadyExists(err)) throw err;
  }
  return fold.moduleId;
}

export function submitted(kind: string, r: Record<string, unknown>): boolean {
  if (kind === 'quiz') return r.status === 'completed';
  if (kind === 'video-activity') return typeof r.completedAt === 'number';
  return responseSubmitted(kind, r);
}

export async function recordStaffResponse(
  db: admin.firestore.Firestore,
  kind: string,
  sessionId: string,
  uid: string,
  response: unknown,
  lookupOwner: OwnerLookup = ownerFromAuth,
  lookupLearner: LearnerLookup = learnerFromAuth
): Promise<string | null> {
  if (!response || typeof response !== 'object') return null;
  const r: Record<string, unknown> = { ...response };
  const claimed =
    typeof r.staffEmail === 'string' ? r.staffEmail.toLowerCase() : '';
  if (!claimed) return null;
  const learner = await lookupLearner(db, uid);
  if (!learner || learner.email !== claimed) return null;
  const email = learner.email;
  const session = (
    await db.doc(`${RESPONSE_PATHS[kind][0]}/${sessionId}`).get()
  ).data();
  let moduleId =
    typeof session?.plModuleId === 'string' ? session.plModuleId : '';
  let partId = typeof session?.plPartId === 'string' ? session.plPartId : '';
  if (!moduleId) {
    moduleId =
      (await foldNewSession(db, kind, sessionId, session, lookupOwner)) ?? '';
    partId = FOLD_PART_ID;
  }
  if (!moduleId || !partId) return null;
  if (
    !sessionLinkedToPart(
      (await db.doc(`pl_sessions/${moduleId}`).get()).data(),
      partId,
      kind,
      sessionId
    )
  )
    return null;
  const module = readModule(
    (await db.doc(`pl_modules/${moduleId}`).get()).data()
  );
  const part = module?.parts.find((p) => p.id === partId);
  if (!module || !part) return null;
  if (
    CHECKED_REQUIREMENTS.includes(part.requirement.kind) &&
    !submitted(kind, r)
  ) {
    return null;
  }
  if (
    !(await isDistrictStaffEmail(db, email)) ||
    !(await isGlobalFeatureGranted(db, 'professional-learning', email, uid))
  ) {
    return null;
  }
  const outcome = await recordPart(
    db,
    {
      email,
      uid,
      name: learner.name,
    },
    moduleId,
    partId,
    ''
  );
  return outcome.ok ? outcome.state : null;
}

const OPTS = { memory: '256MiB' as const, maxInstances: 10 };

const onSession = (kind: string) =>
  onDocumentCreated(
    { ...OPTS, document: `${RESPONSE_PATHS[kind][0]}/{sessionId}` },
    async (event) => {
      await foldNewSession(
        admin.firestore(),
        kind,
        event.params.sessionId,
        event.data?.data(),
        ownerFromAuth
      );
    }
  );

const onResponse = (kind: string) =>
  onDocumentWritten(
    {
      ...OPTS,
      document: `${RESPONSE_PATHS[kind][0]}/{sessionId}/${RESPONSE_PATHS[kind][1]}/{uid}`,
    },
    async (event) => {
      await recordStaffResponse(
        admin.firestore(),
        kind,
        event.params.sessionId,
        event.params.uid,
        event.data?.after.data()
      );
    }
  );

export const plFoldQuizSession = onSession('quiz');
export const plFoldVideoSession = onSession('video-activity');
export const plFoldGuidedSession = onSession('guided-learning');
export const plFoldMiniAppSession = onSession('mini-app');
export const plFoldFlashcardSession = onSession('flashcards');
export const plStaffQuizResponse = onResponse('quiz');
export const plStaffVideoResponse = onResponse('video-activity');
export const plStaffGuidedResponse = onResponse('guided-learning');
export const plStaffMiniAppResponse = onResponse('mini-app');
export const plStaffFlashcardProgress = onResponse('flashcards');
