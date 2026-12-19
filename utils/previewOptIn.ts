import { FEATURE_DEFAULTS } from '@/config/featureDefaults';
import { canonicalizeBuildingIds } from '@/config/buildings';
import { isExcludedUser } from '@/utils/betaAccess';
import type { GlobalFeature, GlobalFeaturePermission } from '@/types';

export const isOpenToOptIn = (
  p: GlobalFeaturePermission,
  email: string | null | undefined,
  selectedBuildings: readonly string[],
  meetsTier: (minTier: GlobalFeaturePermission['minTier']) => boolean
): boolean => {
  if (
    p.userOptIn !== true ||
    !p.enabled ||
    p.accessLevel !== 'beta' ||
    p.graduated === true ||
    FEATURE_DEFAULTS[p.featureId]?.stage !== 'preview'
  )
    return false;
  if (isExcludedUser(p.excludedUsers, email)) return false;
  if (!meetsTier(p.minTier)) return false;
  if (p.buildings && p.buildings.length > 0) {
    const allowed = new Set(canonicalizeBuildingIds(p.buildings));
    if (!selectedBuildings.some((b) => allowed.has(b))) return false;
  }
  return true;
};

export const isOnOwnSwitch = (
  betaUsers: readonly string[] | undefined,
  email: string | null | undefined
): boolean => {
  const lower = email?.toLowerCase();
  return !!lower && (betaUsers ?? []).some((e) => e.toLowerCase() === lower);
};

export const PREVIEW_CHOICE_GROUPS: readonly (readonly GlobalFeature[])[] = [
  ['assignment-page', 'assigned-tab'],
];

export const previewChoiceRivals = (
  featureId: GlobalFeature
): readonly GlobalFeature[] =>
  PREVIEW_CHOICE_GROUPS.find((g) => g.includes(featureId))?.filter(
    (id) => id !== featureId
  ) ?? [];

export const outrankedInChoiceGroup = (
  featureId: GlobalFeature,
  isOn: (id: GlobalFeature) => boolean
): boolean => {
  const group = PREVIEW_CHOICE_GROUPS.find((g) => g.includes(featureId));
  if (!group) return false;
  return group.slice(0, group.indexOf(featureId)).some(isOn);
};
