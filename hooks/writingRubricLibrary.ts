import {
  doc,
  getDoc,
  runTransaction,
  type DocumentData,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { Rubric, WritingAssignmentDefinition } from '@/types';
import { getRubricDoc, saveRubricDoc } from '@/hooks/useRubrics';
import { WRITING_ASSIGNMENTS_COLLECTION } from '@/hooks/useWritingAssignmentLibrary';
import {
  rubricExamplesByCriterion,
  stripRubricExamples,
  withRubricExamples,
} from '@/functions/src/shared/rubricExamples';
import {
  rememberReplacedRubric,
  updateLibraryRubrics,
} from '@/utils/rubricPoints';
import { WRITING_LIBRARY_FAILED } from '@/utils/writingRubricEdit';

const withTidyExamples = (rubric: Rubric): Rubric =>
  withRubricExamples(
    stripRubricExamples(rubric),
    rubricExamplesByCriterion(rubric)
  );

const itemRubric = (
  item: DocumentData | undefined,
  snapshotId: string
): Rubric | null => {
  const grading = (item as Partial<WritingAssignmentDefinition> | undefined)
    ?.grading;
  return grading?.mode === 'rubric' && grading.rubricSnapshot?.id === snapshotId
    ? withTidyExamples(grading.rubricSnapshot)
    : null;
};

interface WritingRubricSource {
  uid: string;
  sessionId: string;
  itemId: string;
  rubricId: string;
  before: Rubric;
}

const itemRefOf = (uid: string, itemId: string) =>
  doc(db, 'users', uid, WRITING_ASSIGNMENTS_COLLECTION, itemId);

const sourceOf = (sessionId: string): string => `writing/${sessionId}`;

export const rememberReplacedWritingRubric = ({
  uid,
  sessionId,
  itemId,
  rubricId,
  before,
}: WritingRubricSource): void =>
  rememberReplacedRubric(
    sourceOf(sessionId),
    [itemRefOf(uid, itemId).path, rubricId],
    withTidyExamples(before)
  );

export const saveWritingRubricToLibrary = ({
  uid,
  sessionId,
  itemId,
  rubricId,
  edited,
  before,
}: WritingRubricSource & { edited: Rubric }): Promise<{ kept: boolean }> => {
  const itemRef = itemRefOf(uid, itemId);
  const itemKey = itemRef.path;
  return updateLibraryRubrics(
    [itemKey, rubricId],
    withTidyExamples(edited),
    withTidyExamples(before),
    {
      get: async (id) => {
        if (id === itemKey)
          return itemRubric((await getDoc(itemRef)).data(), edited.id);
        const current = await getRubricDoc(uid, id);
        return current && withTidyExamples(current);
      },
      save: (next, isReplaced) => {
        if (next.id !== itemKey) return saveRubricDoc(uid, next);
        return runTransaction(db, async (tx) => {
          const current = itemRubric((await tx.get(itemRef)).data(), edited.id);
          if (!current || !isReplaced(current)) return 'kept';
          const now = Date.now();
          tx.update(itemRef, {
            'grading.rubricSnapshot': {
              ...next,
              id: edited.id,
              updatedAt: now,
            },
            updatedAt: now,
          });
          return undefined;
        });
      },
    },
    { source: sourceOf(sessionId), failed: WRITING_LIBRARY_FAILED }
  );
};
