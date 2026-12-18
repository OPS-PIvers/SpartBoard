import type { Plc } from '@/types';

export interface SharingStepValue {
  plcMode: boolean;
  plcId: string;
}

export interface SharingStepContext {
  plcs: readonly Plc[];
}

export const isSharingStepAvailable = (
  plcs: readonly Plc[],
  kind: 'work' | 'resource'
): boolean => plcs.length > 0 && kind === 'work';

export const resolveSharingPlc = (
  value: SharingStepValue,
  plcs: readonly Plc[]
): Plc | null =>
  plcs.find((p) => p.id === value.plcId) ??
  (plcs.length === 1 ? plcs[0] : null);

export const formatSharingValue = (
  value: SharingStepValue,
  { plcs }: SharingStepContext
): string => {
  const plc = value.plcMode ? resolveSharingPlc(value, plcs) : null;
  return plc ? `Shared with ${plc.name}` : 'Not shared';
};

export const sharingNeedsPlc = (
  value: SharingStepValue,
  plcs: readonly Plc[]
): boolean => value.plcMode && !resolveSharingPlc(value, plcs);

export const PICK_A_PLC = 'Select a PLC…';
