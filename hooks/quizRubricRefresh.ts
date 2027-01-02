import {
  collection,
  deleteField,
  doc,
  type DocumentReference,
  FieldPath,
  getDoc,
  getDocs,
  runTransaction,
  type Transaction,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  isFreeResponseType,
  type QuizAssignment,
  type QuizData,
  type QuizPublicQuestion,
  type QuizResponse,
  type QuizSession,
  type Rubric,
  type WrittenAnswerGrade,
} from '@/types';
import { projectRubricForStudents } from '@/hooks/useQuizSession';
import {
  QUIZ_SESSIONS_COLLECTION,
  RESPONSES_COLLECTION,
} from '@/hooks/quizSession/collections';
import { QUIZ_ASSIGNMENTS_COLLECTION } from '@/hooks/quizAssignments/writers';
import {
  buildResponseGradingContext,
  gradeResponseForPublish,
  publishScoreFields,
  refreshedKeyFields,
  rescoreReveals,
  verdictsPatch,
  type PublishGrade,
} from '@/hooks/quizAssignments/publishGrading';
import { quizGradeDoc, quizGradeRef } from '@/hooks/quizAssignments/gradeDocs';
import { applyGradeWrite } from '@/hooks/quizAssignments/writers';
import {
  QUIZ_CONTENT_COLLECTION,
  QUIZ_CONTENT_DOC,
} from '@/utils/quizSessionContent';
import {
  publishedQuestions,
  readModifiedLevels,
  writeModifiedLevels,
} from '@/utils/quizModifiedLevels';
import {
  servesModifiedVersion,
  withModifiedParts,
} from '@/functions/src/shared/quizModifiedLevelDocs';
import { syncedPointsOf } from '@/functions/src/shared/syncedPoints';
import { SCORE_ON_SUBMIT_KEY_DOC } from '@/utils/quizScoreOnSubmit';
import { assignmentFrozenFileId } from '@/utils/quizAssignBankDraw';
import {
  applyRubricEdit,
  rescoreGradeToTotal,
  rescoreRubricGrades,
  rubricTotalPoints,
  scoredFromLevels,
  scoredFromLevelsAt,
  rubricPointsChanged,
  sameRubric,
  sameRubricContent,
} from '@/utils/rubricPoints';
import { mapWithConcurrency } from '@/utils/mapWithConcurrency';
import { isTemporaryReadError } from '@/utils/temporaryReadError';
import {
  movePaperWithGrade,
  scalePaperScore,
  scaleScore,
  withScaledFrom,
  type ScaledScore,
} from '@/utils/scaleScore';
import { questionIdOfGradingKey } from '@/utils/mediaGrading';
import {
  hasEarlierAttempts,
  type QuizAttemptCopy,
} from '@/hooks/useQuizResponseAttempts';
import { recomputeQuizAttemptScores } from '@/utils/rescoreQuizAttempts';

function repointRubricLevels(translated: Rubric, edited: Rubric): Rubric {
  const points = new Map(
    edited.criteria.flatMap((c) =>
      c.levels.map((l): [string, number] => [`${c.id}|${l.id}`, l.points])
    )
  );
  const { totalPoints: _total, scale: _scale, ...wording } = translated;
  return {
    ...wording,
    ...(edited.totalPoints !== undefined
      ? { totalPoints: edited.totalPoints }
      : {}),
    ...(edited.scale !== undefined ? { scale: edited.scale } : {}),
    criteria: translated.criteria.map((c) => ({
      ...c,
      levels: c.levels.map((l) => ({
        ...l,
        points: points.get(`${c.id}|${l.id}`) ?? l.points,
      })),
    })),
  };
}

const servedPointsDiffer = (served: Rubric | undefined, rubric: Rubric) =>
  !served || rubricPointsChanged(served, rubric);

