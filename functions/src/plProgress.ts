import {
  onCall,
  HttpsError,
  type FunctionsErrorCode,
} from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { isLiveCaller } from './authz';
import { isDistrictStaffToken } from './districtStaff';
import { isGlobalFeatureGranted } from './featureGrant';
import { staffNameForUid } from './staffName';
import { randomInt } from 'node:crypto';
import {
  CHECKED_REQUIREMENTS,
  CODE_ALPHABET_SIZE,
  CODE_LENGTH,
  certificateCode,
  checkInEvent,
  cycleOf,
  failedAttempt,
  currentCycle,
  dueCompletion,
  heldUntil,
  isHeld,
  openedCycle,
  readProgress,
  completionDocs,
  eventStage,
  readEventCodes,
  isFoldedModule,
  readModuleInfo,
  readUpload,
  SESSION_KINDS,
  assignmentReaches,
  completePart,
  readAssignment,
  readModule,
  responseSubmittedAt,
  staleResponse,
  RESPONSE_PATHS,
  SCORED_KINDS,
  sessionVariant,
  type ActivityResult,
  type PlProgress,
  type PlUpload,
  type PlPart,
  type PlModule,
  FRESH_KINDS,
  type CompleteError,
  type PlRepeat,
} from './plProgressLogic';
import { loadSessionContext } from './gradebook/gradeIndex';
import { withGradeDocs } from './gradebook/gradeReaders';
import { readSessionEntries } from './plSessions';
import { isPathData, readPath } from './plPathLogic';
import {
  completePathsWith,
  finishPath,
  learnerFacts,
  pathModuleAccess,
  pathReach,
  pathsWithModule,
} from './plPaths';

async function responseRef(
  db: admin.firestore.Firestore,
  moduleId: string,
  part: PlPart,
  uid: string
): Promise<{
  sessionId: string;
  session: admin.firestore.DocumentReference;
  ref: admin.firestore.DocumentReference;
} | null> {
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
  return {
    sessionId: entry.sessionId,
    session: db.doc(`${path[0]}/${entry.sessionId}`),
    ref: db.doc(`${path[0]}/${entry.sessionId}/${path[1]}/${uid}`),
  };
}

const ownResponse = (
  data: admin.firestore.DocumentData | undefined,
  email: string
) =>
  data && String(data.staffEmail ?? '').toLowerCase() === email
    ? data
    : undefined;

