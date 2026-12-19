import type { SpeechToTextSettings } from '@/types';

export const SPEECH_TO_TEXT_TRANSCRIBE_CALLABLE = 'transcribeSpeechV1';
export const SPEECH_TO_TEXT_TIDY_CALLABLE = 'tidyDictationV1';

export const SPEECH_CLIP_MAX_SECONDS = 30;
export const SPEECH_CLIP_MAX_BASE64_CHARS = 700_000;
export const TIDY_MAX_CHARS = 4000;

export const SPEECH_TO_TEXT_DEFAULT_CAPS = {
  monthlyCapSeconds: 60_000,
  monthlyCapTidyCalls: 5000,
} as const;

export const DEFAULT_SPEECH_TO_TEXT_SETTINGS: SpeechToTextSettings = {
  engine: 'browser',
  tidyUp: false,
};

export function monthlySpeechToTextUsageDocId(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `global_speech_to_text_${y}-${m}`;
}

export const SPEECH_USAGE_SHARDS = 10;

export function speechToTextUsageShardIds(monthDocId: string): string[] {
  return Array.from({ length: SPEECH_USAGE_SHARDS }, (_, i) =>
    i === 0 ? monthDocId : `${monthDocId}_${i}`
  );
}

export const SPEECH_AI_TRANSCRIPTION_FEATURE =
  'speech-to-text-ai-transcription' as const;
export const SPEECH_TIDY_UP_FEATURE = 'speech-to-text-tidy-up' as const;

export const SPEECH_TO_TEXT_ACCESS_CALLABLE = 'getSpeechToTextAccessV1';

export const SPEECH_DEFAULT_DAILY_LIMITS = {
  transcription: 300,
  tidyUp: 30,
} as const;

export const SPEECH_ROW_KEYS = {
  monthlyCapSeconds: 'monthlyCapSeconds',
  monthlyCapTidyCalls: 'monthlyCapTidyCalls',
  transcribeMode: 'transcribeMode',
} as const;