export function applyRubricEditToPublicQuestions(
  questions: QuizPublicQuestion[],
  rubric: Rubric
): { questions: QuizPublicQuestion[]; repointedIds: string[] } {
  const total = rubricTotalPoints(rubric);
  const repointedIds: string[] = [];
  const next = questions.map((q) => {
    const isMain = sameRubric(q.rubricSnapshot, rubric);
    const isModified = sameRubric(q.modifiedRubricSnapshot, rubric);
    const level2 = q.modifiedLevel2?.rubricSnapshot;
    const isLevel2 = sameRubric(level2, rubric);
    if (!isMain && !isModified && !isLevel2) return q;
    if (
      (!isMain ||
        (q.points === total &&
          !servedPointsDiffer(q.rubricSnapshot, rubric))) &&
      (!isModified || !servedPointsDiffer(q.modifiedRubricSnapshot, rubric)) &&
      (!isLevel2 || !servedPointsDiffer(level2, rubric))
    )
      return q;
    const projected = projectRubricForStudents(rubric, q.rubricHidden === true);
    if (isMain) repointedIds.push(q.id);
    const localized =
      isMain && q.localized
        ? Object.fromEntries(
            Object.entries(q.localized).map(([loc, strings]) => [
              loc,
              strings.rubricSnapshot
                ? {
                    ...strings,
                    rubricSnapshot: repointRubricLevels(
                      strings.rubricSnapshot,
                      rubric
                    ),
                  }
                : strings,
            ])
          )
        : undefined;
    return {
      ...q,
      ...(isMain ? { rubricSnapshot: projected, points: total } : {}),
      ...(localized ? { localized } : {}),
      ...(isModified ? { modifiedRubricSnapshot: projected } : {}),
      ...(isLevel2
        ? {
            modifiedLevel2: { ...q.modifiedLevel2, rubricSnapshot: projected },
          }
        : {}),
    };
  });
  return { questions: next, repointedIds };
}

export function repointScoreKey(
  existing: unknown,
  ids: readonly string[],
  points: number
): { questions: unknown[]; changed: boolean } {
  const wanted = new Set(ids);
  let changed = false;
  const questions = (Array.isArray(existing) ? existing : []).map(
    (entry: unknown) => {
      if (typeof entry !== 'object' || entry === null) return entry;
      const e = entry as { id?: unknown; points?: unknown };
      if (typeof e.id !== 'string' || !wanted.has(e.id) || e.points === points)
        return entry;
      changed = true;
      return { ...e, points };
    }
  );
  return { questions, changed };
}

function writeServedQuestions(
  tx: Transaction,
  at: {
    session: QuizSession;
    sessionRef: DocumentReference;
    contentRef: DocumentReference;
  },
  questions: QuizPublicQuestion[],
  hadModified = false
): void {
  const { session, sessionRef, contentRef } = at;
  const publicQuestions = publishedQuestions(
    questions,
    session.modifiedHidden === true
  );
  const touched = { rubricRefreshedAt: Date.now() };
  if (session.questionsInContent === true) {
    tx.update(contentRef, { publicQuestions });
    tx.update(sessionRef, touched);
  } else {
    tx.update(sessionRef, { publicQuestions, ...touched });
  }
  writeModifiedLevels(tx, sessionRef, questions, hadModified);
}

