import { FEATURE_DEFAULTS } from '@/config/featureDefaults';
import { canonicalizeBuildingIds } from '@/config/buildings';
import { isExcludedUser } from '@/utils/betaAccess';
import type { GlobalFeature, GlobalFeaturePermission } from '@/types';

/** A preview this person may join or leave themselves: admin allowed opt-in, Beta level, not excluded, in their buildings and tier. */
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
  // The server applies buildings and tier to admins too, so the switch only shows where it works.
  if (!meetsTier(p.minTier)) return false;
  if (p.buildings && p.buildings.length > 0) {
    const allowed = new Set(canonicalizeBuildingIds(p.buildings));
    if (!selectedBuildings.some((b) => allowed.has(b))) return false;
  }
  return true;
};

/** True when this email is on the Beta list itself, the list a preview switch reads and writes. */
export const isOnOwnSwitch = (
  betaUsers: readonly string[] | undefined,
  email: string | null | undefined
): boolean => {
  const lower = email?.toLowerCase();
  return !!lower && (betaUsers ?? []).some((e) => e.toLowerCase() === lower);
};

/** Previews that are one choice: at most one is on, and the first listed wins when the Beta lists say more. */
export const PREVIEW_CHOICE_GROUPS: readonly (readonly GlobalFeature[])[] = [
  ['assignment-page', 'assigned-tab'],
];

/** The other previews in this preview's one-choice group. */
export const previewChoiceRivals = (
  featureId: GlobalFeature
): readonly GlobalFeature[] =>
  PREVIEW_CHOICE_GROUPS.find((g) => g.includes(featureId))?.filter(
    (id) => id !== featureId
  ) ?? [];

/** True when a rival listed before this preview in its group is on, so this one has no effect. */
export const outrankedInChoiceGroup = (
  featureId: GlobalFeature,
  isOn: (id: GlobalFeature) => boolean
): boolean => {
  const group = PREVIEW_CHOICE_GROUPS.find((g) => g.includes(featureId));
  if (!group) return false;
  return group.slice(0, group.indexOf(featureId)).some(isOn);
};
