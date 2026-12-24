export const normalizeUrl = (value: string) => {
  const trimmed = value.trim();
  if (trimmed === '' || /^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
};

export const toSafeLinkHref = (value: string | undefined): string | null => {
  const normalized = normalizeUrl(value ?? '');
  if (normalized === '') return null;
  try {
    const { protocol } = new URL(normalized);
    return protocol === 'http:' || protocol === 'https:' ? normalized : null;
  } catch {
    return null;
  }
};

export const isValidUrl = (url: string): boolean =>
  toSafeLinkHref(url) !== null;