export async function refreshAssignmentRubric(opts: {
  sessionId: string;
  rubric: Rubric;
}): Promise<void> {
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, opts.sessionId);
  const contentRef = doc(sessionRef, QUIZ_CONTENT_COLLECTION, QUIZ_CONTENT_DOC);
  await runTransaction(db, async (tx) => {
    const session = (await tx.get(sessionRef)).data() as
      QuizSession | undefined;
    if (!session) return;
    const keyRef = doc(
      db,
      'users',
      session.teacherUid,
      QUIZ_ASSIGNMENTS_COLLECTION,
      session.assignmentId ?? opts.sessionId,
      'key',
      SCORE_ON_SUBMIT_KEY_DOC
    );
    const inContent = session.questionsInContent === true;
    const assignmentRef = assignmentRefFor(session, opts.sessionId);
    const [contentSnap, keySnap, assignmentSnap, modifiedDocs] =
      await Promise.all([
        inContent ? tx.get(contentRef) : Promise.resolve(null),
        tx.get(keyRef),
        tx.get(assignmentRef),
        readModifiedLevels(sessionRef, session, (ref) => tx.get(ref)),
      ]);
    const served = withModifiedParts(
      (inContent
        ? (contentSnap?.data()?.publicQuestions as
            QuizPublicQuestion[] | undefined)
        : session.publicQuestions) ?? [],
      modifiedDocs
    );
    const { questions, repointedIds } = applyRubricEditToPublicQuestions(
      served,
      opts.rubric
    );
    if (questions.every((q, i) => q === served[i])) return;
    writeServedQuestions(tx, { session, sessionRef, contentRef }, questions);
    const total = rubricTotalPoints(opts.rubric);
    const synced = syncedPointsOf(assignmentSnap.data());
    for (const id of repointedIds)
      if (synced && Object.hasOwn(synced.points, id))
        tx.update(
          assignmentRef,
          new FieldPath('syncedPoints', 'points', id),
          total
        );
    if (!keySnap.exists()) return;
    const key = repointScoreKey(keySnap.data()?.questions, repointedIds, total);
    if (key.changed) tx.update(keyRef, { questions: key.questions });
  });
}

export function attachRubricToPublicQuestions(
  questions: QuizPublicQuestion[],
  questionId: string,
  rubric: Rubric
): { questions: QuizPublicQuestion[]; changed: boolean; served: boolean } {
  const projected = projectRubricForStudents(rubric, true);
  let changed = false;
  let served = false;
  const next = questions.map((q) => {
    if (q.id !== questionId || !isFreeResponseType(q.type)) return q;
    served = true;
    if (
      q.rubricSnapshot?.id === projected.id &&
      sameRubricContent(q.rubricSnapshot, projected)
    )
      return q;
    changed = true;
    const localized = q.localized
      ? Object.fromEntries(
          Object.entries(q.localized).map(([loc, strings]) => [
            loc,
            { ...strings, rubricSnapshot: projected },
          ])
        )
      : undefined;
    const { modifiedRubricSnapshot: _modified, ...rest } = q;
    if (rest.modifiedLevel2?.rubricSnapshot) {
      const { rubricSnapshot: _level2, ...level2 } = rest.modifiedLevel2;
      rest.modifiedLevel2 = level2;
    }
    return {
      ...rest,
      rubricSnapshot: projected,
      rubricHidden: true,
      ...(localized ? { localized } : {}),
    };
  });
  return { questions: next, changed, served };
}

export async function attachRubricToSession(opts: {
  sessionId: string;
  questionId: string;
  rubric: Rubric;
}): Promise<void> {
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, opts.sessionId);
  const contentRef = doc(sessionRef, QUIZ_CONTENT_COLLECTION, QUIZ_CONTENT_DOC);
  await runTransaction(db, async (tx) => {
    const session = (await tx.get(sessionRef)).data() as
      QuizSession | undefined;
    const inContent = session?.questionsInContent === true;
    const publicQuestions = inContent
      ? ((await tx.get(contentRef)).data()?.publicQuestions as
          QuizPublicQuestion[] | undefined)
      : session?.publicQuestions;
    const servedQuestions = withModifiedParts(
      publicQuestions ?? [],
      session
        ? await readModifiedLevels(sessionRef, session, (ref) => tx.get(ref))
        : {}
    );
    const { questions, changed, served } = attachRubricToPublicQuestions(
      servedQuestions,
      opts.questionId,
      opts.rubric
    );
    if (!session || !served)
      throw new Error("Couldn't attach this rubric. Try again.");
    if (!changed) return;
    writeServedQuestions(
      tx,
      { session, sessionRef, contentRef },
      questions,
      servesModifiedVersion(servedQuestions)
    );
  });
}

const ATTEMPTS_FIELD = 'rubricRefreshAttempts';
const MAX_ATTEMPTS = 10;

const compactRubric = (r: Rubric): Rubric => ({
  id: r.id,
  title: '',
  createdAt: 0,
  updatedAt: 0,
  ...(r.totalPoints !== undefined ? { totalPoints: r.totalPoints } : {}),
  ...(r.scale !== undefined ? { scale: r.scale } : {}),
  criteria: r.criteria.map((c) => ({
    id: c.id,
    name: '',
    ...(c.guide ? { guide: { examples: [] } } : {}),
    levels: c.levels.map((l) => ({ id: l.id, label: '', points: l.points })),
  })),
});

