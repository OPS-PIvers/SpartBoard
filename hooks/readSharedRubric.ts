// Reads a rubric another teacher shared, without saving it.
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { Rubric } from '@/types';
import { parseRubric } from '@/utils/rubricParse';

export const SHARED_RUBRICS_COLLECTION = 'shared_rubrics';

/** A shared rubric as a new, unsaved copy; throws when the link finds none. */
export const readSharedRubric = async (shareId: string): Promise<Rubric> => {
  const snap = await getDoc(doc(db, SHARED_RUBRICS_COLLECTION, shareId));
  if (!snap.exists()) throw new Error('Shared rubric not found');
  const shared = parseRubric(snap.data());
  if (!shared) throw new Error('Shared rubric is incomplete');
  const now = Date.now();
  return { ...shared, id: crypto.randomUUID(), createdAt: now, updatedAt: now };
};
