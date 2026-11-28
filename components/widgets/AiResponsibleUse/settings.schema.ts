import { defineSettings } from '@/components/settings/schema/defineSettings';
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
      ],
    },
  ],
});
