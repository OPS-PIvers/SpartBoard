import {
  AUDIO_ONLY_GEMINI_MODELS,
  KNOWN_GEMINI_MODELS,
  RETIRED_GEMINI_MODELS,
} from '@/config/geminiModels';

export type AiProvider = 'gemini' | 'claude';

export const DEFAULT_ADVANCED_MODEL = 'gemini-3.7-flash';
export const DEFAULT_STANDARD_MODEL = 'gemini-3.5-flash-lite';
export type AiInputKind = 'text' | 'image' | 'pdf' | 'docx' | 'audio' | 'video';

export interface AiModelOption {
  id: string;
  label: string;
  provider: AiProvider;
  price?: { input: number; output: number };
  priceChange?: { from: string; input: number; output: number };
  note?: string;
}

export const CLAUDE_MODELS: readonly AiModelOption[] = [
  {
    id: 'claude-sonnet-5-6',
    label: 'Claude Sonnet 5.6',
    provider: 'claude',
    price: { input: 2, output: 10 },
    note: 'Fast, strong all-rounder',
  },
  {
    id: 'claude-opus-5-6',
    label: 'Claude Opus 5.6',
    provider: 'claude',
    price: { input: 4, output: 20 },
    note: 'Smartest everyday Claude; slower',
  },
  {
    id: 'claude-haiku-5-5',
    label: 'Claude Haiku 5.5',
    provider: 'claude',
    price: { input: 0.1, output: 0.5 },
    note: 'Fastest and cheapest; prompts over 100K tokens cost 5x',
  },
  {
    id: 'claude-fable-5-1',
    label: 'Claude Fable 5.1',
    provider: 'claude',
    price: { input: 10, output: 50 },
    note: 'Most capable; slowest and priciest',
  },
];

export const RETIRED_CLAUDE_MODELS: readonly (AiModelOption & {
  replacement: string;
})[] = [
  {
    id: 'claude-sonnet-5-5',
    label: 'Claude Sonnet 5.5',
    provider: 'claude',
    price: { input: 2, output: 10 },
    replacement: 'claude-sonnet-5-6',
  },
  {
    id: 'claude-opus-5-5',
    label: 'Claude Opus 5.5',
    provider: 'claude',
    price: { input: 4, output: 20 },
    replacement: 'claude-opus-5-6',
  },
];

const GEMINI_PRICES: Record<
  string,
  Pick<AiModelOption, 'price' | 'priceChange'>
> = {
  // Gemini 4 prices checked 2026-11-19; Carbon and Argon are $2/$10 through 2026-11-30, then $4/$20.
  // Helium checked 2026-12-18: same price as the Hydrogen it replaced.
  'gemini-helium': { price: { input: 1.5, output: 7.5 } },
  'gemini-4-hydrogen': { price: { input: 1.5, output: 7.5 } },
  'gemini-4-neon': { price: { input: 3, output: 15 } },
  'gemini-4-carbon': {
    price: { input: 2, output: 10 },
    priceChange: { from: '2026-12-01', input: 4, output: 20 },
  },
  'gemini-4-argon': {
    price: { input: 2, output: 10 },
    priceChange: { from: '2026-12-01', input: 4, output: 20 },
  },
  'gemini-3.8-flash': {
    price: { input: 0.75, output: 3.75 },
    priceChange: { from: '2027-01-01', input: 1.5, output: 7.5 },
  },
  'gemini-3.7-flash': {
    price: { input: 0.75, output: 3.75 },
    priceChange: { from: '2027-01-01', input: 1.5, output: 7.5 },
  },
  'gemini-3.5-flash-lite': { price: { input: 0.3, output: 2.5 } },
  'gemini-3.5-transcribe': { price: { input: 2, output: 12 } },
  'gemini-2.5-flash': { price: { input: 0.3, output: 2.5 } },
  'gemini-2.5-flash-lite': { price: { input: 0.1, output: 0.4 } },
};

export const GEMINI_MODEL_OPTIONS: readonly AiModelOption[] = [
  ...KNOWN_GEMINI_MODELS.map((m) => ({
    id: m.value,
    label: m.label,
    provider: 'gemini' as const,
    ...GEMINI_PRICES[m.value],
    note: 'Billed through Google Cloud',
  })),
  ...AUDIO_ONLY_GEMINI_MODELS.map((m) => ({
    id: m.value,
    label: m.label,
    provider: 'gemini' as const,
    ...GEMINI_PRICES[m.value],
    note: 'Audio transcription only. Billed through Google Cloud',
  })),
];

export const AI_MODEL_OPTIONS: readonly AiModelOption[] = [
  ...GEMINI_MODEL_OPTIONS,
  ...CLAUDE_MODELS,
];

const RETIRED_MODEL_OPTIONS: readonly (AiModelOption & {
  replacement: string;
})[] = [
  ...RETIRED_GEMINI_MODELS.map((m) => ({
    id: m.value,
    label: m.label,
    provider: 'gemini' as const,
    ...GEMINI_PRICES[m.value],
    replacement: m.replacement,
  })),
  ...RETIRED_CLAUDE_MODELS,
];

export const currentModelId = (model: string): string =>
  RETIRED_MODEL_OPTIONS.find((m) => m.id === model)?.replacement ?? model;

const findModel = (model: string): AiModelOption | undefined =>
  AI_MODEL_OPTIONS.find((m) => m.id === model) ??
  RETIRED_MODEL_OPTIONS.find((m) => m.id === model);

export const providerOf = (model: string): AiProvider =>
  model.startsWith('claude-') ? 'claude' : 'gemini';

const CLAUDE_INPUTS: readonly AiInputKind[] = ['text', 'image', 'pdf'];

const isAudioOnlyModel = (model: string): boolean =>
  AUDIO_ONLY_GEMINI_MODELS.some((m) => m.value === model);

export const modelReadsInputs = (
  model: string,
  inputs: readonly AiInputKind[],
  integrationId?: string
): boolean =>
  isAudioOnlyModel(model)
    ? integrationId === 'speech-to-text-transcribe' &&
      inputs.length > 0 &&
      inputs.every((kind) => kind === 'audio')
    : providerOf(model) === 'gemini' ||
      inputs.every((kind) => kind === 'docx' || CLAUDE_INPUTS.includes(kind));

export const aiModelLabel = (model: string): string =>
  findModel(model)?.label ?? model;

export const modelPriceOn = (
  model: string,
  date: string
): { input: number; output: number } | undefined => {
  const option = findModel(model);
  if (option?.priceChange && date >= option.priceChange.from)
    return option.priceChange;
  return option?.price;
};

export const estimateAiCost = (
  model: string,
  date: string,
  inputTokens: number,
  outputTokens: number
): number => {
  const price = modelPriceOn(model, date);
  return price
    ? (inputTokens * price.input + outputTokens * price.output) / 1_000_000
    : 0;
};