const attemptsOf = (data: Record<string, unknown> | undefined, id: string) =>
  (data?.[ATTEMPTS_FIELD] as Record<string, Rubric[]> | undefined)?.[id] ?? [];

const assignmentRefFor = (session: QuizSession, sessionId: string) =>
  doc(
    db,
    'users',
    session.teacherUid,
    QUIZ_ASSIGNMENTS_COLLECTION,
    session.assignmentId ?? sessionId
  );

async function recordRubricAttempt(
  sessionId: string,
  rubric: Rubric
): Promise<void> {
  const session = (
    await getDoc(doc(db, QUIZ_SESSIONS_COLLECTION, sessionId))
  ).data() as QuizSession | undefined;
  if (!session) return;
  const ref = assignmentRefFor(session, sessionId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const kept = attemptsOf(snap.data(), rubric.id);
    if (kept.some((r) => !rubricPointsChanged(r, rubric))) return;
    tx.update(
      ref,
      new FieldPath(ATTEMPTS_FIELD, rubric.id),
      [...kept, compactRubric(rubric)].slice(-MAX_ATTEMPTS)
    );
  });
}

async function clearRubricAttempts(
  sessionId: string,
  rubricId: string
): Promise<void> {
  const session = (
    await getDoc(doc(db, QUIZ_SESSIONS_COLLECTION, sessionId))
  ).data() as QuizSession | undefined;
  if (!session) return;
  const ref = assignmentRefFor(session, sessionId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    if (attemptsOf(snap.data(), rubricId).length)
      tx.update(ref, new FieldPath(ATTEMPTS_FIELD, rubricId), deleteField());
  });
}

async function readServedRubric(
  sessionId: string,
  rubric: Rubric
): Promise<{
  exists: boolean;
  question?: QuizPublicQuestion;
  attempted: Rubric[];
}> {
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, sessionId);
  const session = (await getDoc(sessionRef)).data() as QuizSession | undefined;
  if (!session) return { exists: false, attempted: [] };
  const attempted = attemptsOf(
    (await getDoc(assignmentRefFor(session, sessionId))).data(),
    rubric.id
  );
  const served =
    session.questionsInContent === true
      ? ((
          await getDoc(
            doc(sessionRef, QUIZ_CONTENT_COLLECTION, QUIZ_CONTENT_DOC)
          )
        ).data()?.publicQuestions as QuizPublicQuestion[] | undefined)
      : session.publicQuestions;
  return {
    exists: true,
    question: served?.find((q) => sameRubric(q.rubricSnapshot, rubric)),
    attempted,
  };
}

type FieldUpdate = [string | FieldPath, unknown];

const questionRubrics = (q: QuizData['questions'][number]): Rubric[] =>
  [
    q.rubricSnapshot,
    q.modifiedRubricSnapshot,
    q.modifiedLevel2?.rubricSnapshot,
  ].filter((r): r is Rubric => !!r);

const questionIdsUsing = (quiz: QuizData, rubric: Rubric): string[] =>
  quiz.questions
    .filter((q) => questionRubrics(q).some((r) => sameRubric(r, rubric)))
    .map((q) => q.id);

const gradedWithAnotherRubric = (
  rubrics: Rubric[],
  grade: WrittenAnswerGrade
): boolean => {
  if (!grade.rubricScores?.length) return false;
  const ids = new Set(rubrics.flatMap((r) => r.criteria.map((c) => c.id)));
  return !grade.rubricScores.some((s) => ids.has(s.criterionId));
};

