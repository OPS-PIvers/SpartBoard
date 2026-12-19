export const SPEECH_TO_TEXT_FEATURE = 'speech-to-text' as const;

export type DictationStatus = 'idle' | 'starting' | 'listening';

export type DictationErrorCode =
  'mic-blocked' | 'no-mic' | 'language-unsupported' | 'network' | 'unknown';

export interface SpeechEngineCallbacks {
  onInterim: (text: string) => void;
  onFinal: (text: string) => boolean | void;
  onStart?: () => void;
  onRevise?: (phrase: number, text: string) => void;
  onError: (code: DictationErrorCode) => void;
  onEnd: () => void;
}

export interface SpeechEngineStartOptions {
  locale: string;
  language?: string;
}

export interface SpeechEngine {
  readonly punctuates: boolean;
  start: (
    options: SpeechEngineStartOptions,
    callbacks: SpeechEngineCallbacks
  ) => void;
  stop: () => void;
  abort: () => void;
  dispose?: () => void;
}

export interface UseDictationOptions {
  enabled: boolean;
  languages: readonly string[];
  singlePhrase?: boolean;
  onCommit: (text: string) => void;
  onUndo?: (text: string) => void;
  onRevise?: (previous: string, next: string) => void;
  textBefore?: () => string;
  paid?: PaidDictation;
}

export interface DictationController {
  supported: boolean;
  status: DictationStatus;
  error: DictationErrorCode | null;
  interim: string;
  language: string;
  languages: readonly string[];
  setLanguage: (code: string) => void;
  start: () => void;
  stop: () => void;
  toggle: () => void;
}

export interface EditorDictation {
  languages: readonly string[];
  onInsert?: (text: string, replacing?: boolean) => void;
  paid?: PaidDictation;
}

export type PaidDictationFallback = 'off' | 'cap' | 'ineligible' | 'error';

export interface TranscribeSpeechRequest {
  assignmentId: string;
  audioBase64: string;
  mimeType: string;
  durationMs: number;
  language: string;
}

export interface TidyDictationRequest {
  assignmentId: string;
  text: string;
  language: string;
}

export type PaidDictationResponse =
  { text: string } | { fallback: PaidDictationFallback };

export interface PaidDictation {
  assignmentId: string;
}

export interface SpeechToTextAccessRequest {
  assignmentId: string;
}

export interface SpeechToTextAccessResponse {
  transcription: boolean;
  tidyUp: boolean;
}
