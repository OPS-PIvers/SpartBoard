/**
 * SessionViewsDevHarness — DEV-only visual harness for the four live teacher
 * session views (Quiz Monitor / Quiz Results / Video Activity Monitor /
 * Video Activity Results).
 *
 * These views are Firestore- and Drive-backed in production, which makes it
 * slow to iterate on their redesign with realistic data. This harness mounts
 * the REAL view components (no forks, no copies) inside the same provider
 * stack the teacher app uses, against the fixtures in `sessionViewsMocks.ts`,
 * inside a `container-type: size` box so cqmin scaling can be checked at the
 * widget sizes that matter.
 *
 * The provider stack relies on auth-bypass: set `VITE_AUTH_BYPASS='true'` in
 * the dev environment so AuthProvider mounts a mock admin user and skips the
 * Firestore permission listeners (see context/AuthContext.tsx).
 *
 * Mounted at /session-views-dev in DEV builds only (same gating pattern as
 * LibraryDevHarness) — excluded from production bundles.
 */

import React, { useContext, useMemo, useState } from 'react';
import {
  Send,
  Settings as SettingsIcon,
  Share2,
  Trash2,
  Users2,
} from 'lucide-react';
import {
  AssignmentPageViews,
  type AssignmentPageView,
} from '@/components/common/library/assigned';
import type { LibraryMenuAction } from '@/components/common/library/types';
import { AuthContext } from '@/context/AuthContextValue';
import { DialogProvider } from '@/context/DialogContext';
import { AuthProvider } from '@/context/AuthContext';
import { DialogContainer } from '@/components/common/DialogContainer';
import { CustomWidgetsProvider } from '@/context/CustomWidgetsContext';
import { SavedWidgetsProvider } from '@/context/SavedWidgetsContext';
import { DashboardProvider } from '@/context/DashboardContext';
import { QuizLiveMonitor } from '@/components/widgets/QuizWidget/components/QuizLiveMonitor';
import { QuizResults } from '@/components/widgets/QuizWidget/components/QuizResults';
import { withNotChosen } from '@/utils/quizSections';
import { getAssignmentWidgetKind } from '@/utils/quizWidgetKind';
import { countedChoicesPatch } from '@/utils/quizCountedChoices';
import { QuizAttemptSourceContext } from '@/hooks/useQuizResponseAttempts';
import { VideoActivityLiveMonitor } from '@/components/widgets/VideoActivityWidget/components/VideoActivityLiveMonitor';
import { VideoAssignmentSettingsModal } from '@/components/widgets/VideoActivityWidget/components/VideoAssignmentSettingsModal';
import { QuizAssignmentSettingsModal } from '@/components/widgets/QuizWidget/components/QuizAssignmentSettingsModal';
import { ASSIGNMENT as QUIZ_ASSIGNMENT } from '@/components/common/library/assignStepper/QuizAssignSettings.dev';
import { ASSIGNMENT as VIDEO_ASSIGNMENT } from '@/components/common/library/assignStepper/VideoAssignSettings.dev';
import { SAMPLE_ROSTERS } from '@/components/common/library/assignStepper/assignStepperTestRosters';
import { Results as VideoActivityResults } from '@/components/widgets/VideoActivityWidget/components/Results';
import { toVideoActivityPublicQuestion } from '@/utils/videoActivityPublicQuestions';
import type {
  PeriodAccess,
  QuizResponse,
  VideoActivityPublicQuestion,
  VideoActivityQuestion,
} from '@/types';
import { PresentScreen } from '@/components/widgets/QuizWidget/components/present/PresentScreen';
import { AudioCaptureDevView } from './AudioCaptureDevView';
import { RecordingControlsDevView } from './RecordingControlsDevView';
import { QuizEditorDevView } from './QuizEditorDevView';
import { MediaGradingDevView } from './MediaGradingDevView';
import { ResultsPlaybackDevView } from './ResultsPlaybackDevView';
import { StudentQuizDevView } from './StudentQuizDevView';
import { FinalScoreOverlaySourceContext } from '@/hooks/gradebook/useFinalScoreOverlay';
import { makeRetakeOverlay } from './finalScoreMocks';
import {
  VIEWS,
  STATES,
  type ViewKey,
  type StateKey,
} from './sessionViewsStateOptions';
import {
  NOW,
  makeQuizSession,
  makeReviewSession,
  makeQuizMonitorRoster,
  makeQuizResponses,
  makeQuizAttemptCopies,
  makeTimedQuizSession,
  makeTimedQuizResponses,
  makeStopQuizSession,
  makeStopQuizResponses,
  makeReviewGameResponses,
  makeReviewGameSession,
  makeQuizData,
  makeChooseNQuizData,
  makeChooseNResponses,
  makeChooseNSession,
  makeQuizFrqData,
  makeQuizFrqClassResponses,
  makeFrqAttemptsResponses,
  makeFrqAttemptCopies,
  makeOrderingQuizData,
  makePictureOnlyQuizData,
  makePictureOnlyResponses,
  makeRecordingUploadQuizData,
  makeRecordingUploadResponses,
  makeRecordingUploadSession,
  makeOrderingResponses,
  makeBankDrawQuizData,
  makeBankDrawResponses,
  makeWrittenQuizData,
  makeWrittenQuizResponses,
  makeQuizConfig,
  makeVaSession,
  makeVaResponses,
  makeVaShortAnswerSession,
  makeVaShortAnswerResponses,
  makeVaMultiClassSession,
  makeVaMultiClassResponses,
  makeTranslatedFibQuizData,
  makeTranslatedFibResponses,
  TRANSLATED_FIB_ANSWERS,
  TRANSLATED_FIB_OVERRIDES,
  makeLevelsQuizData,
  makeLevelsResponses,
  LEVELS_OVERRIDES,
} from './sessionViewsMocks';
import { ANY_LOCALE, type LocalizedFibAnswers } from '@/utils/quizFibAnswers';
import {
  AUDIO_CAPTURE_STATES,
  AUDIO_CAPTURE_DARK_STATES,
  type AudioCaptureStateKey,
  RECORDING_CONTROL_STATES,
  type RecordingControlStateKey,
  QUIZ_EDITOR_STATES,
  type QuizEditorStateKey,
  MEDIA_GRADING_STATES,
  type MediaGradingStateKey,
  RESULTS_PLAYBACK_STATES,
  type ResultsPlaybackStateKey,
  STUDENT_QUIZ_STATES,
  type StudentQuizStateKey,
  VA_STUDENT_STATES,
  type VaStudentStateKey,
} from './devViewStates';
import { VaStudentAnswerDevView } from './VaStudentAnswerDevView';
import { VaPresentScene } from './playgroundVaScenes';

