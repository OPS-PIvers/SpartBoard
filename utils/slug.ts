const MAX_SLUG_LENGTH = 48;
const UUID_FALLBACK_LENGTH = 24;

export const slugify = (input: string): string =>
  input
    .toLowerCase()
    .replace(/^@/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, '');

export const slugOrFallback = (input: string, prefix: string): string => {
  const base = slugify(input);
  if (base) return base;
  return (globalThis.crypto?.randomUUID?.() ?? `${prefix}-${Date.now()}`)
    .slice(0, UUID_FALLBACK_LENGTH)
    .replace(/-+$/g, '');
};
