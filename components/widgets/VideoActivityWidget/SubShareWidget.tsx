import React, { useState } from 'react';
import { Film, Lock } from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { SubLaunchPanel } from '@/components/subs/SubLaunchPanel';
import { useShareKey } from '@/hooks/useShareContent';
import { useSubLiveStatus } from '@/hooks/useSubLiveStatus';
import { VideoActivityPreview } from './components/VideoActivityPreview';
import { SubLiveVideoRun } from './SubLiveVideoRun';
import type {
  SubShareVideoActivityPayload,
  VideoActivityConfig,
  WidgetData,
} from '@/types';

export const SubShareVideoActivityWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const config = widget.config as VideoActivityConfig;
  const [liveRunId, setLiveRunId] = useState<string | null>(null);
  const [liveRound, setLiveRound] = useState(0);
  const [statusVersion, setStatusVersion] = useState(0);
  const endLiveRun = () => {
    setLiveRound((n) => n + 1);
    setStatusVersion((n) => n + 1);
  };
  const closeLiveRun = () => {
    setLiveRunId(null);
    setStatusVersion((n) => n + 1);
  };
  const { status, payload } = useShareKey<SubShareVideoActivityPayload>(
    'videoActivity',
    config.selectedActivityId
  );
  const liveStatus = useSubLiveStatus(
    config.selectedActivityId,
    status === 'ready',
    statusVersion
  );

  if (status === 'ready' && payload) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1">
          {liveRunId ? (
            <SubLiveVideoRun
              sessionId={liveRunId}
              onBack={closeLiveRun}
              onEnded={endLiveRun}
            />
          ) : (
            <VideoActivityPreview activity={payload.activity} />
          )}
        </div>
        <div hidden={liveRunId !== null}>
          <SubLaunchPanel
            key={liveRound}
            kind="videoActivity"
            widgetId={widget.id}
            itemId={config.selectedActivityId}
            label="video activity"
            live={{
              allowed: liveStatus.liveLaunch,
              openSessionId: liveStatus.openSessionId,
              onOpen: setLiveRunId,
              onEnded: endLiveRun,
            }}
          />
        </div>
      </div>
    );
  }
  const title = config.selectedActivityTitle ?? 'This video activity';
  if (status === 'denied') {
    return (
      <ScaledEmptyState
        icon={Lock}
        title="Not shared with you"
        subtitle={`${title} is only for the substitutes your teacher named on the share.`}
      />
    );
  }
  if (status === 'loading') {
    return <ScaledEmptyState icon={Film} title="Loading the video activity" />;
  }
  return (
    <ScaledEmptyState
      icon={Film}
      title="No video activity"
      subtitle={`${title} did not come along with the share.`}
    />
  );
};
