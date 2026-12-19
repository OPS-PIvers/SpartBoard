import type { FlashcardAssignForm } from '@/components/widgets/Flashcards/utils/flashcardAssign';
import { FLASHCARD_MODE_OPTIONS } from '@/components/widgets/Flashcards/utils/flashcardAssignOptions';

export type FlashcardsCheckValue = Omit<
  FlashcardAssignForm,
  'collectSubmission'
>;

export const formatFlashcardsModeValue = (
  value: FlashcardsCheckValue
): string =>
  value.checkMode === 'speak'
    ? 'Speak'
    : (FLASHCARD_MODE_OPTIONS.find((option) => option.value === value.checkMode)
        ?.label ?? '');
