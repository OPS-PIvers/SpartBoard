import type { FlashcardSet } from '@/types';
import { withoutClaudeReview } from '@/utils/claudeReview';
import { flashcardImageFields } from '@/utils/flashcardImageUrls';

const speakFitsLanguage = (
  speak: NonNullable<FlashcardSet['cards'][number]['speak']>,
  termLanguage: string
): boolean => {
  const primary = termLanguage.trim().split(/[-_]/)[0].toLowerCase();
  return speak.refs.every((ref) => ref.dialect.split('-')[0] === primary);
};

export const normalizeFlashcardSet = ({
  targets,
  ...set
}: FlashcardSet): FlashcardSet => ({
  ...withoutClaudeReview(set),
  ...(targets && targets.length > 0 ? { targets } : {}),
  title: set.title.trim(),
  description: set.description?.trim() ?? '',
  termLanguage: set.termLanguage.trim() || 'en-US',
  definitionLanguage: set.definitionLanguage.trim() || 'en-US',
  cards: set.cards.slice(0, 500).map((card) => ({
    id: card.id,
    term: card.term.slice(0, 500),
    definition: card.definition.slice(0, 1000),
    ...flashcardImageFields(card),
    ...(card.speak && speakFitsLanguage(card.speak, set.termLanguage)
      ? { speak: card.speak }
      : {}),
  })),
  folderId: set.folderId ?? null,
  updatedAt: Date.now(),
});
