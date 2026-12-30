import type { FlashcardMode, FlashcardSide, FlashcardTestType } from '@/types';

export const FLASHCARD_MODE_OPTIONS: Array<{
  value: FlashcardMode;
  label: string;
}> = [
  { value: 'flashcards', label: 'Flashcards' },
  { value: 'write', label: 'Write' },
  { value: 'test', label: 'Test' },
];

export const FLASHCARD_SIDE_OPTIONS: Array<{
  value: FlashcardSide;
  label: string;
}> = [
  { value: 'term', label: 'Term' },
  { value: 'definition', label: 'Definition' },
];

export const FLASHCARD_TEST_TYPE_OPTIONS: Array<{
  value: FlashcardTestType;
  label: string;
}> = [
  { value: 'mc', label: 'Multiple choice' },
  { value: 'fib', label: 'Fill in the blank' },
  { value: 'matching', label: 'Matching' },
];

export const flashcardTestTypeOptions = (matchingAvailable: boolean) =>
  matchingAvailable
    ? FLASHCARD_TEST_TYPE_OPTIONS
    : FLASHCARD_TEST_TYPE_OPTIONS.filter(
        (option) => option.value !== 'matching'
      );

export const flashcardTestTypeUnavailableTitle = (
  type: FlashcardTestType
): string =>
  type === 'matching'
    ? 'Matching needs at least 4 cards.'
    : 'Multiple choice needs at least 4 cards.';
