import { defineFixtures } from './types';
import { STRESS } from './stress';
import { QUIZ_STRESS_DOCS, QUIZ_TYPICAL_DOCS } from './assignmentLibraries';

export const quizFixtures = defineFixtures<'quiz'>({
  empty: { config: {} },
  typical: {
    firestoreDocs: QUIZ_TYPICAL_DOCS,
    config: {
      view: 'manager',
      managerTab: 'active',
      libraryViewMode: 'list',
    },
  },
  stress: {
    customTitle: STRESS.title,
    firestoreDocs: QUIZ_STRESS_DOCS,
    config: {
      view: 'manager',
      managerTab: 'library',
      selectedQuizTitle: STRESS.title,
      teacherName: STRESS.title,
      periodNames: [STRESS.word, STRESS.title],
    },
  },
});
