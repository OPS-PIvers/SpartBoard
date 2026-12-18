export const MAX_BACK_TRANSLATION_CHARS = 5000;

export async function backTranslationCacheKey(
  text: string,
  locale: string
): Promise<string> {
  const bytes = new TextEncoder().encode(`${locale.length}:${locale}${text}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function isBackTranslatableLocale(locale?: string): boolean {
  const tag = locale?.trim().toLowerCase() ?? '';
  if (!tag) return false;
  return tag !== 'en' && !tag.startsWith('en-');
}
