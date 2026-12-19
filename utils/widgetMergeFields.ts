import type { WidgetData } from '@/types';

export const LAYOUT_FIELDS = [
  'xProp',
  'yProp',
  'wProp',
  'hProp',
  'aspectRatio',
  'z',
  'minimized',
  'flipped',
  'maximized',
  'groupId',
] as const;

export const STYLE_FIELDS = [
  'backgroundColor',
  'fontFamily',
  'baseTextSize',
  'transparency',
  'buildingId',
  'customTitle',
  'isPinned',
  'isLocked',
] as const;

export const INSTANCE_FIELDS = ['customTitle', 'isPinned'] as const;

export type MergeFieldKey =
  (typeof LAYOUT_FIELDS)[number] | (typeof STYLE_FIELDS)[number];

export const anyFieldChanged = (
  a: WidgetData,
  b: WidgetData,
  fields: readonly MergeFieldKey[]
): boolean => fields.some((f) => a[f] !== b[f]);
