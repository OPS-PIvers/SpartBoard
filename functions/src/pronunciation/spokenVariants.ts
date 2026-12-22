import {
  expandSlashWords,
  parseFlashcardAnswerVariants,
  spacedSlashSwapVariants,
} from '../flashcardMatch';

export const MAX_SPOKEN_WORDS = 4;
export const MAX_SPOKEN_VARIANTS = 4;

export interface SpokenVariants {
  texts: string[];
  tooManyWords: boolean;
}

const UNSPLIT_SLASH = /(?<=\p{L})\/(?=\p{L})/gu;
const isWord = (w: string) => /[\p{L}\p{N}]/u.test(w);
const wordCount = (text: string) => text.split(' ').filter(isWord).length;

export function spokenVariants(
  term: string,
  language?: string
): SpokenVariants {
  const spanish = language === 'es';
  const texts: string[] = [];
  let tooManyWords = false;
  const listed = [
    ...parseFlashcardAnswerVariants(term),
    ...spacedSlashSwapVariants(term),
  ];
  for (const variant of listed) {
    const cleaned = variant
      .replace(/\.{2,}|…/gu, ' ')
      .split(/\s+/u)
      .filter(isWord)
      .join(' ');
    for (const text of expandSlashWords(cleaned, spanish)) {
      const spoken = text.replace(UNSPLIT_SLASH, ' ');
      const words = wordCount(spoken);
      if (words === 0) continue;
      if (words > MAX_SPOKEN_WORDS) {
        tooManyWords = true;
        continue;
      }
      if (!texts.includes(spoken)) texts.push(spoken);
    }
  }
  return { texts: texts.slice(0, MAX_SPOKEN_VARIANTS), tooManyWords };
}

export const firstVariant = (term: string): string =>
  parseFlashcardAnswerVariants(term)[0] ?? '';
