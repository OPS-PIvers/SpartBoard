import type { TourAnchorId } from './tourAnchors';

export const tourAttr = (
  id: TourAnchorId,
  widgetId?: string,
  widgetType?: string
) => ({
  'data-tour': id,
  ...(widgetId ? { 'data-tour-widget': widgetId } : {}),
  ...(widgetType ? { 'data-tour-widget-type': widgetType } : {}),
});

export type TourAnchorAttrs = Partial<
  Record<
    | 'data-tour'
    | 'data-tour-widget'
    | 'data-tour-widget-type'
    | 'data-tour-field'
    | 'data-tour-alias',
    string
  >
>;

export const tourAliasAttr = (id: TourAnchorId, key: string) => ({
  'data-tour-alias': `${id}#${key}`,
});

export const tourTypeAttr = (id: TourAnchorId, widgetType: string) => ({
  'data-tour': id,
  'data-tour-widget-type': widgetType,
});

export const tourFieldAttr = (
  id: TourAnchorId,
  widgetType: string,
  fieldKey: string
) => ({
  'data-tour': id,
  'data-tour-widget-type': widgetType,
  'data-tour-field': fieldKey,
});