async function activityResult(
  db: admin.firestore.Firestore,
  moduleId: string,
  part: PlPart,
  uid: string,
  email: string
): Promise<ActivityResult | null> {
  const found = await responseRef(db, moduleId, part, uid);
  if (!found) return null;
  const response = ownResponse((await found.ref.get()).data(), email);
  if (!response) return { submitted: false, pct: null };
  if (!SCORED_KINDS.includes(part.kind)) {
    const submittedAt = responseSubmittedAt(part.kind, response);
    return { submitted: submittedAt !== null, pct: null, submittedAt };
  }
  const ctx = await loadSessionContext(
    db,
    part.kind === 'quiz' ? 'quiz' : 'video-activity',
    found.sessionId
  );
  if (!ctx) return null;
  const [graded] = await withGradeDocs(db, ctx.kind, found.session, [
    { id: uid, data: response },
  ]);
  const row = ctx.score(uid, graded?.data ?? response, uid);
  if (!row) return { submitted: false, pct: null };
  return {
    submitted: row.state === 'scored' || row.state === 'awaiting-grade',
    pct: row.state === 'scored' ? row.rawPct : null,
    attempt: row.attemptNumber,
    submittedAt: row.submittedAt,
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
  'file-required': [
    'failed-precondition',
    'That file couldn’t be uploaded. Try again.',
  ],
  'ratings-required': ['invalid-argument', 'Rate every statement first.'],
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
  'not-checked-in': ['failed-precondition', 'Enter the check-in code first.'],
  stuck: [
    'failed-precondition',
    'You have used all your attempts. Ask the module’s author for another attempt.',
  ],
  'too-soon': [
    'failed-precondition',
    'This attempt came before the wait was over. Take it again after the wait.',
  ],
};

const str = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.slice(0, max) : '';

export interface PlLearner {
  email: string;
  uid: string;
  name: string;
}

type Failure = {
  ok: false;
  code: FunctionsErrorCode;
  message: string;
  details?: { takeAgain: true };
};
type RecordOutcome = { ok: true; state: PlProgress['state'] } | Failure;

const fail = (code: FunctionsErrorCode, message: string): Failure => ({
  ok: false,
  code,
  message,
});

export const ARCHIVED_CYCLES = 'archivedCycles';

async function learnerScope(
  db: admin.firestore.Firestore,
  email: string,
  moduleId: string,
  module: PlModule
): Promise<{ assignmentId: string | null; repeats: PlRepeat[] } | null> {
  const folded =
    module.staffLink === true &&
    isFoldedModule(
      moduleId,
      (await db.doc(`pl_sessions/${moduleId}`).get()).data()
    );
  if (folded) return { assignmentId: null, repeats: [] };
  const me = await learnerFacts(db, email);
  const assignments = await db
    .collection('pl_assignments')
    .where('moduleId', '==', moduleId)
    .get();
  const reaching = assignments.docs.flatMap((d) => {
    const a = readAssignment(d.data());
    return a !== null && assignmentReaches(a, me) ? [{ id: d.id, a }] : [];
  });
  const repeats = reaching.flatMap(({ a }) => (a.repeat ? [a.repeat] : []));
  if (reaching.length) return { assignmentId: reaching[0].id, repeats };
  if (
    !module.catalog &&
    (await pathsWithModule(db, moduleId, me)).length === 0
  ) {
    return null;
  }
  return { assignmentId: null, repeats };
}

export async function freshPart(
  db: admin.firestore.Firestore,
  who: Pick<PlLearner, 'email' | 'uid'>,
  moduleId: string,
  partId: string
): Promise<{ ok: true; reset: boolean } | Failure> {
  const module = readModule(
    (await db.doc(`pl_modules/${moduleId}`).get()).data()
  );
  const part = module?.parts.find((p) => p.id === partId);
  if (!module || !part)
    return fail('not-found', 'This module is not available.');
  if (module.status !== 'published' || !FRESH_KINDS.includes(part.kind)) {
    return { ok: true, reset: false };
  }
  const scope = await learnerScope(db, who.email, moduleId, module);
  if (!scope) {
    return fail('permission-denied', 'This module is not assigned to you.');
  }
  const found = await responseRef(db, moduleId, part, who.uid);
  if (!found) return { ok: true, reset: false };
  const progressRef = db.doc(`pl_progress/${who.email}/items/${moduleId}`);
  const reset = await db.runTransaction(async (tx) => {
    const prior = cycleOf(
      (await tx.get(progressRef)).data(),
      scope.repeats,
      Date.now(),
      scope.assignmentId
    );
    const response = ownResponse((await tx.get(found.ref)).data(), who.email);
    if (
      !prior?.cycleFrom ||
      !response ||
      !staleResponse(module, prior, partId, response)
    ) {
      return false;
    }
    const attempts =
      part.kind === 'mini-app'
        ? (await tx.get(found.ref.collection('attempts'))).docs
        : [];
    const archiveRef = progressRef
      .collection(ARCHIVED_CYCLES)
      .doc(`${partId}-${prior.cycleFrom}`);
    tx.set(archiveRef, {
      partId,
      kind: part.kind,
      sessionId: found.sessionId,
      cycleFrom: prior.cycleFrom,
      archivedAt: Date.now(),
      response,
    });
    for (const attempt of attempts) {
      tx.set(archiveRef.collection('attempts').doc(attempt.id), attempt.data());
      tx.delete(attempt.ref);
    }
    tx.delete(found.ref);
    return true;
  });
  return { ok: true, reset };
}

function writeProgress(
  db: admin.firestore.Firestore,
  tx: admin.firestore.Transaction,
  ref: admin.firestore.DocumentReference,
  moduleData: unknown,
  next: PlProgress,
  who: PlLearner
): void {
  const code = certificateCode(
    Uint8Array.from({ length: CODE_LENGTH }, () =>
      randomInt(CODE_ALPHABET_SIZE)
    )
  );
  const done = completionDocs(readModuleInfo(moduleData), next, who, code);
  if (!done) {
    tx.set(ref, next);
    return;
  }
  const recordRef = db.collection('pl_records').doc();
  tx.create(recordRef, done.record);
  tx.create(db.doc(`pl_certificates/${code}`), done.certificate);
  tx.set(ref, { ...next, recordId: recordRef.id });
}

function settleHold(
  db: admin.firestore.Firestore,
  tx: admin.firestore.Transaction,
  ref: admin.firestore.DocumentReference,
  target: { module: PlModule; moduleData: unknown },
  current: PlProgress | null,
  now: number,
  who: PlLearner
): PlProgress | null {
  const due = dueCompletion(target.module, current, now);
  if (due) {
    writeProgress(db, tx, ref, target.moduleData, due, who);
    return due;
  }
  const moved = heldUntil(target.module, current, now);
  if (moved) tx.set(ref, moved);
  return moved;
}

export async function settleHeldModule(
  db: admin.firestore.Firestore,
  who: PlLearner,
  moduleId: string
): Promise<PlProgress | null> {
  const moduleData = (await db.doc(`pl_modules/${moduleId}`).get()).data();
  const module = isPathData(moduleData) ? null : readModule(moduleData);
  if (module?.status !== 'published') return null;
  const scope = await learnerScope(db, who.email, moduleId, module);
  if (!scope) return null;
  const ref = db.doc(`pl_progress/${who.email}/items/${moduleId}`);
  const settled = await db.runTransaction(async (tx) => {
    const current = readProgress((await tx.get(ref)).data());
    return isHeld(current)
      ? settleHold(
          db,
          tx,
          ref,
          { module, moduleData },
          current,
          Date.now(),
          who
        )
      : null;
  });
  if (settled?.state === 'completed') {
    await completePathsWith(db, who, moduleId);
  }
  return settled;
}

export async function openModule(
  db: admin.firestore.Firestore,
  who: PlLearner,
  moduleId: string
): Promise<
  { ok: true; opened: boolean; state: PlProgress['state'] | null } | Failure
> {
  const moduleData = (await db.doc(`pl_modules/${moduleId}`).get()).data();
  if (isPathData(moduleData)) return { ok: true, opened: false, state: null };
  const module = readModule(moduleData);
  if (!module) return fail('not-found', 'This module is not available.');
  if (module.status !== 'published') {
    return { ok: true, opened: false, state: null };
  }
  const scope = await learnerScope(db, who.email, moduleId, module);
  if (!scope) {
    return fail('permission-denied', 'This module is not assigned to you.');
  }
  const ref = db.doc(`pl_progress/${who.email}/items/${moduleId}`);
  const outcome = await db.runTransaction(async (tx) => {
    const stored = (await tx.get(ref)).data();
    const now = Date.now();
    const current = currentCycle(readProgress(stored), scope.repeats, now);
    const settled = settleHold(
      db,
      tx,
      ref,
      { module, moduleData },
      current,
      now,
      who
    );
    if (settled) {
      return {
        opened: false,
        finished: settled.state === 'completed',
        state: settled.state,
      };
    }
    const next = openedCycle(module, stored, scope.repeats, now, {
      moduleId,
      assignmentId: scope.assignmentId,
    });
    if (next) tx.set(ref, next);
    return {
      opened: next !== null,
      finished: false,
      state: (next ?? current)?.state ?? null,
    };
  });
  if (outcome.finished) await completePathsWith(db, who, moduleId);
  return { ok: true, opened: outcome.opened, state: outcome.state };
}

export async function recordPart(
  db: admin.firestore.Firestore,
  who: PlLearner,
  moduleId: string,
  partId: string,
  text: string,
  code = '',
  file: PlUpload | null = null,
  ratings: unknown = null
): Promise<RecordOutcome> {
  const { email } = who;
  const moduleData = (await db.doc(`pl_modules/${moduleId}`).get()).data();
  if (isPathData(moduleData)) return recordPath(db, who, moduleId, moduleData);
  const module = readModule(moduleData);
  if (!module) return fail('not-found', 'This module is not available.');
  const scope = await learnerScope(db, email, moduleId, module);
  if (!scope) {
    return fail('permission-denied', 'This module is not assigned to you.');
  }
  const { assignmentId, repeats } = scope;
  const cycle = (data: unknown) =>
    cycleOf(data, repeats, Date.now(), assignmentId);

  const part = module.parts.find((p) => p.id === partId);
  const ref = db.doc(`pl_progress/${email}/items/${moduleId}`);
  if (part?.kind === 'event') {
    const stage = eventStage(
      readEventCodes(
        (await db.doc(`pl_event_codes/${moduleId}`).get()).data(),
        partId
      ),
      code
    );
    if (!stage) {
      return fail(
        'failed-precondition',
        'That code doesn’t match. Check it and try again.'
      );
    }
    if (stage === 'in') {
      const checkedIn = await db.runTransaction(async (tx) => {
        const next = checkInEvent(
          module,
          cycle((await tx.get(ref)).data()),
          { moduleId, partId, assignmentId },
          Date.now()
        );
        if (typeof next !== 'string') tx.set(ref, next);
        return next;
      });
      if (typeof checkedIn === 'string') {
        const [c, message] = MESSAGES[checkedIn];
        return fail(c, message);
      }
      return { ok: true, state: checkedIn.state };
    }
  }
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

  const outcome = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const prior = cycle(snap.data());
    const now = Date.now();
    const next = completePart(
      module,
      prior,
      { moduleId, partId, text, file, ratings, assignmentId },
      now,
      result
    );
    if (typeof next === 'string') {
      if ((next === 'score-low' || next === 'stuck') && part && result) {
        const capped =
          (part.requirement.maxAttempts ?? 0) > 0 ||
          (part.requirement.waitHours ?? 0) > 0;
        if (capped) {
          tx.set(
            ref,
            failedAttempt(
              prior,
              { moduleId, partId, assignmentId },
              module,
              result,
              Date.now()
            )
          );
        }
      }
      return next;
    }
    writeProgress(db, tx, ref, moduleData, next, who);
    return next;
  });
  if (outcome === 'score-low' && part && result?.pct != null) {
    return {
      ...fail(
        'failed-precondition',
        `Your score was ${Math.round(result.pct)}%. ${part.requirement.minPercent}% is needed. Take it again.`
      ),
      details: { takeAgain: true },
    };
  }
  if (outcome === 'too-soon' && part) {
    return fail(
      'failed-precondition',
      `This attempt came before the wait was over. Wait ${part.requirement.waitHours ?? 0} hours after a missed score, then take it again.`
    );
  }
  if (typeof outcome === 'string') {
    const [code, message] = MESSAGES[outcome];
    return fail(code, message);
  }
  if (outcome.state === 'completed') {
    await completePathsWith(db, who, moduleId);
  }
  return { ok: true, state: outcome.state };
}

