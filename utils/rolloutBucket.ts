// Sticky percentage rollout: a teacher's bucket comes from a hash of the flag id and their email.

/** The steps an admin can pick on a Public preview; 100 means everyone. */
export const ROLLOUT_STEPS = [5, 10, 25, 50, 100] as const;
export type RolloutPercent = (typeof ROLLOUT_STEPS)[number];

/** FNV-1a 32-bit with a Murmur3 finish; must match functions/src/rolloutBucket.ts exactly. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  // Murmur3 finalizer so near-identical emails don't land in neighbouring buckets.
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/** 0-99, fixed for a teacher and flag, so raising the percent keeps everyone already in. */
export function rolloutBucket(featureId: string, email: string): number {
  return fnv1a(`${featureId}:${email.trim().toLowerCase()}`) % 100;
}

/** A saved percent below 100 limits a Public flag; anything else means everyone. */
export function rolloutLimit(percent: unknown): number | null {
  if (typeof percent !== 'number' || !Number.isFinite(percent)) return null;
  if (percent >= 100) return null;
  return Math.max(0, Math.floor(percent));
}

/** Whether this email falls inside the flag's rollout percent. */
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
