import {
  onCall,
  HttpsError,
  type FunctionsErrorCode,
} from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { OPERATOR_ORG_ID, isLiveCaller } from './authz';
import { isDistrictStaffToken } from './districtStaff';
import { isGlobalFeatureGranted } from './featureGrant';
import { randomInt } from 'node:crypto';
import {
  CHECKED_REQUIREMENTS,
  CODE_ALPHABET_SIZE,
  CODE_LENGTH,
  certificateCode,
  completionDocs,
  isFoldedModule,
  readModuleInfo,
  SESSION_KINDS,
  assignmentReaches,
  completePart,
  readAssignment,
  readModule,
  readProgress,
  responseSubmitted,
  RESPONSE_PATHS,
  SCORED_KINDS,
  sessionVariant,
  type ActivityResult,
  type PlProgress,
  type PlPart,
  type CompleteError,
} from './plProgressLogic';
import { loadSessionContext } from './gradebook/gradeIndex';
import { readSessionEntries } from './plSessions';

/** The caller's work on a Part's staff session: submitted, and its percent once scored. */
async function activityResult(
  db: admin.firestore.Firestore,
  moduleId: string,
  part: PlPart,
  uid: string,
  email: string
): Promise<ActivityResult | null> {
  const entry = readSessionEntries(
    (await db.doc(`pl_sessions/${moduleId}`).get()).data()
  )[part.id];
  const path = RESPONSE_PATHS[part.kind];
  if (
    !entry ||
    !path ||
    entry.kind !== part.kind ||
    entry.itemId !== part.itemId ||
    entry.variant !== sessionVariant(part)
  ) {
    return null;
  }
  const snap = await db
    .doc(`${path[0]}/${entry.sessionId}/${path[1]}/${uid}`)
    .get();
  const response = snap.data();
  if (!response || String(response.staffEmail ?? '').toLowerCase() !== email) {
    return { submitted: false, pct: null };
  }
  if (!SCORED_KINDS.includes(part.kind)) {
    return { submitted: responseSubmitted(part.kind, response), pct: null };
  }
  const ctx = await loadSessionContext(
    db,
    part.kind === 'quiz' ? 'quiz' : 'video-activity',
    entry.sessionId
  );
  if (!ctx) return null;
  const row = ctx.score(uid, response, uid);
  if (!row) return { submitted: false, pct: null };
  return {
    submitted: row.state === 'scored' || row.state === 'awaiting-grade',
    pct: row.state === 'scored' ? row.rawPct : null,
  };
}

const MESSAGES: Record<CompleteError, [FunctionsErrorCode, string]> = {
  'not-found': ['not-found', 'That Part is no longer in the module.'],
  'not-available': ['failed-precondition', 'This module is not available.'],
  'not-self-serve': [
    'failed-precondition',
    'This Part is finished in its activity.',
  ],
  locked: ['failed-precondition', 'Finish the Parts before this one first.'],
  'text-required': ['invalid-argument', 'Write a reflection first.'],
  'already-completed': [
    'failed-precondition',
    'This module is already completed.',
  ],
  'not-submitted': ['failed-precondition', 'Submit the activity first.'],
  'score-pending': [
    'failed-precondition',
    'Your score isn’t ready yet. Check back after it is graded.',
  ],
  'score-low': ['failed-precondition', 'Your score is below the minimum.'],
};

const str = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.slice(0, max) : '';

export interface PlLearner {
  email: string;
  uid: string;
  name: string;
}

type RecordOutcome =
  | { ok: true; state: PlProgress['state'] }
  | { ok: false; code: FunctionsErrorCode; message: string };

const fail = (code: FunctionsErrorCode, message: string): RecordOutcome => ({
  ok: false,
  code,
  message,
});

