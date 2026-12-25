export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const asRecord = (value: unknown): Record<string, unknown> =>
  isRecord(value) ? value : {};

export const objectOrEmpty = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {};

export const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

export const finiteOrNull = (value: unknown): number | null =>
  isFiniteNumber(value) ? value : null;

export const finiteOrZero = (value: unknown): number =>
  isFiniteNumber(value) ? value : 0;

export const asString = (value: unknown): string =>
  typeof value === 'string' ? value : '';

export const stringsIn = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];

export const nonEmptyStringsIn = (value: unknown): string[] =>
  stringsIn(value).filter((item) => item.length > 0);

export function toMillis(value: unknown): number {
  if (isFiniteNumber(value)) return value;
  if (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  )
    return finiteOrZero((value as { toMillis: () => unknown }).toMillis());
  return 0;
}
