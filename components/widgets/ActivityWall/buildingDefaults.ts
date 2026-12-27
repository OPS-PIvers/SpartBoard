import type {
  ActivityWallGlobalConfig,
  ActivityWallIdentificationMode,
  ActivityWallLayout,
  ActivityWallMode,
  FeaturePermission,
  ActivityWallSettings,
} from '@/types';
import { canonicalizeBuildingKeyedRecord } from '@/config/buildings';

export interface ActivityWallActivityDefaults extends Pick<
  ActivityWallSettings,
  'layout' | 'allowGuests' | 'showNames' | 'maxPostsPerStudent'
> {
  mode?: ActivityWallMode;
  moderationEnabled?: boolean;
  identificationMode?: ActivityWallIdentificationMode;
}

const VALID_MODES: readonly ActivityWallMode[] = ['text', 'photo'];
const VALID_LAYOUTS: readonly ActivityWallLayout[] = [
  'wall',
  'columns',
  'table',
  'timeline',
  'map',
  'wordcloud',
];
const VALID_IDENTIFICATION_MODES: readonly ActivityWallIdentificationMode[] = [
  'anonymous',
  'name',
  'pin',
  'name-pin',
];

export const resolveActivityWallBuildingDefaults = (
  featurePermissions: FeaturePermission[],
  selectedBuildings: string[]
): ActivityWallActivityDefaults => {
  if (!selectedBuildings.length) return {};
  const buildingId = selectedBuildings[0];
  const perm = featurePermissions.find((p) => p.widgetType === 'activity-wall');
  const rawBuildingDefaults = (
    perm?.config as ActivityWallGlobalConfig | undefined
  )?.buildingDefaults;
  if (!rawBuildingDefaults) return {};
  const buildingDefaults = canonicalizeBuildingKeyedRecord(rawBuildingDefaults);
  const raw = buildingDefaults[buildingId];
  if (!raw) return {};

  const out: ActivityWallActivityDefaults = {};
  if (raw.defaultMode && VALID_MODES.includes(raw.defaultMode)) {
    out.mode = raw.defaultMode;
  }
  if (
    raw.defaultIdentificationMode &&
    VALID_IDENTIFICATION_MODES.includes(raw.defaultIdentificationMode)
  ) {
    out.identificationMode = raw.defaultIdentificationMode;
  }
  if (typeof raw.defaultModerationEnabled === 'boolean') {
    out.moderationEnabled = raw.defaultModerationEnabled;
  }
  if (raw.defaultLayout && VALID_LAYOUTS.includes(raw.defaultLayout)) {
    out.layout = raw.defaultLayout;
  }
  if (typeof raw.defaultAllowGuests === 'boolean') {
    out.allowGuests = raw.defaultAllowGuests;
  }
  if (typeof raw.defaultShowNames === 'boolean') {
    out.showNames = raw.defaultShowNames;
  }
  if (
    typeof raw.defaultMaxPostsPerStudent === 'number' &&
    Number.isInteger(raw.defaultMaxPostsPerStudent) &&
    raw.defaultMaxPostsPerStudent >= 0 &&
    raw.defaultMaxPostsPerStudent <= 999
  ) {
    out.maxPostsPerStudent = raw.defaultMaxPostsPerStudent;
  }
  return out;
};