// Picking a view moves the State select onto a key that view actually reads.
const DEFAULT_STATE_FOR_VIEW: Record<ViewKey, StateKey> = {
  'quiz-monitor': 'live',
  'quiz-present': 'live',
  'quiz-results': 'populated',
  'va-monitor': 'live',
  'va-results': 'populated',
  'va-live': 'live',
  'audio-capture': 'prep',
  'recording-controls': 'rc-enabled-defaults',
  'quiz-editor': 'qe-gated',
  'media-grading': 'queue',
  'results-playback': 'playable',
  'quiz-student': 'sq-timed',
  'va-student': 'vs-today',
};

const WIDTHS = [340, 520, 820];

const noop = (): Promise<void> => Promise.resolve();

const HARNESS_LIFECYCLE = {
  pauseAssignment: noop,
  resumeAssignment: noop,
  deactivateAssignment: noop,
  reopenAssignment: noop,
};

const HARNESS_RESULTS_ACTIONS = {
  publish: () => Promise.resolve({ responsesUpdated: 0, skipped: 0 }),
  hide: noop,
  clear: noop,
};

/** Quiz Results with a spoken question; the bypass admin lacks the fail-closed media gate. */
const RecordingUploadResultsDev: React.FC<{ uploaded: boolean }> = ({
  uploaded,
}) => {
  const auth = useContext(AuthContext);
  const devAuth = useMemo(
    () =>
      auth
        ? {
            ...auth,
            canAccessQuizMediaResponse: () => true,
          }
        : auth,
    [auth]
  );
  return (
    <AuthContext.Provider value={devAuth}>
      <QuizResults
        quiz={makeRecordingUploadQuizData()}
        responses={makeRecordingUploadResponses(uploaded)}
        config={makeQuizConfig()}
        session={makeRecordingUploadSession()}
        onBack={() => undefined}
        onSubmitStudent={noop}
        studentResultsActions={HARNESS_RESULTS_ACTIONS}
      />
    </AuthContext.Provider>
  );
};

