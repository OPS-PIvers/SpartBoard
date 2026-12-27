import type { VideoActivitySessionMode } from '@/types';
import {
  useLastAssignSettings,
  type LastAssignSettings,
  type LastAssignSettingsSpec,
} from '@/hooks/useLastAssignSettings';

export const LAST_VIDEO_ASSIGN_PACING_FIELD = 'lastVideoAssignPacing';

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

export function useLastVideoAssignPacing(
  uid: string | null | undefined,
  enabled: boolean
): LastAssignSettings<VideoActivitySessionMode> {
  return useLastAssignSettings(VIDEO_PACING_SPEC, uid, enabled);
}
