import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { Rubric, WritingAssignmentDefinition } from '@/types';
import { getRubricDoc, saveRubricDoc } from '@/hooks/useRubrics';
import { WRITING_ASSIGNMENTS_COLLECTION } from '@/hooks/useWritingAssignmentLibrary';
import {
  rubricExamplesByCriterion,
  stripRubricExamples,
  withRubricExamples,
} from '@/utils/rubricExamples';
import { sameRubric, updateLibraryRubrics } from '@/utils/rubricPoints';

const withTidyExamples = (rubric: Rubric): Rubric =>
  withRubricExamples(
    stripRubricExamples(rubric),
    rubricExamplesByCriterion(rubric)
  );

export const saveWritingRubricToLibrary = ({
  uid,
  itemId,
  rubricId,
  edited,
  before,
}: {
  uid: string;
  itemId: string;
  rubricId: string;
  edited: Rubric;
  before: Rubric;
}): Promise<{ kept: boolean }> => {
  const itemRef = doc(db, 'users', uid, WRITING_ASSIGNMENTS_COLLECTION, itemId);
  const itemKey = itemRef.path;
  const itemRubric = async (): Promise<Rubric | null> => {
    const snap = await getDoc(itemRef);
    const grading = (
      snap.data() as Partial<WritingAssignmentDefinition> | undefined
    )?.grading;
    return grading?.mode === 'rubric' &&
      sameRubric(grading.rubricSnapshot, before)
      ? grading.rubricSnapshot
      : null;
  };
  return updateLibraryRubrics(
    [itemKey, rubricId],
    withTidyExamples(edited),
    withTidyExamples(before),
    {
      get: async (id) => {
        const current = await (id === itemKey
          ? itemRubric()
          : getRubricDoc(uid, id));
        return current && withTidyExamples(current);
      },
      save: (next) => {
        if (next.id !== itemKey) return saveRubricDoc(uid, next);
        const now = Date.now();
        return updateDoc(itemRef, {
          'grading.rubricSnapshot': {
            ...next,
            id: edited.id,
            updatedAt: now,
          },
          updatedAt: now,
        });
      },
    }
  );
};
