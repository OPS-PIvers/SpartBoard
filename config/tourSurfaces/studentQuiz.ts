import type { TourSurfaceMap } from './types';

export const SURFACES: TourSurfaceMap = {
  'student-quiz.page': {
    label: 'Quiz student app: join, questions, review and results (URL /quiz)',
    kind: 'page',
    url: '/quiz',
    files: ['components/quiz/'],
  },
};
