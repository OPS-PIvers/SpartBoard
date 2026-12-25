import { useContext, useEffect, useMemo, useState } from 'react';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { wellFormedQuizResponse } from '@/utils/quizResponseShape';
import { AuthContext } from '@/context/AuthContextValue';
import { QuizDriveService } from '@/utils/quizDriveService';
import { useVideoActivityKeyQuestions } from '@/hooks/useVideoActivityKeyQuestions';
import {
  computeQuestionStats,
  makeQuestionGradeFn,
} from '@/utils/quizQuestionStats';
import {
  fibGradingFromAssignment,
  type FibGradingContext,
} from '@/utils/quizFibAnswers';
import {
  currentShortAnswerGrading,
  gradeVideoActivityAnswer,
} from '@/utils/videoActivityGrading';
import { withNotChosen } from '@/utils/quizSections';
import { unshownQuestionIds } from '@/utils/quizShownQuestions';
import {
  QUIZ_CONTENT_COLLECTION,
  QUIZ_CONTENT_DOC,
} from '@/utils/quizSessionContent';
import { isNotScoredFor } from '@/utils/quizSectionScoring';
import { logError } from '@/utils/logError';
import { readQuizGrade } from '@/utils/readQuizGrade';
import { readVideoActivityGrade } from '@/utils/readVideoActivityGrade';
import type {
  QuestionTargetTag,
  QuizAssignment,
  QuizQuestion,
  QuizResponse,
  QuizSession,
  VideoActivityQuestion,
  VideoActivityResponse,
  VideoActivitySession,
} from '@/types';
import { questionPartLabels, questionRef } from '@/utils/quizPartGroups';
import type { GradebookKind } from '@/utils/gradebook/gradebookCore';
import {
  assignmentFrozenFileId,
  keyFixOptionsFor,
  loadAssignmentAnswerKeyQuiz,
} from '@/utils/quizAssignBankDraw';
import type { BankContent } from '@/utils/questionBanks';

export interface ItemAnalysisRow {
  id: string;
  label: string;
  title: string;
  pct: number | null;
}

function rowLabel(
  n: number,
  targets?: QuestionTargetTag[],
  partLabel?: string
): string {
  const code = targets?.[0]?.code;
  const ref = questionRef(n, partLabel);
  return code ? `${ref} · ${code}` : ref;
}

async function contentQuestions(
  sessionId: string
): Promise<QuizSession['publicQuestions']> {
  try {
    const snap = await getDoc(
      doc(
        db,
        'quiz_sessions',
        sessionId,
        QUIZ_CONTENT_COLLECTION,
        QUIZ_CONTENT_DOC
      )
    );
    const questions: unknown = snap.data()?.publicQuestions;
    return Array.isArray(questions)
      ? (questions as QuizSession['publicQuestions'])
      : [];
  } catch (err) {
    logError('useItemAnalysis.content', err, { sessionId });
    return [];
  }
}

export function quizItemRows(
  questions: QuizQuestion[],
  responses: QuizResponse[],
  fibGrading?: FibGradingContext | null,
  unshown?: ReadonlySet<string>
): ItemAnalysisRow[] {
  const stats = computeQuestionStats(
    questions,
    responses,
    makeQuestionGradeFn(fibGrading),
    'zero',
    unshown
  );
  const partLabels = questionPartLabels(questions);
  return questions.flatMap((q, i) => {
    if (responses.some((r) => isNotScoredFor(r, q.id))) return [];
    const s = stats.get(q.id);
    const auto = s && s.autoTotal > 0 ? (s.correct / s.autoTotal) * 100 : null;
    return [
      {
        id: q.id,
        label: rowLabel(i + 1, q.targets, partLabels.get(q.id)),
        title: q.text,
        pct: s?.averagePct ?? auto,
      },
    ];
  });
}

export function videoItemRows(
  questions: VideoActivityQuestion[],
  responses: VideoActivityResponse[]
): ItemAnalysisRow[] {
  const done = responses.filter((r) => r.completedAt !== null);
  return questions.map((q, i) => {
    const max = q.points ?? 1;
    const ratios: number[] = [];
    for (const r of done) {
      const a = r.answers.find((x) => x.questionId === q.id);
      if (!a || max <= 0) {
        ratios.push(0);
        continue;
      }
      const g = gradeVideoActivityAnswer(q, a.answer, r.grading?.[q.id]);
      if (g.state !== 'awaiting-grade') ratios.push(g.pointsEarned / max);
    }
    return {
      id: q.id,
      label: rowLabel(i + 1, q.targets),
      title: q.text,
      pct: ratios.length
        ? (ratios.reduce((x, y) => x + y, 0) / ratios.length) * 100
        : null,
    };
  });
}

const EMPTY_VA: Pick<
  VideoActivitySession,
  'id' | 'questions' | 'publicQuestions'
> = { id: '', questions: [] };

interface Loaded {
  key: string;
  rows: ItemAnalysisRow[] | 'none';
}

