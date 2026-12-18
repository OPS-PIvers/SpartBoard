import type { TourSurfaceMap } from './types';

export const SURFACES: TourSurfaceMap = {
  'student-video.page': {
    label: 'Video Activity student page (join, video, questions, finished)',
    kind: 'page',
    url: '/activity/{sessionId}',
    needs: ['live-session'],
    files: ['components/videoActivity/'],
  },
};
