import { useInSubShare, useShareContent } from '@/hooks/useShareContent';
import type {
  SubShareFlashcardPayload,
  SubShareFlashcardSetView,
} from '@/types';

export interface SubShareFlashcards {
  active: boolean;
  set: SubShareFlashcardSetView | null;
  loading: boolean;
}

export function useSubShareFlashcards(
  setId: string | null | undefined
): SubShareFlashcards {
  const inShare = useInSubShare();
  const bundled = useShareContent<SubShareFlashcardPayload>(
    'flashcards',
    setId
  );
  return {
    active: inShare,
    set: bundled.payload?.set ?? null,
    loading: bundled.status === 'loading',
  };
}
