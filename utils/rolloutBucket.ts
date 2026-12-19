export const ROLLOUT_STEPS = [5, 10, 25, 50, 100] as const;
export type RolloutPercent = (typeof ROLLOUT_STEPS)[number];

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

export function rolloutBucket(featureId: string, email: string): number {
  return fnv1a(`${featureId}:${email.trim().toLowerCase()}`) % 100;
}

export function rolloutLimit(percent: unknown): number | null {
  if (typeof percent !== 'number' || !Number.isFinite(percent)) return null;
  if (percent >= 100) return null;
  return Math.max(0, Math.floor(percent));
}

export function inRollout(
  featureId: string,
  email: string | null | undefined,
  percent: unknown
): boolean {
  const limit = rolloutLimit(percent);
  if (limit === null) return true;
  if (!email) return false;
  return rolloutBucket(featureId, email) < limit;
}
