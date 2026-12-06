import React from 'react';
import { defineSettings } from '@/components/settings/schema/defineSettings';
import type {
  CustomRenderCtx,
  FieldCtx,
} from '@/components/settings/schema/types';
import type { RandomConfig } from '@/types';
import { splitPastedNames } from '@/utils/rosterNameLists';
import {
  RandomGroupCountField,
  RandomRosterActionsField,
  RandomSendToProjectsField,
  RandomSendToStationsField,
  RandomLockedGroupsField,
  RandomSaveAsClassGroupsField,
  RandomNamesFromStationsField,
} from './settingsFields';
import { hiddenWithConnections } from '@/components/settings/schema/hiddenWithConnections';

const mode = (ctx: FieldCtx) => ctx.config.mode ?? 'single';
const isMode = (value: string) => (ctx: FieldCtx) => mode(ctx) === value;
// While names follow a connected Stations widget, the name source fields would only be overwritten.
const followsStations = (ctx: FieldCtx) =>
  ctx.followLeader?.type === 'stations';
const ownsNames = (ctx: FieldCtx) => !followsStations(ctx);
const isCustomRoster = (ctx: FieldCtx) =>
  ownsNames(ctx) && ctx.config.rosterMode === 'custom';
// The permission half of the gate; the org-wide switch is a Firestore read, so
// the fields themselves check it (see settingsFields.tsx). Keeping the switch
// out of here keeps a live listener out of every settings panel.
const rosterGroupsPermitted = (ctx: FieldCtx) =>
  ctx.canAccessFeature('roster-groups');

const renderHomeGroups = (ctx: CustomRenderCtx) =>
  React.createElement(RandomGroupCountField, { ctx, kind: 'home' });
const renderExpertGroups = (ctx: CustomRenderCtx) =>
  React.createElement(RandomGroupCountField, { ctx, kind: 'expert' });
const renderGroupCount = (ctx: CustomRenderCtx) =>
  React.createElement(RandomGroupCountField, { ctx, kind: 'groups' });
const renderRosterActions = (ctx: CustomRenderCtx) =>
  React.createElement(RandomRosterActionsField, { ctx });
const renderSendToStations = (ctx: CustomRenderCtx) =>
  React.createElement(RandomSendToStationsField, { ctx });
const renderSendToProjects = (ctx: CustomRenderCtx) =>
  React.createElement(RandomSendToProjectsField, { ctx });
const renderLockedGroups = (ctx: CustomRenderCtx) =>
  React.createElement(RandomLockedGroupsField, { ctx });
const renderSaveAsClassGroups = (ctx: CustomRenderCtx) =>
  React.createElement(RandomSaveAsClassGroupsField, { ctx });
const renderNamesFromStations = (ctx: CustomRenderCtx) =>
  React.createElement(RandomNamesFromStationsField, { ctx });

