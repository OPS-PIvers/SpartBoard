import type { FlashcardCard } from '@/types';
import { stableStringify } from '@/utils/stableStringify';

const speakable = (card: FlashcardCard): boolean =>
  (card.speak?.refs ?? []).some(
    (ref) => Array.isArray(ref.tokens) && ref.tokens.length > 0
  );

const sameCard = (a: FlashcardCard, b: FlashcardCard): boolean =>
  stableStringify(a) === stableStringify(b);

const side = (text: string): string => text.trim().toLowerCase();
const notAFix = (old: FlashcardCard, fixed: FlashcardCard): boolean =>
  (side(old.term) !== '' && side(fixed.term) === '') ||
  (side(old.definition) !== '' && side(fixed.definition) === '') ||
  (side(fixed.term) !== side(old.term) &&
    side(old.term) !== side(old.definition) &&
    (side(fixed.term) === side(old.definition) ||
      side(fixed.definition) === side(old.term)));

export const fixedCheckCards = (
  checkCards: FlashcardCard[],
  setCards: FlashcardCard[],
  speakStamped: boolean
): FlashcardCard[] | null => {
  const byId = new Map(setCards.map((card) => [card.id, card]));
  let changed = false;
  const next = checkCards.map((old) => {
    const fixed = byId.get(old.id);
    if (!fixed) return old;
    if (notAFix(old, fixed)) return old;
    const { speak, ...text } = fixed;
    let card: FlashcardCard = speakStamped && speak ? { ...text, speak } : text;
    if (speakStamped && speakable(card) !== speakable(old)) {
      if (fixed.term !== old.term) return old;
      card = old.speak ? { ...text, speak: old.speak } : text;
    }
    if (sameCard(card, old)) return old;
    changed = true;
    return card;
  });
  return changed ? next : null;
};
