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
import { plCanEdit, plEditorRole } from './plRoles';
import {
  allocateJoinCode,
  fcCardsFromBundle,
  glPublicStepsFromKey,
  glSessionPresentation,
  liveSubLaunchDeps,
  publicQuestionsFromKey,
  vaClipFrom,
  vaNotesFrom,
  vaQuestionsFromKey,
} from './subLaunchAssignment';
import {
  readModule,
  SESSION_KINDS,
  sessionVariant,
  type PlPart,
} from './plProgressLogic';

/** The owner every Professional Learning session carries in place of a teacher's uid. */
export const plOwner = (moduleId: string) => `pl:${moduleId}`;

export interface PlSessionEntry {
  kind: string;
  itemId: string;
  sessionId: string;
  /** How the session runs, where the Part's requirement decides it (a Flashcards Check or Study). */
  variant: string;
  code?: string;
  at: number;
}

/** Where each kind's sessions live. */
export const SESSION_COLLECTIONS: Record<string, string> = {
  quiz: 'quiz_sessions',
  'video-activity': 'video_activity_sessions',
  'guided-learning': 'guided_learning_sessions',
  'mini-app': 'mini_app_sessions',
  flashcards: 'flashcard_sessions',
};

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

const GL_MODES = new Set(['structured', 'guided', 'explore']);

/** The staff guided activity, in submissions mode so a finish is recorded. */
export function glSessionDoc(args: {
  moduleId: string;
  partId: string;
  sessionId: string;
  set: Doc;
  now: number;
}): Doc {
  const { set } = args;
  return {
    ...glSessionPresentation(set),
    id: args.sessionId,
    teacherUid: plOwner(args.moduleId),
    audience: 'staff',
    plModuleId: args.moduleId,
    plPartId: args.partId,
    title: text(set.title, 'Guided activity'),
    mode: GL_MODES.has(String(set.mode)) ? set.mode : 'guided',
    publicSteps: glPublicStepsFromKey(set.steps),
    assignmentMode: 'submissions',
    ...(typeof set.schemaVersion === 'number'
      ? { schemaVersion: set.schemaVersion }
      : {}),
    playerV2: true,
    createdAt: args.now,
  };
}

/** The staff Mini App session, taking submissions. */
export function miniAppSessionDoc(args: {
  moduleId: string;
  partId: string;
  sessionId: string;
  app: Doc;
  now: number;
}): Doc {
  const { app } = args;
  const html = typeof app.html === 'string' ? app.html : '';
  const htmlFile = rec(app.htmlFile);
  const hasFile = typeof htmlFile.driveFileId === 'string';
  if (!html && !hasFile) {
    throw new HttpsError('invalid-argument', 'The Mini App has no content.');
  }
  const title = text(app.title, 'Mini App');
  return {
    id: args.sessionId,
    teacherUid: plOwner(args.moduleId),
    audience: 'staff',
    plModuleId: args.moduleId,
    plPartId: args.partId,
    appId: text(app.id, ''),
    appTitle: title,
    appHtml: html,
    ...(hasFile ? { appHtmlFile: htmlFile } : {}),
    assignmentName: title,
    status: 'active',
    submissionsEnabled: true,
    mode: 'submissions',
    // Results v2 gives the frame the SpartBoard.submit helper; old apps' posts still save.
    resultsVersion: 2,
    showCorrectAnswers: true,
    ...(app.manifest && typeof app.manifest === 'object'
      ? { manifest: app.manifest }
      : {}),
    createdAt: args.now,
  };
}

/** The staff Flashcards session: a self-rated Check when the Part needs a submission, else Study. */
export function flashcardSessionDoc(args: {
  moduleId: string;
  partId: string;
  sessionId: string;
  set: Doc;
  check: boolean;
  now: number;
}): Doc {
  const { set } = args;
  return {
    id: args.sessionId,
    teacherUid: plOwner(args.moduleId),
    audience: 'staff',
    plModuleId: args.moduleId,
    plPartId: args.partId,
    setId: text(set.id, ''),
    title: text(set.title, 'Flashcards'),
    kind: args.check ? 'check' : 'study',
    ...(args.check ? { checkMode: 'flashcards' } : { missedCards: true }),
    termLanguage:
      typeof set.termLanguage === 'string' ? set.termLanguage : 'en',
    definitionLanguage:
      typeof set.definitionLanguage === 'string'
        ? set.definitionLanguage
        : 'en',
    cards: fcCardsFromBundle(set.cards),
    classIds: [],
    classId: '',
    status: 'active',
    createdAt: args.now,
  };
}

/** The Parts that need a new session: activity Parts with none yet, or whose activity changed. */
export function partsNeedingSessions(
  parts: PlPart[],
  existing: Record<string, PlSessionEntry>
): PlPart[] {
  return parts.filter((p) => {
    if (!SESSION_KINDS.includes(p.kind) || !p.itemId) return false;
    const e = existing[p.id];
    return (
      !e ||
      e.kind !== p.kind ||
      e.itemId !== p.itemId ||
      e.variant !== sessionVariant(p)
    );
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
      variant: typeof e.variant === 'string' ? e.variant : '',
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
  return plCanEdit(await plEditorRole(db, email), email, ownerEmail);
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
    let created = 0;

    for (const part of needed) {
      const given = rec(content[part.id]);
      if (given.id !== part.itemId) {
        throw new HttpsError(
          'invalid-argument',
          'An activity in this module could not be loaded.'
        );
      }
      const sessionId = randomUUID();
      const variant = sessionVariant(part);
      const at = { moduleId, partId: part.id, sessionId, now };
      const sessionRef = db.doc(
        `${SESSION_COLLECTIONS[part.kind]}/${sessionId}`
      );
      const batch = db.batch();
      let code: string | undefined;
      if (part.kind === 'quiz') {
        code = await allocateJoinCode(db, liveSubLaunchDeps.newCode);
        batch.set(sessionRef, quizSessionDoc({ ...at, code, quiz: given }));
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
      } else if (part.kind === 'video-activity') {
        const { session, key } = videoSessionDocs({ ...at, activity: given });
        batch.set(sessionRef, session);
        batch.set(sessionRef.collection('key').doc('answers'), key);
      } else if (part.kind === 'guided-learning') {
        batch.set(sessionRef, glSessionDoc({ ...at, set: given }));
      } else if (part.kind === 'mini-app') {
        batch.set(sessionRef, miniAppSessionDoc({ ...at, app: given }));
        // Where the Mini App grader reads the author's answer key.
        const key = rec(given.key);
        if (Object.keys(key).length > 0)
          batch.set(sessionRef.collection('private').doc('key'), key);
      } else {
        batch.set(
          sessionRef,
          flashcardSessionDoc({ ...at, set: given, check: variant === 'check' })
        );
      }
      const entry: PlSessionEntry = {
        kind: part.kind,
        itemId: part.itemId,
        sessionId,
        variant,
        ...(code ? { code } : {}),
        at: now,
      };
      // In the same batch, so a later Part's failure leaves no unlisted session.
      batch.set(
        sessionsRef,
        { parts: { [part.id]: entry }, updatedAt: now },
        { merge: true }
      );
      await batch.commit();
      created += 1;
    }

    return { created };
  }
);
