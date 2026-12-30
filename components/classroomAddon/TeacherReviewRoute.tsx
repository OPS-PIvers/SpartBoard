import React, {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { doc, updateDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  ClipboardList,
  FileScan,
  GraduationCap,
  Send,
  Eye,
} from 'lucide-react';
import { db, functions } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useQuiz } from '@/hooks/useQuiz';
import { useQuestionBanks } from '@/hooks/useQuestionBanks';
import { usePlcs } from '@/hooks/usePlcs';
import { loadBankContentsFor } from '@/hooks/useBankSources';
import {
  assignmentFrozenFileId,
  withCurrentAnswerKeys,
  keyFixOptionsFor,
} from '@/utils/quizAssignBankDraw';
import {
  useQuizAssignments,
  countPendingPaperTranscripts,
} from '@/hooks/useQuizAssignments';
import { hasStudentsWithAttemptsLeft } from '@/hooks/quizAssignments/publishGrading';
import {
  fibGradingFromAssignment,
  type FibGradingContext,
} from '@/utils/quizFibAnswers';
import {
  useQuizSessionTeacher,
  getResponseDocKey,
  QUIZ_SESSIONS_COLLECTION,
  RESPONSES_COLLECTION,
} from '@/hooks/useQuizSession';
import { useQuizGradedResponses } from '@/hooks/useQuizGradedResponses';
import { normalizeQuizCode } from '@/utils/quizCode';
import { findQuizSessionsByCode } from '@/utils/quizJoinCodes';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import { resolveResponseDisplayName } from '@/components/widgets/QuizWidget/utils/resolveDisplayName';
import {
  canScoreResponse,
  hasNothingScored,
  getDisplayScore,
  hasNoGradedScore,
  isResponseAwaitingGrade,
  getScoreSuffix,
} from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import { FreeResponseGrader } from '@/components/widgets/QuizWidget/components/FreeResponseGrader';
import { createDriveTakeUrlResolver } from '@/utils/quizMediaPlayback';
import {
  PAPER_CROP_CALLABLE,
  PAPER_WRITTEN_CALLABLES,
  createPaperCropResolver,
  type GetPaperWrittenCropRequest,
  type GetPaperWrittenCropResponse,
  type PaperWrittenActions,
} from '@/utils/paperCropFetch';
import {
  DEFAULT_WRITTEN_RETURN_MODE,
  isPaperWrittenAnswer,
} from '@/utils/paperWritten';
import { usePaperPrivateAnswers } from '@/hooks/usePaperPrivateAnswers';
import { requestAndExchangeAuthCode } from '@/utils/googleOAuthRefresh';
import {
  ANSWERS_HELD_KEY,
  ANSWERS_HELD_TEXT,
  WRITTEN_RETURN_OPTIONS,
} from '@/components/common/library/publishScoreLevels';
import { formatGradePushToast } from '@/utils/classroomGradePush';
import {
  runClassroomGradePush,
  hasValidMaxPoints,
  MISSING_MAX_POINTS_MESSAGE,
  PUSH_PERMISSION_DENIED_MESSAGE,
} from '@/utils/runClassroomGradePush';
import { requestClassroomTeacherToken } from './gisOAuth';
import { httpsCallable } from 'firebase/functions';
import { isGoogleSession } from '@/utils/googleSession';
import { useLtiSessionNames } from '@/hooks/useLtiSessionNames';
import { writeQuizGrading } from '@/hooks/quizAssignments/gradeDocs';
import { ltiSectionsKey } from '@/utils/ltiSectionsKey';
import {
  awaitingSkippedNote,
  bucketLtiPushResults,
  formatLtiPushToast,
  ltiPushErrorMessage,
  type LtiPushGradesRequest,
  type LtiPushGradesData,
  LTI_PUSH_GRADES_CALL_OPTS,
} from '@/utils/ltiGradePush';
import { logError } from '@/utils/logError';
import {
  isFreeResponseType,
  type QuizData,
  type QuizScoreVisibility,
  type WrittenReturnMode,
} from '@/types';
import {
  AddonShell,
  AddonHeader,
  AddonCard,
  AddonButton,
  AddonStatus,
  AddonError,
  AddonSelect,
} from './AddonShell';
import { StatusBadge } from '@/components/common/StatusBadge';

