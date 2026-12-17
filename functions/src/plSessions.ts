// Professional Learning staff sessions (docs/plans/PROFESSIONAL_LEARNING.md, build note B11): one per activity Part, owned by the module.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { randomUUID } from 'crypto';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { isLiveCaller } from './authz';
import { isDistrictStaffToken } from './districtStaff';
import { isGlobalFeatureGranted } from './featureGrant';
import {
  allocateJoinCode,
  liveSubLaunchDeps,
  publicQuestionsFromKey,
  vaClipFrom,
  vaNotesFrom,
  vaQuestionsFromKey,
} from './subLaunchAssignment';
import { readModule, SESSION_KINDS } from './plProgressLogic';

/** The owner every Professional Learning session carries in place of a teacher's uid. */
export const plOwner = (moduleId: string) => `pl:${moduleId}`;

export interface PlSessionEntry {
  kind: string;
  itemId: string;
  sessionId: string;
  code?: string;
  at: number;
}

const MAX_PAYLOAD_BYTES = 4_000_000;

type Doc = Record<string, unknown>;
const rec = (v: unknown): Doc =>
  v && typeof v === 'object' && !Array.isArray(v) ? { ...v } : {};
const text = (v: unknown, fallback: string) =>
  typeof v === 'string' && v ? v.slice(0, 300) : fallback;

/** The staff quiz session, self-paced and open until the module drops it. */
export function quizSessionDoc(args: {
  moduleId: string;
  partId: string;
  sessionId: string;
  code: string;
  quiz: Doc;
  now: number;
}): Doc {
  const { quiz } = args;
  const publicQuestions = publicQuestionsFromKey(quiz.questions);
  return {
    id: args.sessionId,
    assignmentId: args.sessionId,
    teacherUid: plOwner(args.moduleId),
    audience: 'staff',
    plModuleId: args.moduleId,
    plPartId: args.partId,
    code: args.code,
    quizId: text(quiz.id, ''),
    quizTitle: text(quiz.title, 'Quiz'),
    publicQuestions,
    totalQuestions: publicQuestions.length,
    status: 'active',
    sessionMode: 'student',
    mode: 'submissions',
    currentQuestionIndex: 0,
    questionPhase: 'answering',
    startedAt: args.now,
    attemptLimit: null,
    completenessModel: 1,
    reviewStep: true,
    showScoreOnSubmit: true,
    tabWarningThreshold: 'off',
    shuffleQuestions: false,
    shuffleAnswerOptions: true,
    mediaResponseEnabled: false,
    showLearningTargets: false,
    allowCrossOut: true,
    orderingList: true,
    stimulusTabs: true,
    ...(Array.isArray(quiz.stimuli) ? { stimuli: quiz.stimuli } : {}),
    ...(typeof quiz.language === 'string' ? { language: quiz.language } : {}),
    createdAt: args.now,
  };
}

/** The staff video session and its answer key, self-paced with no exit limit. */
export function videoSessionDocs(args: {
  moduleId: string;
  partId: string;
  sessionId: string;
  activity: Doc;
  now: number;
}): { session: Doc; key: Doc } {
  const { activity } = args;
  const youtubeUrl = text(activity.youtubeUrl, '');
  if (!youtubeUrl) {
    throw new HttpsError(
      'invalid-argument',
      'The video activity has no video.'
    );
  }
  const { key, publicQuestions } = vaQuestionsFromKey(activity.questions);
  const clip = vaClipFrom(activity.clip);
  const notes = vaNotesFrom(activity.notes);
  return {
    session: {
      id: args.sessionId,
      teacherUid: plOwner(args.moduleId),
      audience: 'staff',
      plModuleId: args.moduleId,
      plPartId: args.partId,
      activityId: text(activity.id, ''),
      activityTitle: text(activity.title, 'Video activity'),
      youtubeUrl,
      ...(clip ? { clip } : {}),
      ...(notes.length > 0 ? { notes } : {}),
      // The key lives in `key/answers`; the scrub trigger rewrites a non-empty list.
      questions: [],
      publicQuestions,
      settings: {
        autoPlay: false,
        requireCorrectAnswer: false,
        allowSkipping: false,
      },
      sessionOptions: {
        attemptLimit: null,
        tabWarningThreshold: 'off',
        studentTabRules: true,
      },
      status: 'active',
      mode: 'submissions',
      allowedPins: [],
      createdAt: args.now,
    },
    key: { questions: key },
  };
}

/** The Parts that need a new session: activity Parts with none yet, or whose activity changed. */
export function partsNeedingSessions(
  parts: { id: string; kind: string; itemId: string }[],
  existing: Record<string, PlSessionEntry>
): { id: string; kind: string; itemId: string }[] {
  return parts.filter((p) => {
    if (!SESSION_KINDS.includes(p.kind) || !p.itemId) return false;
    const e = existing[p.id];
    return !e || e.kind !== p.kind || e.itemId !== p.itemId;
  });
}

