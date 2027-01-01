import { modificationLevelOf } from './shared/quizModificationLevels';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { parseChooseSections, parseCountedChoices } from './quizSectionsChosen';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import './functionsInit';
import {
  AGGREGATE_SCHEMA_VERSION,
  capAnswer,
  computeAssessmentAggregate,
  parseTargets,
  resolveGroupQuestions,
  type AggregatePayload,
  type CompletedResponse,
  type ManualGrade,
  type QuestionTargetSnapshot,
  type RawAnswer,
  type SessionInput,
  unshownQuizQuestionIds,
  type ServedOverride,
} from './plcAssessmentMath';
import { withQuizSessionContent } from './quizSessionContent';
import {
  computeFlashcardAggregate,
  parseFlashcardCheckCards,
  parseSubmittedFlashcardCheck,
  type FlashcardCheckSessionInput,
  type SubmittedFlashcardCheck,
} from './plcFlashcardAggregate';
import { activePlcMemberUids } from './plcActiveMembers';
import { syncedGroupHasParticipant } from './syncedGroupTrust';
import { sessionClassPredicate } from './sessionClassFilter';
import {
  CLASS_LIST_SECRETS,
  flashcardProgressInPlay,
} from './flashcardRemovedClass';
import { calcAttemptKey } from './shared/quizCalculated';
import { quizGradesOf, readQuizGradeSnaps } from './quizGradeDocs';
import { readVideoGradeSnaps } from './shared/readVideoActivityGrade';
import { asString } from './utils/guards';
import { parseMediaArtifact, parseResponseMedia } from './quizMediaSlots';
import { isDocumentId } from './utils/ids';

type Firestore = admin.firestore.Firestore;

export const RECOMPUTE_BATCH_LIMIT = 50;

function parseAnswer(raw: unknown): RawAnswer | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const questionId = asString(r.questionId);
  if (questionId.length === 0) return null;
  return {
    questionId,
    answer: capAnswer(asString(r.answer)),
    answeredAt: typeof r.answeredAt === 'number' ? r.answeredAt : undefined,
    status: r.status === 'draft' ? 'draft' : undefined,
    unresponded: r.unresponded ?? undefined,
    takeIndex: typeof r.takeIndex === 'number' ? r.takeIndex : undefined,
    paperTranscript:
      r.paperTranscript === 'pending' ||
      r.paperTranscript === 'blank' ||
      r.paperTranscript === 'done' ||
      r.paperTranscript === 'image'
        ? r.paperTranscript
        : undefined,
    ...(typeof r.paperScanId === 'string'
      ? { paperScanId: r.paperScanId }
      : {}),
    ...(Array.isArray(r.artifacts) && r.artifacts.length > 0
      ? { artifacts: r.artifacts.map(parseMediaArtifact) }
      : {}),
  };
}

export function parseCompletedResponse(
  raw: Record<string, unknown>
): CompletedResponse {
  const answers = Array.isArray(raw.answers)
    ? raw.answers.map(parseAnswer).filter((a): a is RawAnswer => a !== null)
    : [];
  const grading = currentShortAnswerGrading(raw.grading, raw.answers);
  return {
    studentUid: asString(raw.studentUid),
    answers,
    score:
      typeof raw.score === 'number' && Number.isFinite(raw.score)
        ? raw.score
        : null,
    servedQuestionIds: Array.isArray(raw.servedQuestionIds)
      ? raw.servedQuestionIds.filter(
          (id): id is string => typeof id === 'string' && id.length > 0
        )
      : undefined,
    classPeriod: asString(raw.classPeriod) || undefined,
    classId: asString(raw.classId) || undefined,
    paperAttested:
      asString(raw.paperBatchId) !== '' ||
      asString(raw.paperWrittenBatchId) !== '',
    manualGrades: parseManualGrades(grading),
    ...excusedField(grading),
    media: parseResponseMedia(grading, raw.artifactArchive),
    countedChoices: parseCountedChoices(raw),
    modificationLevel: raw.modificationLevel,
  };
}

