import { useCallback, useContext, useRef, useState } from 'react';
import { httpsCallable, type FunctionsError } from 'firebase/functions';
import { functions } from '@/config/firebase';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import { logError } from '@/utils/logError';
import { subLaunchRunSettings } from '@/utils/subLaunchRunSettings';
import type { SubShareContentKind } from '@/types';

export interface SubLaunchRequest {
  shareId: string;
  boardId: string;
  widgetId: string;
  kind: SubShareContentKind;
  itemId: string;
  rosterIds: string[];
  session: Record<string, unknown>;
  assignment: Record<string, unknown>;
}

export interface SubLaunchResult {
  sessionId: string;
  code?: string;
}

export interface SubLaunchOptions {
  live?: boolean;
}

export type SubLaunchStatus = 'idle' | 'launching' | 'launched' | 'error';

export interface SubLaunchState {
  status: SubLaunchStatus;
  result: SubLaunchResult | null;
  live: boolean;
  error: string | null;
  launch: (
    rosterIds: string[],
    options?: SubLaunchOptions
  ) => Promise<SubLaunchResult | null>;
  reset: () => void;
}

function messageFor(err: unknown): string {
  const code = (err as FunctionsError | undefined)?.code;
  if (code === 'functions/permission-denied') {
    const message = (err as FunctionsError).message;
    return message || 'You cannot start this activity.';
  }
  if (code === 'functions/invalid-argument') {
    return 'Something about this activity stopped it from starting. Your teacher can start it themselves.';
  }
  return 'Could not start the activity. Try again in a moment.';
}

export function useSubLaunch(
  kind: SubShareContentKind,
  widgetId: string,
  itemId: string | null | undefined
): SubLaunchState {
  const share = useContext(SubShareContentContext);
  const [status, setStatus] = useState<SubLaunchStatus>('idle');
  const [result, setResult] = useState<SubLaunchResult | null>(null);
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const boardId = share?.boardId ?? null;
  const shareId = share?.shareId ?? null;
  const rosters = share?.rosters;

  const launch = useCallback(
    async (
      rosterIds: string[],
      options: SubLaunchOptions = {}
    ): Promise<SubLaunchResult | null> => {
      if (!shareId || !boardId || !itemId || rosterIds.length === 0)
        return null;
      if (inFlight.current) return null;
      inFlight.current = true;
      setStatus('launching');
      setError(null);
      try {
        const className = rosterIds
          .map((id) => rosters?.find((r) => r.id === id)?.name)
          .filter((name): name is string => !!name)
          .join(', ');
        const { session, assignment } = subLaunchRunSettings(
          kind,
          className,
          Date.now(),
          { live: options.live === true }
        );
        const callable = httpsCallable<SubLaunchRequest, SubLaunchResult>(
          functions,
          'launchSubAssignmentV1'
        );
        const res = await callable({
          shareId,
          boardId,
          widgetId,
          kind,
          itemId,
          rosterIds,
          session,
          assignment,
        });
        setResult(res.data);
        setLive(options.live === true);
        setStatus('launched');
        return res.data;
      } catch (err: unknown) {
        if (
          (err as FunctionsError | undefined)?.code !==
          'functions/permission-denied'
        ) {
          logError('useSubLaunch.launch', err, { shareId, boardId, kind });
        }
        setError(messageFor(err));
        setStatus('error');
        return null;
      } finally {
        inFlight.current = false;
      }
    },
    [shareId, boardId, widgetId, kind, itemId, rosters]
  );

  const reset = useCallback(() => {
    inFlight.current = false;
    setStatus('idle');
    setResult(null);
    setLive(false);
    setError(null);
  }, []);

  return { status, result, live, error, launch, reset };
}