/** Quiz Results for Spanish-served students; Accept saves in memory. */
const TranslatedFibResultsDev: React.FC = () => {
  const [answers, setAnswers] = useState<LocalizedFibAnswers>(
    TRANSLATED_FIB_ANSWERS
  );
  return (
    <QuizResults
      quiz={makeTranslatedFibQuizData()}
      responses={makeTranslatedFibResponses()}
      config={makeQuizConfig()}
      session={makeQuizSession('ended')}
      onBack={() => undefined}
      onSubmitStudent={noop}
      studentResultsActions={HARNESS_RESULTS_ACTIONS}
      localizedFibAnswers={answers}
      lenientFibLocales={['es']}
      overridesByStudentUid={TRANSLATED_FIB_OVERRIDES}
      fibAnswerAccepter={(questionId, answer) => {
        setAnswers((map) => ({
          ...map,
          [questionId]: {
            ...(map[questionId] ?? {}),
            [ANY_LOCALE]: [...(map[questionId]?.[ANY_LOCALE] ?? []), answer],
          },
        }));
        return Promise.resolve();
      }}
    />
  );
};

/** Quiz Results with an over-answered choose-N section; picks save in memory. */
const ChooseNResultsDev: React.FC = () => {
  const [session] = useState(makeChooseNSession);
  const [raw, setRaw] = useState(makeChooseNResponses);
  const responses = withNotChosen(raw, session.sections);
  return (
    <QuizResults
      quiz={makeChooseNQuizData()}
      responses={responses}
      config={makeQuizConfig()}
      session={session}
      onBack={() => undefined}
      onSubmitStudent={noop}
      studentResultsActions={HARNESS_RESULTS_ACTIONS}
      countedChoicesSaver={(key, sectionId, picked) => {
        setRaw((list) =>
          list.map((r) => {
            if (r._responseKey !== key) return r;
            const patch = countedChoicesPatch(
              r,
              session.sections,
              sectionId,
              picked
            );
            if (!patch) throw new Error('Could not save.');
            return {
              ...r,
              answers: patch.answers,
              countedChoices: patch.countedChoices ?? undefined,
            };
          })
        );
        return Promise.resolve();
      }}
    />
  );
};

/** Holds monitor config so header/settings toggles (e.g. Board view) work in the harness. */
const QuizMonitorDev: React.FC<
  Omit<
    React.ComponentProps<typeof QuizLiveMonitor>,
    'config' | 'onUpdateConfig'
  >
> = (props) => {
  const [config, setConfig] = useState(makeQuizConfig);
  const [pausedAt, setPausedAt] = useState<ReadonlyMap<string, number>>(
    () => new Map()
  );
  const responses = props.responses.map((r) => {
    const at = pausedAt.get(r._responseKey ?? r.studentUid);
    return at === undefined
      ? r
      : { ...r, supportRun: { extraMs: 0, pausedAt: at } };
  });
  return (
    <QuizLiveMonitor
      {...props}
      responses={responses}
      onPauseStudent={(key, paused) => {
        const at = Date.now();
        setPausedAt((cur) => {
          const next = new Map(cur);
          if (paused) next.set(key, at);
          else next.delete(key);
          return next;
        });
        return Promise.resolve();
      }}
      config={config}
      onUpdateConfig={(updates) => setConfig((c) => ({ ...c, ...updates }))}
      assignmentSettings={
        <QuizAssignmentSettingsModal
          inline
          assignment={QUIZ_ASSIGNMENT}
          rosters={SAMPLE_ROSTERS}
          onClose={() => undefined}
          onSave={() => undefined}
          loadEditContext={() =>
            Promise.resolve({ quizData: makeQuizData(), servedLocales: [] })
          }
        />
      }
    />
  );
};

/** Opens the real Settings dialog from the monitor's Settings button. */
const VaMonitorDev: React.FC<
  Pick<
    React.ComponentProps<typeof VideoActivityLiveMonitor>,
    'session' | 'responses'
  >
> = ({ session, responses }) => {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <VideoActivityLiveMonitor
        session={session}
        responses={responses}
        onEnd={noop}
        onPause={noop}
        onResume={noop}
        onUnlockStudent={noop}
        onBack={() => undefined}
        onEditSettings={() => setEditing(true)}
      />
      {editing && (
        <VideoAssignmentSettingsModal
          assignment={VIDEO_ASSIGNMENT}
          rosters={SAMPLE_ROSTERS}
          onClose={() => setEditing(false)}
          onSave={() => setEditing(false)}
        />
      )}
    </>
  );
};

// Two printed group copies; Katherine (1003) has been scanned back in.
const PAPER_BATCH_ID = 'paper-group-1';
const loadHarnessPaperBatch = () =>
  Promise.resolve({
    seats: {
      1: { rosterId: 'roster-p3', studentId: 's-3' },
      2: { rosterId: 'roster-p3', studentId: 's-6' },
      3: { rosterId: 'roster-p3', studentId: 's-9' },
    },
  });
