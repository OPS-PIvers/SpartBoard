import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { migrateQuizMetadataShape } from '@/utils/quizSyncMigration';
import type {
  QuestionBankSyncLinkage,
  QuizMetadataSyncLinkage,
  VideoActivityMetadataSyncLinkage,
} from '@/types';

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {};

const isId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

export const quizSyncOf = (
  data: unknown
): QuizMetadataSyncLinkage | undefined => migrateQuizMetadataShape(data).sync;

export const bankSyncOf = (
  data: unknown
): QuestionBankSyncLinkage | undefined => {
  const { groupId, plcIds } = record(record(data).sync);
  return isId(groupId) && Array.isArray(plcIds)
    ? { groupId, plcIds: plcIds.filter(isId) }
    : undefined;
};

export const videoSyncOf = (
  data: unknown
): VideoActivityMetadataSyncLinkage | undefined => {
  const { groupId, lastSyncedVersion } = record(record(data).sync);
  return isId(groupId) && typeof lastSyncedVersion === 'number'
    ? { groupId, lastSyncedVersion }
    : undefined;
};

export function withFreshSync<S, T extends { id: string; sync?: S }>(
  uid: string,
  collectionName: string,
  items: readonly T[],
  syncOf: (data: unknown) => S | undefined
): Promise<T[]> {
  return Promise.all(
    items.map(async (item) => {
      const snap = await getDoc(doc(db, 'users', uid, collectionName, item.id));
      return snap.exists() ? { ...item, sync: syncOf(snap.data()) } : item;
    })
  );
}
