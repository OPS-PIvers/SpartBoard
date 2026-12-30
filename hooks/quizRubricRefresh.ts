import {
  collection,
  deleteField,
  doc,
  type DocumentReference,
  FieldPath,
  getDoc,
  getDocs,
  runTransaction,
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
import { SCORE_ON_SUBMIT_KEY_DOC } from '@/utils/quizScoreOnSubmit';
import { assignmentFrozenFileId } from '@/utils/quizAssignBankDraw';
import {
  applyRubricEdit,
  rescoreGradeToTotal,
  rescoreRubricGrades,
  rubricTotalPoints,
  scoredFromLevels,
  rubricPointsChanged,
  sameRubric,
  sameRubricContent,
} from '@/utils/rubricPoints';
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
    const [contentSnap, keySnap] = await Promise.all([
      inContent ? tx.get(contentRef) : Promise.resolve(null),
      tx.get(keyRef),
    ]);
    const served = inContent
      ? (contentSnap?.data()?.publicQuestions as
          QuizPublicQuestion[] | undefined)
      : session.publicQuestions;
    const { questions, repointedIds } = applyRubricEditToPublicQuestions(
      served ?? [],
      opts.rubric
    );
    if (questions.every((q, i) => q === served?.[i])) return;
    const touched = { rubricRefreshedAt: Date.now() };
    if (inContent) {
      tx.update(contentRef, { publicQuestions: questions });
      tx.update(sessionRef, touched);
    } else {
      tx.update(sessionRef, { publicQuestions: questions, ...touched });
    }
    if (!keySnap.exists()) return;
    const key = repointScoreKey(
      keySnap.data()?.questions,
      repointedIds,
      rubricTotalPoints(opts.rubric)
    );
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
    const servedQuestions = inContent
      ? ((await tx.get(contentRef)).data()?.publicQuestions as
          QuizPublicQuestion[] | undefined)
      : session?.publicQuestions;
    const { questions, changed, served } = attachRubricToPublicQuestions(
      servedQuestions ?? [],
      opts.questionId,
      opts.rubric
    );
    if (!session || !served)
      throw new Error("Couldn't attach this rubric. Try again.");
    if (!changed) return;
    const touched = { rubricRefreshedAt: Date.now() };
    if (inContent) {
      tx.update(contentRef, { publicQuestions: questions });
      tx.update(sessionRef, touched);
    } else {
      tx.update(sessionRef, { publicQuestions: questions, ...touched });
    }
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

type PointsById = Record<string, number>;

type RubricAttempt = Rubric & { typedMaxById?: PointsById };

const attemptsOf = (data: Record<string, unknown> | undefined, id: string) =>
  (data?.[ATTEMPTS_FIELD] as Record<string, RubricAttempt[]> | undefined)?.[
    id
  ] ?? [];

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
  rubric: Rubric,
  typedMaxById: PointsById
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
      [...kept, { ...compactRubric(rubric), typedMaxById }].slice(-MAX_ATTEMPTS)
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

export const questionPoints = (
  questions: readonly { id: string; points?: number }[]
): PointsById =>
  Object.fromEntries(questions.map(({ id, points }) => [id, points ?? 1]));

async function readServedRubric(
  sessionId: string,
  rubric: Rubric
): Promise<{
  exists: boolean;
  question?: QuizPublicQuestion;
  pointsById: PointsById;
  attempted: RubricAttempt[];
}> {
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, sessionId);
  const session = (await getDoc(sessionRef)).data() as QuizSession | undefined;
  if (!session) return { exists: false, pointsById: {}, attempted: [] };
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
    pointsById: questionPoints(served ?? []),
    question: served?.find((q) => sameRubric(q.rubricSnapshot, rubric)),
    attempted,
  };
}