async function recordPath(
  db: admin.firestore.Firestore,
  who: PlLearner,
  pathId: string,
  data: Record<string, unknown>
): Promise<RecordOutcome> {
  const path = readPath(data);
  if (!path) return fail('not-found', 'This path is not available.');
  const access = await pathModuleAccess(
    db,
    pathId,
    data,
    path.nodes.map((n) => n.moduleId)
  );
  if (access.foreign) return fail('not-found', 'This path is not available.');
  const me = await learnerFacts(db, who.email);
  const assignmentId = await pathReach(db, pathId, path, me);
  if (assignmentId === undefined) {
    return fail('permission-denied', 'This path is not assigned to you.');
  }
  const outcome = await finishPath(db, who, me, {
    id: pathId,
    data,
    path,
    assignmentId,
  });
  if (outcome === 'open') {
    return fail(
      'failed-precondition',
      'Finish the modules on your route first.'
    );
  }
  return { ok: true, state: 'completed' };
}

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
    if (moduleId && data.open === true) {
      const opened = await openModule(
        db,
        {
          email,
          uid: auth.uid,
          name: await staffNameForUid(db, admin.auth(), auth.uid),
        },
        moduleId
      );
      if (!opened.ok) throw new HttpsError(opened.code, opened.message);
      return { opened: opened.opened, state: opened.state };
    }
    if (!moduleId || !partId) {
      throw new HttpsError('invalid-argument', 'Module and Part required.');
    }
    if (data.fresh === true) {
      const fresh = await freshPart(
        db,
        { email, uid: auth.uid },
        moduleId,
        partId
      );
      if (!fresh.ok) throw new HttpsError(fresh.code, fresh.message);
      return { reset: fresh.reset };
    }
    const outcome = await recordPart(
      db,
      {
        email,
        uid: auth.uid,
        name: await staffNameForUid(db, admin.auth(), auth.uid),
      },
      moduleId,
      partId,
      str(data.text, 20000),
      str(data.code, 40),
      readUpload(data.file),
      data.ratings
    );
    if (!outcome.ok)
      throw new HttpsError(outcome.code, outcome.message, outcome.details);
    return { state: outcome.state };
  }
);