/** Records one finished Part for a verified district staff learner; the record and certificate come with the last Part (L8, L13, L22). */
export async function recordPart(
  db: admin.firestore.Firestore,
  who: PlLearner,
  moduleId: string,
  partId: string,
  text: string
): Promise<RecordOutcome> {
  const { email } = who;
  const moduleData = (await db.doc(`pl_modules/${moduleId}`).get()).data();
  const module = readModule(moduleData);
  if (!module) return fail('not-found', 'This module is not available.');

  // A Catalog or Assign to staff module is open to all staff; otherwise an assignment has to reach the learner.
  let assignmentId: string | null = null;
  const folded =
    module.staffLink === true &&
    isFoldedModule(
      moduleId,
      (await db.doc(`pl_sessions/${moduleId}`).get()).data()
    );
  if (!module.catalog && !folded) {
    const member = (
      await db.doc(`organizations/${OPERATOR_ORG_ID}/members/${email}`).get()
    ).data();
    const me = {
      email,
      positionId:
        typeof member?.positionId === 'string' ? member.positionId : '',
      buildingIds: Array.isArray(member?.buildingIds)
        ? member.buildingIds.filter(
            (b: unknown): b is string => typeof b === 'string'
          )
        : [],
    };
    const assignments = await db
      .collection('pl_assignments')
      .where('moduleId', '==', moduleId)
      .get();
    const reaching = assignments.docs.find((d) => {
      const a = readAssignment(d.data());
      return a !== null && assignmentReaches(a, me);
    });
    if (!reaching) {
      return fail('permission-denied', 'This module is not assigned to you.');
    }
    assignmentId = reaching.id;
  }

  const part = module.parts.find((p) => p.id === partId);
  const checks =
    !!part &&
    SESSION_KINDS.includes(part.kind) &&
    CHECKED_REQUIREMENTS.includes(part.requirement.kind);
  const result = checks
    ? await activityResult(db, moduleId, part, who.uid, email)
    : null;
  if (checks && result === null) {
    return fail('failed-precondition', 'This activity isn’t ready yet.');
  }

  const ref = db.doc(`pl_progress/${email}/items/${moduleId}`);
  const outcome = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const prior = readProgress(snap.data());
    const next = completePart(
      module,
      prior,
      { moduleId, partId, text, assignmentId },
      Date.now(),
      result
    );
    if (typeof next === 'string') return next;
    const code = certificateCode(
      Uint8Array.from({ length: CODE_LENGTH }, () =>
        randomInt(CODE_ALPHABET_SIZE)
      )
    );
    const done = completionDocs(readModuleInfo(moduleData), next, who, code);
    if (!done) {
      tx.set(ref, next);
      return next;
    }
    // The record and certificate are written once, with the Part that finishes the module (L22, L24).
    const recordRef = db.collection('pl_records').doc();
    tx.create(recordRef, done.record);
    tx.create(db.doc(`pl_certificates/${code}`), done.certificate);
    tx.set(ref, { ...next, recordId: recordRef.id });
    return next;
  });
  if (outcome === 'score-low' && part && result?.pct != null) {
    return fail(
      'failed-precondition',
      `Your score was ${Math.round(result.pct)}%. ${part.requirement.minPercent}% is needed. Take it again.`
    );
  }
  if (typeof outcome === 'string') {
    const [code, message] = MESSAGES[outcome];
    return fail(code, message);
  }
  return { ok: true, state: outcome.state };
}

/** Records one finished Part for the caller (PROFESSIONAL_LEARNING.md L8, L13); progress is written only here and by the staff response triggers. */
export const plProgressV1 = onCall(
  { memory: '256MiB', cors: ALLOWED_ORIGINS, invoker: 'public' },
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

    const body: unknown = request.data;
    const data: Record<string, unknown> =
      body && typeof body === 'object' ? { ...body } : {};
    const moduleId = str(data.moduleId, 200);
    const partId = str(data.partId, 40);
    if (!moduleId || !partId) {
      throw new HttpsError('invalid-argument', 'Module and Part required.');
    }
    const outcome = await recordPart(
      db,
      { email, uid: auth.uid, name: str(auth.token.name, 200) },
      moduleId,
      partId,
      str(data.text, 20000)
    );
    if (!outcome.ok) throw new HttpsError(outcome.code, outcome.message);
    return { state: outcome.state };
  }
);
