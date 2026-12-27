import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  updateDoc,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizData, QuizResponse, QuizSession } from '@/types';
import {
  changesSectionScoring,
  countedChoicesPatch,
  sectionsWithRules,
  type SectionRuleChanges,
} from '@/utils/quizCountedChoices';
export { sectionRuleChanges } from '@/utils/quizCountedChoices';
import {
  buildResponseGradingContext,
  gradeResponseForPublish,
  publishScoreFields,
  refreshedKeyFields,
  rescoreReveals,
  hasVerdicts,
} from '@/hooks/useQuizAssignments';
import {
  QUIZ_SESSIONS_COLLECTION,
  RESPONSES_COLLECTION,
} from '@/hooks/useQuizSession';
import { answersWithoutVerdicts } from '@/utils/quizResultsVisibility';
import { quizGradeDoc, quizGradeRef } from '@/hooks/quizAssignments/gradeDocs';
import { syncPublishedQuizScores } from '@/hooks/quizAssignments/publishedScoreSync';
import { applyGradeWrite } from '@/hooks/quizAssignments/writers';

export async function saveCountedChoices(opts: {
  sessionId: string;
  responseKey: string;
  sectionId: string;
  picked: readonly string[] | null;
  quiz: QuizData;
}): Promise<void> {
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, opts.sessionId);
  const sessionSnap = await getDoc(sessionRef);
  const session = sessionSnap.data() as QuizSession | undefined;
  if (!session) throw new Error('This assignment is no longer available.');
  const sections = session.sections?.length ? session.sections : undefined;
  const assignmentSnap = await getDoc(
    doc(
      db,
      'users',
      session.teacherUid,
      'quiz_assignments',
      session.assignmentId ?? opts.sessionId
    )
  );
  const ctx = {
    ...buildResponseGradingContext(opts.quiz, assignmentSnap.data()),
    sections,
  };
  const responseRef = doc(sessionRef, RESPONSES_COLLECTION, opts.responseKey);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(responseRef);
    const data = snap.data() as QuizResponse | undefined;
    if (!data) throw new Error('This student is no longer in the assignment.');
    const patch = countedChoicesPatch(
      data,
      sections,
      opts.sectionId,
      opts.picked
    );
    if (!patch)
      throw new Error('Could not save. Reopen results and try again.');
    const next: QuizResponse = {
      ...data,
      answers: patch.answers,
      countedChoices: patch.countedChoices ?? undefined,
    };
    const update: Record<string, unknown> = {
      countedChoices: patch.countedChoices ?? deleteField(),
      answers: patch.answers,
    };
    let rescored: ReturnType<typeof gradeResponseForPublish> | null = null;
    let written = patch.answers;
    if (typeof data.score === 'number') {
      const graded = gradeResponseForPublish(next, ctx, opts.responseKey);
      rescored = graded;
      const shown = rescoreReveals(data, session, Date.now());
      Object.assign(
        update,
        data.scoreClearedBy ? { scoreClearedBy: null } : {},
        publishScoreFields(graded),
        refreshedKeyFields(
          next,
          graded,
          opts.quiz,
          opts.responseKey,
          ctx,
          shown.classKey
        )
      );
      written =
        shown.verdicts && hasVerdicts(data)
          ? graded.answers
          : answersWithoutVerdicts(graded.answers);
      update.answers = written;
    }
    tx.update(responseRef, update);
    if (rescored)
      applyGradeWrite(tx, {
        ref: quizGradeRef(opts.sessionId, opts.responseKey),
        data: quizGradeDoc(
          { ...next, answers: written },
          rescored,
          session.scoreVisibility,
          Date.now()
        ),
      });
  });
}

export async function sessionNeedsCounts(
  sessionId: string,
  changes: SectionRuleChanges,
  quiz: Pick<QuizData, 'questions'>
): Promise<boolean> {
  const snap = await getDoc(doc(db, QUIZ_SESSIONS_COLLECTION, sessionId));
  const session = snap.data() as QuizSession | undefined;
  return sectionsWithRules(session?.sections, changes, quiz.questions) !== null;
}

export async function applySectionCounts(opts: {
  sessionId: string;
  changes: SectionRuleChanges;
  quiz: QuizData;
}): Promise<void> {
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, opts.sessionId);
  const session = (await getDoc(sessionRef)).data() as QuizSession | undefined;
  if (!session) return;
  const sections = sectionsWithRules(
    session.sections,
    opts.changes,
    opts.quiz.questions
  );
  if (!sections) return;
  const assignmentSnap = await getDoc(
    doc(
      db,
      'users',
      session.teacherUid,
      'quiz_assignments',
      session.assignmentId ?? opts.sessionId
    )
  );
  const ctx = {
    ...buildResponseGradingContext(opts.quiz, assignmentSnap.data()),
    sections,
  };
  const rescoresAnswers = changesSectionScoring(opts.changes);
  const needsRescore = (data: QuizResponse): boolean =>
    typeof data.score === 'number' ||
    (rescoresAnswers &&
      data.status === 'completed' &&
      data.resultsOverride?.mode === 'shown');
  const responses = await getDocs(collection(sessionRef, RESPONSES_COLLECTION));
  const scored = responses.docs.filter((d) =>
    needsRescore(d.data() as QuizResponse)
  );
  for (let i = 0; i < scored.length; i += 20) {
    await Promise.all(
      scored.slice(i, i + 20).map((d) =>
        runTransaction(db, async (tx) => {
          const fresh = await tx.get(d.ref);
          const data = fresh.data() as QuizResponse | undefined;
          if (!data || !needsRescore(data)) return;
          const graded = gradeResponseForPublish(data, ctx, d.id);
          const reveals = rescoreReveals(data, session, Date.now());
          const answers = rescoresAnswers
            ? reveals.verdicts
              ? graded.answers
              : answersWithoutVerdicts(graded.answers)
            : null;
          applyGradeWrite(tx, {
            ref: quizGradeRef(opts.sessionId, d.id),
            data: quizGradeDoc(
              answers ? { ...data, answers } : data,
              graded,
              session.scoreVisibility,
              Date.now()
            ),
          });
          tx.update(d.ref, {
            ...publishScoreFields(graded),
            ...(data.scoreClearedBy ? { scoreClearedBy: null } : {}),
            ...refreshedKeyFields(
              data,
              graded,
              opts.quiz,
              d.id,
              ctx,
              reveals.classKey
            ),
            ...(answers ? { answers } : {}),
          });
        })
      )
    );
  }
  await updateDoc(sessionRef, { sections });
  if (rescoresAnswers)
    await syncPublishedQuizScores({
      userId: session.teacherUid,
      assignmentId: opts.sessionId,
      quizData: opts.quiz,
    });
}
