import { DEFAULT_QUIZ_BEHAVIOR } from '@/utils/quizBehavior';
import { DEFAULT_VA_BEHAVIOR } from '@/utils/videoActivityBehavior';
import type { SubShareContentKind } from '@/types';

export const SUB_LAUNCH_SESSION_MODE = 'student';

export interface SubLaunchRunSettings {
  session: Record<string, unknown>;
  assignment: Record<string, unknown>;
}

function quizRunSettings(
  className: string,
  startedAt: number
): SubLaunchRunSettings {
  const opts = DEFAULT_QUIZ_BEHAVIOR.sessionOptions;
  return {
    session: {
      status: 'active',
      sessionMode: SUB_LAUNCH_SESSION_MODE,
      currentQuestionIndex: 0,
      startedAt,
      endedAt: null,
      questionPhase: 'answering',
      completenessModel: 1,
      attemptLimit: DEFAULT_QUIZ_BEHAVIOR.attemptLimit,
      tabWarningsEnabled: opts.tabWarningsEnabled ?? true,
      blockCopyPaste: opts.blockCopyPaste ?? false,
      showResultToStudent: opts.showResultToStudent ?? false,
      showCorrectAnswerToStudent:
        (opts.showResultToStudent ?? false) &&
        (opts.showCorrectAnswerToStudent ?? false),
      showCorrectOnBoard: opts.showCorrectOnBoard ?? false,
      shuffleQuestions: opts.shuffleQuestions ?? false,
      shuffleAnswerOptions: opts.shuffleAnswerOptions ?? true,
      speedBonusEnabled: opts.speedBonusEnabled ?? false,
      streakBonusEnabled: opts.streakBonusEnabled ?? false,
      showPodiumBetweenQuestions: opts.showPodiumBetweenQuestions ?? false,
      soundEffectsEnabled: opts.soundEffectsEnabled ?? false,
    },
    assignment: {
      status: 'active',
      mode: 'submissions',
      className,
      sessionMode: SUB_LAUNCH_SESSION_MODE,
      sessionOptions: { ...opts },
      attemptLimit: DEFAULT_QUIZ_BEHAVIOR.attemptLimit,
    },
  };
}

export const SUB_LAUNCH_LIVE_SESSION_MODE = 'teacher';

export interface SubLaunchRunOptions {
  live?: boolean;
}

function videoActivityRunSettings(
  className: string,
  live: boolean
): SubLaunchRunSettings {
  const pacing = live ? { sessionMode: SUB_LAUNCH_LIVE_SESSION_MODE } : {};
  const settings = {
    autoPlay: false,
    requireCorrectAnswer: false,
    allowSkipping: true,
  };
  const sessionOptions = {
    ...DEFAULT_VA_BEHAVIOR.sessionOptions,
    attemptLimit: DEFAULT_VA_BEHAVIOR.attemptLimit,
  };
  return {
    session: {
      status: 'active',
      mode: 'submissions',
      settings,
      sessionOptions,
      assignmentName: className,
      ...pacing,
    },
    assignment: {
      status: 'active',
      mode: 'submissions',
      className,
      sessionSettings: settings,
      sessionOptions,
      scoreVisibility: 'score-only',
      ...pacing,
    },
  };
}

function guidedLearningRunSettings(): SubLaunchRunSettings {
  return {
    session: { assignmentMode: 'submissions' },
    assignment: { status: 'active', assignmentMode: 'submissions' },
  };
}

function flashcardRunSettings(): SubLaunchRunSettings {
  return {
    session: { status: 'active' },
    assignment: { status: 'active' },
  };
}

export function subLaunchRunSettings(
  kind: SubShareContentKind,
  className: string,
  startedAt: number,
  options: SubLaunchRunOptions = {}
): SubLaunchRunSettings {
  if (kind === 'videoActivity')
    return videoActivityRunSettings(className, options.live === true);
  if (kind === 'guidedLearning') return guidedLearningRunSettings();
  if (kind === 'flashcards') return flashcardRunSettings();
  return quizRunSettings(className, startedAt);
}
