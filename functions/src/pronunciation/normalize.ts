import type { SpeakLanguage } from './types';

const PRIMARY = 'ˈ';
const SECONDARY = 'ˌ';

export function normalizeEspeakIpa(
  ipa: string,
  language: SpeakLanguage
): string {
  let s = ipa;
  if (!s.includes(PRIMARY) && s.includes(SECONDARY))
    s = s.replace(SECONDARY, PRIMARY);
  if (language === 'de') {
    s = s.replaceAll('ʏ', 'y').replaceAll('ʊɐ', '??');
  }
  if (language === 'es') s = s.replaceAll('nf', 'mf');
  return s;
}
