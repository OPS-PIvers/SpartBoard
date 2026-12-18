export const KNOWN_GEMINI_MODELS = [
  {
    value: 'gemini-helium',
    label: 'Gemini Helium',
    tier: 'advanced',
  },
  {
    value: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    tier: 'advanced',
  },
  {
    value: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    tier: 'advanced',
  },
  {
    value: 'gemini-3.7-flash',
    label: 'Gemini 3.7 Flash',
    tier: 'advanced',
  },
  {
    value: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    tier: 'standard',
  },
  {
    value: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    tier: 'advanced',
  },
  {
    value: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash Lite',
    tier: 'standard',
  },
  // gemini-2.0-*/1.5-* dropped: docs/AI_MODELS.md marks them deprecated and normalizeModelName rejects them server-side. 2.5-* kept — Google's Vertex locations doc lists both as global-endpoint models.
] as const;

export const AUDIO_ONLY_GEMINI_MODELS = [
  { value: 'gemini-3.5-transcribe', label: 'Gemini 3.5 Transcribe' },
] as const;

export const RETIRED_GEMINI_MODELS = [
  {
    value: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    replacement: 'gemini-helium',
  },
  {
    value: 'gemini-4-argon',
    label: 'Gemini 4 Argon',
    replacement: 'gemini-4-neon',
  },
  {
    value: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    replacement: 'gemini-4-neon',
  },
] as const;

export const currentModelId = (model: string): string =>
  RETIRED_GEMINI_MODELS.find((m) => m.value === model)?.replacement ?? model;
