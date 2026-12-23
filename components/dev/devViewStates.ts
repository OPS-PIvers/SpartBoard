export const AUDIO_CAPTURE_STATES = [
  'notice',
  'prep',
  'armed',
  'recording',
  'review',
  'recovered',
  'no-review-recording',
  'committing',
  'archive-failed',
  'take-limit',
  'window-closed',
  'mic-unavailable',
] as const;
export const AUDIO_CAPTURE_DARK_STATES = AUDIO_CAPTURE_STATES.map(
  (key) => `dark-${key}`
) as readonly `dark-${(typeof AUDIO_CAPTURE_STATES)[number]}`[];
export type AudioCaptureStateKey =
  | (typeof AUDIO_CAPTURE_STATES)[number]
  | (typeof AUDIO_CAPTURE_DARK_STATES)[number];

export const MEDIA_GRADING_STATES = [
  'queue',
  'typed',
  'typed-guide',
  'typed-no-rubric',
  'playing',
  'provisional',
  'capture-unavailable',
  'archiving',
  'deleted',
  'mic-blocked',
  'device-gated',
  'whiteboard',
  'override',
  'no-recording',
] as const;
export type MediaGradingStateKey = (typeof MEDIA_GRADING_STATES)[number];

export const QUIZ_EDITOR_STATES = [
  'qe-gated',
  'qe-ungated',
  'qe-bank',
  'qe-bank-slot',
  'qe-sections',
  'qe-section-scoring',
  'qe-picture-only',
  'qe-categorize',
  'qe-stimuli',
  'qe-passage',
  'qe-parts',
  'qe-random-numbers',
  'qe-stimuli-many',
  'qe-modified-stimuli',
  'qe-modification-levels',
] as const;
export type QuizEditorStateKey = (typeof QUIZ_EDITOR_STATES)[number];

export const RECORDING_CONTROL_STATES = [
  'rc-typed',
  'rc-enabled-defaults',
  'rc-clamped-limit',
  'rc-take-limit',
  'rc-advisory',
  'rc-whiteboard',
  'rc-whiteboard-plane',
  'rc-whiteboard-number-line',
  'rc-whiteboard-shape',
  'rc-whiteboard-image',
] as const;
export type RecordingControlStateKey =
  (typeof RECORDING_CONTROL_STATES)[number];

export const RESULTS_PLAYBACK_STATES = [
  'playable',
  'archiving',
  'failed',
  'deleted',
  'provisional',
  'wb-show',
  'wb-ready',
  'wb-archiving',
  'wb-deleted',
] as const;
export type ResultsPlaybackStateKey = (typeof RESULTS_PLAYBACK_STATES)[number];

export const STUDENT_QUIZ_STATES = [
  'sq-timed',
  'sq-last-minute',
  'sq-stimuli',
  'sq-vocab',
  'sq-vocab-drag',
  'sq-calculator',
  'sq-calculator-switch',
  'sq-picture',
  'sq-pictures',
  'sq-whiteboard',
  'sq-recording-saving',
  'sq-recording-failed',
  'sq-stop-part',
  'sq-stop-wait',
  'sq-stop-open',
  'sq-attempts',
  'sq-attempts-live',
  'sq-recap-responses',
  'sq-recap-answers',
  'sq-recap-rubric',
  'sq-recap-guide',
  'sq-recap-fullscreen',
  'sq-recap-school-profile',
  'sq-fullscreen',
  'sq-school-profile',
  'sq-cross-out',
  'sq-choose-n',
  'sq-parts',
  'sq-parts-results',
  'sq-section-scoring',
  'sq-not-scored',
  'sq-section-results',
  'sq-passage-tools',
  'sq-passage',
  'sq-supports',
  'sq-supports-stimuli',
  'sq-modified',
  'sq-reopened',
  'sq-review-blank',
  'sq-unlocked',
  'sq-images-ordering',
  'sq-images-matching',
  'sq-images-mc',
  'sq-ordering-list',
  'sq-categorize',
  'sq-picture-only-mc',
  'sq-picture-only-matching',
  'sq-picture-only-ordering',
  'sq-submitted',
  'sq-submitted-live',
  'sq-results',
  'sq-right-wrong-on-submit',
  'sq-right-wrong-on-submit-protected',
  'sq-previous-answers',
] as const;
export type StudentQuizStateKey = (typeof STUDENT_QUIZ_STATES)[number];

export const VA_STUDENT_STATES = [
  'vs-today',
  'vs-reveal-off',
  'vs-result-off',
  'vs-shuffle',
] as const;
export type VaStudentStateKey = (typeof VA_STUDENT_STATES)[number];