export function liveVideoResponseData(
  data: Record<string, unknown>
): Record<string, unknown> {
  const checked = data.checkedAnswers;
  if (typeof checked !== 'object' || checked === null) return data;
  const first = new Set<string>();
  const answers = Array.isArray(data.answers) ? data.answers : [];
  return {
    ...data,
    answers: answers.filter((a: unknown) => {
      const r = (typeof a === 'object' && a !== null ? a : {}) as Record<
        string,
        unknown
      >;
      const id = asString(r.questionId);
      if (first.has(id)) return false;
      first.add(id);
      const rec = (checked as Record<string, unknown>)[id];
      return (
        typeof rec === 'object' &&
        rec !== null &&
        (rec as Record<string, unknown>).answer === r.answer
      );
    }),
  };
}

export function currentShortAnswerGrading(
  grading: unknown,
  answers: unknown
): unknown {
  if (typeof grading !== 'object' || grading === null) return grading;
  const list = Array.isArray(answers) ? answers : [];
  return Object.fromEntries(
    Object.entries(grading as Record<string, unknown>).filter(([qid, g]) => {
      const at =
        typeof g === 'object' && g !== null
          ? (g as Record<string, unknown>).answeredAt
          : undefined;
      return (
        at === undefined ||
        list.some(
          (a) =>
            typeof a === 'object' &&
            a !== null &&
            (a as Record<string, unknown>).questionId === qid &&
            (a as Record<string, unknown>).answeredAt === at
        )
      );
    })
  );
}

function excusedField(grading: unknown): {
  excusedQuestionIds?: string[];
} {
  if (typeof grading !== 'object' || grading === null) return {};
  const ids = Object.entries(grading as Record<string, unknown>)
    .filter(
      ([key, value]) =>
        !key.includes('::') &&
        typeof value === 'object' &&
        value !== null &&
        (value as Record<string, unknown>).excused === true
    )
    .map(([key]) => key);
  return ids.length > 0 ? { excusedQuestionIds: ids } : {};
}

export function parseManualGrades(
  raw: unknown
): Record<string, ManualGrade> | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const out: Record<string, ManualGrade> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key.includes('::') || typeof value !== 'object' || value === null)
      continue;
    if ((value as Record<string, unknown>).excused === true) continue;
    const points = (value as Record<string, unknown>).pointsAwarded;
    if (typeof points !== 'number' || !Number.isFinite(points)) continue;
    const scores = (value as Record<string, unknown>).rubricScores;
    const scoredCriterionIds = Array.isArray(scores)
      ? scores
          .map((sc) =>
            typeof sc === 'object' && sc !== null
              ? asString((sc as Record<string, unknown>).criterionId)
              : ''
          )
          .filter((id) => id.length > 0)
      : [];
    out[key] =
      (value as Record<string, unknown>).override === true
        ? { pointsAwarded: points, scoredCriterionIds, override: true }
        : { pointsAwarded: points, scoredCriterionIds };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function teacherNamesFromPlc(
  plc: Record<string, unknown> | undefined
): Map<string, string> {
  const names = new Map<string, string>();
  const members = plc?.members;
  if (typeof members !== 'object' || members === null) return names;
  for (const [uid, m] of Object.entries(members as Record<string, unknown>)) {
    if (typeof m === 'object' && m !== null) {
      names.set(uid, asString((m as Record<string, unknown>).displayName));
    }
  }
  return names;
}

export function syncedGroupEntitled(
  group: Record<string, unknown> | undefined,
  contributorUids: Iterable<string>
): boolean {
  for (const uid of contributorUids) {
    if (syncedGroupHasParticipant(group, uid)) return true;
  }
  return false;
}

export function parseLenientFibLocales(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((l): l is string => typeof l === 'string' && l !== '')
    : [];
}

