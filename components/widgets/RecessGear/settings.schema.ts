import React from 'react';
import { defineSettings } from '@/components/settings/schema/defineSettings';
import type {
  CustomRenderCtx,
  FieldCtx,
} from '@/components/settings/schema/types';
import type { RecessGearConfig } from '@/types';
import { RecessWeatherSourceField } from './settingsFields';
import { hiddenWithConnections } from '@/components/settings/schema/hiddenWithConnections';

const defaultUseFeelsLike = (ctx: FieldCtx) => ctx.config.useFeelsLike ?? true;

const renderWeatherSource = (ctx: CustomRenderCtx) =>
  React.createElement(RecessWeatherSourceField, { ctx });

export default defineSettings<RecessGearConfig>({
  groups: [
    {
      id: 'behavior',
      fields: [
        {
          key: 'linkedWeatherWidgetId',
          type: 'partnerWidget',
          label: 'sourceWeatherWidget',
          section: 'connections',
          partner: 'weather',
          visibleWhen: hiddenWithConnections,
          control: {
            key: 'linkedWeatherWidgetId',
            type: 'custom',
            label: 'sourceWeatherWidget',
            render: renderWeatherSource,
          },
        },
        {
          key: 'useFeelsLike',
          type: 'toggle',
          label: 'useFeelsLike',
          readValue: defaultUseFeelsLike,
        },
      ],
    },
  ],
});
