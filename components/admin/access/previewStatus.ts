import type { GlobalFeaturePermission } from '@/types';
import { rolloutLimit } from '@/functions/src/shared/rolloutBucket';

export const exceptSuffix = (permission: {
  excludedUsers?: string[];
}): string => {
  const n = permission.excludedUsers?.length ?? 0;
  return n > 0 ? ` except ${n} ${n === 1 ? 'person' : 'people'}` : '';
};

const liveFor = (permission: GlobalFeaturePermission): string => {
  const where =
    permission.buildings && permission.buildings.length > 0
      ? ` in ${permission.buildings.length} building${permission.buildings.length === 1 ? '' : 's'}`
      : '';
  switch (permission.accessLevel) {
    case 'admin':
      return 'Live for: admins';
    case 'beta': {
      const n = permission.betaUsers.length;
      return `Live for: admins and ${n} tester${n === 1 ? '' : 's'}${where}`;
    }
    default: {
      const limit = rolloutLimit(permission.rolloutPercent);
      if (limit === null) return `Live for: everyone${where}`;
      const n = permission.betaUsers.length;
      const testers = n > 0 ? ` and ${n} tester${n === 1 ? '' : 's'}` : '';
      return `Live for: ${limit}% of teachers${testers}${where}`;
    }
  }
};

export const previewStatus = (
  permission: GlobalFeaturePermission,
  districtOn: boolean | null | undefined
): string => {
  if (districtOn === false || !permission.enabled) return 'Off everywhere';
  return `${liveFor(permission)}${exceptSuffix(permission)}`;
};

export const isReadyToGraduate = (
  permission: GlobalFeaturePermission,
  isSaved: boolean,
  districtOn: boolean | null | undefined
): boolean =>
  isSaved &&
  districtOn !== false &&
  permission.enabled &&
  permission.accessLevel === 'public' &&
  rolloutLimit(permission.rolloutPercent) === null &&
  !permission.minTier &&
  (permission.buildings?.length ?? 0) === 0 &&
  (permission.excludedUsers?.length ?? 0) === 0;

export const usageSuffix = (
  counts: { reach: number; used: number } | undefined,
  tracksUse: boolean
): string => {
  if (!counts || counts.reach === 0) return '';
  return tracksUse
    ? ` · ${counts.used} of ${counts.reach} used it this week`
    : ` · ${counts.reach} had it this week`;
};
