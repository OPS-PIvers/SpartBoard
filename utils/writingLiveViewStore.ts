import { liveViewStore } from '@/utils/liveViewStore';

export const {
  stamp: stampWritingLiveView,
  clear: clearWritingLiveView,
  nudge: sendWritingNudge,
} = liveViewStore('writing_assignment_sessions');
