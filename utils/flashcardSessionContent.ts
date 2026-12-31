import type { FlashcardSession } from '@/types';

export const FC_CONTENT_COLLECTION = 'content';
export const FC_RECEIPTS_COLLECTION = 'receipts';
export const FC_CONTENT_DOC = 'cards';

export type FlashcardSessionContent = Pick<FlashcardSession, 'cards'>;

export function mergeFlashcardSessionContent<T extends FlashcardSession>(
  session: T,
  content: FlashcardSessionContent | null
): T {
  if (!session.cardsInContent || !content) return session;
  return {
    ...session,
    cards: Array.isArray(content.cards) ? content.cards : [],
  };
}
