import type { CSSProperties } from 'react';
import {
  cleanAgendaAspect,
  type CourseAgenda,
} from '@/functions/src/shared/course';

export const DEFAULT_AGENDA_ASPECT = 16 / 9;
const PREVIEW_CHROME_PX = 38;
const PREVIEW_INSET_PX = 2;

export function agendaAspect(
  agenda: Pick<CourseAgenda, 'aspect'> | null | undefined
): number {
  return cleanAgendaAspect(agenda?.aspect) ?? DEFAULT_AGENDA_ASPECT;
}

export function previewFrameStyle(aspect: number): CSSProperties {
  return {
    height: `calc((100cqw - ${PREVIEW_INSET_PX}px) / ${aspect} + ${PREVIEW_CHROME_PX}px)`,
  };
}

export function previewBoxMaxWidth(aspect: number): string {
  return `calc((85vh - ${PREVIEW_CHROME_PX}px) * ${aspect} + ${PREVIEW_INSET_PX}px)`;
}

export function aspectFromPageSize(pageSize: unknown): number | null {
  if (!pageSize || typeof pageSize !== 'object') return null;
  const size = pageSize as {
    width?: { magnitude?: unknown };
    height?: { magnitude?: unknown };
  };
  const w = size.width?.magnitude;
  const h = size.height?.magnitude;
  if (typeof w !== 'number' || typeof h !== 'number' || h <= 0) return null;
  return cleanAgendaAspect(w / h);
}

export function aspectChanged(
  saved: number | undefined,
  next: number
): boolean {
  return saved === undefined || Math.abs(saved - next) > 0.002;
}
