import React from 'react';
import { defineSettings } from '@/components/settings/schema/defineSettings';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import type { NeedDoPutThenConfig } from '@/types';
import { SectionsField, StarterItemsField } from './redesign/settingsFields';
import { MaterialsLinkField } from './redesign/MaterialsLinkField';

const renderMaterialsLink = (ctx: CustomRenderCtx) =>
  React.createElement(MaterialsLinkField, { ctx });
const renderSections = (ctx: CustomRenderCtx) =>
  React.createElement(SectionsField, { ctx });
const renderStarterItems = (ctx: CustomRenderCtx) =>
  React.createElement(StarterItemsField, { ctx });

export default defineSettings<NeedDoPutThenConfig>({
  groups: [
    {
      id: 'content',
      fields: [
        // The Need column can follow a Materials widget.
        {
          key: 'needItems',
          type: 'custom',
          label: 'materialsLink',
          savesDefault: () => false,
          render: renderMaterialsLink,
        },
      ],
    },
    {
      id: 'behavior',
      fields: [
        // Own button saves these; keyed apart from the Materials row for a distinct tour anchor.
        {
          key: 'doItems',
          type: 'custom',
          label: 'starterItems',
          savesDefault: () => false,
          render: renderStarterItems,
        },
      ],
    },
    {
      id: 'display',
      fields: [
        {
          key: 'sections',
          type: 'custom',
          label: 'columns',
          searchTerms: ['showTitle', 'sectionColor'],
          render: renderSections,
        },
      ],
    },
  ],
  styleKeys: ['fontFamily', 'fontColor', 'textSizePreset', 'cardColor'],
});