function knownTypedMaxById(opts: {
  servedPointsById: PointsById;
  shownPointsById: PointsById;
  before: Rubric;
  attempted: RubricAttempt[];
}): PointsById {
  if (opts.attempted.length > 0) return opts.attempted[0].typedMaxById ?? {};
  const total = rubricTotalPoints(opts.before);
  return Object.fromEntries(
    Object.entries(opts.servedPointsById).filter(
      ([id, served]) =>
        served === total && (opts.shownPointsById[id] ?? served) === total
    )
  );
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

function rescoreQuizGrade(
  before: Rubric[],
  after: Rubric,
  grade: WrittenAnswerGrade,
  typedMax: number | undefined
): WrittenAnswerGrade | null {
  if (grade.excused) return null;
  const newMax = rubricTotalPoints(after);
  const recordedMax =
    grade.pointsMax !== undefined &&
    grade.pointsAwarded <= grade.pointsMax &&
    [newMax, ...before.map(rubricTotalPoints)].includes(grade.pointsMax)
      ? grade.pointsMax
      : undefined;
  const oldMax = recordedMax ?? typedMax ?? null;
  const rescored =
    recordedMax === undefined && scoredFromLevels(before, grade)
      ? rescoreRubricGrades(before, after, { grade })[0]?.[1]
      : rescoreGradeToTotal(before, after, grade, oldMax);
  const { paperScore } = grade;
  const scaledPaper =
    paperScore &&
    rescoreGradeToTotal(
      before,
      after,
      { pointsAwarded: paperScore.score },
      oldMax
    )?.pointsAwarded;
  const newPaper =
    rescored && paperScore?.score === grade.pointsAwarded
      ? rescored.pointsAwarded
      : scaledPaper;
  const staleMax = grade.pointsMax !== undefined && grade.pointsMax !== newMax;
  if (!rescored && !staleMax && newPaper === undefined) return null;
  return {
    ...(rescored ?? grade),
    pointsMax: newMax,
    ...(paperScore && newPaper !== undefined
      ? { paperScore: { ...paperScore, score: newPaper } }
      : {}),
  };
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
  typedMaxById: PointsById;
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
      const rescored = rescoreQuizGrade(
        opts.before,
        opts.rubric,
        grade,
        opts.typedMaxById[id]
      );
      return rescored ? [[key, rescored]] : [];
    });
}

async function rescoreSessionResponses(opts: {
  sessionId: string;
  rubric: Rubric;
  before: Rubric[];
  typedMaxById: PointsById;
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
  typedMaxById: PointsById;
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

export async function countRubricRecalculations(opts: {
  sessionId: string | null;
  responses: { key: string; response: QuizResponse }[];
  rubric: Rubric;
  before: Rubric;
  quiz: QuizData;
  shownPointsById: PointsById;
}): Promise<number> {
  const served = opts.sessionId
    ? await readServedRubric(opts.sessionId, opts.rubric)
    : { pointsById: opts.shownPointsById, attempted: [] };
  const regrade = rubricGradeRescorer({
    ...opts,
    before: [opts.before, ...served.attempted],
    typedMaxById: knownTypedMaxById({
      servedPointsById: served.pointsById,
      shownPointsById: opts.shownPointsById,
      before: opts.before,
      attempted: served.attempted,
    }),
  });
  const recalculates = (grading: QuizResponse['grading']) =>
    changesScore(grading, regrade(grading));
  const changes = await Promise.all(
    opts.responses.map(async ({ key, response }) => {
      if (recalculates(response.grading)) return true;
      if (!opts.sessionId || !hasEarlierAttempts(response)) return false;
      return (await attemptCopiesOf(opts.sessionId, key)).some((copy) =>
        recalculates((copy.data() as QuizAttemptCopy).grading)
      );
    })
  );
  return changes.filter(Boolean).length;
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
  pointsById: PointsById;
  attempted: RubricAttempt[];
}> {
  const {
    exists,
    question: served,
    pointsById,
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
      pointsById,
      attempted,
    };
  const stale =
    served.points !== rubricTotalPoints(rubric) ||
    rubricPointsChanged(served.rubricSnapshot, rubric);
  return {
    exists,
    stale,
    rescore: stale || quizChanged || pending,
    before: [served.rubricSnapshot, fallbackBefore, ...attempted],
    pointsById,
    attempted,
  };
}

export async function refreshRubricForSession(opts: {
  sessionId: string;
  rubric: Rubric;
  before: Rubric;
  quiz: QuizData;
  shownPointsById: PointsById;
}): Promise<void> {
  const { stale, rescore, before, pointsById, attempted } =
    await servedRubricState(opts.sessionId, opts.rubric, opts.before);
  if (!rescore) return;
  const typedMaxById = knownTypedMaxById({
    servedPointsById: pointsById,
    shownPointsById: opts.shownPointsById,
    before: opts.before,
    attempted,
  });
  await recordRubricAttempt(opts.sessionId, opts.rubric, typedMaxById);
  const retaken = await rescoreSessionResponses({
    ...opts,
    before,
    typedMaxById,
  });
  await rescoreEarlierAttemptGrades({
    ...opts,
    before,
    typedMaxById,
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

export async function refreshRubricPeers(
  assignments: readonly QuizAssignment[],
  opts: {
    quizId: string;
    libraryDriveFileId: string;
    activeAssignmentId?: string | null;
    teacherUid: string;
    rubric: Rubric;
    before: Rubric;
    shownPointsById: PointsById;
    frozenCopies: FrozenCopyIo;
    loadGradingQuiz: (assignment: QuizAssignment) => Promise<QuizData | null>;
  }
): Promise<boolean> {
  let ok = true;
  for (const a of assignments) {
    if (
      a.quizId !== opts.quizId ||
      a.id === opts.activeAssignmentId ||
      a.teacherUid !== opts.teacherUid
    )
      continue;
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
        shownPointsById: opts.shownPointsById,
      });
    } catch {
      ok = false;
    }
  }
  return ok;
}
