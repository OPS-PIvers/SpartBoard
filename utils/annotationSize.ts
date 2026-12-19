import type { DrawableObject, WidgetData } from '@/types';
import { scrubWidgetsPII } from '@/utils/dashboardPII';
import { getWorldBounds } from '@/utils/zoomPanMath';

export const ANNOTATION_SOFT_LIMIT_BYTES = 300_000;
export const ANNOTATION_HARD_LIMIT_BYTES = 600_000;
export const DASHBOARD_DOC_BUDGET_BYTES = 850_000;
export const DASHBOARD_DOC_SOFT_LIMIT_BYTES = 680_000;

export const estimateJsonBytes = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value ?? null)).length;

export const estimateAnnotationBytes = (objects: DrawableObject[]): number =>
  estimateJsonBytes(objects);

export const estimateWidgetBytes = (
  widgets: WidgetData[] | undefined
): number => estimateJsonBytes(scrubWidgetsPII(widgets ?? []));

export type AnnotationCapReason = 'ink' | 'document';

export const getAnnotationCapReason = (
  inkBytes: number,
  widgetBytes: number
): AnnotationCapReason | null => {
  if (inkBytes > ANNOTATION_HARD_LIMIT_BYTES) return 'ink';
  if (inkBytes + widgetBytes > DASHBOARD_DOC_BUDGET_BYTES) return 'document';
  return null;
};

export type AnnotationSoftWarning = 'ink' | 'document';

export const getAnnotationSoftWarning = (
  currentInkBytes: number,
  nextInkBytes: number,
  widgetBytes: number
): AnnotationSoftWarning | null => {
  if (
    nextInkBytes > ANNOTATION_SOFT_LIMIT_BYTES &&
    currentInkBytes <= ANNOTATION_SOFT_LIMIT_BYTES
  ) {
    return 'ink';
  }
  if (
    nextInkBytes + widgetBytes > DASHBOARD_DOC_SOFT_LIMIT_BYTES &&
    currentInkBytes + widgetBytes <= DASHBOARD_DOC_SOFT_LIMIT_BYTES
  ) {
    return 'document';
  }
  return null;
};

export interface AnnotationCanvasRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const getAnnotationWorldRect = (
  vw: number,
  vh: number
): AnnotationCanvasRect => {
  const b = getWorldBounds(vw, vh);
  return {
    left: b.minX,
    top: b.minY,
    width: b.maxX - b.minX,
    height: b.maxY - b.minY,
  };
};
