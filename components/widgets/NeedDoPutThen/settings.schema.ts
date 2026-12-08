import React from 'react';
import { defineSettings } from '@/components/settings/schema/defineSettings';
import type {
  CustomRenderCtx,
  FieldCtx,
} from '@/components/settings/schema/types';
import type { NeedDoPutThenConfig } from '@/types';
import { SectionsField, StarterItemsField } from './redesign/settingsFields';
import {
  DoItemsField,
  NeedItemsField,
  PutItemsField,
  ThenItemsField,
} from './settingsFields';
import { MaterialsLinkField } from './redesign/MaterialsLinkField';

const renderNeedItems = (ctx: CustomRenderCtx) =>
  React.createElement(NeedItemsField, { ctx });
const renderDoItems = (ctx: CustomRenderCtx) =>
  React.createElement(DoItemsField, { ctx });
const renderPutItems = (ctx: CustomRenderCtx) =>
  React.createElement(PutItemsField, { ctx });
const renderMaterialsLink = (ctx: CustomRenderCtx) =>
  React.createElement(MaterialsLinkField, { ctx });
const renderThenItems = (ctx: CustomRenderCtx) =>
  React.createElement(ThenItemsField, { ctx });
const renderSections = (ctx: CustomRenderCtx) =>
  React.createElement(SectionsField, { ctx });
const renderStarterItems = (ctx: CustomRenderCtx) =>
  React.createElement(StarterItemsField, { ctx });

const redesignOn = (ctx: FieldCtx) =>
  ctx.canAccessFeature('need-do-put-then-redesign');
const redesignOff = (ctx: FieldCtx) => !redesignOn(ctx);

export default defineSettings<NeedDoPutThenConfig>({
  groups: [
    {
      id: 'content',
      fields: [
        // schema-gap: tileListEditor
        {
          key: 'needItems',
          type: 'custom',
          visibleWhen: redesignOff,
          savesDefault: redesignOff,
          label: 'needItems',
          searchTerms: ['whatYouNeed'],
          render: renderNeedItems,
        },
        // Redesign: the Need column can follow a Materials widget.
        {
          key: 'needItems',
          type: 'custom',
          label: 'materialsLink',
          visibleWhen: redesignOn,
          savesDefault: () => false,
          render: renderMaterialsLink,
        },
        // schema-gap: textListEditor
        {
          key: 'doItems',
          type: 'custom',
          visibleWhen: redesignOff,
          savesDefault: redesignOff,
          label: 'doItems',
          searchTerms: ['whatYouDo'],
          render: renderDoItems,
        },
        // schema-gap: tileListEditor
        {
          key: 'putItems',
          type: 'custom',
          visibleWhen: redesignOff,
          savesDefault: redesignOff,
          label: 'putItems',
          searchTerms: ['whereItGoes'],
          render: renderPutItems,
        },
        // schema-gap: tileListEditor
        {
          key: 'thenItems',
          type: 'custom',
          visibleWhen: redesignOff,
          savesDefault: redesignOff,
          label: 'thenItems',
          searchTerms: ['whatsNext'],
          render: renderThenItems,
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
          visibleWhen: redesignOn,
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
          visibleWhen: redesignOn,
          render: renderSections,
        },
      ],
    },
  ],
  styleKeys: ['fontFamily', 'fontColor', 'textSizePreset', 'cardColor'],
});
