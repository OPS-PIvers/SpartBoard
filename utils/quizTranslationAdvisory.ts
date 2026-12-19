import type { QuizTranslationIndexEntry } from '@/types';

export interface TranslationCoverageContext {
  index?: Record<string, QuizTranslationIndexEntry>;
  hasBankSlots?: boolean;
}

export interface UncoveredLocale {
  locale: string;
  names: string[];
}

export function isLocaleCovered(
  locale: string,
  context: TranslationCoverageContext
): boolean {
  if (context.hasBankSlots) return false;
  const entry = context.index?.[locale];
  if (!entry || entry.questionCount <= 0) return false;
  return entry.reviewedCount - entry.staleCount >= entry.questionCount;
}

export function uncoveredLocalesForTargets(
  targets: readonly { name: string; language?: string }[],
  context: TranslationCoverageContext
): UncoveredLocale[] {
  const byLocale = new Map<string, string[]>();
  for (const target of targets) {
    const locale = target.language;
    if (!locale) continue;
    if (isLocaleCovered(locale, context)) continue;
    const names = byLocale.get(locale) ?? [];
    names.push(target.name);
    byLocale.set(locale, names);
  }
  return [...byLocale.entries()]
    .map(([locale, names]) => ({ locale, names }))
    .sort((a, b) => a.locale.localeCompare(b.locale));
}

export function isNonEnglishQuizSource(language: string | undefined): boolean {
  const code = language?.trim().toLowerCase();
  return !!code && !code.startsWith('en');
}

export function newlyRequestedLocales(
  servedLocales: Iterable<string>,
  nextOverrides: Record<string, { language?: string }>,
  nameByKey?: Record<string, string>
): UncoveredLocale[] {
  const published = new Set(servedLocales);
  const byLocale = new Map<string, string[]>();
  for (const [key, override] of Object.entries(nextOverrides)) {
    const locale = override.language;
    if (!locale || published.has(locale)) continue;
    const names = byLocale.get(locale) ?? [];
    names.push(nameByKey?.[key] ?? key);
    byLocale.set(locale, names);
  }
  return [...byLocale.entries()]
    .map(([locale, names]) => ({ locale, names }))
    .sort((a, b) => a.locale.localeCompare(b.locale));
}
