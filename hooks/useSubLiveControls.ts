import { useContext, useMemo } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import type { VideoActivityLiveControls } from '@/hooks/useVideoActivityLiveControls';
import type { VaLiveEvent } from '@/utils/videoActivityState';
import type { SubControlResult } from '@/hooks/useSubControl';

export interface SubLiveControlRequest {
  shareId: string;
  sessionId: string;
  kind: 'videoActivity';
  action: 'live';
  event: VaLiveEvent;
}

export function useSubLiveControls(
  sessionId: string
): VideoActivityLiveControls {
  const share = useContext(SubShareContentContext);
  const shareId = share?.shareId ?? null;

  return useMemo(() => {
    const send = async (event: VaLiveEvent): Promise<void> => {
      if (!shareId) throw new Error('This share is no longer open.');
      const callable = httpsCallable<SubLiveControlRequest, SubControlResult>(
        functions,
        'controlSubAssignmentV1'
      );
      await callable({
        shareId,
        sessionId,
        kind: 'videoActivity',
        action: 'live',
        event,
      });
    };

    return {
      start: () => send({ type: 'start' }),
      openQuestion: (questionId, playheadSeconds) =>
        send({ type: 'open', questionId, playheadSeconds }),
      resume: (playheadSeconds) => send({ type: 'resume', playheadSeconds }),
      showResults: (shown) => send({ type: 'showResults', shown }),
      revealAnswer: (revealed, correctAnswer = null) =>
        send({ type: 'reveal', revealed, correctAnswer }),
      skip: (questionIds, playheadSeconds) =>
        send({ type: 'skip', questionIds, playheadSeconds }),
      end: (playheadSeconds) => send({ type: 'end', playheadSeconds }),
    };
  }, [shareId, sessionId]);
}
