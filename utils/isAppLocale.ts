import { SUPPORTED_LANGUAGES } from '@/i18n';

export function isAppLocale(code: string | undefined | null): boolean {
  return !!code && SUPPORTED_LANGUAGES.some((l) => l.code === code);
}
