import type { LibraryBadgeTone } from './types';

export const isExceptionTone = (tone: LibraryBadgeTone): boolean =>
  tone === 'warn' || tone === 'danger';
