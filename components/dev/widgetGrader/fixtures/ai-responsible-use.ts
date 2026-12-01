import { defineFixtures } from './types';
import { STRESS } from './stress';

export const aiResponsibleUseFixtures = defineFixtures<'ai-responsible-use'>({
  empty: { config: {} },
  typical: {
    config: {
      view: 'today',
      activeLevel: 'assisted',
      activityLabel: 'Persuasive essay draft',
    },
  },
  stress: {
    customTitle: STRESS.title,
    config: {
      view: 'questions',
      activeLevel: 'empowered',
      activityLabel: STRESS.sentence.slice(0, 80),
      featuredQuestionId: 'ownership-1',
    },
  },
});
