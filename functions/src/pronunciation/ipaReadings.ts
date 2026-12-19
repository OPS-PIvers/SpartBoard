import type { SpeakDialect } from './types';

export type SpeakIpaOverride = Partial<Record<SpeakDialect, string>>;

export const MAX_IPA_READINGS = 4;
export const IPA_READING_SEPARATOR = '|';

export const ipaReadingsOf = (value: unknown): string[] =>
  typeof value === 'string' ? value.split(IPA_READING_SEPARATOR) : [];

export const filledIpaReadings = (value: unknown): string[] =>
  ipaReadingsOf(value)
    .map((v) => v.trim())
    .filter((v) => v !== '');

export const ipaValueOf = (readings: readonly string[]): string | undefined =>
  readings.length === 0 ? undefined : readings.join(IPA_READING_SEPARATOR);
