import { defineSettings } from '@/components/settings/schema/defineSettings';
import type { FieldCtx } from '@/components/settings/schema/types';
import type { DiceConfig } from '@/types';
import { DIE_SIDES } from './chance/chanceMath';

const modesOn = (ctx: FieldCtx) => ctx.canAccessFeature('dice-modes');
const modeIs = (mode: string) => (ctx: FieldCtx) =>
  modesOn(ctx) && (ctx.config.mode ?? 'dice') === mode;

export default defineSettings<DiceConfig>({
  groups: [
    {
      id: 'behavior',
      fields: [
        {
          key: 'mode',
          type: 'segmented',
          label: 'mode',
          visibleWhen: modesOn,
          options: [
            { value: 'dice', label: 'modeDice' },
            { value: 'coin', label: 'modeCoin' },
            { value: 'spinner', label: 'modeSpinner' },
            { value: 'number', label: 'modeNumber' },
          ],
        },
        {
          key: 'count',
          type: 'segmented',
          label: 'count',
          visibleWhen: (ctx) => !modesOn(ctx),
          options: [1, 2, 3, 4, 5, 6].map((value) => ({
            value,
            label: value === 1 ? 'oneDie' : `dice${value}`,
          })),
        },
        {
          key: 'sides',
          type: 'select',
          label: 'sides',
          visibleWhen: modeIs('dice'),
          options: DIE_SIDES.map((value) => ({
            value,
            label: `sides${value}`,
          })),
        },
        {
          key: 'numberMin',
          type: 'number',
          label: 'numberMin',
          min: -9999,
          max: 9999,
          visibleWhen: modeIs('number'),
        },
        {
          key: 'numberMax',
          type: 'number',
          label: 'numberMax',
          min: -9999,
          max: 9999,
          visibleWhen: modeIs('number'),
        },
        {
          key: 'showTally',
          type: 'toggle',
          label: 'showTally',
          visibleWhen: (ctx) =>
            modesOn(ctx) && (ctx.config.mode ?? 'dice') !== 'number',
        },
      ],
    },
    {
      id: 'display',
      fields: [
        {
          key: 'diceColor',
          type: 'color',
          label: 'diceColor',
          visibleWhen: (ctx) => !modesOn(ctx) || modeIs('dice')(ctx),
        },
        {
          key: 'dotColor',
          type: 'color',
          label: 'dotColor',
          visibleWhen: (ctx) => !modesOn(ctx) || modeIs('dice')(ctx),
        },
      ],
    },
  ],
});
