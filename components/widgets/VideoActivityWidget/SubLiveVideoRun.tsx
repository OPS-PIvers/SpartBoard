import React, { useEffect } from 'react';
import { Film } from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { useVideoActivitySessionTeacher } from '@/hooks/useVideoActivitySession';
import { useSubLiveControls } from '@/hooks/useSubLiveControls';
import { VideoActivityLivePlayer } from './components/VideoActivityLivePlayer';

export const SubLiveVideoRun: React.FC<{
  sessionId: string;
  onBack: () => void;
}> = ({ sessionId, onBack }) => {
  const { liveSession, responses, subscribeToSession, unsubscribeFromSession } =
    useVideoActivitySessionTeacher();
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
      onEnd={() => Promise.resolve()}
      onBack={onBack}
    />
  );
};
