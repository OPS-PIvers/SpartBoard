import i18n from '@/i18n/index';

export const GL_MAX_DOC_BYTES = 900 * 1024;

const encoder = new TextEncoder();
const strBytes = (s: string): number => encoder.encode(s).length + 1;

export function estimateFirestoreBytes(value: unknown): number {
  if (value === undefined) return 0;
  if (value === null || typeof value === 'boolean') return 1;
  if (typeof value === 'number') return 8;
  if (typeof value === 'string') return strBytes(value);
  if (Array.isArray(value)) {
    return value.reduce<number>((n, v) => n + estimateFirestoreBytes(v), 0);
  }
  if (value instanceof Date) return 8;
  if (typeof value === 'object') {
    let n = 0;
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      n += strBytes(k) + estimateFirestoreBytes(v);
    }
    return n;
  }
  return 0;
}

export class SetTooLargeError extends Error {
  constructor(readonly bytes: number) {
    super(i18n.t('glData.setTooLarge'));
    this.name = 'SetTooLargeError';
  }
}

export function assertGuidedLearningDocFits(path: string, data: unknown): void {
  const bytes = strBytes(path) + 32 + estimateFirestoreBytes(data);
  if (bytes > GL_MAX_DOC_BYTES) throw new SetTooLargeError(bytes);
}
