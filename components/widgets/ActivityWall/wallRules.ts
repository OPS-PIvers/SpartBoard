import type { ActivityWallLibraryEntry } from '@/types';
import type { WallRules } from './ActivityWallAssignStepper';

export function withWallRules(
  base: ActivityWallLibraryEntry,
  rules: WallRules
): ActivityWallLibraryEntry {
  const { identificationMode, ...rest } = base;
  const asksPin =
    identificationMode === 'pin' || identificationMode === 'name-pin';
  const sameNames = (rules.showNames ?? false) === (base.showNames ?? false);
  return {
    ...rest,
    ...rules,
    ...(asksPin && sameNames ? { identificationMode } : {}),
    updatedAt: Date.now(),
  };
}
