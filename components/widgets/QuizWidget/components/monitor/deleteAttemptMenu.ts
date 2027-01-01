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

export const attemptLabel = (n: number): string =>
  n >= 1 && n <= ORDINALS.length
    ? `${ORDINALS[n - 1]} attempt`
    : `Attempt ${n}`;

export const savedAttempts = (
  count: number,
  deleted: readonly number[] = []
): number[] =>
  Array.from({ length: count }, (_, i) => i + 1).filter(
    (n) => !deleted.includes(n)
  );

export function deleteAttemptMessage({
  attempt,
  backTo,
  limited,
  canReopen = false,
}: {
  attempt: number;
  backTo: number | null;
  limited: boolean;
  canReopen?: boolean;
}): string {
  const gone = `This will delete the student's ${attemptLabel(attempt).toLowerCase()}.`;
  if (backTo !== null) {
    const back = attemptLabel(backTo).toLowerCase();
    return `${gone} Their ${back} will come back as submitted.${canReopen ? ` Select Reopen to let them keep working on their ${back}.` : ''}`;
  }
  return limited
    ? `${gone} The deleted attempt still counts toward the attempt limit.`
    : gone;
}

export const deleteAttemptDialog = (attempt: number) => ({
  title: `Delete ${attemptLabel(attempt).toLowerCase()}?`,
  variant: 'danger' as const,
  confirmLabel: 'Delete attempt',
});

const isMissingAttempt = (err: unknown): boolean => {
  const code = (err as { code?: unknown } | null)?.code;
  return (
    code === 'functions/not-found' || code === 'functions/failed-precondition'
  );
};

export const ATTEMPT_NOT_SAVED = 'This attempt is no longer saved.';

export const deleteAttemptError = (err: unknown): string =>
  isMissingAttempt(err)
    ? ATTEMPT_NOT_SAVED
    : 'Could not delete the attempt. Try again.';

export function deleteAttemptMenuItem(
  attempts: readonly number[],
  tour: TourAnchorAttrs,
  pickTour: TourAnchorAttrs,
  onPick: (attempt: number) => void
): RosterMenuItem | null {
  if (attempts.length < 2) return null;
  return {
    label: 'Delete attempt',
    tour,
    onClick: () => undefined,
    submenu: attempts.map((n) => ({
      label: attemptLabel(n),
      closes: true,
      tour: pickTour,
      onClick: () => onPick(n),
    })),
  };
}
