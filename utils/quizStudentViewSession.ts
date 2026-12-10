import type {
  QuizBehaviorSettings,
  QuizData,
  QuizSession,
  QuizSessionOptions,
} from '@/types';
import { toPublicQuestion } from '@/hooks/useQuizSession';
import { chooseServedDraw } from '@/utils/quizBankDraw';
import {
  mergeQuizSessionContent,
  type QuizSessionContent,
} from '@/utils/quizSessionContent';
import { dedupeQuestionsById } from '@/utils/quizMaxPoints';
import { sessionSectionsFor } from '@/utils/quizSections';
import {
  projectSessionStimuli,
  readAloudTextByStimulusId,
} from '@/utils/quizStimuli';
import { tabAwaySessionFields } from '@/utils/tabAwayLimit';
import { clampQuizTimeLimitMinutes } from '@/utils/quizTimeLimit';

/** Focus-mode settings a teacher can flip from the Student view toolbar. */
export type StudentViewFocusSettings = Pick<
  QuizSessionOptions,
  | 'tabWarningsEnabled'
  | 'tabWarningThreshold'
  | 'tabAwayLimitSeconds'
  | 'tabAwayAutoSubmit'
  | 'blockCopyPaste'
>;

export const STUDENT_VIEW_SESSION_ID = 'student-view-preview';

export function focusSettingsFrom(
  behavior: QuizBehaviorSettings
): StudentViewFocusSettings {
  const o = behavior.sessionOptions;
  return {
    tabWarningsEnabled: o.tabWarningsEnabled ?? true,
    tabWarningThreshold: o.tabWarningThreshold,
    tabAwayLimitSeconds: o.tabAwayLimitSeconds,
    tabAwayAutoSubmit: o.tabAwayAutoSubmit === true,
    blockCopyPaste: o.blockCopyPaste ?? false,
  };
}

/** The assignment's own focus settings, read off its session doc. */
export function focusSettingsFromSession(
  session: QuizSession
): StudentViewFocusSettings {
  return {
    tabWarningsEnabled: session.tabWarningsEnabled ?? true,
    tabWarningThreshold: session.tabWarningThreshold,
    tabAwayLimitSeconds: session.tabAwayLimitSeconds,
    tabAwayAutoSubmit: session.tabAwayAutoSubmit === true,
    blockCopyPaste: session.blockCopyPaste ?? false,
  };
}

export interface AssignedStudentView {
  session: QuizSession;
  /** One sample draw when the assignment deals from question banks. */
  drawIds?: string[];
}

/** Local-only copy of a running assignment's session: what students have now, with nothing that gates or writes. */
export function buildAssignedStudentView(
  raw: QuizSession,
  content: QuizSessionContent | null
): AssignedStudentView {
  const merged = mergeQuizSessionContent(raw, content) ?? raw;
  const {
    accessMode: _accessMode,
    periodAccess: _periodAccess,
    studentAccess: _studentAccess,
    studentLetIn: _studentLetIn,
    pausedAt: _pausedAt,
    pauseSpans: _pauseSpans,
    questionsInContent: _inContent,
    closeAt: _closeAt,
    inputSignals: _inputSignals,
    liveLeaderboard: _leaderboard,
    pauseMessage: _pauseMessage,
    ...rest
  } = merged;
  const session: QuizSession = {
    ...rest,
    id: STUDENT_VIEW_SESSION_ID,
    assignmentId: STUDENT_VIEW_SESSION_ID,
    teacherUid: '',
    code: '',
    status: 'active',
    // Like the library's Student view, every pacing previews as a self-paced run.
    sessionMode: 'student',
    currentQuestionIndex: 0,
    questionPhase: 'answering',
    startedAt: Date.now(),
    endedAt: null,
    revealedAnswers: {},
  };
  const slots = session.bankSlots;
  if (!slots || slots.length === 0) return { session };
  return {
    session,
    drawIds: chooseServedDraw(
      undefined,
      session.publicQuestions.map((q) => q.id),
      slots
    ).ids,
  };
}

