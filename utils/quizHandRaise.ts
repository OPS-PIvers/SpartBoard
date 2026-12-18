import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import type { FeaturePermission, QuizGlobalConfig } from '@/types';

export type QuizHandRaiseMode = 'teacher-choice' | 'force-on' | 'force-off';

export const DEFAULT_QUIZ_HAND_RAISE_MODE: QuizHandRaiseMode = 'teacher-choice';

export const QUIZ_HAND_RAISE_MODES: readonly QuizHandRaiseMode[] = [
  'teacher-choice',
  'force-on',
  'force-off',
];

const isMode = (value: unknown): value is QuizHandRaiseMode =>
  typeof value === 'string' &&
  (QUIZ_HAND_RAISE_MODES as readonly string[]).includes(value);

const mostRestrictive = (
  modes: readonly QuizHandRaiseMode[]
): QuizHandRaiseMode => {
  if (modes.includes('force-off')) return 'force-off';
  if (modes.includes('force-on')) return 'force-on';
  return DEFAULT_QUIZ_HAND_RAISE_MODE;
};

const toIdList = (
  value: readonly string[] | string | null | undefined
): string[] => {
  if (!value) return [];
  const ids = typeof value === 'string' ? [value] : value;
  return ids.filter((id) => typeof id === 'string' && id.length > 0);
};

export const resolveGateBuildingIds = (
  membershipBuildingIds: readonly string[] | null | undefined,
  selectedBuildings: readonly string[] | string | null | undefined
): string[] => {
  const union = new Set([
    ...toIdList(membershipBuildingIds),
    ...toIdList(selectedBuildings),
  ]);
  return [...union];
};

export const readQuizHandRaiseMode = (
  permissions: readonly FeaturePermission[] | null | undefined,
  buildingIds: readonly string[] | string | null | undefined
): QuizHandRaiseMode => {
  if (!permissions) return DEFAULT_QUIZ_HAND_RAISE_MODE;

  const config = permissions.find((p) => p.widgetType === 'quiz')?.config as
    QuizGlobalConfig | undefined;
  const rawDefaults = config?.buildingDefaults;
  if (!rawDefaults) return DEFAULT_QUIZ_HAND_RAISE_MODE;
  const buildingDefaults = canonicalizeBuildingKeyedRecord(rawDefaults);

  const ids = toIdList(buildingIds);
  if (ids.length === 0) return DEFAULT_QUIZ_HAND_RAISE_MODE;

  const modes = ids.map((id) => {
    const mode = buildingDefaults[canonicalBuildingId(id)]?.handRaiseMode;
    return isMode(mode) ? mode : DEFAULT_QUIZ_HAND_RAISE_MODE;
  });
  return mostRestrictive(modes);
};

export const resolveQuizHandRaiseEnabled = (
  mode: QuizHandRaiseMode,
  teacherChoice: boolean | undefined
): boolean => {
  if (mode === 'force-on') return true;
  if (mode === 'force-off') return false;
  return teacherChoice === true;
};

export const readQuizLiveViewAlwaysNotify = (
  permissions: readonly FeaturePermission[] | null | undefined,
  buildingIds: readonly string[] | string | null | undefined
): boolean => {
  const config = permissions?.find((p) => p.widgetType === 'quiz')?.config as
    QuizGlobalConfig | undefined;
  if (!config?.buildingDefaults) return false;
  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults
  );
  return toIdList(buildingIds).some(
    (id) =>
      buildingDefaults[canonicalBuildingId(id)]?.liveViewAlwaysNotify === true
  );
};
