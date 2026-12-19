import { normalizeModelName } from './shared';

export type AiProvider = 'gemini' | 'claude';
export type AiTier = 'advanced' | 'standard';
export type AiInputKind = 'text' | 'image' | 'pdf' | 'docx' | 'audio' | 'video';

export const CLAUDE_MODEL_IDS = [
  'claude-opus-5-5',
  'claude-sonnet-5-5',
  'claude-haiku-5-5',
  'claude-fable-5-1',
] as const;

export const CLAUDE_INPUTS: readonly AiInputKind[] = ['text', 'image', 'pdf'];

export const AUDIO_ONLY_MODEL_IDS: readonly string[] = [
  'gemini-3.5-transcribe',
];
export const TRANSCRIPT_INTEGRATIONS: readonly string[] = [
  'speech-to-text-transcribe',
];

export const providerOf = (model: string): AiProvider =>
  model.startsWith('claude-') ? 'claude' : 'gemini';

export function normalizeAiModelId(raw: unknown): string | undefined {
  const gemini = normalizeModelName(raw);
  if (gemini) return gemini;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return (CLAUDE_MODEL_IDS as readonly string[]).includes(trimmed)
    ? trimmed
    : undefined;
}

export const modelSupportsInputs = (
  model: string,
  inputs: readonly AiInputKind[],
  integration?: string
): boolean =>
  AUDIO_ONLY_MODEL_IDS.includes(model)
    ? integration !== undefined &&
      TRANSCRIPT_INTEGRATIONS.includes(integration) &&
      inputs.length > 0 &&
      inputs.every((kind) => kind === 'audio')
    : providerOf(model) === 'gemini' ||
      inputs.every((kind) => kind === 'docx' || CLAUDE_INPUTS.includes(kind));
