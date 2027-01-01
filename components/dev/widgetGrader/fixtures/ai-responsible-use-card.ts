import { defineFixtures } from './types';
import { STRESS } from './stress';

export const aiResponsibleUseCardFixtures =
  defineFixtures<'ai-responsible-use-card'>({
    empty: { config: { kind: 'term', refId: '' } },
    typical: { config: { kind: 'question', refId: 'intent-2' } },
    stress: {
      config: {
        kind: 'question',
        refId: 'custom',
        snapshot: {
          title: STRESS.title,
          body: STRESS.maxText(300),
          color: '#A8C2C4',
        },
      },
    },
  });
