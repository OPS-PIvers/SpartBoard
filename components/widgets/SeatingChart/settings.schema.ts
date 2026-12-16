import React from 'react';
import { defineSettings } from '@/components/settings/schema/defineSettings';
import type {
  CustomRenderCtx,
  FieldCtx,
} from '@/components/settings/schema/types';
import type { SeatingChartConfig } from '@/types';
import { SeatingChartActionsField } from './settingsFields';
import { detachPlan } from './seatingPlans';

// The new seating chart takes class rosters only, so student names stay in Drive.
const classOnly = (ctx: FieldCtx) => ctx.canAccessFeature('seating-chart-v2');
const isCustomRoster = (ctx: FieldCtx) =>
  ctx.config.rosterMode === 'custom' && !classOnly(ctx);

const renderActions = (ctx: CustomRenderCtx) =>
  React.createElement(SeatingChartActionsField, { ctx });

export default defineSettings<SeatingChartConfig>({
  groups: [
    {
      id: 'content',
      fields: [
        {
          key: 'rosterMode',
          type: 'rosterPicker',
          label: 'rosterMode',
          classOnlyWhen: classOnly,
          // The new chart picks its class in its own header.
          visibleWhen: (ctx) => !classOnly(ctx),
          // Seats change meaning with the roster, so the plan on screen is saved and let go.
          toPatch: (value, ctx) => ({
            ...detachPlan(ctx.config as unknown as SeatingChartConfig),
            rosterMode: value,
          }),
        },
        {
          key: 'names',
          type: 'textarea',
          label: 'customRoster',
          placeholder: 'customRosterPlaceholder',
          rows: 8,
          readValue: (ctx) => ctx.config.names ?? '',
          visibleWhen: isCustomRoster,
        },
        // schema-gap: seatingChartResetActions
        {
          key: 'furniture',
          type: 'custom',
          label: 'actions',
          searchTerms: ['clearAssignments', 'clearFurniture'],
          render: renderActions,
          // The new chart has Clear seats and Clear room in its own panels.
          visibleWhen: (ctx) => !classOnly(ctx),
        },
      ],
    },
  ],
});
