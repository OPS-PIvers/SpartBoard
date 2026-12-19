import type {
  VideoActivityBehaviorSettings,
  VideoActivitySessionOptions,
  VideoActivitySessionSettings,
} from '@/types';
import { sessionRequiresFullscreen } from '@/utils/pageProtections';

export const VIDEO_ANSWER_ROWS_READY = true;

export type VideoBehaviorOptions =
  VideoActivityBehaviorSettings['sessionOptions'];

export interface VideoAssignRules {
  behavior: VideoActivityBehaviorSettings;
  player: VideoActivitySessionSettings;
}

export const DEFAULT_VIDEO_PLAYER_SETTINGS: Readonly<VideoActivitySessionSettings> =
  Object.freeze({
    autoPlay: false,
    requireCorrectAnswer: true,
    allowSkipping: false,
  });

export const VIDEO_ANSWER_ROW_DEFAULTS: Readonly<
  Pick<
    VideoBehaviorOptions,
    | 'shuffleAnswerOptions'
    | 'showResultToStudent'
    | 'showCorrectAnswerToStudent'
  >
> = Object.freeze({
  shuffleAnswerOptions: true,
  showResultToStudent: true,
  showCorrectAnswerToStudent: true,
});

export const patchVideoBehaviorOptions = (
  value: VideoAssignRules,
  patch: Partial<VideoBehaviorOptions>
): VideoAssignRules => ({
  ...value,
  behavior: {
    ...value.behavior,
    sessionOptions: { ...value.behavior.sessionOptions, ...patch },
  },
});

export const patchVideoPlayer = (
  value: VideoAssignRules,
  patch: Partial<VideoActivitySessionSettings>
): VideoAssignRules => ({ ...value, player: { ...value.player, ...patch } });

export function formatVideoAttemptsValue(
  value: VideoAssignRules,
  answerRows: boolean = VIDEO_ANSWER_ROWS_READY
): string {
  const limit = value.behavior.attemptLimit;
  const parts = [
    limit === null
      ? 'Unlimited attempts'
      : `${limit} attempt${limit === 1 ? '' : 's'}`,
  ];
  if (
    answerRows &&
    (value.behavior.sessionOptions.shuffleAnswerOptions ?? true)
  )
    parts.push('Shuffled answers');
  return parts.join(', ');
}

export function videoRewindAllowed(
  value: VideoAssignRules,
  answerRows: boolean = VIDEO_ANSWER_ROWS_READY
): boolean {
  if (!answerRows) return true;
  const o = value.behavior.sessionOptions;
  return (
    (o.showResultToStudent ?? true) && (o.showCorrectAnswerToStudent ?? true)
  );
}

export function formatVideoPlaybackValue(
  value: VideoAssignRules,
  answerRows: boolean = VIDEO_ANSWER_ROWS_READY
): string {
  const p = value.player;
  const parts: string[] = [];
  if (p.allowSkipping) parts.push('Skipping ahead');
  if (p.requireCorrectAnswer && videoRewindAllowed(value, answerRows))
    parts.push('Rewind on wrong answer');
  if (p.autoPlay) parts.push('Autoplay');
  return parts.join(', ') || 'Off';
}

export function formatVideoIntegrityValue(
  value: VideoAssignRules,
  pageProtectionsOn = false
): string {
  const o = value.behavior.sessionOptions;
  const parts: string[] = [];
  if (o.tabWarningsEnabled ?? true) parts.push('Focus mode');
  if (pageProtectionsOn && sessionRequiresFullscreen(o))
    parts.push('Fullscreen');
  if (pageProtectionsOn && (o.blockCopyPaste ?? false))
    parts.push('No copy, paste or print');
  return parts.join(', ') || 'Off';
}

export function formatVideoFeedbackValue(value: VideoAssignRules): string {
  const o = value.behavior.sessionOptions;
  const rightWrong = o.showResultToStudent ?? true;
  const reveal = rightWrong && (o.showCorrectAnswerToStudent ?? true);
  if (rightWrong && reveal) return 'Right and wrong, and the correct answers';
  if (rightWrong) return 'Which answers were right';
  return 'When published manually';
}

export function videoRulesFromBehavior(
  behavior: VideoActivityBehaviorSettings,
  player: VideoActivitySessionSettings = DEFAULT_VIDEO_PLAYER_SETTINGS
): VideoAssignRules {
  return {
    behavior: {
      ...behavior,
      sessionOptions: {
        ...behavior.sessionOptions,
        ...VIDEO_ANSWER_ROW_DEFAULTS,
      },
    },
    player: { ...player },
  };
}

export function videoRulesFromLastUsed(
  behavior: VideoActivityBehaviorSettings,
  lastUsed: VideoAssignRules
): VideoAssignRules {
  return {
    behavior: {
      ...behavior,
      attemptLimit: lastUsed.behavior.attemptLimit,
      sessionOptions: {
        ...behavior.sessionOptions,
        ...VIDEO_ANSWER_ROW_DEFAULTS,
        ...lastUsed.behavior.sessionOptions,
      },
    },
    player: { ...lastUsed.player },
  };
}

export function withoutAssignTimeOptions(
  options: VideoBehaviorOptions
): VideoBehaviorOptions {
  const {
    dueAt: _dueAt,
    dueAtHasTime: _dueAtHasTime,
    answerRulesSet: _answerRulesSet,
    attemptLimit: _attemptLimit,
    ...rest
  } = options as VideoActivitySessionOptions;
  return rest;
}

export function videoRulesPrefill(
  behavior: VideoActivityBehaviorSettings,
  lastUsed: VideoAssignRules | null,
  player: VideoActivitySessionSettings = DEFAULT_VIDEO_PLAYER_SETTINGS
): VideoAssignRules {
  return lastUsed
    ? videoRulesFromLastUsed(behavior, lastUsed)
    : videoRulesFromBehavior(behavior, player);
}

export function videoRulesSessionFields(rules: VideoAssignRules): {
  sessionOptions: VideoActivitySessionOptions;
  sessionSettings: VideoActivitySessionSettings;
} {
  return {
    sessionOptions: {
      ...withoutAssignTimeOptions(rules.behavior.sessionOptions),
      attemptLimit: rules.behavior.attemptLimit,
      answerRulesSet: true,
    },
    sessionSettings: {
      ...rules.player,
      requireCorrectAnswer:
        rules.player.requireCorrectAnswer && videoRewindAllowed(rules),
    },
  };
}
