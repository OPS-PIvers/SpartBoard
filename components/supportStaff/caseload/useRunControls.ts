import { useState } from 'react';
import { logError } from '@/utils/logError';
import type {
  CaseloadPaperCopy,
  CaseloadRunInput,
  CaseloadRunSource,
} from '@/utils/supportStaff/caseload';
import type { PaperBatch } from '@/types';
import type {
  SupportRunAction,
  SupportRunKind,
} from '@/functions/src/shared/supportStaff';
import type { BucketKey } from '@/components/widgets/QuizWidget/components/monitor/bucketLabels';

const REFUSED: Record<string, string> = {
  ended: 'This assignment has ended. Only the teacher can open it again.',
  closed: 'This assignment is closed.',
  'time-up': 'The time limit has passed.',
  'not-started': 'This student has not started.',
  'not-held': 'This student is not waiting to start.',
};

const refusal = (err: unknown): string => {
  const reason = (err as { details?: { reason?: unknown } } | null)?.details
    ?.reason;
  return (
    (typeof reason === 'string' ? REFUSED[reason] : undefined) ??
    "That couldn't be done. Try again."
  );
};

export interface RunControlState {
  kind: SupportRunKind;
  status: BucketKey;
  ended: boolean;
  locked: boolean;
  paused: boolean;
  timed: boolean;
}

export type RunControlField =
  'reopen' | 'unlock' | 'pause' | 'resume' | 'add-time' | 'end' | 'paper-copy';

export interface RunControl {
  field: RunControlField;
  label: string;
  onClick: () => void;
}

export function useRunControls(
  run: CaseloadRunSource,
  input: CaseloadRunInput,
  state: RunControlState,
  refresh: () => void
) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addingTime, setAddingTime] = useState(false);
  const [paperCopy, setPaperCopy] = useState<CaseloadPaperCopy | null>(null);

  const act = (action: SupportRunAction, mins?: number) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    run
      .act(input, action, mins)
      .then(
        () => {
          setAddingTime(false);
          refresh();
        },
        (err: unknown) => {
          logError('caseload.run', err, { action });
          setError(refusal(err));
        }
      )
      .finally(() => setBusy(false));
  };

  const printCopy = () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    run
      .paperCopy(input)
      .then(setPaperCopy, (err: unknown) => {
        logError('caseload.paperCopy', err);
        const reason = (err as { details?: { reason?: unknown } } | null)
          ?.details?.reason;
        setError(
          reason === 'no-roster-row'
            ? "This student's class list couldn't be read. Ask the teacher to print this copy."
            : reason === 'paper-off'
              ? 'Paper copies are not on.'
              : "The paper copy couldn't be made. Try again."
        );
      })
      .finally(() => setBusy(false));
  };

  const working = state.status === 'inProgress';
  const controls: RunControl[] = [];
  const add = (field: RunControlField, label: string, onClick: () => void) =>
    controls.push({ field, label, onClick });
  if (state.status === 'done' && !state.ended)
    add('reopen', 'Reopen', () => act('reopen'));
  else if (state.locked) add('unlock', 'Unlock attempt', () => act('unlock'));
  if (state.kind === 'quiz' && working) {
    if (state.paused) add('resume', 'Resume', () => act('resume'));
    else add('pause', 'Pause', () => act('pause'));
  }
  if (working && state.timed)
    add('add-time', 'Add time', () => setAddingTime(true));
  if (working) add('end', 'Submit for student', () => act('end'));
  if (state.kind === 'quiz') add('paper-copy', 'Print paper copy', printCopy);

  return {
    busy,
    error,
    controls,
    addingTime,
    closeAddTime: () => setAddingTime(false),
    addTime: (mins: number) => act('add-time', mins),
    start: () => act('start'),
    paper: paperCopy && {
      copy: paperCopy,
      onSave: (batch: PaperBatch) => run.savePaperCopy(input, batch),
      onClose: () => setPaperCopy(null),
      onError: setError,
    },
  };
}