export function parseLocalizedFibAnswers(
  raw: unknown
): Record<string, Record<string, string[]>> | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const out: Record<string, Record<string, string[]>> = {};
  for (const [questionId, byLocale] of Object.entries(
    raw as Record<string, unknown>
  )) {
    if (typeof byLocale !== 'object' || byLocale === null) continue;
    const locales: Record<string, string[]> = {};
    for (const [locale, answers] of Object.entries(
      byLocale as Record<string, unknown>
    )) {
      if (!Array.isArray(answers)) continue;
      const kept = answers.filter(
        (a): a is string => typeof a === 'string' && a.trim() !== ''
      );
      if (kept.length > 0) locales[locale] = kept;
    }
    if (Object.keys(locales).length > 0) out[questionId] = locales;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function parsePaperWrittenQuestionIds(
  raw: unknown
): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((id): id is string => typeof id === 'string');
}

export function parseServedLanguages(
  raw: unknown,
  modifiedWording = false
): Record<string, ServedOverride> | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const out: Record<string, ServedOverride> = {};
  for (const [uid, override] of Object.entries(
    raw as Record<string, unknown>
  )) {
    if (typeof override !== 'object' || override === null) continue;
    const { language } = override as Record<string, unknown>;
    const entry: ServedOverride = {};
    if (typeof language === 'string' && language.length > 0)
      entry.language = language;
    const level = modifiedWording ? modificationLevelOf(override) : 0;
    if (level > 0) entry.modifiedQuestions = true;
    if (level === 2) entry.modificationLevel = 2;
    if (Object.keys(entry).length > 0) out[uid] = entry;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function parseServedLanguageMap(
  raw: unknown
): Record<string, string> | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const out: Record<string, string> = {};
  for (const [uid, language] of Object.entries(
    raw as Record<string, unknown>
  )) {
    if (typeof language === 'string' && language.length > 0)
      out[uid] = language;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

async function claimDirtyMark(
  db: Firestore,
  ref: admin.firestore.DocumentReference
): Promise<{
  assessment: admin.firestore.DocumentData;
  dirtyAtRead: unknown;
} | null> {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const assessment = snap.data() ?? {};
    const current: unknown = assessment.dirtyAt ?? null;
    if (typeof current === 'number' && current > 0) {
      tx.update(ref, { dirtyAt: -current });
      return { assessment, dirtyAtRead: -current };
    }
    return { assessment, dirtyAtRead: current };
  });
}

async function clearDirtyIfUnchanged(
  db: Firestore,
  ref: admin.firestore.DocumentReference,
  dirtyAtRead: unknown
): Promise<void> {
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const current: unknown = snap.data()?.dirtyAt ?? null;
    if (current === (dirtyAtRead ?? null)) tx.update(ref, { dirtyAt: null });
  });
}