const withPaperScan = (responses: QuizResponse[]): QuizResponse[] =>
  responses.map((r) =>
    r.pin === '1003' ? { ...r, paperBatchId: PAPER_BATCH_ID, paperSeat: 1 } : r
  );

const PRESENT_STANDINGS = [
  { studentUid: 'u1', name: 'Ada Lovelace', score: 940, rank: 1 },
  { studentUid: 'u2', name: 'Grace Hopper', score: 880, rank: 2 },
  { studentUid: 'u3', name: 'Katherine Johnson', score: 720, rank: 3 },
];

const HARNESS_PAGE_MENU: LibraryMenuAction[] = [
  { id: 'settings', label: 'Settings', icon: SettingsIcon, onClick: noop },
  { id: 'share', label: 'Share', icon: Share2, onClick: noop },
  { id: 'publish-scores', label: 'Publish scores', icon: Send, onClick: noop },
  {
    id: 'share-plc-results',
    label: 'Share results with PLC',
    icon: Users2,
    onClick: noop,
  },
  {
    id: 'delete',
    label: 'Delete',
    icon: Trash2,
    destructive: true,
    onClick: noop,
  },
];

export const SessionView: React.FC<{
  view: ViewKey;
  state: StateKey;
  showNames: boolean;
}> = ({ view, state, showNames }) => {
  const [pageView, setPageView] = useState<AssignmentPageView>('students');
  const [grading, setGrading] = useState(false);
  const pageViewsFor = (v: AssignmentPageView) => (
    <AssignmentPageViews
      view={v}
      onView={setPageView}
      menuActions={HARNESS_PAGE_MENU}
      tourWidgetType="quiz"
    />
  );
  if (view === 'audio-capture') {
    const audioState = [
      ...AUDIO_CAPTURE_STATES,
      ...AUDIO_CAPTURE_DARK_STATES,
    ].includes(state as AudioCaptureStateKey)
      ? (state as AudioCaptureStateKey)
      : 'prep';
    return <AudioCaptureDevView state={audioState} />;
  }

  if (view === 'recording-controls') {
    const controlState = (
      RECORDING_CONTROL_STATES as readonly string[]
    ).includes(state)
      ? (state as RecordingControlStateKey)
      : 'rc-enabled-defaults';
    return <RecordingControlsDevView state={controlState} />;
  }

  if (view === 'quiz-editor') {
    const editorState = (QUIZ_EDITOR_STATES as readonly string[]).includes(
      state
    )
      ? (state as QuizEditorStateKey)
      : 'qe-gated';
    return <QuizEditorDevView state={editorState} />;
  }

  if (view === 'media-grading') {
    const gradingState = (MEDIA_GRADING_STATES as readonly string[]).includes(
      state
    )
      ? (state as MediaGradingStateKey)
      : 'queue';
    return <MediaGradingDevView state={gradingState} />;
  }

  if (view === 'results-playback') {
    const playbackState = (
      RESULTS_PLAYBACK_STATES as readonly string[]
    ).includes(state)
      ? (state as ResultsPlaybackStateKey)
      : 'playable';
    return <ResultsPlaybackDevView state={playbackState} />;
  }

  if (view === 'quiz-student') {
    const studentState = (STUDENT_QUIZ_STATES as readonly string[]).includes(
      state
    )
      ? (state as StudentQuizStateKey)
      : 'sq-timed';
    return <StudentQuizDevView state={studentState} />;
  }

  if (view === 'va-student') {
    const vaState = (VA_STUDENT_STATES as readonly string[]).includes(state)
      ? (state as VaStudentStateKey)
      : 'vs-today';
    return <VaStudentAnswerDevView state={vaState} />;
  }

  if (view === 'quiz-monitor') {
    const status =
      state === 'paused' ? 'paused' : state === 'ended' ? 'ended' : 'active';
    const timed = state === 'timed';
    const paperCopies = state === 'paper-copies';
    const gradeOpen = state === 'grade-while-open';
    const written = state === 'ungraded-written' || gradeOpen;
    const responses = gradeOpen
      ? makeWrittenQuizResponses().map((r, i) =>
          i < 2
            ? r
            : {
                ...r,
                status: 'in-progress' as const,
                completedAttempts: 0,
                answers: r.answers.slice(0, 1),
                grading: undefined,
              }
        )
      : state === 'waiting'
        ? []
        : timed
          ? makeTimedQuizResponses()
          : state === 'stop'
            ? makeStopQuizResponses()
            : paperCopies
              ? withPaperScan(makeQuizResponses())
              : written
                ? makeWrittenQuizResponses()
                : state === 'retake'
                  ? makeQuizResponses().map((r) =>
                      r._responseKey === 'pin-Period 3-1004'
                        ? { ...r, completedAttempts: 1 }
                        : r
                    )
                  : makeQuizResponses();
    const pastDue = state === 'past-due';
    const perPeriod = state === 'per-period' || pastDue;
    const pageState = state === 'assignment-page';
    const assignedTab = state === 'assigned-tab' || pageState;
    const period = (
      label: string,
      state: 'open' | 'paused' | 'closed',
      closedAt: number | null = null
    ) => ({
      label,
      state,
      openAt: null,
      closeAt: state === 'open' ? NOW + 25 * 60_000 : null,
      bellPeriodId: null,
      verified: true,
      closedAt,
    });
    const assignedAccess: Record<string, PeriodAccess> = {
      'cl-1': period('Period 1', 'closed', NOW - 3 * 3_600_000),
      'cl-3': period('Period 3', 'open'),
      'cl-5': period('Period 5', 'closed'),
      'cl-6': period('Period 6', 'paused'),
    };
    const session = timed
      ? makeTimedQuizSession(status)
      : assignedTab
        ? {
            ...makeQuizSession(status),
            periodNames: ['Period 1', 'Period 3', 'Period 5', 'Period 6'],
            periodAccess: assignedAccess,
          }
        : perPeriod
          ? {
              ...makeQuizSession(status),
              periodAccess: {
                'cl-1': period('Period 1', 'paused'),
                'cl-3': period('Period 3', 'open'),
                'cl-5': period('Period 5', 'closed'),
              },
              // A test center time set for one student, two days out.
              studentAccessFrom: { 'pin-Period 3-1005': NOW + 2 * 86_400_000 },
              studentAccess: {
                'pin-Period 3-1005': NOW + 2 * 86_400_000 + 3_600_000,
              },
              ...(pastDue
                ? {
                    accessMode: 'assessment' as const,
                    dueLocks: true,
                    dueAt: NOW - 30 * 60_000,
                  }
                : {}),
            }
          : state === 'stop'
            ? makeStopQuizSession(status)
            : gradeOpen
              ? makeQuizSession('paused')
              : written
                ? makeQuizSession('ended')
                : state === 'multi-class'
                  ? {
                      ...makeQuizSession(status),
                      periodNames: ['Period 1', 'Period 3'],
                    }
                  : state === 'review'
                    ? makeReviewSession(status)
                    : state === 'retake'
                      ? { ...makeQuizSession(status), attemptLimit: 3 }
                      : makeQuizSession(status);
    // Same kind rule as QuizWidget, so a Quiz fixture never shows the Review monitor.
    const quizKind = getAssignmentWidgetKind(session) === 'quiz';
    if (gradeOpen && grading)
      return (
        <QuizResults
          quiz={makeWrittenQuizData()}
          responses={responses}
          config={makeQuizConfig()}
          session={session}
          onBack={() => undefined}
          onSubmitStudent={noop}
          studentResultsActions={HARNESS_RESULTS_ACTIONS}
          openGraderOnEnter
          onGraderClose={() => setGrading(false)}
        />
      );
    if (pageState && pageView === 'results')
      return (
        <QuizResults
          quiz={makeQuizData()}
          responses={responses}
          config={makeQuizConfig()}
          session={session}
          onBack={() => undefined}
          onSubmitStudent={noop}
          studentResultsActions={HARNESS_RESULTS_ACTIONS}
          onPublishScores={() => undefined}
          pageViews={pageViewsFor('results')}
        />
      );
    return (
      <QuizMonitorDev
        pageViews={pageState ? pageViewsFor('students') : undefined}
        onGrade={gradeOpen ? () => setGrading(true) : undefined}
        session={{ ...session, rosterIds: ['roster-p3'] }}
        assessmentOnly={quizKind}
        hideLiveScoreboard={quizKind}
        responsesLoaded
        responses={responses}
        quizData={written ? makeWrittenQuizData() : makeQuizData()}
        rosters={[makeQuizMonitorRoster()]}
        rosterTargets={
          paperCopies ? { paperCopyBatchIds: [PAPER_BATCH_ID] } : {}
        }
        loadPaperBatch={loadHarnessPaperBatch}
        onAdvance={noop}
        onEnd={noop}
        onPause={noop}
        onResume={noop}
        onRemoveStudent={noop}
        onUnlockStudent={noop}
        onReopenStudent={noop}
        onDeleteAttempt={noop}
        onSubmitForStudent={noop}
        onUnlockResultsForStudent={noop}
        onRevealAnswer={noop}
        onHideAnswer={noop}
        onBack={() => undefined}
        assignedTab={
          assignedTab || state === 'assigned-single'
            ? {
                assignment: {
                  ...QUIZ_ASSIGNMENT,
                  status: session.status === 'ended' ? 'inactive' : 'active',
                  periodAccess: session.periodAccess,
                },
                lifecycle: HARNESS_LIFECYCLE,
              }
            : null
        }
      />
    );
  }

  if (view === 'quiz-present') {
    const status =
      state === 'waiting'
        ? 'waiting'
        : state === 'paused'
          ? 'paused'
          : state === 'ended'
            ? 'ended'
            : 'active';
    const session = {
      ...makeReviewSession(status),
      sessionMode: state === 'self-paced' ? 'student' : 'teacher',
      questionPhase: state === 'reviewing' ? 'reviewing' : 'answering',
      pauseMessage: state === 'paused' ? 'Back in 5 minutes' : undefined,
    } as ReturnType<typeof makeQuizSession>;
    const responses = state === 'waiting' ? [] : makeQuizResponses();
    return (
      <PresentScreen
        session={session}
        currentQ={makeQuizData().questions[0]}
        responses={responses}
        answered={responses.length}
        counts={{ notStarted: 2, inProgress: 3, done: 5 }}
        total={10}
        standings={PRESENT_STANDINGS}
        isGamified
        classAverage={82}
        showNames={showNames}
      />
    );
  }

  if (view === 'quiz-results' && state === 'frq-attempts') {
    return (
      <QuizAttemptSourceContext.Provider
        value={(_sessionId, key) => makeFrqAttemptCopies(key)}
      >
        <QuizResults
          quiz={makeQuizFrqData()}
          responses={makeFrqAttemptsResponses()}
          config={makeQuizConfig()}
          session={makeQuizSession('ended')}
          onBack={() => undefined}
          onSubmitStudent={noop}
          studentResultsActions={HARNESS_RESULTS_ACTIONS}
          onPublishScores={() => undefined}
        />
      </QuizAttemptSourceContext.Provider>
    );
  }

  if (view === 'quiz-results' && state === 'multi-class') {
    return (
      <QuizResults
        quiz={makeQuizFrqData()}
        responses={makeQuizFrqClassResponses()}
        config={makeQuizConfig()}
        session={makeQuizSession('ended')}
        onBack={() => undefined}
        onSubmitStudent={noop}
        studentResultsActions={HARNESS_RESULTS_ACTIONS}
        onPublishScores={() => undefined}
      />
    );
  }

  if (view === 'quiz-results' && state === 'review-game') {
    return (
      <QuizResults
        quiz={makeQuizData()}
        responses={makeReviewGameResponses()}
        config={makeQuizConfig()}
        session={makeReviewGameSession()}
        onBack={() => undefined}
        variant="review"
      />
    );
  }

  if (view === 'quiz-results' && state === 'modification-levels') {
    return (
      <QuizResults
        quiz={makeLevelsQuizData()}
        responses={makeLevelsResponses()}
        config={makeQuizConfig()}
        session={makeQuizSession('ended')}
        onBack={() => undefined}
        onSubmitStudent={noop}
        studentResultsActions={HARNESS_RESULTS_ACTIONS}
        overridesByStudentUid={LEVELS_OVERRIDES}
      />
    );
  }

  if (view === 'quiz-results' && state === 'translated-fib') {
    return <TranslatedFibResultsDev />;
  }

  if (view === 'quiz-results' && state === 'choose-n') {
    return <ChooseNResultsDev />;
  }

  if (
    view === 'quiz-results' &&
    (state === 'recording-upload' || state === 'recording-uploaded')
  ) {
    return (
      <RecordingUploadResultsDev uploaded={state === 'recording-uploaded'} />
    );
  }

  if (view === 'quiz-results' && state === 'picture-only') {
    return (
      <QuizResults
        quiz={makePictureOnlyQuizData()}
        responses={makePictureOnlyResponses()}
        config={makeQuizConfig()}
        session={makeQuizSession('ended')}
        onBack={() => undefined}
        onSubmitStudent={noop}
        studentResultsActions={HARNESS_RESULTS_ACTIONS}
      />
    );
  }

  if (view === 'quiz-results' && state === 'bank-draw') {
    return (
      <QuizResults
        quiz={makeBankDrawQuizData()}
        responses={makeBankDrawResponses()}
        config={makeQuizConfig()}
        session={{
          ...makeQuizSession('ended'),
          bankSlots: [
            {
              id: 'slot-1',
              count: 2,
              points: 1,
              poolQuestionIds: ['bank-q2', 'bank-q3', 'bank-q4', 'bank-q5'],
              position: 1,
            },
          ],
        }}
        onBack={() => undefined}
        onSubmitStudent={noop}
        studentResultsActions={HARNESS_RESULTS_ACTIONS}
      />
    );
  }

  if (view === 'quiz-results' && state === 'ordering') {
    return (
      <QuizResults
        quiz={makeOrderingQuizData()}
        responses={makeOrderingResponses()}
        config={makeQuizConfig()}
        session={makeQuizSession('ended')}
        onBack={() => undefined}
        onSubmitStudent={noop}
        studentResultsActions={HARNESS_RESULTS_ACTIONS}
      />
    );
  }

  if (view === 'quiz-results' && state === 'retakes') {
    return (
      <FinalScoreOverlaySourceContext.Provider value={makeRetakeOverlay()}>
        <QuizResults
          quiz={makeQuizData()}
          responses={makeQuizResponses()}
          config={makeQuizConfig()}
          session={{ ...makeQuizSession('ended'), attemptLimit: 3 }}
          onBack={() => undefined}
          onSubmitStudent={noop}
          studentResultsActions={HARNESS_RESULTS_ACTIONS}
          onPublishScores={() => undefined}
        />
      </FinalScoreOverlaySourceContext.Provider>
    );
  }

  if (view === 'quiz-results' && state === 'ungraded-written') {
    return (
      <QuizResults
        quiz={makeWrittenQuizData()}
        responses={makeWrittenQuizResponses()}
        config={makeQuizConfig()}
        session={makeQuizSession('ended')}
        onBack={() => undefined}
        onSubmitStudent={noop}
        studentResultsActions={HARNESS_RESULTS_ACTIONS}
      />
    );
  }

  if (view === 'quiz-results') {
    const responses =
      state === 'empty'
        ? []
        : state === 'paper-copies'
          ? withPaperScan(makeQuizResponses())
          : makeQuizResponses();
    return (
      <QuizAttemptSourceContext.Provider
        value={(_sessionId, key) => makeQuizAttemptCopies(key)}
      >
        <QuizResults
          quiz={makeQuizData()}
          responses={responses}
          config={makeQuizConfig()}
          session={makeQuizSession('ended')}
          paperCopyBatchIds={
            state === 'paper-copies' ? [PAPER_BATCH_ID] : undefined
          }
          onBack={() => undefined}
          onSubmitStudent={noop}
          studentResultsActions={HARNESS_RESULTS_ACTIONS}
          onPublishScores={() => undefined}
        />
      </QuizAttemptSourceContext.Provider>
    );
  }

  if (view === 'va-monitor') {
    const status =
      state === 'ended' || state === 'paused'
        ? 'ended'
        : state === 'waiting'
          ? 'waiting'
          : 'active';
    const multi = state === 'multi-class' || state === 'per-period';
    const base = multi
      ? makeVaMultiClassSession(state === 'per-period', status)
      : makeVaSession(status);
    // Public questions only, so the monitor reads the key doc (loading, then failed off-network).
    const session =
      state === 'no-answer-key'
        ? {
            ...base,
            questions: [],
            publicQuestions: vaPublicQuestions(base.questions),
          }
        : base;
    const responses =
      state === 'waiting'
        ? []
        : multi
          ? makeVaMultiClassResponses()
          : makeVaResponses();
    // One working student paused alone, for the Pause and Resume row buttons.
    const working = responses.find((r) => r.completedAt == null);
    const shown =
      state === 'student-paused' && working
        ? { ...session, pausedStudents: { [working.studentUid]: 1_000 } }
        : session;
    return <VaMonitorDev session={shown} responses={responses} />;
  }

  if (view === 'va-live') return <VaPresentScene />;

  // va-results
  const shortAnswer = state === 'short-answer';
  const responses =
    state === 'empty'
      ? []
      : shortAnswer
        ? makeVaShortAnswerResponses()
        : makeVaResponses();
  return (
    <VideoActivityResults
      session={
        shortAnswer ? makeVaShortAnswerSession() : makeVaSession('ended')
      }
      responses={responses}
      onBack={() => undefined}
    />
  );
};

