import type { UnlockOpts } from '@/utils/unlockWarning';
import type {
  VideoActivityAssignment,
  VideoActivityResponse,
  VideoActivitySession,
} from '@/types';
import type { VideoActivityLifecycle } from '../videoActivityLifecycle';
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
  initialClass?: string;
  makeUp?: {
    run: VideoActivityAssignment;
    lifecycle: VideoActivityLifecycle;
    onClosed: () => void;
  };
}

export const VideoActivityLiveMonitor = VideoActivityMonitor;
