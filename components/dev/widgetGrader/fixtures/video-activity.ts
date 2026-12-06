import { defineFixtures } from './types';
import { STRESS } from './stress';
import { VIDEO_STRESS_DOCS, VIDEO_TYPICAL_DOCS } from './assignmentLibraries';

// The library reads Firestore, so Typical and Stress seed activities and open assignments.
export const videoActivityFixtures = defineFixtures<'video-activity'>({
  empty: {
    config: {
      view: 'manager',
      selectedActivityId: null,
      selectedActivityTitle: null,
      resultsSessionId: null,
    },
  },
  typical: {
    firestoreDocs: VIDEO_TYPICAL_DOCS,
    config: {
      view: 'manager',
      selectedActivityId: null,
      selectedActivityTitle: null,
      resultsSessionId: null,
      libraryViewMode: 'grid',
      autoPlay: false,
      requireCorrectAnswer: true,
      allowSkipping: false,
    },
  },
  stress: {
    customTitle: STRESS.title,
    firestoreDocs: VIDEO_STRESS_DOCS,
    config: {
      view: 'manager',
      selectedActivityId: 'activity-stress',
      selectedActivityTitle: `${STRESS.title} ${STRESS.word}`,
      resultsSessionId: null,
      libraryViewMode: 'list',
      autoPlay: true,
      requireCorrectAnswer: true,
      allowSkipping: true,
    },
  },
});