export default defineSettings<RandomConfig>({
  groups: [
    {
      id: 'content',
      fields: [
        {
          key: 'rosterMode',
          type: 'rosterPicker',
          label: 'rosterSource',
          visibleWhen: ownsNames,
        },
        // schema-gap: connectedNameSource
        {
          key: 'rosterMode',
          type: 'custom',
          label: 'rosterSource',
          visibleWhen: followsStations,
          render: renderNamesFromStations,
        },
        {
          key: 'firstNames',
          type: 'textarea',
          label: 'firstNames',
          placeholder: 'firstNamesPlaceholder',
          rows: 8,
          visibleWhen: isCustomRoster,
          pasteToPatch: (paste) => {
            const lastNames = paste.ctx.config.lastNames;
            return splitPastedNames({
              pasted: paste.pasted,
              value: paste.value,
              lastNames: typeof lastNames === 'string' ? lastNames : '',
              selectionStart: paste.selectionStart,
              selectionEnd: paste.selectionEnd,
            });
          },
        },
        {
          key: 'lastNames',
          type: 'textarea',
          label: 'lastNames',
          placeholder: 'lastNamesPlaceholder',
          rows: 8,
          visibleWhen: isCustomRoster,
        },
        // schema-gap: rosterImportAndClearActions
        {
          key: 'remainingStudents',
          type: 'custom',
          label: 'customRosterActions',
          searchTerms: ['importClass', 'clearNames'],
          visibleWhen: isCustomRoster,
          render: renderRosterActions,
        },
      ],
    },
    {
      id: 'behavior',
      fields: [
        {
          key: 'mode',
          type: 'segmented',
          label: 'operationMode',
          toPatch: (value) => ({
            mode: value,
            lastResult: null,
            jigsawHomeGroups: null,
            jigsawExpertGroups: null,
            jigsawView: 'home',
          }),
          options: [
            { value: 'single', label: 'pickOne' },
            { value: 'shuffle', label: 'shuffle' },
            { value: 'groups', label: 'groups' },
            { value: 'jigsaw', label: 'jigsaw' },
          ],
        },
        {
          key: 'nameFormat',
          type: 'select',
          label: 'nameFormat',
          visibleWhen: (ctx) => ctx.canAccessFeature('group-maker-looks'),
          readValue: (ctx) => ctx.config.nameFormat ?? 'first-last',
          options: [
            { value: 'first-last', label: 'nameFirstLast' },
            { value: 'last-first', label: 'nameLastFirst' },
            { value: 'first-initial', label: 'nameFirstInitial' },
            { value: 'last-initial', label: 'nameLastInitial' },
            { value: 'first', label: 'nameFirst' },
          ],
        },
        {
          key: 'soundEnabled',
          type: 'toggle',
          label: 'soundEffects',
        },
        {
          key: 'autoStartTimer',
          type: 'partnerWidget',
          label: 'autoStartTimer',
          partner: 'time-tool',
          visibleWhen: (ctx) =>
            isMode('single')(ctx) && hiddenWithConnections(ctx),
          control: {
            key: 'autoStartTimer',
            type: 'toggle',
            label: 'autoStartTimer',
          },
        },
        {
          key: 'visualStyle',
          type: 'segmented',
          label: 'animationStyle',
          visibleWhen: isMode('single'),
          options: [
            { value: 'flash', label: 'styleStandard' },
            { value: 'wheel', label: 'styleWheel' },
            { value: 'slots', label: 'styleSlots' },
          ],
        },
        {
          key: 'groupingMode',
          type: 'segmented',
          label: 'groupBy',
          visibleWhen: isMode('groups'),
          readValue: (ctx) => ctx.config.groupingMode ?? 'size',
          options: [
            { value: 'size', label: 'groupBySize' },
            { value: 'count', label: 'groupByCount' },
          ],
        },
        {
          key: 'groupSize',
          type: 'slider',
          label: 'groupSize',
          min: 2,
          max: 20,
          step: 1,
          readValue: (ctx) => ctx.config.groupSize ?? 3,
          visibleWhen: (ctx) =>
            isMode('groups')(ctx) &&
            (ctx.config.groupingMode ?? 'size') === 'size',
        },
        // schema-gap: rosterDerivedSlider
        {
          key: 'numGroups',
          type: 'custom',
          label: 'groupCount',
          visibleWhen: (ctx) =>
            isMode('groups')(ctx) && ctx.config.groupingMode === 'count',
          render: renderGroupCount,
        },
        {
          key: 'avoidRecentPartners',
          type: 'toggle',
          label: 'avoidRecentPartners',
          help: 'avoidRecentPartnersHelp',
          visibleWhen: isMode('groups'),
          toPatch: (value) => ({
            avoidRecentPartners: value,
            ...(value !== true && { recentGroupings: [] }),
          }),
        },
        // schema-gap: rosterDerivedSlider
        {
          key: 'numHomeGroups',
          type: 'custom',
          label: 'homeGroupCount',
          visibleWhen: isMode('jigsaw'),
          render: renderHomeGroups,
        },
        // schema-gap: siblingDerivedSlider
        {
          key: 'numExpertGroups',
          type: 'custom',
          label: 'expertGroupCount',
          visibleWhen: isMode('jigsaw'),
          render: renderExpertGroups,
        },
        // schema-gap: rosterGroupMultiSelect
        {
          key: 'lockedRosterGroupIds',
          type: 'custom',
          label: 'lockedGroups',
          visibleWhen: (ctx) =>
            rosterGroupsPermitted(ctx) &&
            !isCustomRoster(ctx) &&
            (isMode('groups')(ctx) || isMode('jigsaw')(ctx)),
          render: renderLockedGroups,
        },
        {
          key: 'lastResult',
          type: 'custom',
          label: 'saveAsClassGroups',
          visibleWhen: (ctx) =>
            rosterGroupsPermitted(ctx) &&
            !isCustomRoster(ctx) &&
            isMode('groups')(ctx),
          render: renderSaveAsClassGroups,
        },
        // schema-gap: partnerAction
        {
          key: 'lastResult',
          type: 'custom',
          label: 'sendToStations',
          searchTerms: ['stations'],
          visibleWhen: (ctx) => isMode('groups')(ctx) && ownsNames(ctx),
          render: renderSendToStations,
        },
        // schema-gap: partnerAction
        {
          key: 'lastResult',
          type: 'custom',
          label: 'sendToProjects',
          searchTerms: ['projects'],
          visibleWhen: isMode('groups'),
          render: renderSendToProjects,
        },
      ],
    },
    {
      id: 'display',
      fields: [
        {
          key: 'rowStyle',
          type: 'segmented',
          label: 'rowStyle',
          visibleWhen: isMode('shuffle'),
          readValue: (ctx) => ctx.config.rowStyle ?? 'cards',
          options: [
            { value: 'cards', label: 'rowCards' },
            { value: 'lines', label: 'rowLines' },
          ],
        },
        {
          key: 'cardColor',
          type: 'surfaceColor',
          label: 'style.cardColor',
          opacityKey: 'cardOpacity',
          readValue: (ctx) => ctx.config.cardColor ?? '#ffffff',
          visibleWhen: isMode('shuffle'),
        },
        {
          key: 'fontColor',
          type: 'color',
          label: 'style.fontColor',
          readValue: (ctx) => ctx.config.fontColor ?? '#1e293b',
          visibleWhen: isMode('shuffle'),
        },
      ],
    },
  ],
});
