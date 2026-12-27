export interface WordLimitConfig {
  minWords?: number;
  maxWords?: number;
  enforceWordLimit?: boolean;
}

export interface WordLimitStatus {
  blocked: boolean;
  message: string | null;
  tone: 'ok' | 'warn' | 'blocked';
}

const bound = (n: number | undefined): number | undefined =>
  typeof n === 'number' && Number.isFinite(n) && n >= 1
    ? Math.floor(n)
    : undefined;

export function wordLimitBounds(cfg: WordLimitConfig): {
  min?: number;
  max?: number;
} {
  return { min: bound(cfg.minWords), max: bound(cfg.maxWords) };
}

export function hasEnforcedWordLimit(cfg: WordLimitConfig): boolean {
  const { min, max } = wordLimitBounds(cfg);
  return cfg.enforceWordLimit === true && (min ?? max) !== undefined;
}

export function isInvalidWordRange(
  min: number | undefined,
  max: number | undefined
): boolean {
  const lo = bound(min);
  const hi = bound(max);
  return lo !== undefined && hi !== undefined && lo > hi;
}

export function wordLimitStatus(
  count: number,
  cfg: WordLimitConfig
): WordLimitStatus {
  const { min, max } = wordLimitBounds(cfg);
  const over = max !== undefined && count > max;
  const under = min !== undefined && count < min;
  if ((!over && !under) || count === 0) {
    return { blocked: false, message: null, tone: 'ok' };
  }
  if (!cfg.enforceWordLimit) {
    return { blocked: false, message: null, tone: 'warn' };
  }
  if (over && max !== undefined) {
    const excess = count - max;
    return {
      blocked: true,
      tone: 'blocked',
      message: `Your answer is ${excess} ${excess === 1 ? 'word' : 'words'} over the ${max}-word limit. Trim it to submit.`,
    };
  }
  const shortfall = (min as number) - count;
  return {
    blocked: true,
    tone: 'blocked',
    message: `Write at least ${min} words to submit. ${shortfall} to go.`,
  };
}

export function wordCounterLabel(count: number, cfg: WordLimitConfig): string {
  const { min, max } = wordLimitBounds(cfg);
  if (min !== undefined && max !== undefined) {
    return `${count} / ${min}–${max} words`;
  }
  if (min !== undefined) return `${count} / ${min}+ words`;
  if (max !== undefined) return `${count} / ${max} words`;
  return `${count} ${count === 1 ? 'word' : 'words'}`;
}