function rescoreAwardedPoints(
  before: Rubric[],
  after: Rubric,
  grade: WrittenAnswerGrade
): WrittenAnswerGrade | null {
  const newMax = rubricTotalPoints(after);
  const recordedMax =
    grade.pointsMax !== undefined &&
    grade.pointsAwarded <= grade.pointsMax &&
    [newMax, ...before.map(rubricTotalPoints)].includes(grade.pointsMax)
      ? grade.pointsMax
      : null;
  if (recordedMax === null && !scoredFromLevels(before, grade)) {
    const rescored = rescoreGradeToTotal(before, after, grade, null);
    if (!rescored) return null;
    if (rescored.pointsAwarded === grade.pointsAwarded) return rescored;
    const { pointsMax: _unknown, ...unstamped } = rescored;
    return withScaledFrom(unstamped, undefined);
  }
  const rescored =
    recordedMax === null
      ? rescoreRubricGrades(before, after, { grade })[0]?.[1]
      : rescoreGradeToTotal(before, after, grade, recordedMax);
  const typed: ScaledScore = {
    points: grade.pointsAwarded,
    scaledFrom: grade.scaledFrom,
  };
  const scales =
    recordedMax !== null &&
    recordedMax !== newMax &&
    !scoredFromLevelsAt(before, grade, recordedMax);
  const next: ScaledScore = scales
    ? scaleScore(typed, recordedMax, newMax)
    : rescored && rescored.pointsAwarded !== grade.pointsAwarded
      ? { points: rescored.pointsAwarded }
      : typed;
  const staleMax = grade.pointsMax !== undefined && grade.pointsMax !== newMax;
  if (!rescored && !staleMax) return null;
  const { paperScore } = grade;
  const paperIsGrade =
    scales &&
    paperScore?.max === undefined &&
    paperScore?.score === grade.pointsAwarded;
  return withScaledFrom(
    {
      ...(rescored ?? grade),
      pointsAwarded: next.points,
      pointsMax: newMax,
      ...(paperScore && paperIsGrade
        ? { paperScore: movePaperWithGrade(paperScore, next, newMax) }
        : {}),
    },
    next.scaledFrom
  );
}

function rescoreQuizGrade(
  before: Rubric[],
  after: Rubric,
  grade: WrittenAnswerGrade
): WrittenAnswerGrade | null {
  if (gradedWithAnotherRubric([...before, after], grade)) return null;
  const rescored = grade.excused
    ? null
    : rescoreAwardedPoints(before, after, grade);
  const paperScore =
    grade.paperScore &&
    scalePaperScore(
      grade.paperScore,
      before.map(rubricTotalPoints),
      rubricTotalPoints(after)
    );
  return paperScore ? { ...(rescored ?? grade), paperScore } : rescored;
}

const changesScore = (
  grading: QuizResponse['grading'],
  regraded: ReadonlyArray<[string, WrittenAnswerGrade]>
): boolean =>
  regraded.some(
    ([key, grade]) =>
      grade.pointsAwarded !== grading?.[key]?.pointsAwarded ||
      grade.rubricScores !== grading?.[key]?.rubricScores
  );

function rubricGradeRescorer(opts: {
  rubric: Rubric;
  before: Rubric[];
  quiz: QuizData;
}) {
  const worthRubricTotal = new Set(
    opts.quiz.questions
      .filter(
        (q) => q.rubricSnapshot && sameRubric(q.rubricSnapshot, opts.rubric)
      )
      .map((q) => q.id)
  );
  const others = new Set(
    opts.quiz.questions
      .filter((q) => {
        const rubrics = questionRubrics(q);
        return (
          rubrics.length > 0 && !rubrics.some((r) => sameRubric(r, opts.rubric))
        );
      })
      .map((q) => q.id)
  );
  return (
    grading: QuizResponse['grading']
  ): Array<[string, WrittenAnswerGrade]> =>
    Object.entries(grading ?? {}).flatMap(([key, grade]) => {
      const id = questionIdOfGradingKey(key);
      if (others.has(id)) return [];
      if (!worthRubricTotal.has(id))
        return rescoreRubricGrades(opts.before, opts.rubric, { [key]: grade });
      const rescored = rescoreQuizGrade(opts.before, opts.rubric, grade);
      return rescored ? [[key, rescored]] : [];
    });
}

