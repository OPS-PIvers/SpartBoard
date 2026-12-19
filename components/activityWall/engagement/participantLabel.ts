import type { ActivityWallIdentificationMode } from '@/types';

export const ANONYMOUS_PARTICIPANT_LABEL = 'Anonymous';

export const labelForWall = (
  showNames: boolean | undefined,
  label: string
): string => (showNames === true ? label : ANONYMOUS_PARTICIPANT_LABEL);

export const buildParticipantLabel = (
  identificationMode: ActivityWallIdentificationMode,
  name: string,
  pin: string
): string => {
  if (identificationMode === 'name') return name.trim() || 'Visitor';
  if (identificationMode === 'pin') return `PIN: ${pin.trim()}`;
  if (identificationMode === 'name-pin')
    return `${name.trim()} (${pin.trim()})`;
  return 'Anonymous';
};
