import type { TourAnchorAttrs } from '@/config/tourAnchors';
import type { RosterMenuItem } from './RosterParts';

const ORDINALS = [
  'First',
  'Second',
  'Third',
  'Fourth',
  'Fifth',
  'Sixth',
  'Seventh',
  'Eighth',
  'Ninth',
  'Tenth',
];

/** "First attempt", "Second attempt", then "Attempt 11" past ten. */
export const attemptLabel = (n: number): string =>
  n >= 1 && n <= ORDINALS.length
    ? `${ORDINALS[n - 1]} attempt`
    : `Attempt ${n}`;

/** Every assignment monitor's "Delete attempt" row; one side-menu row per attempt, oldest first. */
export function deleteAttemptMenuItem(
  attempts: number,
  tour: TourAnchorAttrs,
  pickTour: TourAnchorAttrs,
  onPick: (attempt: number) => void
): RosterMenuItem | null {
  if (attempts < 2) return null;
  return {
    label: 'Delete attempt',
    tour,
    onClick: () => undefined,
    submenu: Array.from({ length: attempts }, (_, i) => ({
      label: attemptLabel(i + 1),
      closes: true,
      tour: pickTour,
      onClick: () => onPick(i + 1),
    })),
  };
}