async function rescoreSessionResponses(opts: {
  sessionId: string;
  rubric: Rubric;
  before: Rubric[];
  quiz: QuizData;
}): Promise<string[]> {
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, opts.sessionId);
  const session = (await getDoc(sessionRef)).data() as QuizSession | undefined;
  if (!session) return [];
  const regrade = rubricGradeRescorer(opts);
  const assignmentSnap = await getDoc(
    doc(
      db,
      'users',
      session.teacherUid,
      QUIZ_ASSIGNMENTS_COLLECTION,
      session.assignmentId ?? opts.sessionId
    )
  );
  const ctx = {
    ...buildResponseGradingContext(opts.quiz, assignmentSnap.data()),
    sections: session.sections?.length ? session.sections : undefined,
  };
  const responses = await getDocs(collection(sessionRef, RESPONSES_COLLECTION));
  const touched = responses.docs.filter((d) => {
    const data = d.data() as QuizResponse;
    return !!data.grading || typeof data.score === 'number';
  });
  const failures: unknown[] = [];
  for (let i = 0; i < touched.length; i += 20) {
    const results = await Promise.allSettled(
      touched.slice(i, i + 20).map((d) =>
        runTransaction(db, async (tx) => {
          const data = (await tx.get(d.ref)).data() as QuizResponse | undefined;
          if (!data) return;
          const regraded = regrade(data.grading);
          const fields: FieldUpdate[] = regraded.map(([key, grade]) => [
            new FieldPath('grading', key),
            grade,
          ]);
          const next: QuizResponse = regraded.length
            ? {
                ...data,
                grading: { ...data.grading, ...Object.fromEntries(regraded) },
              }
            : data;
          let rescored: PublishGrade | null = null;
          let written = next.answers;
          if (typeof data.score === 'number') {
            const graded = gradeResponseForPublish(next, ctx, d.id);
            if (graded.score !== null) {
              rescored = graded;
              const shown = rescoreReveals(data, session, Date.now());
              if (data.scoreClearedBy) fields.push(['scoreClearedBy', null]);
              fields.push(
                ...Object.entries({
                  ...publishScoreFields(graded),
                  ...refreshedKeyFields(
                    next,
                    graded,
                    opts.quiz,
                    d.id,
                    ctx,
                    shown.classKey
                  ),
                })
              );
              const answers = verdictsPatch(data, graded, shown.verdicts);
              if (answers) {
                fields.push(['answers', answers]);
                written = answers;
              }
            }
          }
          if (fields.length === 0) return;
          const [[field, value], ...rest] = fields;
          tx.update(d.ref, field, value, ...rest.flat());
          applyGradeWrite(tx, {
            ref: quizGradeRef(opts.sessionId, d.id),
            data: quizGradeDoc(
              { ...next, answers: written },
              rescored,
              session.scoreVisibility,
              Date.now()
            ),
          });
        })
      )
    );
    for (const r of results)
      if (r.status === 'rejected') failures.push(r.reason);
  }
  if (failures.length) throw failures[0];
  return responses.docs
    .filter((d) => hasEarlierAttempts(d.data() as QuizResponse))
    .map((d) => d.id);
}

const attemptCopiesOf = async (sessionId: string, responseKey: string) =>
  (
    await getDocs(
      collection(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey,
        'attempts'
      )
    )
  ).docs.filter((d) => (d.data() as QuizAttemptCopy).closed === true);

async function rescoreEarlierAttemptGrades(opts: {
  sessionId: string;
  responseKeys: string[];
  rubric: Rubric;
  before: Rubric[];
  quiz: QuizData;
}): Promise<void> {
  const regrade = rubricGradeRescorer(opts);
  const rescoreCopy = (ref: DocumentReference) =>
    runTransaction(db, async (tx) => {
      const data = (await tx.get(ref)).data() as QuizAttemptCopy | undefined;
      if (data?.closed !== true) return;
      const regraded = regrade(data.grading);
      if (regraded.length === 0) return;
      const [[field, value], ...rest] = regraded.map(
        ([gradeKey, grade]): FieldUpdate => [
          new FieldPath('grading', gradeKey),
          grade,
        ]
      );
      tx.update(ref, field, value, ...rest.flat());
    });
  const failures: unknown[] = [];
  for (let i = 0; i < opts.responseKeys.length; i += 20) {
    const results = await Promise.allSettled(
      opts.responseKeys.slice(i, i + 20).map(async (key) => {
        const copies = await attemptCopiesOf(opts.sessionId, key);
        const written = await Promise.allSettled(
          copies.map((copy) => rescoreCopy(copy.ref))
        );
        for (const w of written) if (w.status === 'rejected') throw w.reason;
      })
    );
    for (const r of results)
      if (r.status === 'rejected') failures.push(r.reason);
  }
  if (failures.length) throw failures[0];
}

