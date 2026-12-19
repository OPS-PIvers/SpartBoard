import type React from 'react';
import type { GuidedLearningMode } from '@/types';

export const FOOTER_COMPACT_PX = 520;

export const FOOTER_BUTTON_SIZE: React.CSSProperties = {
  width: 'min(44px, 6cqmin)',
  height: 'min(44px, 6cqmin)',
};
export const FOOTER_ICON_SIZE: React.CSSProperties = {
  width: 'min(24px, 3.5cqmin)',
  height: 'min(24px, 3.5cqmin)',
};

export function playerShowsFooter(
  mode: GuidedLearningMode,
  stepCount: number
): boolean {
  return mode !== 'explore' && stepCount > 0;
}
