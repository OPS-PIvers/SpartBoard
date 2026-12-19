export const MAX_STAFF_NAME = 100;

export function boundedName(raw: unknown, max = MAX_STAFF_NAME): string {
  if (typeof raw !== 'string') return '';
  const clean = raw
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [...clean].slice(0, max).join('').trim();
}