interface KeyedResponse {
  key: string;
  response: QuizResponse;
}

async function recalculatedKeys(opts: {
  sessionId: string | null;
  responses: KeyedResponse[];
  rubric: Rubric;
  before: Rubric[];
  quiz: QuizData;
}): Promise<string[]> {
  const regrade = rubricGradeRescorer(opts);
  const recalculates = (grading: QuizResponse['grading']) =>
    changesScore(grading, regrade(grading));
  const changes = await Promise.all(
    opts.responses.map(async ({ key, response }) => {
      if (recalculates(response.grading)) return [key];
      if (!opts.sessionId || !hasEarlierAttempts(response)) return [];
      const copies = await attemptCopiesOf(opts.sessionId, key);
      return copies.some((copy) =>
        recalculates((copy.data() as QuizAttemptCopy).grading)
      )
        ? [key]
        : [];
    })
  );
  return changes.flat();
}

export async function countRubricRecalculations(opts: {
  sessionId: string | null;
  responses: KeyedResponse[];
  rubric: Rubric;
  before: Rubric;
  quiz: QuizData;
  peerKeys?: () => Promise<string[]>;
}): Promise<number> {
  const { before } = opts.sessionId
    ? await servedRubricState(opts.sessionId, opts.rubric, opts.before)
    : { before: [opts.before] };
  const [own, peers] = await Promise.all([
    recalculatedKeys({ ...opts, before }),
    opts.peerKeys?.() ?? [],
  ]);
  return new Set([...own, ...peers]).size;
}

async function servedRubricState(
  sessionId: string,
  rubric: Rubric,
  fallbackBefore: Rubric
): Promise<{
  exists: boolean;
  stale: boolean;
  rescore: boolean;
  before: Rubric[];
}> {
  const {
    exists,
    question: served,
    attempted,
  } = await readServedRubric(sessionId, rubric);
  const quizChanged = rubricPointsChanged(fallbackBefore, rubric);
  const pending = attempted.length > 0;
  if (!served?.rubricSnapshot)
    return {
      exists,
      stale: quizChanged,
      rescore: quizChanged || pending,
      before: [fallbackBefore, ...attempted],
    };
  const stale =
    served.points !== rubricTotalPoints(rubric) ||
    rubricPointsChanged(served.rubricSnapshot, rubric);
  return {
    exists,
    stale,
    rescore: stale || quizChanged || pending,
    before: [served.rubricSnapshot, fallbackBefore, ...attempted],
  };
}

export async function refreshRubricForSession(opts: {
  sessionId: string;
  rubric: Rubric;
  before: Rubric;
  quiz: QuizData;
}): Promise<void> {
  const { stale, rescore, before } = await servedRubricState(
    opts.sessionId,
    opts.rubric,
    opts.before
  );
  if (!rescore) return;
  await recordRubricAttempt(opts.sessionId, opts.rubric);
  const retaken = await rescoreSessionResponses({
    ...opts,
    before,
  });
  await rescoreEarlierAttemptGrades({
    ...opts,
    before,
    responseKeys: retaken,
  });
  if (stale) await refreshAssignmentRubric(opts);
  if (retaken.length > 0)
    await recomputeQuizAttemptScores(
      opts.sessionId,
      questionIdsUsing(opts.quiz, opts.rubric)
    );
  await clearRubricAttempts(opts.sessionId, opts.rubric.id);
}

