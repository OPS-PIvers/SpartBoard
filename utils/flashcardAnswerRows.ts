import {
  flashcardAnswerVariants,
  spacedSlashSwapVariants,
} from './flashcardMatch';

const ROW_SEPARATOR = /\s+\/\s+/u;
const ROWS_JOINER = ' / ';
const COMPACT_SLASH = /\p{L}\/\p{L}/u;
const HAS_LETTER = /\p{L}/u;

export const splitAnswerRows = (text: string): string[] =>
  text.split(ROWS_JOINER);

export const joinAnswerRows = (rows: readonly string[]): string =>
  rows.join(ROWS_JOINER);

const expandPart = (part: string, language: string): string[] => {
  const swaps = spacedSlashSwapVariants(part);
  if (swaps.length > 0) {
    const first = part.split(ROW_SEPARATOR)[0].trim();
    return swaps.some((swap) => swap.includes(first))
      ? swaps
      : [first, ...swaps];
  }
  return part.split(ROW_SEPARATOR).flatMap((piece) => {
    if (!COMPACT_SLASH.test(piece)) return [piece];
    const spelled = flashcardAnswerVariants(piece, language).filter(
      (variant) => !variant.includes('/')
    );
    return spelled.length > 0 ? spelled : [piece];
  });
};

export const expandAnswerRows = (text: string, language: string): string[] => {
  const rows = text
    .split(/\s*;\s*/u)
    .map((part) => part.trim())
    .filter(Boolean)
    .flatMap((part) => expandPart(part, language))
    .map((row) => row.trim())
    .filter(Boolean);
  return rows.length > 0 ? [...new Set(rows)] : [text];
};

export const hasAnswerShorthand = (text: string, language: string): boolean =>
  expandAnswerRows(text, language).length > 1;

export const answerDisplayLines = (text: string): string[] => {
  if (!ROW_SEPARATOR.test(text) || spacedSlashSwapVariants(text).length > 0) {
    return [text];
  }
  const lines = text
    .split(ROW_SEPARATOR)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.some((line) => !HAS_LETTER.test(line))) return [text];
  return lines.length > 0 ? lines : [text];
};