async function flashcardAggregateFor(
  db: Firestore,
  plcRef: admin.firestore.DocumentReference,
  plcId: string,
  assessmentId: string,
  title: string,
  syncGroupId: string
): Promise<AggregatePayload> {
  const [sessionsSnap, plcSnap] = await Promise.all([
    db
      .collection('flashcard_sessions')
      .where('plcId', '==', plcId)
      .where('syncGroupId', '==', syncGroupId)
      .get(),
    plcRef.get(),
  ]);
  const teacherNames = teacherNamesFromPlc(plcSnap.data());
  const activeMembers = activePlcMemberUids(plcSnap.data());
  const sessions: FlashcardCheckSessionInput[] = [];
  let unreadClassList: Error | null = null;
  const setTargets = new Map<string, Promise<QuestionTargetSnapshot[]>>();
  const targetsOf = (teacherUid: string, setId: string) => {
    const key = `${teacherUid}/${setId}`;
    let pending = setTargets.get(key);
    if (!pending) {
      pending = isDocumentId(setId)
        ? db
            .doc(`users/${teacherUid}/flashcard_sets/${setId}`)
            .get()
            .then((snap) => parseTargets(snap.data()?.targets))
        : Promise.resolve([]);
      setTargets.set(key, pending);
    }
    return pending;
  };
  for (const sessionDoc of sessionsSnap.docs) {
    const s = sessionDoc.data();
    const teacherUid = asString(s.teacherUid);
    if (!activeMembers.has(teacherUid)) continue;
    if (s.kind !== 'check' || s.audience === 'staff') continue;
    const [progressSnap, contentSnap, targets] = await Promise.all([
      sessionDoc.ref.collection('progress').get(),
      s.cardsInContent === true
        ? sessionDoc.ref.collection('content').doc('cards').get()
        : Promise.resolve(null),
      targetsOf(teacherUid, asString(s.setId)),
    ]);
    const { progress, unread } = await flashcardProgressInPlay(
      db,
      s,
      progressSnap.docs
    );
    unreadClassList ??= unread;
    sessions.push({
      id: sessionDoc.id,
      teacherUid,
      teacherName: teacherNames.get(teacherUid) ?? '',
      checkMode: asString(s.checkMode),
      cards: parseFlashcardCheckCards(
        contentSnap ? contentSnap.data()?.cards : s.cards
      ),
      submissions: progress
        .map((data) => parseSubmittedFlashcardCheck(data))
        .filter((p): p is SubmittedFlashcardCheck => p !== null),
      targets,
    });
  }
  if (unreadClassList) {
    const failures: unknown = (
      await failureRef(db, plcId, assessmentId).get()
    ).data()?.count;
    if (failures !== RECOMPUTE_MAX_FAILURES - 1) throw unreadClassList;
    logger.warn('recomputePlcAssessments: published without a class list', {
      plcId,
      assessmentId,
      error: unreadClassList.message,
    });
  }
  return computeFlashcardAggregate({ assessmentId, title, sessions });
}