export interface FrozenCopyIo {
  load: (driveFileId: string) => Promise<QuizData>;
  save: (quiz: QuizData, driveFileId: string) => Promise<string>;
}

export async function writeRubricToFrozenCopy(
  driveFileId: string,
  rubric: Rubric,
  io: FrozenCopyIo
): Promise<boolean> {
  const frozen = await io.load(driveFileId);
  const edit = applyRubricEdit(frozen.questions, rubric);
  if (!edit.before) return false;
  const saved = await io.save(
    { ...frozen, questions: edit.questions },
    driveFileId
  );
  if (saved !== driveFileId)
    throw new Error('Failed to upload quiz content to Drive');
  return true;
}

export interface RubricPeersOptions {
  quizId: string;
  libraryDriveFileId: string;
  activeAssignmentId?: string | null;
  teacherUid: string;
  rubric: Rubric;
  before: Rubric;
  frozenCopies: FrozenCopyIo;
  loadGradingQuiz: (assignment: QuizAssignment) => Promise<QuizData | null>;
}

const peersOf = (
  assignments: readonly QuizAssignment[],
  opts: RubricPeersOptions
): QuizAssignment[] =>
  assignments.filter(
    (a) =>
      a.quizId === opts.quizId &&
      a.id !== opts.activeAssignmentId &&
      a.teacherUid === opts.teacherUid
  );

async function peerRecalculatedKeys(
  a: QuizAssignment,
  opts: RubricPeersOptions
): Promise<string[]> {
  const { exists, stale, rescore, before } = await servedRubricState(
    a.id,
    opts.rubric,
    opts.before
  );
  if (!exists || !rescore) return [];
  const responses = (
    await getDocs(
      collection(db, QUIZ_SESSIONS_COLLECTION, a.id, RESPONSES_COLLECTION)
    )
  ).docs
    .map((d) => ({ key: d.id, response: d.data() as QuizResponse }))
    .filter(
      ({ response }) => !!response.grading || hasEarlierAttempts(response)
    );
  if (responses.length === 0) return [];
  if (stale && a.resolvedDriveFileId) {
    const dealt = await opts.frozenCopies.load(a.resolvedDriveFileId);
    if (questionIdsUsing(dealt, opts.rubric).length === 0) return [];
  }
  const quiz = await opts.loadGradingQuiz(a);
  if (!quiz) return [];
  return recalculatedKeys({
    sessionId: a.id,
    responses,
    rubric: opts.rubric,
    before,
    quiz,
  });
}

const PEER_COUNT_CONCURRENCY = 4;

export async function rubricPeerRecalculations(
  assignments: readonly QuizAssignment[],
  opts: RubricPeersOptions
): Promise<string[]> {
  const keys = await mapWithConcurrency(
    peersOf(assignments, opts),
    PEER_COUNT_CONCURRENCY,
    (a) =>
      peerRecalculatedKeys(a, opts).catch((err: unknown): string[] => {
        if (isTemporaryReadError(err))
          throw new Error('The rubric could not be saved.', { cause: err });
        return [];
      })
  );
  return keys.flat();
}

export async function refreshRubricPeers(
  assignments: readonly QuizAssignment[],
  opts: RubricPeersOptions
): Promise<boolean> {
  let ok = true;
  for (const a of peersOf(assignments, opts)) {
    try {
      const { exists, stale, rescore } = await servedRubricState(
        a.id,
        opts.rubric,
        opts.before
      );
      if (!exists || !rescore) continue;
      const frozenId = assignmentFrozenFileId(a);
      if (stale && frozenId && frozenId !== opts.libraryDriveFileId) {
        const held = await writeRubricToFrozenCopy(
          frozenId,
          opts.rubric,
          opts.frozenCopies
        );
        if (!held && a.resolvedDriveFileId) continue;
      }
      const quiz = await opts.loadGradingQuiz(a);
      if (!quiz) {
        ok = false;
        continue;
      }
      await refreshRubricForSession({
        sessionId: a.id,
        rubric: opts.rubric,
        before: opts.before,
        quiz,
      });
    } catch {
      ok = false;
    }
  }
  return ok;
}