export function readSessionEntries(
  data: unknown
): Record<string, PlSessionEntry> {
  const parts = rec(rec(data).parts);
  const out: Record<string, PlSessionEntry> = {};
  for (const [id, raw] of Object.entries(parts)) {
    const e = rec(raw);
    if (
      typeof e.kind !== 'string' ||
      typeof e.itemId !== 'string' ||
      typeof e.sessionId !== 'string'
    ) {
      continue;
    }
    out[id] = {
      kind: e.kind,
      itemId: e.itemId,
      sessionId: e.sessionId,
      ...(typeof e.code === 'string' ? { code: e.code } : {}),
      at: typeof e.at === 'number' ? e.at : 0,
    };
  }
  return out;
}

/** A site admin, Manager or the module's Author may publish its sessions (L17, L27). */
async function canEditModule(
  db: admin.firestore.Firestore,
  email: string,
  ownerEmail: string
): Promise<boolean> {
  const [adminSnap, roleSnap] = await Promise.all([
    db.doc(`admins/${email}`).get(),
    db.doc(`pl_roles/${email}`).get(),
  ]);
  const a = adminSnap.data();
  if (
    adminSnap.exists &&
    (a?.source !== 'organizationMembersSync' ||
      (a?.orgId === 'orono' &&
        ['super_admin', 'domain_admin'].includes(String(a?.roleId))))
  ) {
    return true;
  }
  const role: unknown = roleSnap.data()?.role;
  return role === 'manager' || (role === 'author' && ownerEmail === email);
}

/** Makes the staff session for each activity Part of a published module that has none (B11). */
export const plPublishModuleV1 = onCall(
  { memory: '512MiB', cors: ALLOWED_ORIGINS, invoker: 'public' },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    const auth = request.auth;
    if (!auth) throw new HttpsError('unauthenticated', 'Sign in required.');
    const email = (auth.token.email ?? '').toLowerCase();
    const db = admin.firestore();
    if (
      !email ||
      auth.token.email_verified !== true ||
      !(await isDistrictStaffToken(db, auth.token)) ||
      !(await isLiveCaller(db, auth.token)) ||
      !(await isGlobalFeatureGranted(
        db,
        'professional-learning',
        email,
        auth.uid
      ))
    ) {
      throw new HttpsError('permission-denied', 'Staff account required.');
    }

    const body = rec(request.data);
    const moduleId = typeof body.moduleId === 'string' ? body.moduleId : '';
    if (!moduleId || moduleId.length > 200 || moduleId.includes('/')) {
      throw new HttpsError('invalid-argument', 'Module required.');
    }
    if (Buffer.byteLength(JSON.stringify(body)) > MAX_PAYLOAD_BYTES) {
      throw new HttpsError('invalid-argument', 'The activities are too large.');
    }
    const moduleSnap = await db.doc(`pl_modules/${moduleId}`).get();
    const module = readModule(moduleSnap.data());
    const ownerEmail = String(moduleSnap.data()?.ownerEmail ?? '');
    if (!module || module.status !== 'published') {
      throw new HttpsError('failed-precondition', 'Publish the module first.');
    }
    if (!(await canEditModule(db, email, ownerEmail))) {
      throw new HttpsError('permission-denied', 'You can’t edit this module.');
    }

    const sessionsRef = db.doc(`pl_sessions/${moduleId}`);
    const existing = readSessionEntries((await sessionsRef.get()).data());
    const needed = partsNeedingSessions(module.parts, existing);
    const content = rec(body.content);
    const now = Date.now();
    const created: Record<string, PlSessionEntry> = {};

    for (const part of needed) {
      const given = rec(content[part.id]);
      if (given.id !== part.itemId) {
        throw new HttpsError(
          'invalid-argument',
          'An activity in this module could not be loaded.'
        );
      }
      const sessionId = randomUUID();
      const batch = db.batch();
      if (part.kind === 'quiz') {
        const code = await allocateJoinCode(db, liveSubLaunchDeps.newCode);
        batch.set(
          db.doc(`quiz_sessions/${sessionId}`),
          quizSessionDoc({
            moduleId,
            partId: part.id,
            sessionId,
            code,
            quiz: given,
            now,
          })
        );
        // Where the quiz scorers already look for a session's key.
        batch.set(
          db.doc(
            `users/${plOwner(moduleId)}/quiz_assignments/${sessionId}/key/answers`
          ),
          { questions: Array.isArray(given.key) ? given.key : [] }
        );
        batch.create(db.doc(`quiz_join_codes/${code}`), {
          teacherUid: plOwner(moduleId),
          createdAt: now,
        });
        batch.set(db.doc(`quiz_join_codes/${code}/sessions/${sessionId}`), {
          sessionId,
          teacherUid: plOwner(moduleId),
          createdAt: now,
        });
        created[part.id] = {
          kind: part.kind,
          itemId: part.itemId,
          sessionId,
          code,
          at: now,
        };
      } else {
        const { session, key } = videoSessionDocs({
          moduleId,
          partId: part.id,
          sessionId,
          activity: given,
          now,
        });
        batch.set(db.doc(`video_activity_sessions/${sessionId}`), session);
        batch.set(
          db.doc(`video_activity_sessions/${sessionId}/key/answers`),
          key
        );
        created[part.id] = {
          kind: part.kind,
          itemId: part.itemId,
          sessionId,
          at: now,
        };
      }
      await batch.commit();
    }

    if (Object.keys(created).length > 0) {
      await sessionsRef.set(
        { parts: created, updatedAt: now },
        { merge: true }
      );
    }
    return { created: Object.keys(created).length };
  }
);
