import type { UserTier } from '@/types';

export const INTERNAL_TIER_DOMAINS: readonly string[] = ['orono.k12.mn.us'];

const TIER_RANK: Record<UserTier, number> = {
  free: 0,
  org: 1,
  internal: 2,
};

export function deriveUserTier(
  email: string | null | undefined,
  isOrgMember: boolean
): UserTier {
  const domain = email?.toLowerCase().split('@')[1] ?? '';
  if (domain && INTERNAL_TIER_DOMAINS.includes(domain)) return 'internal';
  if (isOrgMember) return 'org';
  return 'free';
}

export function meetsMinTier(tier: UserTier, minTier?: UserTier): boolean {
  if (!minTier) return true;
  return TIER_RANK[tier] >= TIER_RANK[minTier];
}
