import { defineSettings } from '@/components/settings/schema/defineSettings';
import { DEFAULT_AI_QUESTION_PHASES } from '@/config/aiResponsibleUseContent';
import { AI_ROTATE_DEFAULT_SEC } from '@/utils/aiResponsibleUse';
import type { AiResponsibleUseConfig } from '@/types';

export default defineSettings<AiResponsibleUseConfig>({
  groups: [
    {
      id: 'content',
      fields: [
        {
          key: 'activityLabel',
          type: 'text',
          label: 'activityLabel',
          placeholder: 'activityPlaceholder',
          maxLength: 80,
        },
        {
          key: 'customTerms',
          type: 'list',
          label: 'customTerms',
          addLabel: 'addTerm',
          maxRows: 30,
          row: {
            createRow: () => ({
              id: crypto.randomUUID(),
              term: '',
              definition: '',
            }),
            fields: [
              { key: 'term', type: 'text', label: 'term', maxLength: 60 },
              {
                key: 'definition',
                type: 'textarea',
                label: 'definition',
                rows: 2,
                maxLength: 300,
              },
            ],
          },
        },
        {
          key: 'customQuestions',
          type: 'list',
          label: 'customQuestions',
          addLabel: 'addQuestion',
          maxRows: 30,
          row: {
            createRow: () => ({
              id: crypto.randomUUID(),
              phaseId: DEFAULT_AI_QUESTION_PHASES[0].id,
              text: '',
            }),
            fields: [
              {
                key: 'phaseId',
                type: 'select',
                label: 'phase',
                options: DEFAULT_AI_QUESTION_PHASES.map((p) => ({
                  value: p.id,
                  label: p.title,
                })),
              },
              {
                key: 'text',
                type: 'textarea',
                label: 'question',
                rows: 2,
                maxLength: 300,
              },
            ],
          },
        },
      ],
    },
    {
      id: 'behavior',
      fields: [
        {
          key: 'rotateIntervalSec',
          type: 'select',
          label: 'rotateInterval',
          readValue: (ctx) =>
            ctx.config.rotateIntervalSec ?? AI_ROTATE_DEFAULT_SEC,
          options: [
            { value: 30, label: 'rotate30s' },
            { value: 60, label: 'rotate1m' },
            { value: 120, label: 'rotate2m' },
            { value: 300, label: 'rotate5m' },
            { value: 600, label: 'rotate10m' },
          ],
        },
      ],
    },
  ],
});
