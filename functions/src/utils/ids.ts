const MAX_ID_LENGTH = 128;

export const isShortId = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= MAX_ID_LENGTH &&
  !value.includes('/');

const isAllowedDocId = (id: string, maxLength: number): boolean =>
  id.length > 0 &&
  id.length <= maxLength &&
  !id.includes('/') &&
  id !== '.' &&
  id !== '..' &&
  !/^__.*__$/.test(id);

export const isDocumentId = (value: unknown): value is string =>
  typeof value === 'string' && isAllowedDocId(value, 1500);

export const isDocId = (id: string): boolean => isAllowedDocId(id, 256);