export async function recomputeOnePlcAssessment(
  db: Firestore,
  plcId: string,
  assessmentId: string
): Promise<void> {
  const plcRef = db.collection('plcs').doc(plcId);
  const assessmentRef = plcRef.collection('assessments').doc(assessmentId);
  const aggregateRef = plcRef.collection('aggregates').doc(assessmentId);

  const claimed = await claimDirtyMark(db, assessmentRef);
  if (!claimed) {
    await aggregateRef.delete();
    return;
  }
  const { assessment, dirtyAtRead } = claimed;
  const syncGroupId = asString(assessment.syncGroupId);

  if (assessment.deletedAt != null || syncGroupId.length === 0) {
    await aggregateRef.delete();
    await clearDirtyIfUnchanged(db, assessmentRef, dirtyAtRead);
    return;
  }
  if (assessment.kind === 'flashcard-check') {
    const payload = await flashcardAggregateFor(
      db,
      plcRef,
      plcId,
      assessmentId,
      asString(assessment.title),
      syncGroupId
    );
    await aggregateRef.set({
      ...payload,
      ranAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    await clearDirtyIfUnchanged(db, assessmentRef, dirtyAtRead);
    return;
  }

  const isVideo = assessment.kind === 'video-activity';
  const [sessionsSnap, syncedSnap, plcSnap] = await Promise.all([
    db
      .collection(isVideo ? 'video_activity_sessions' : 'quiz_sessions')
      .where('plcId', '==', plcId)
      .where('syncGroupId', '==', syncGroupId)
      .get(),
    db
      .collection(isVideo ? 'synced_video_activities' : 'synced_quizzes')
      .doc(syncGroupId)
      .get(),
    plcRef.get(),
  ]);
  const teacherNames = teacherNamesFromPlc(plcSnap.data());
  const activeMembers = activePlcMemberUids(plcSnap.data());

  const sessions: SessionInput[] = [];
  const assignmentKeys: unknown[] = [];
  for (const sessionDoc of sessionsSnap.docs) {
    if (!activeMembers.has(asString(sessionDoc.data().teacherUid))) continue;
    const s = await withQuizSessionContent(sessionDoc.ref, sessionDoc.data());
    const teacherUid = asString(s.teacherUid);
    const assignmentId = asString(s.assignmentId) || sessionDoc.id;
    const assignmentOk = !!teacherUid && isDocumentId(assignmentId);
    const completedResponses = sessionDoc.ref.collection('responses');
    const [responsesSnap, grades, assignmentSnap, keySnap] = await Promise.all([
      isVideo
        ? completedResponses.where('completedAt', '!=', null).get()
        : completedResponses.where('status', '==', 'completed').get(),
      quizGradesOf(sessionDoc.ref),
      assignmentOk && !isVideo
        ? db
            .collection('users')
            .doc(teacherUid)
            .collection('quiz_assignments')
            .doc(assignmentId)
            .get()
        : Promise.resolve(null),
      isVideo
        ? sessionDoc.ref.collection('key').doc('answers').get()
        : assignmentOk
          ? db
              .collection('users')
              .doc(teacherUid)
              .collection('quiz_assignments')
              .doc(assignmentId)
              .collection('key')
              .doc('answers')
              .get()
          : Promise.resolve(null),
    ]);
    const keyQuestions: unknown = keySnap?.data()?.questions;
    if (Array.isArray(keyQuestions)) {
      assignmentKeys.push(...(keyQuestions as unknown[]));
    }
    const assignmentData: Record<string, unknown> | undefined =
      assignmentSnap?.data();
    const keepClass = sessionClassPredicate(s);
    const readGrade = isVideo ? readVideoGradeSnaps : readQuizGradeSnaps;
    const live = isVideo && s.sessionMode === 'teacher';
    const asked = new Set(
      Array.isArray(
        (s.live as Record<string, unknown> | undefined)?.askedQuestionIds
      )
        ? ((s.live as Record<string, unknown>).askedQuestionIds as unknown[])
        : []
    );
    const questionSnapshot = assignmentData?.questionSnapshot;
    sessions.push({
      id: sessionDoc.id,
      teacherUid,
      teacherName: teacherNames.get(teacherUid) ?? '',
      publicQuestions: (Array.isArray(s.publicQuestions)
        ? s.publicQuestions
        : []
      ).filter(
        (q: unknown) =>
          !live || asked.has((q as Record<string, unknown> | null)?.id ?? '')
      ),
      questionSnapshot: Array.isArray(questionSnapshot) ? questionSnapshot : [],
      responses: responsesSnap.docs
        .filter((d) => keepClass(d.data()))
        .map((d) => {
          const graded = readGrade(d, grades.get(d.id));
          return {
            ...parseCompletedResponse(
              live ? liveVideoResponseData(graded) : graded
            ),
            responseKey: calcAttemptKey(d.id, d.data()),
          };
        }),
      scorePublishedAt:
        typeof s.scorePublishedAt === 'number' ? s.scorePublishedAt : null,
      localizedFibAnswers: parseLocalizedFibAnswers(
        assignmentData?.localizedFibAnswers
      ),
      lenientFibLocales: parseLenientFibLocales(
        assignmentData?.lenientFibLocales
      ),
      overridesByStudentUid: parseServedLanguages(
        assignmentData?.overridesByStudentUid,
        s.sessionMode === 'student'
      ),
      modifiedWording: !isVideo && s.sessionMode === 'student',
      servedLanguageByStudentUid: parseServedLanguageMap(
        assignmentData?.servedLanguageByStudentUid
      ),
      sections: parseChooseSections(s.sections),
      paperWrittenQuestionIds: parsePaperWrittenQuestionIds(
        s.paperWrittenQuestionIds
      ),
      extraPickScoring: s.extraPickScoring === true,
      ...(isVideo ? {} : { unshownQuestionIds: unshownQuizQuestionIds(s) }),
    });
  }

  const kind = isVideo ? 'video-activity' : 'quiz';
  const groupQuestions = resolveGroupQuestions(
    syncedSnap.exists &&
      syncedGroupEntitled(
        syncedSnap.data(),
        sessions.map((session) => session.teacherUid)
      )
      ? (syncedSnap.data() ?? null)
      : null,
    sessions.flatMap((session) => session.publicQuestions),
    sessions.flatMap((session) => session.questionSnapshot ?? []),
    assignmentKeys,
    kind
  );
  const payload = computeAssessmentAggregate({
    assessmentId,
    title: asString(assessment.title),
    kind,
    groupQuestions,
    sessions,
  });

  await aggregateRef.set({
    ...payload,
    ranAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  await clearDirtyIfUnchanged(db, assessmentRef, dirtyAtRead);
}

export interface RecomputeCounts {
  scanned: number;
  recomputed: number;
  failed: number;
}

export const RECOMPUTE_MAX_FAILURES = 12;

const STALE_SCAN_LIMIT = 500;

function failureRef(
  db: Firestore,
  plcId: string,
  assessmentId: string
): admin.firestore.DocumentReference {
  return db.doc(
    `plc_recompute_failures/${plcId}/recompute_failures/${assessmentId}`
  );
}

export async function clearRecomputeFailures(
  db: Firestore,
  plcId: string,
  assessmentId: string
): Promise<void> {
  const ref = failureRef(db, plcId, assessmentId);
  if ((await ref.get()).exists) await ref.delete();
}

async function requeueFailed(
  db: Firestore,
  plcId: string,
  assessmentId: string,
  seen: unknown
): Promise<boolean> {
  const ref = db.doc(`plcs/${plcId}/assessments/${assessmentId}`);
  const failRef = failureRef(db, plcId, assessmentId);
  return db.runTransaction(async (tx) => {
    const [snap, failSnap] = await Promise.all([tx.get(ref), tx.get(failRef)]);
    const current: unknown = snap.data()?.dirtyAt;
    const prior: unknown = failSnap.data()?.count;
    const base =
      typeof prior === 'number' && prior < RECOMPUTE_MAX_FAILURES ? prior : 0;
    const count = base + 1;
    const now = Date.now();
    tx.set(failRef, { plcId, assessmentId, count, lastFailedAt: now });
    if (typeof current !== 'number' || (current > 0 && current !== seen))
      return false;
    const parked = count >= RECOMPUTE_MAX_FAILURES;
    tx.update(ref, { dirtyAt: parked ? null : now });
    return parked;
  });
}

export const RECOMPUTE_MAX_UNFINISHED = 3;

async function recordAttempt(
  db: Firestore,
  plcId: string,
  assessmentId: string
): Promise<boolean> {
  const ref = db.doc(`plcs/${plcId}/assessments/${assessmentId}`);
  const failRef = failureRef(db, plcId, assessmentId);
  return db.runTransaction(async (tx) => {
    const [snap, failSnap] = await Promise.all([tx.get(ref), tx.get(failRef)]);
    const prior: unknown = failSnap.data()?.attempts;
    const current: unknown = snap.data()?.dirtyAt;
    const fresh =
      typeof current === 'number' &&
      current > 0 &&
      current !== failSnap.data()?.lastMark;
    const attempts = !fresh && typeof prior === 'number' ? prior : 0;
    if (attempts >= RECOMPUTE_MAX_UNFINISHED) {
      tx.set(failRef, {
        plcId,
        assessmentId,
        count: RECOMPUTE_MAX_FAILURES,
        lastFailedAt: Date.now(),
      });
      if (typeof current === 'number') tx.update(ref, { dirtyAt: null });
      return true;
    }
    tx.set(
      failRef,
      {
        plcId,
        assessmentId,
        attempts: attempts + 1,
        ...(typeof current === 'number' ? { lastMark: Math.abs(current) } : {}),
      },
      { merge: true }
    );
    return false;
  });
}

export async function runRecomputePlcAssessments(
  db: Firestore,
  { limit = RECOMPUTE_BATCH_LIMIT }: { limit?: number } = {}
): Promise<RecomputeCounts> {
  const counts: RecomputeCounts = { scanned: 0, recomputed: 0, failed: 0 };
  const dirtySnap = await db
    .collectionGroup('assessments')
    .where('dirtyAt', '!=', null)
    .orderBy('dirtyAt', 'asc')
    .limit(limit)
    .get();

  const recompute = async (
    doc: admin.firestore.QueryDocumentSnapshot
  ): Promise<void> => {
    counts.scanned++;
    const segments = doc.ref.path.split('/');
    if (
      segments.length !== 4 ||
      segments[0] !== 'plcs' ||
      (segments[2] !== 'assessments' && segments[2] !== 'aggregates')
    ) {
      if (doc.ref.parent.id === 'assessments') {
        await doc.ref.update({ dirtyAt: null }).catch(() => undefined);
      }
      logger.warn('recomputePlcAssessments: skipped a stray document', {
        path: doc.ref.path,
      });
      return;
    }
    const plcId = segments[1];
    try {
      if (await recordAttempt(db, plcId, doc.id)) {
        logger.error('recomputePlcAssessments: parked after unfinished runs', {
          plcId,
          assessmentId: doc.id,
        });
        return;
      }
      await recomputeOnePlcAssessment(db, plcId, doc.id);
      counts.recomputed++;
      await clearRecomputeFailures(db, plcId, doc.id)
        .catch(() => clearRecomputeFailures(db, plcId, doc.id))
        .catch((err: unknown) =>
          logger.warn('recomputePlcAssessments: could not clear attempts', {
            plcId,
            assessmentId: doc.id,
            error: err instanceof Error ? err.message : String(err),
          })
        );
    } catch (err) {
      counts.failed++;
      logger.error('recomputePlcAssessments: recompute failed', {
        plcId,
        assessmentId: doc.id,
        error: err instanceof Error ? err.message : String(err),
      });
      const seen: unknown =
        doc.ref.parent.id === 'assessments' ? doc.data().dirtyAt : undefined;
      const parked = await requeueFailed(db, plcId, doc.id, seen).catch(
        () => false
      );
      if (parked)
        logger.error(
          'recomputePlcAssessments: gave up after repeated failures',
          {
            plcId,
            assessmentId: doc.id,
          }
        );
    }
  };
  for (const doc of dirtySnap.docs) await recompute(doc);

  let remaining = limit - dirtySnap.docs.length;
  let after: admin.firestore.QueryDocumentSnapshot | undefined;
  let staleScanned = 0;
  while (remaining > 0 && staleScanned < STALE_SCAN_LIMIT) {
    const pageSize = remaining;
    let query = db
      .collectionGroup('aggregates')
      .where('schemaVersion', '<', AGGREGATE_SCHEMA_VERSION)
      .limit(pageSize);
    if (after) query = query.startAfter(after);
    const staleSnap = await query.get();
    if (staleSnap.empty) break;
    for (const doc of staleSnap.docs) {
      staleScanned++;
      const plcId = doc.ref.parent.parent?.id;
      const failures: unknown = plcId
        ? (await failureRef(db, plcId, doc.id).get()).data()?.count
        : undefined;
      if (typeof failures === 'number' && failures >= RECOMPUTE_MAX_FAILURES)
        continue;
      remaining--;
      await recompute(doc);
    }
    if (staleSnap.docs.length < pageSize) break;
    after = staleSnap.docs[staleSnap.docs.length - 1];
  }
  return counts;
}

export const recomputePlcAssessments = onSchedule(
  {
    schedule: '*/5 * * * *',
    timeZone: 'America/Chicago',
    memory: '512MiB',
    maxInstances: 1,
    timeoutSeconds: 540,
    secrets: CLASS_LIST_SECRETS,
  },
  async () => {
    const counts = await runRecomputePlcAssessments(admin.firestore());
    logger.info('recomputePlcAssessments: run complete', counts);
  }
);