export function useItemAnalysis(
  kind: GradebookKind,
  sessionId: string,
  teacherUid: string | undefined,
  studentUids: string[]
): ItemAnalysisRow[] | null | 'none' {
  const authContext = useContext(AuthContext);
  const googleAccessToken = authContext?.googleAccessToken ?? null;
  const refreshGoogleToken = authContext?.refreshGoogleToken;
  const [va, setVa] = useState<{
    key: string;
    session: VideoActivitySession;
    responses: VideoActivityResponse[];
  } | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const uidKey = studentUids.join(',');
  const key = `${kind}:${sessionId}:${uidKey}`;
  const vaSession = va?.key === key ? va.session : null;
  const vaResponses = va?.key === key ? va.responses : null;
  const vaKey = useVideoActivityKeyQuestions(vaSession ?? EMPTY_VA);

  useEffect(() => {
    let cancelled = false;
    const inClass = new Set(uidKey.split(','));
    const done = (rows: ItemAnalysisRow[] | 'none') => {
      if (!cancelled) setLoaded({ key, rows });
    };
    const fail = (err: unknown) => {
      logError('useItemAnalysis', err, { kind, sessionId });
      done('none');
    };
    if (!teacherUid) {
      done('none');
    } else if (kind === 'quiz') {
      void (async () => {
        const a = await getDoc(
          doc(db, 'users', teacherUid, 'quiz_assignments', sessionId)
        );
        const assignment = a.data() as QuizAssignment | undefined;
        const frozenId = assignmentFrozenFileId(assignment);
        const fileId = frozenId ?? assignment?.quizDriveFileId;
        if (!fileId || !googleAccessToken || isAuthBypass) return done('none');
        const drive = new QuizDriveService(
          googleAccessToken,
          refreshGoogleToken
        );
        const [quiz, snap, session, grades, frozenQuestions] =
          await Promise.all([
            loadAssignmentAnswerKeyQuiz(
              assignment?.quizDriveFileId ?? fileId,
              frozenId,
              {
                loadQuizData: (id) => drive.loadQuiz(id),
                loadBankContentsForQuiz: () =>
                  Promise.resolve(new Map<string, BankContent>()),
              },
              keyFixOptionsFor(assignment)
            ),
            getDocs(collection(db, 'quiz_sessions', sessionId, 'responses')),
            getDoc(doc(db, 'quiz_sessions', sessionId)),
            getDocs(collection(db, 'quiz_sessions', sessionId, 'grades')).catch(
              (err: unknown) => {
                logError('useItemAnalysis.grades', err, { sessionId });
                return null;
              }
            ),
            assignment?.sessionMode === 'student'
              ? Promise.resolve([])
              : contentQuestions(sessionId),
          ]);
        const gradeByKey = new Map(
          grades?.docs.map((d) => [d.id, d.data()]) ?? []
        );
        const sessionData = session.data() as Partial<QuizSession> | undefined;
        const sections = sessionData?.sections;
        const shownFrom =
          sessionData?.questionsInContent === true &&
          !sessionData.bankSlots?.length
            ? { ...sessionData, publicQuestions: frozenQuestions }
            : sessionData;
        const everyResponse = snap.docs.map((d) =>
          wellFormedQuizResponse(
            readQuizGrade(d.data() as QuizResponse, gradeByKey.get(d.id))
          )
        );
        const responses = withNotChosen(
          everyResponse.filter((r) => inClass.has(r.studentUid)),
          sections
        );
        done(
          quizItemRows(
            quiz.questions,
            responses,
            fibGradingFromAssignment(assignment, quiz.questions),
            unshownQuestionIds(shownFrom, everyResponse)
          )
        );
      })().catch(fail);
    } else if (kind === 'video-activity') {
      void (async () => {
        const [s, snap, grades] = await Promise.all([
          getDoc(doc(db, 'video_activity_sessions', sessionId)),
          getDocs(
            collection(db, 'video_activity_sessions', sessionId, 'responses')
          ),
          getDocs(
            collection(db, 'video_activity_sessions', sessionId, 'grades')
          ).catch((err: unknown) => {
            logError('useItemAnalysis.grades', err, { sessionId });
            return null;
          }),
        ]);
        const gradeByKey = new Map(
          grades?.docs.map((d) => [d.id, d.data()]) ?? []
        );
        if (cancelled) return;
        if (!s.exists()) return done('none');
        setVa({
          key,
          session: { ...(s.data() as VideoActivitySession), id: s.id },
          responses: snap.docs
            .map((d) => {
              const r = readVideoActivityGrade(
                d.data() as VideoActivityResponse,
                gradeByKey.get(d.id)
              );
              return { ...r, grading: currentShortAnswerGrading(r) };
            })
            .filter((r) => inClass.has(r.studentUid)),
        });
      })().catch(fail);
    } else {
      done('none');
    }
    return () => {
      cancelled = true;
    };
  }, [
    key,
    kind,
    sessionId,
    teacherUid,
    uidKey,
    googleAccessToken,
    refreshGoogleToken,
  ]);

  const vaRows = useMemo(() => {
    if (kind !== 'video-activity' || !vaSession || !vaResponses) return null;
    if (vaKey.loading) return null;
    if (vaKey.failed || vaKey.questions.length === 0) return 'none' as const;
    return videoItemRows(vaKey.questions, vaResponses);
  }, [kind, vaSession, vaResponses, vaKey]);

  if (loaded?.key === key) return loaded.rows;
  if (kind === 'video-activity') return vaRows;
  return null;
}