/** Local-only session mirroring what Assign would stamp for a self-paced attempt. */
export function buildStudentViewSession(
  quiz: QuizData,
  behavior: QuizBehaviorSettings,
  tabAwayTimerOn: boolean,
  flags: {
    stimulusTabs?: boolean;
    crossOut?: boolean;
    timeLimit?: boolean;
    /** Teacher has quiz-read-aloud, which every read aloud needs. */
    readAloud?: boolean;
    stimulusQuotes?: boolean;
    passageTools?: boolean;
  } = {}
): QuizSession {
  const opts = behavior.sessionOptions;
  const timeLimitMinutes = flags.timeLimit
    ? clampQuizTimeLimitMinutes(opts.timeLimitMinutes)
    : null;
  const questions = dedupeQuestionsById(quiz.questions);
  const publicQuestions = questions.map((q) => {
    const { targets, ...rest } = toPublicQuestion(q);
    return opts.showLearningTargets && targets ? { ...rest, targets } : rest;
  });
  const hasRecording = publicQuestions.some((q) => !!q.recording);
  const hasWhiteboard = publicQuestions.some(
    (q) => q.recording?.mode === 'whiteboard'
  );
  const stimuli = projectSessionStimuli({ questions, stimuli: quiz.stimuli });
  const readAloudText = readAloudTextByStimulusId({
    questions,
    stimuli: quiz.stimuli,
  });
  const sections = sessionSectionsFor({
    questions,
    order: quiz.order,
    sections: quiz.sections,
  });
  const now = Date.now();
  return {
    id: STUDENT_VIEW_SESSION_ID,
    assignmentId: STUDENT_VIEW_SESSION_ID,
    quizId: quiz.id,
    quizTitle: quiz.title,
    teacherUid: '',
    status: 'active',
    sessionMode: 'student',
    currentQuestionIndex: 0,
    startedAt: now,
    endedAt: null,
    code: '',
    totalQuestions: questions.length,
    publicQuestions,
    // Same markers Assign stamps, so spoken and whiteboard questions show their recorder.
    ...(hasRecording ? { mediaResponseEnabled: true } : {}),
    ...(hasWhiteboard ? { whiteboardResponseEnabled: true } : {}),
    ...(sections.length > 0 ? { sections } : {}),
    ...(stimuli.length > 0 ? { stimuli } : {}),
    ...(Object.keys(readAloudText).length > 0
      ? { readAloudTextByStimulusId: readAloudText }
      : {}),
    ...(quiz.language ? { language: quiz.language } : {}),
    ...(flags.readAloud && opts.readAloudAll === true
      ? { readAloudAll: true }
      : {}),
    ...(flags.stimulusQuotes
      ? { allowStimulusQuotes: opts.allowStimulusQuotes ?? true }
      : {}),
    ...(flags.passageTools && opts.allowStimulusHighlights === true
      ? { allowStimulusHighlights: true }
      : {}),
    ...(flags.passageTools && opts.allowLineReader === true
      ? { allowLineReader: true }
      : {}),
    ...(opts.handRaiseEnabled ? { handRaiseEnabled: true } : {}),
    orderingList: true,
    ...(flags.stimulusTabs ? { stimulusTabs: true } : {}),
    ...(flags.crossOut ? { allowCrossOut: true } : {}),
    ...(timeLimitMinutes != null ? { timeLimitMinutes } : {}),
    reviewStep: true,
    ...focusSessionFields(focusSettingsFrom(behavior), tabAwayTimerOn),
    showResultToStudent: opts.showResultToStudent ?? false,
    showCorrectAnswerToStudent:
      (opts.showResultToStudent ?? false) &&
      (opts.showCorrectAnswerToStudent ?? false),
    showCorrectOnBoard: false,
    showLearningTargets: opts.showLearningTargets ?? false,
    revealedAnswers: {},
    speedBonusEnabled: opts.speedBonusEnabled ?? false,
    streakBonusEnabled: opts.streakBonusEnabled ?? false,
    showPodiumBetweenQuestions: false,
    soundEffectsEnabled: opts.soundEffectsEnabled ?? false,
    shuffleQuestions: opts.shuffleQuestions ?? false,
    shuffleAnswerOptions: opts.shuffleAnswerOptions ?? true,
    questionPhase: 'answering',
    attemptLimit: null,
  };
}

/** Swaps only the focus-mode fields, so answer order stays put while the teacher toggles. */
export function withFocusSettings(
  session: QuizSession,
  focus: StudentViewFocusSettings,
  tabAwayTimerOn: boolean
): QuizSession {
  const {
    tabWarningThreshold: _threshold,
    tabAwayLimitSeconds: _limit,
    tabAwayAutoSubmit: _autoSubmit,
    ...rest
  } = session;
  return { ...rest, ...focusSessionFields(focus, tabAwayTimerOn) };
}

function focusSessionFields(
  focus: StudentViewFocusSettings,
  tabAwayTimerOn: boolean
): Partial<QuizSession> {
  return {
    tabWarningsEnabled: focus.tabWarningsEnabled ?? true,
    ...(focus.tabWarningThreshold !== undefined
      ? { tabWarningThreshold: focus.tabWarningThreshold }
      : {}),
    ...tabAwaySessionFields(tabAwayTimerOn, focus),
    blockCopyPaste: focus.blockCopyPaste ?? false,
  };
}
