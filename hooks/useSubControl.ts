import { useCallback, useContext, useRef, useState } from 'react';
import { httpsCallable, type FunctionsError } from 'firebase/functions';
import { functions } from '@/config/firebase';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import { logError } from '@/utils/logError';
import type { SubShareContentKind } from '@/types';

export type SubRunAction = 'pause' | 'resume' | 'end';
export type SubRunState = 'active' | 'paused' | 'ended';

export interface SubControlRequest {
  shareId: string;
  sessionId: string;
  kind: SubShareContentKind;
  action: SubRunAction;
}

export interface SubControlResult {
  state: SubRunState;
}

export interface SubControlState {
  state: SubRunState;
  busy: boolean;
  error: string | null;
  control: (action: SubRunAction) => Promise<SubRunState | null>;
}

function messageFor(err: unknown): string {
  const code = (err as FunctionsError | undefined)?.code;
  if (code === 'functions/permission-denied') {
    return (
      (err as FunctionsError).message || 'You cannot change this run any more.'
    );
  }
  return 'Could not change the run. Try again in a moment.';
}

export function useSubControl(
  kind: SubShareContentKind,
  sessionId: string | null | undefined
): SubControlState {
  const share = useContext(SubShareContentContext);
  const shareId = share?.shareId ?? null;
  const [state, setState] = useState<SubRunState>('active');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const control = useCallback(
    async (action: SubRunAction): Promise<SubRunState | null> => {
      if (!shareId || !sessionId) return null;
      if (inFlight.current) return null;
      inFlight.current = true;
      setBusy(true);
      setError(null);
      try {
        const callable = httpsCallable<SubControlRequest, SubControlResult>(
          functions,
          'controlSubAssignmentV1'
        );
        const res = await callable({ shareId, sessionId, kind, action });
        setState(res.data.state);
        return res.data.state;
      } catch (err: unknown) {
        if (
          (err as FunctionsError | undefined)?.code !==
          'functions/permission-denied'
        ) {
          logError('useSubControl.control', err, { shareId, kind, action });
        }
        setError(messageFor(err));
        return null;
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [shareId, sessionId, kind]
  );

  return { state, busy, error, control };
}
