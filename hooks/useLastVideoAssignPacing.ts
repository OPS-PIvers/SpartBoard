import type { VideoActivitySessionMode } from '@/types';
import {
  resetLastAssignSettingsCache,
  useLastAssignSettings,
  type LastAssignSettings,
  type LastAssignSettingsSpec,
} from '@/hooks/useLastAssignSettings';

export const LAST_VIDEO_ASSIGN_PACING_FIELD = 'lastVideoAssignPacing';

export const DEFAULT_VIDEO_ASSIGN_PACING: VideoActivitySessionMode = 'student';

export function parseLastVideoAssignPacing(
  raw: unknown
): VideoActivitySessionMode | null {
  return raw === 'student' || raw === 'teacher' ? raw : null;
}

const VIDEO_PACING_SPEC: LastAssignSettingsSpec<VideoActivitySessionMode> = {
  field: LAST_VIDEO_ASSIGN_PACING_FIELD,
  parse: parseLastVideoAssignPacing,
  logTag: 'useLastVideoAssignPacing',
};

export function resetLastVideoAssignPacingCache(): void {
  resetLastAssignSettingsCache(LAST_VIDEO_ASSIGN_PACING_FIELD);
}

export function useLastVideoAssignPacing(
  uid: string | null | undefined,
  enabled: boolean
): LastAssignSettings<VideoActivitySessionMode> {
  return useLastAssignSettings(VIDEO_PACING_SPEC, uid, enabled);
}
