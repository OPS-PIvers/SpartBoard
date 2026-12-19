import { useEffect, useState } from 'react';
import { deleteField, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db, isConfigured } from '@/config/firebase';
import { logError } from '@/utils/logError';
import type { TourPlaytest, TourReview, TourReviewNote } from '@/types';

const reviewRef = (setId: string) =>
  doc(db, 'building_guided_learning', setId, 'review', 'current');

export function useTourReview(setId: string): TourReview | null {
  const [review, setReview] = useState<{
    setId: string;
    value: TourReview;
  } | null>(null);
  useEffect(() => {
    if (!isConfigured || !setId) return;
    return onSnapshot(
      reviewRef(setId),
      (snap) =>
        setReview({
          setId,
          value: (snap.data() as TourReview | undefined) ?? {},
        }),
      (err) => logError('tourReview.listen', err, { setId })
    );
  }, [setId]);
  return review?.setId === setId ? review.value : null;
}

export const saveTourNote = (
  setId: string,
  target: string,
  note: TourReviewNote | undefined
): Promise<void> =>
  setDoc(
    reviewRef(setId),
    target === 'tour'
      ? { tourNote: note ?? deleteField() }
      : { stepNotes: { [target]: note ?? deleteField() } },
    { merge: true }
  );

export const saveTourPlaytest = (
  setId: string,
  playtest: TourPlaytest
): Promise<void> => setDoc(reviewRef(setId), { playtest }, { merge: true });