const PUBLISH_OPTIONS: {
  value: Exclude<QuizScoreVisibility, 'none'>;
  label: string;
}[] = [
  { value: 'score-only', label: 'Score only' },
  { value: 'score-and-responses', label: 'Score + their answers' },
  {
    value: 'score-responses-and-answers',
    label: 'Score + answers + correct answers',
  },
];

export type TeacherReviewPlatform = 'classroom' | 'schoology';

interface TeacherReviewProps {
  code?: string;
  kind?: string;
  platform?: TeacherReviewPlatform;
}

const PLATFORM_LABEL: Record<TeacherReviewPlatform, string> = {
  classroom: 'Classroom',
  schoology: 'Schoology',
};

export const ClassroomAddonTeacherReview: React.FC<TeacherReviewProps> = ({
  code: codeProp,
  kind: kindProp,
  platform = 'classroom',
}) => {
  const { t } = useTranslation();
  const params =
    typeof window === 'undefined'
      ? new URLSearchParams()
      : new URLSearchParams(window.location.search);
  const code = codeProp ?? params.get('code') ?? '';
  const kind = kindProp ?? params.get('kind') ?? 'quiz';
  const loginHint = params.get('login_hint') ?? undefined;
  const lms = PLATFORM_LABEL[platform];

  const {
    user,
    signInWithGoogle,
    googleAccessToken,
    refreshGoogleToken,
    orgId,
    canAccessQuizMediaResponse,
    quizGraderMode,
    quizGraderAutoAdvance,
    updateAccountPreferences,
  } = useAuth();
  const { quizzes, loadQuizData, loading: quizzesLoading } = useQuiz(user?.uid);
  const {
    assignments,
    loading: assignmentsLoading,
    publishAssignmentScores,
  } = useQuizAssignments(user?.uid);
  const {
    banks,
    loading: banksLoading,
    loadBankData,
  } = useQuestionBanks(user?.uid);

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [resolvingSession, setResolvingSession] = useState(true);
  const assignment = useMemo(
    () =>
      sessionId
        ? (assignments ?? []).find((a) => a.id === sessionId)
        : undefined,
    [assignments, sessionId]
  );

  const teacherReady = isGoogleSession(user);
  useEffect(() => {
    if (kind !== 'quiz' || !code || !teacherReady) {
      // Clear any prior session id so a stale one (after logout / a code change)
      // can't keep useQuizSessionTeacher subscribed to the previous session.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the session id before resolving it from Firestore
      setSessionId(null);
      setResolvingSession(false);
      return;
    }
    let active = true;
    setResolvingSession(true);
    void (async () => {
      try {
        const matches = await findQuizSessionsByCode(normalizeQuizCode(code));
        if (!active) return;
        setSessionId(matches.length === 0 ? null : matches[0].id);
      } catch (err) {
        if (!active) return;
        logError('ClassroomAddonTeacherReview.resolveSession', err, { code });
        setErrorMsg("Couldn't load this assignment's responses.");
      } finally {
        if (active) setResolvingSession(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [kind, code, teacherReady]);

  const {
    session,
    responses: ownResponses,
    loading: sessionLoading,
  } = useQuizSessionTeacher(sessionId);
  const responses = useQuizGradedResponses(session?.id, ownResponses);

  const [loadedQuiz, setLoadedQuiz] = useState<{
    key: string;
    data: QuizData;
  } | null>(null);
  const resolvedDriveFileId = assignment?.resolvedDriveFileId;
  const frozenDriveFileId = assignmentFrozenFileId(assignment);
  const quizLoadKey = `${session?.quizId ?? ''}|${frozenDriveFileId ?? ''}`;
  const quizData = loadedQuiz?.key === quizLoadKey ? loadedQuiz.data : null;
  const fibGrading = useMemo<FibGradingContext>(
    () => fibGradingFromAssignment(assignment, quizData?.questions),
    [assignment, quizData]
  );
  const keyFixSameText = !!keyFixOptionsFor(assignment).sameTextOnly;
  const { plcs, loading: plcsLoading } = usePlcs({ enabled: !!user?.uid });
  const waitForBanks =
    !!resolvedDriveFileId && (banksLoading || (!!user?.uid && plcsLoading));
  const loadBankContents = useEffectEvent((quiz: Pick<QuizData, 'bankSlots'>) =>
    loadBankContentsFor(quiz, banks, loadBankData, user?.uid, plcs)
  );
  useEffect(() => {
    const quizId = session?.quizId;
    if (!quizId) {
      // No session/quiz resolved (yet, or it changed) — drop any stale quiz so
      // the grader can't show a previous quiz's questions/answers/scores.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- drops a stale quiz before loading from Drive
      setLoadedQuiz(null);
      return;
    }
    if (
      quizzesLoading ||
      assignmentsLoading ||
      waitForBanks ||
      !googleAccessToken
    )
      return;
    const meta = quizzes.find((q) => q.id === quizId);
    if (!meta) {
      setErrorMsg(
        'This quiz isn’t in your SpartBoard library, so it can’t be graded ' +
          'here. The teacher who created it can grade and push grades.'
      );
      return;
    }
    if (!meta.driveFileId) return;
    let active = true;
    void (async () => {
      try {
        const frozenId = frozenDriveFileId;
        const data =
          frozenId && frozenId !== meta.driveFileId
            ? await withCurrentAnswerKeys(
                await loadQuizData(frozenId),
                meta.driveFileId,
                {
                  loadQuizData,
                  loadBankContentsForQuiz: (quiz) => loadBankContents(quiz),
                },
                { sameTextOnly: keyFixSameText }
              )
            : await loadQuizData(meta.driveFileId);
        if (active) setLoadedQuiz({ key: quizLoadKey, data });
      } catch (err) {
        if (!active) return;
        logError('ClassroomAddonTeacherReview.loadQuiz', err, { quizId });
        setErrorMsg("Couldn't load the quiz for grading.");
      }
    })();
    return () => {
      active = false;
    };
  }, [
    session?.quizId,
    quizzes,
    quizzesLoading,
    assignmentsLoading,
    waitForBanks,
    frozenDriveFileId,
    quizLoadKey,
    keyFixSameText,
    googleAccessToken,
    loadQuizData,
  ]);

  const pseudonyms = useAssignmentPseudonymsMulti(
    sessionId,
    session?.classIds ?? null,
    orgId
  );
  const ltiNames = useLtiSessionNames(
    sessionId,
    session?.ltiNrps === true,
    'quiz',
    ltiSectionsKey(session)
  );
  const byStudentUid = useMemo(() => {
    if (ltiNames.size === 0) return pseudonyms.byStudentUid;
    const merged = new Map(pseudonyms.byStudentUid);
    for (const [uid, name] of ltiNames) {
      if (!merged.has(uid)) merged.set(uid, name);
    }
    return merged;
  }, [pseudonyms.byStudentUid, ltiNames]);

  const questions = useMemo(() => quizData?.questions ?? [], [quizData]);
  const hasWritten = useMemo(
    () => questions.some((q) => isFreeResponseType(q.type)),
    [questions]
  );
  const scoreSuffix = getScoreSuffix(session ?? undefined);

  const displayNameByResponseKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of responses) {
      map.set(
        getResponseDocKey(r),
        resolveResponseDisplayName(r, {}, byStudentUid)
      );
    }
    return map;
  }, [responses, byStudentUid]);

  const [showGrader, setShowGrader] = useState(false);
  const resolveTakeUrl = useMemo(
    () =>
      canAccessQuizMediaResponse() && session?.mediaResponseEnabled === true
        ? createDriveTakeUrlResolver({
            getToken: () => googleAccessToken,
            refreshToken: refreshGoogleToken,
          })
        : undefined,
    [
      canAccessQuizMediaResponse,
      session?.mediaResponseEnabled,
      googleAccessToken,
      refreshGoogleToken,
    ]
  );
  const [publishVisibility, setPublishVisibility] = useState<
    Exclude<QuizScoreVisibility, 'none'>
  >('score-and-responses');

  const hasPaperWritten = useMemo(
    () =>
      assignment?.hasPaperWritten === true ||
      responses.some((r) => r.answers?.some((a) => isPaperWrittenAnswer(a))),
    [assignment?.hasPaperWritten, responses]
  );
  const pendingTranscripts = hasPaperWritten
    ? countPendingPaperTranscripts(responses)
    : 0;
  const answersHeld =
    publishVisibility === 'score-responses-and-answers' &&
    hasStudentsWithAttemptsLeft(session ?? undefined, responses);
  const [pickedReturnMode, setPickedReturnMode] =
    useState<WrittenReturnMode | null>(null);
  const writtenReturnMode =
    pickedReturnMode ??
    session?.writtenReturnMode ??
    DEFAULT_WRITTEN_RETURN_MODE;

  const paperPrivate = usePaperPrivateAnswers(
    sessionId ?? undefined,
    responses,
    showGrader
  );
  const resolvePaperCrop = useMemo(
    () =>
      createPaperCropResolver({
        resolveDriveFile: createDriveTakeUrlResolver({
          getToken: () => googleAccessToken,
          refreshToken: refreshGoogleToken,
        }),
        callCrop: async (req) =>
          (
            await httpsCallable<
              GetPaperWrittenCropRequest,
              GetPaperWrittenCropResponse
            >(
              functions,
              PAPER_CROP_CALLABLE
            )(req)
          ).data,
      }),
    [googleAccessToken, refreshGoogleToken]
  );
  const paperActions = useMemo<PaperWrittenActions>(() => {
    const call =
      <Req, Res>(name: string) =>
      async (req: Req): Promise<Res> =>
        (await httpsCallable<Req, Res>(functions, name)(req)).data;
    return {
      updateTranscript: call(PAPER_WRITTEN_CALLABLES.updateTranscript),
      applyNewerScan: call(PAPER_WRITTEN_CALLABLES.applyNewerScan),
      transcribeBlank: call(PAPER_WRITTEN_CALLABLES.transcribeBlank),
      retry: call(PAPER_WRITTEN_CALLABLES.retry),
      setBubble: call(PAPER_WRITTEN_CALLABLES.setBubble),
    };
  }, []);
  const connectDrive = useCallback(async () => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as
      string | undefined;
    if (!clientId) {
      setErrorMsg('Google Drive sign-in is not configured.');
      return;
    }
    const outcome = await requestAndExchangeAuthCode(
      clientId,
      user?.email ?? loginHint
    );
    if (outcome.kind === 'success') {
      setErrorMsg(null);
      setStatusMsg('Google Drive connected.');
    } else if (outcome.kind !== 'cancelled') {
      setErrorMsg('Could not connect Google Drive.');
    }
  }, [user?.email, loginHint]);

  const saveWrittenGrade = useCallback<
    React.ComponentProps<typeof FreeResponseGrader>['onSaveGrade']
  >(
    async (responseKey, questionId, grade) => {
      if (!sessionId) return;
      await writeQuizGrading({
        sessionId,
        responseKey,
        gradingKey: questionId,
        grade,
        response: responses.find((r) => getResponseDocKey(r) === responseKey),
        classVisibility: session?.scoreVisibility,
      });
    },
    [sessionId, responses, session?.scoreVisibility]
  );

  const saveBackTranslation = useCallback<
    NonNullable<
      React.ComponentProps<typeof FreeResponseGrader>['onSaveBackTranslation']
    >
  >(
    async (responseKey, hash, entry) => {
      if (!sessionId) return;
      await updateDoc(
        doc(
          db,
          QUIZ_SESSIONS_COLLECTION,
          sessionId,
          RESPONSES_COLLECTION,
          responseKey
        ),
        { [`backTranslations.${hash}`]: entry }
      );
    },
    [sessionId]
  );

  const publish = useCallback(async () => {
    if (!sessionId || !quizData) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      setStatusMsg('Publishing scores to students…');
      const { responsesUpdated } = await publishAssignmentScores(
        sessionId,
        quizData,
        publishVisibility,
        undefined,
        hasPaperWritten ? writtenReturnMode : undefined
      );
      setStatusMsg(
        `Published — ${responsesUpdated} student${
          responsesUpdated === 1 ? '' : 's'
        } can now see their results.`
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logError('ClassroomAddonTeacherReview.publish', err, { sessionId });
      setErrorMsg(`Couldn't publish scores: ${message}`);
    } finally {
      setBusy(false);
    }
  }, [
    sessionId,
    quizData,
    publishVisibility,
    publishAssignmentScores,
    hasPaperWritten,
    writtenReturnMode,
  ]);

  const pushGrades = useCallback(async () => {
    const attachment = session?.classroomAttachment;
    if (!attachment || !quizData || !sessionId) return;
    if (
      !responses.some(
        (r) =>
          r.status === 'completed' &&
          !!r.studentUid &&
          canScoreResponse(r, questions) &&
          !hasNothingScored(r, questions) &&
          !isResponseAwaitingGrade(
            r,
            questions,
            session?.paperWrittenQuestionIds
          )
      )
    ) {
      setStatusMsg('No completed responses to push yet.');
      return;
    }
    if (!hasValidMaxPoints(attachment.maxPoints)) {
      setErrorMsg(MISSING_MAX_POINTS_MESSAGE);
      return;
    }
    await runClassroomGradePush({
      functions,
      attachments: [
        {
          courseId: attachment.courseId,
          itemId: attachment.itemId,
          attachmentId: attachment.attachmentId,
          maxPoints: attachment.maxPoints,
        },
      ],
      requestToken: () =>
        requestClassroomTeacherToken(user?.email ?? loginHint),
      finalScores: { sessionId, kind: 'quiz' },
      logTag: 'ClassroomAddonTeacherReview.pushGrades',
      logContext: { sessionId },
      onStatus: (status) => {
        switch (status.phase) {
          case 'start':
            setBusy(true);
            setErrorMsg(null);
            break;
          case 'settled':
            setBusy(false);
            break;
          case 'requesting-token':
            setStatusMsg('Granting Classroom permission…');
            break;
          case 'pushing':
            setStatusMsg('Pushing grades to Google Classroom…');
            break;
          case 'nothing-to-push':
            setStatusMsg(
              'No completed responses to push yet.' +
                awaitingSkippedNote(status.awaiting)
            );
            break;
          case 'pushed':
            setStatusMsg(
              `${formatGradePushToast(status.data)} Return them in Classroom.`
            );
            break;
          case 'token-cancelled':
            break;
        }
      },
      onError: ({ permissionDenied, error }) => {
        const message = error instanceof Error ? error.message : String(error);
        setErrorMsg(
          permissionDenied
            ? PUSH_PERMISSION_DENIED_MESSAGE
            : `Couldn't push grades: ${message}`
        );
      },
    });
  }, [
    session,
    quizData,
    questions,
    responses,
    user?.email,
    loginHint,
    sessionId,
  ]);

  const pushSchoologyGrades = useCallback(async () => {
    if (!session?.ltiAttachment || !sessionId || !quizData) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg('Pushing grades to Schoology…');
    try {
      const push = httpsCallable<LtiPushGradesRequest, LtiPushGradesData>(
        functions,
        'ltiPushGradesForAssignmentV1',
        LTI_PUSH_GRADES_CALL_OPTS
      );
      const { data } = await push({
        sessionId,
        kind: 'quiz',
        source: 'final-scores',
      });
      if (data.total === 0) {
        setStatusMsg(
          'No completed responses to push yet.' +
            awaitingSkippedNote(data.awaiting)
        );
        return;
      }
      const bucket = bucketLtiPushResults(data);
      if (bucket.failed > 0) {
        setStatusMsg(null);
        setErrorMsg(formatLtiPushToast(bucket));
      } else {
        setStatusMsg(formatLtiPushToast(bucket));
      }
    } catch (err) {
      logError('ClassroomAddonTeacherReview.pushSchoologyGrades', err, {
        sessionId,
      });
      setStatusMsg(null);
      setErrorMsg(ltiPushErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [session?.ltiAttachment, sessionId, quizData]);

  if (kind !== 'quiz') {
    return (
      <AddonShell maxWidthClassName="max-w-md">
        <AddonHeader
          icon={GraduationCap}
          title="Review in SpartBoard"
          subtitle="Open this video activity's results from the SpartBoard dashboard to grade and push grades."
        />
      </AddonShell>
    );
  }

  if (!teacherReady) {
    return (
      <AddonShell maxWidthClassName="max-w-md">
        <AddonHeader
          icon={GraduationCap}
          title="Grade this assignment"
          subtitle="Sign in with your school Google account to review and grade student work right here."
        />
        <AddonCard className="p-6">
          <AddonButton
            onClick={() => {
              setErrorMsg(null);
              void signInWithGoogle().catch((err: unknown) => {
                setErrorMsg(
                  `Couldn't sign in: ${
                    err instanceof Error ? err.message : String(err)
                  }`
                );
              });
            }}
          >
            Sign in to SpartBoard
          </AddonButton>
        </AddonCard>
        <div className="mt-4">
          <AddonError message={errorMsg} />
        </div>
      </AddonShell>
    );
  }

  const loading = resolvingSession || (sessionId !== null && sessionLoading);
  const notFound = !loading && !session;

  return (
    <AddonShell>
      <AddonHeader
        icon={GraduationCap}
        title="Grade this assignment"
        subtitle={session?.quizTitle ?? 'Review and grade student work.'}
      />

      {loading ? (
        <AddonCard className="p-6">
          <AddonStatus message="Loading responses…" busy />
        </AddonCard>
      ) : notFound ? (
        <AddonError message="This assignment's session is no longer available." />
      ) : (
        <div className="space-y-4">
          {/* Response list */}
          <AddonCard className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Responses
              </h2>
              <span className="text-xs text-slate-500">
                {responses.length} student{responses.length === 1 ? '' : 's'}
              </span>
            </div>
            {responses.length === 0 ? (
              <p className="text-sm text-slate-500">
                No responses yet — students who open and complete the assignment
                in {lms} will appear here.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {responses.map((r) => {
                  const key = getResponseDocKey(r);
                  const name = displayNameByResponseKey.get(key) ?? 'Student';
                  const done = r.status === 'completed';
                  const awaitingGrade =
                    !!quizData &&
                    isResponseAwaitingGrade(
                      r,
                      questions,
                      session?.paperWrittenQuestionIds
                    );
                  const paper = !!r.answers?.some((a) =>
                    isPaperWrittenAnswer(a)
                  );
                  return (
                    <li
                      key={key}
                      className="flex items-center justify-between gap-3 py-2.5 text-sm"
                    >
                      <span className="min-w-0 truncate text-slate-700">
                        {name}
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {paper && (
                          <StatusBadge
                            tone="neutral"
                            size="xs"
                            uppercase={false}
                          >
                            <FileScan aria-hidden className="h-3 w-3" />
                            Paper
                          </StatusBadge>
                        )}
                        <span className="font-semibold text-slate-900">
                          {quizData &&
                          !hasNoGradedScore(r, questions, session ?? undefined)
                            ? `${Math.round(
                                getDisplayScore(
                                  r,
                                  questions,
                                  session ?? undefined,
                                  fibGrading
                                )
                              )}${scoreSuffix}`
                            : '—'}
                        </span>
                        {awaitingGrade && (
                          <StatusBadge tone="warn" size="xs" uppercase={false}>
                            Provisional
                          </StatusBadge>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                            done
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {done ? 'Done' : 'In progress'}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </AddonCard>

          {/* Actions */}
          <AddonCard className="space-y-4 p-4">
            {hasWritten && (
              <div>
                <p className="mb-1.5 text-sm font-medium text-slate-700">
                  Free Response
                </p>
                <AddonButton
                  variant="secondary"
                  icon={ClipboardList}
                  disabled={!quizData || responses.length === 0}
                  onClick={() => setShowGrader(true)}
                >
                  Grade Free Response
                </AddonButton>
              </div>
            )}

            <div>
              <label
                htmlFor="addon-publish-visibility"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Show results to students
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="sm:flex-1">
                  <AddonSelect
                    id="addon-publish-visibility"
                    ariaLabel="What students can see"
                    value={publishVisibility}
                    onChange={(v) =>
                      setPublishVisibility(
                        v as Exclude<QuizScoreVisibility, 'none'>
                      )
                    }
                    placeholder="What students see"
                    options={PUBLISH_OPTIONS}
                  />
                </div>
                <AddonButton
                  variant="secondary"
                  icon={Eye}
                  loading={busy}
                  disabled={!quizData}
                  onClick={() => void publish()}
                >
                  Publish scores
                </AddonButton>
              </div>
              {answersHeld && (
                <p role="status" className="mt-1.5 text-xs text-slate-600">
                  {t(ANSWERS_HELD_KEY, { defaultValue: ANSWERS_HELD_TEXT })}
                </p>
              )}
              {hasPaperWritten && (
                <div className="mt-3">
                  <label
                    htmlFor="addon-written-return-mode"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Written answers
                  </label>
                  <AddonSelect
                    id="addon-written-return-mode"
                    ariaLabel="Written answers"
                    value={writtenReturnMode}
                    onChange={(v) =>
                      setPickedReturnMode(v as WrittenReturnMode)
                    }
                    placeholder="Written answers"
                    options={WRITTEN_RETURN_OPTIONS.map((o) => ({
                      value: o.id,
                      label: o.title,
                    }))}
                  />
                  {pendingTranscripts > 0 && (
                    <p
                      role="status"
                      className="mt-1.5 flex items-start gap-1.5 text-xs text-amber-800"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      {pendingTranscripts === 1
                        ? '1 answer still transcribing. It publishes as awaiting grade.'
                        : `${pendingTranscripts} answers still transcribing. They publish as awaiting grade.`}
                    </p>
                  )}
                </div>
              )}
            </div>

            {session?.ltiAttachment && (
              <div className="border-t border-slate-100 pt-4">
                <AddonButton
                  icon={Send}
                  loading={busy}
                  disabled={!quizData}
                  onClick={() => void pushSchoologyGrades()}
                >
                  Push grades to Schoology
                </AddonButton>
              </div>
            )}

            {session?.classroomAttachment && (
              <div className="border-t border-slate-100 pt-4">
                <AddonButton
                  icon={Send}
                  loading={busy}
                  disabled={!quizData}
                  onClick={() => void pushGrades()}
                >
                  Push grades to Classroom
                </AddonButton>
                <p className="mt-1.5 text-xs text-slate-500">
                  Sent as drafts. Return them in Classroom.
                </p>
              </div>
            )}
          </AddonCard>
        </div>
      )}

      <div className="mt-4 space-y-2">
        <AddonError message={errorMsg} />
        {busy && <AddonStatus message={statusMsg} busy />}
        {!busy && statusMsg && !errorMsg && <AddonStatus message={statusMsg} />}
      </div>

      {showGrader && quizData && sessionId && user?.uid && (
        <FreeResponseGrader
          quiz={quizData}
          responses={responses}
          displayNameByResponseKey={displayNameByResponseKey}
          teacherUid={user.uid}
          resolveTakeUrl={resolveTakeUrl}
          sessionId={sessionId}
          paperPrivate={paperPrivate}
          resolvePaperCrop={resolvePaperCrop}
          paperActions={paperActions}
          onConnectDrive={() => void connectDrive()}
          onSaveGrade={saveWrittenGrade}
          onSaveBackTranslation={saveBackTranslation}
          graderMode={quizGraderMode}
          autoAdvance={quizGraderAutoAdvance}
          onGraderModeChange={(mode) =>
            void updateAccountPreferences({ quizGraderMode: mode }).catch(
              () => undefined
            )
          }
          onAutoAdvanceChange={(enabled) =>
            void updateAccountPreferences({
              quizGraderAutoAdvance: enabled,
            }).catch(() => undefined)
          }
          onClose={() => setShowGrader(false)}
        />
      )}
    </AddonShell>
  );
};
