import React, { useEffect } from 'react';
import { Film } from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { useVideoActivitySessionTeacher } from '@/hooks/useVideoActivitySession';
import { useSubLiveControls } from '@/hooks/useSubLiveControls';
import { useVideoActivityGradedResponses } from '@/hooks/useVideoActivityGradedResponses';
import { VideoActivityLivePlayer } from './components/VideoActivityLivePlayer';

export const SubLiveVideoRun: React.FC<{
  sessionId: string;
  onBack: () => void;
  onEnded: () => void;
}> = ({ sessionId, onBack, onEnded }) => {
  const {
    liveSession,
    responses: rawResponses,
    subscribeToSession,
    unsubscribeFromSession,
  } = useVideoActivitySessionTeacher();
  const responses = useVideoActivityGradedResponses(
    liveSession?.id,
    rawResponses
  );
  const controls = useSubLiveControls(sessionId);

  useEffect(() => {
    subscribeToSession(sessionId);
    return unsubscribeFromSession;
  }, [sessionId, subscribeToSession, unsubscribeFromSession]);

  if (liveSession?.id !== sessionId) {
    return <ScaledEmptyState icon={Film} title="Loading the video activity" />;
  }
  return (
    <VideoActivityLivePlayer
      session={liveSession}
      responses={responses}
      controls={controls}
      onEnd={() => {
        onEnded();
        return Promise.resolve();
      }}
      onBack={onBack}
    />
  );
};
