import type { UnlockOpts } from '@/utils/unlockWarning';
import type { VideoActivityResponse, VideoActivitySession } from '@/types';
import { VideoActivityMonitor } from './monitor/VideoActivityMonitor';

export interface VideoActivityLiveMonitorProps {
  session: VideoActivitySession;
  responses: VideoActivityResponse[];
  onEnd: () => Promise<void>;
  onPause?: () => Promise<void>;
  onResume?: () => Promise<void>;
  onUnlockStudent?: (
    sessionId: string,
    responseKey: string,
    opts?: UnlockOpts
  ) => Promise<void>;
  onBack?: () => void;
  onEditSettings?: () => void;
  pageViews?: React.ReactNode;
}

export const VideoActivityLiveMonitor = VideoActivityMonitor;
