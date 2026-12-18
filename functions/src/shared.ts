export interface GlobalPermConfig {
  dailyLimit?: number;
  dailyLimitEnabled?: boolean;
  externalDailyLimit?: number;
}

export interface GlobalPermission {
  enabled: boolean;
  accessLevel: 'admin' | 'beta' | 'public';
  betaUsers?: string[];
  excludedUsers?: string[];
  minTier?: unknown;
  buildings?: unknown;
  config?: GlobalPermConfig;
}

export function normalizeModelName(raw: unknown): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!/^gemini-[\w.-]+$/.test(trimmed)) return undefined;
  if (isDeprecatedModelId(trimmed)) {
    console.warn(
      `[gemini] ignoring deprecated model override "${trimmed}" — ` +
        'falling back to the current default (see docs/AI_MODELS.md)'
    );
    return undefined;
  }
  return RETIRED_GEMINI_REPLACEMENTS[trimmed] ?? trimmed;
}

export const RETIRED_GEMINI_REPLACEMENTS: Readonly<Record<string, string>> = {
  'gemini-4-hydrogen': 'gemini-helium',
  'gemini-4-argon': 'gemini-4-neon',
  'gemini-4-carbon': 'gemini-4-neon',
};

const RETIRED_MODEL_ID_PREFIXES = ['gemini-1.', 'gemini-2.0-'];

function isDeprecatedModelId(model: string): boolean {
  return (
    RETIRED_MODEL_ID_PREFIXES.some((prefix) => model.startsWith(prefix)) ||
    /-preview(?:-|$)/.test(model)
  );
}