// Built once: the projection shuffles options, and a new shuffle each render refetches the key.
let vaPublicCache: VideoActivityPublicQuestion[] | null = null;
const vaPublicQuestions = (questions: VideoActivityQuestion[]) =>
  (vaPublicCache ??= questions.map((q) => toVideoActivityPublicQuestion(q)));

const urlParams = new URLSearchParams(window.location.search);
const isViewKey = (v: string | null): v is ViewKey =>
  VIEWS.some((opt) => opt.key === v);

export const SessionViewsDevHarness: React.FC = () => {
  // ?view=…&state=… opens a view; &full=1 renders it alone at page size for screenshots.
  const initialView = urlParams.get('view');
  const [view, setView] = useState<ViewKey>(
    isViewKey(initialView) ? initialView : 'quiz-monitor'
  );
  const [state, setState] = useState<StateKey>(
    (urlParams.get('state') as StateKey | null) ??
      (isViewKey(initialView) ? DEFAULT_STATE_FOR_VIEW[initialView] : 'live')
  );
  const [width, setWidth] = useState<number>(520);
  const [showNames, setShowNames] = useState(false);

  // Guard: without auth-bypass this harness would boot the real AuthProvider +
  // DashboardProvider against a live Firebase account (real Firestore
  // listeners). Bail early. (Hooks above run unconditionally — rules-of-hooks.)
  if (import.meta.env.VITE_AUTH_BYPASS !== 'true') {
    return (
      <div className="flex h-screen items-center justify-center text-slate-500">
        Set <code className="mx-1 font-mono">VITE_AUTH_BYPASS=true</code> to use
        this harness.
      </div>
    );
  }

  if (urlParams.get('full') === '1') {
    return (
      <DialogProvider>
        <AuthProvider>
          <CustomWidgetsProvider>
            <SavedWidgetsProvider>
              <DashboardProvider>
                {/* Sized like the framed preview, so footers pin to the bottom as in the widget. */}
                <div
                  className="h-screen w-screen"
                  style={{ containerType: 'size' }}
                >
                  <SessionView
                    view={view}
                    state={state}
                    showNames={showNames}
                  />
                </div>
              </DashboardProvider>
            </SavedWidgetsProvider>
          </CustomWidgetsProvider>
        </AuthProvider>
        <DialogContainer />
      </DialogProvider>
    );
  }

  return (
    <DialogProvider>
      <AuthProvider>
        <CustomWidgetsProvider>
          <SavedWidgetsProvider>
            <DashboardProvider>
              <div className="min-h-screen w-full bg-slate-900 p-8 flex flex-col items-start gap-6 overflow-auto">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-slate-400">
                    View
                    <select
                      value={view}
                      onChange={(e) => {
                        const next = e.target.value as ViewKey;
                        setView(next);
                        setState(DEFAULT_STATE_FOR_VIEW[next]);
                      }}
                      className="bg-slate-800 border border-slate-600 rounded-sm px-3 py-2 text-sm font-normal normal-case tracking-normal text-white"
                    >
                      {VIEWS.map((v) => (
                        <option key={v.key} value={v.key}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-slate-400">
                    State
                    <select
                      value={state}
                      onChange={(e) => setState(e.target.value as StateKey)}
                      className="bg-slate-800 border border-slate-600 rounded-sm px-3 py-2 text-sm font-normal normal-case tracking-normal text-white"
                    >
                      {STATES.map((s) => (
                        <option key={s.id} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    onClick={() => setShowNames((v) => !v)}
                    aria-pressed={showNames}
                    className={`px-3 py-2 rounded text-sm font-bold transition ${
                      showNames
                        ? 'bg-blue-500 text-white'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {showNames ? 'Names on' : 'Names off'}
                  </button>

                  <div className="flex items-center gap-1">
                    {WIDTHS.map((w) => (
                      <button
                        key={w}
                        onClick={() => setWidth(w)}
                        className={`px-3 py-2 rounded text-sm font-bold transition ${
                          width === w
                            ? 'bg-blue-500 text-white'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {w}px
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className="rounded-2xl border border-slate-700 bg-slate-100 shadow-xl overflow-hidden"
                  style={{ width, height: 640, containerType: 'size' }}
                >
                  <SessionView
                    view={view}
                    state={state}
                    showNames={showNames}
                  />
                </div>
              </div>
            </DashboardProvider>
            <DialogContainer />
          </SavedWidgetsProvider>
        </CustomWidgetsProvider>
      </AuthProvider>
    </DialogProvider>
  );
};
