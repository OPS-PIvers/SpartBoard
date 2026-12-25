import type { DocSegment } from '@/utils/quizDocumentImport/types';

export const joinSegments = (segments: readonly DocSegment[]): string =>
  segments.map((s) => s.text).join(' ');
