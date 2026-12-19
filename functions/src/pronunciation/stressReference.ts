import type { SpeakLanguage } from './types';

export interface StressReading {
  syllableCount: number;
  primary: number[];
}

export interface StressDerivation {
  stress: number[];
  flagged: boolean;
}

const dedupe = (xs: number[]): number[] =>
  [...new Set(xs)].sort((a, b) => a - b);
const toZeroBased = (xs: number[]): number[] => dedupe(xs).map((i) => i - 1);

export function deriveStress(
  language: SpeakLanguage,
  espeak: StressReading,
  crossCheck?: StressReading | null
): StressDerivation {
  const n = espeak.syllableCount;
  if (n <= 1) return { stress: n === 1 ? [0] : [], flagged: false };
  if (espeak.primary.length > 1)
    return { stress: toZeroBased(espeak.primary), flagged: language !== 'es' };
  if (espeak.primary.length === 0) return { stress: [], flagged: false };
  const primary = espeak.primary[0];
  if (!crossCheck || crossCheck.syllableCount !== n)
    return { stress: [primary - 1], flagged: false };
  const cc = dedupe(crossCheck.primary).filter((i) => i >= 1 && i <= n);
  if (cc.length === 0 || (cc.length === 1 && cc[0] === primary))
    return { stress: [primary - 1], flagged: false };
  return { stress: toZeroBased([primary, ...cc]), flagged: true };
}

const STRONG = new Set([...'aeoáéó']);
const WEAK = new Set([...'iuíúü']);
const ACCENTED = new Set([...'áéíóú']);

export function spanishSpellingStress(word: string): StressReading | null {
  const w = [...word.normalize('NFC').toLowerCase()];
  const nuclei: boolean[] = [];
  let i = 0;
  while (i < w.length) {
    if (!STRONG.has(w[i]) && !WEAK.has(w[i])) {
      i++;
      continue;
    }
    let j = i;
    let accent = ACCENTED.has(w[i]);
    while (j + 1 < w.length && (STRONG.has(w[j + 1]) || WEAK.has(w[j + 1]))) {
      const a = w[j];
      const b = w[j + 1];
      if (b === 'í' || b === 'ú' || a === 'í' || a === 'ú') break;
      if (STRONG.has(a) && STRONG.has(b)) break;
      j++;
      if (ACCENTED.has(w[j])) accent = true;
    }
    nuclei.push(accent);
    i = j + 1;
  }
  if (nuclei.length === 0) return null;
  const accented = nuclei.indexOf(true);
  if (accented >= 0)
    return { syllableCount: nuclei.length, primary: [accented + 1] };
  if (nuclei.length === 1) return { syllableCount: 1, primary: [1] };
  const last = w[w.length - 1];
  const penultimate = 'aeiouáéíóúns'.includes(last);
  return {
    syllableCount: nuclei.length,
    primary: [penultimate ? nuclei.length - 1 : nuclei.length],
  };
}
