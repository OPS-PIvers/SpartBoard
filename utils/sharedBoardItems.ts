import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  boardItemPickKey,
  isBoardItemPicked,
  seedLegacyBoardItemPicks,
} from '@/utils/boardItemPicks';
import { quizHasBankSlots } from '@/utils/questionBanks';
import type {
  QuizData,
  SubShareFlashcardPayload,
  SubShareGuidedLearningView,
  SubShareNotebookPayload,
  SubShareProjectPayload,
  SubShareQuizView,
  SubShareVideoActivityView,
  VideoActivityData,
} from '@/types';
import { videoActivityPlayback } from '@/utils/videoActivityClip';

export type SharedBoardItemKind =
  | 'quiz'
  | 'videoActivity'
  | 'guidedLearning'
  | 'flashcards'
  | 'notebook'
  | 'project';

export interface SharedBoardItemDoc<T = unknown> {
  kind: SharedBoardItemKind;
  itemId: string;
  ownerUid: string;
  title: string;
  version: string;
  shareNonce?: string;
  publishedAt: number;
  payload: T;
}

export interface SharedBoardQuizPayload {
  quiz: SubShareQuizView;
  hasBankSlots: boolean;
}

export interface SharedBoardVideoActivityPayload {
  activity: SubShareVideoActivityView;
}

export interface SharedBoardGuidedLearningPayload {
  set: SubShareGuidedLearningView;
}

export type SharedBoardFlashcardPayload = SubShareFlashcardPayload;
export type SharedBoardNotebookPayload = SubShareNotebookPayload;
export type SharedBoardProjectPayload = SubShareProjectPayload;

export function contentVersion(value: unknown): string {
  const json = JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0
          )
        )
      : v
  );
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < json.length; i++) {
    const c = json.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x811c9dc5);
  }
  return `${json.length.toString(36)}-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

export const SHARED_BOARD_ITEMS = 'items';

export function sharedBoardItemDocId(
  kind: SharedBoardItemKind,
  ownerUid: string,
  itemId: string
): string {
  return `${kind}_${ownerUid}_${itemId}`;
}

export function sharedBoardCopyId(itemId: string): string {
  return `${itemId}-copy`;
}

const itemRef = (
  shareId: string,
  kind: SharedBoardItemKind,
  ownerUid: string,
  itemId: string
) =>
  doc(
    db,
    'shared_boards',
    shareId,
    SHARED_BOARD_ITEMS,
    sharedBoardItemDocId(kind, ownerUid, itemId)
  );

export type SharedBoardPublishResult = 'written' | 'current' | 'unpicked';

export async function publishSharedBoardItem<T>(
  shareId: string,
  item: Omit<SharedBoardItemDoc<T>, 'publishedAt' | 'payload'>,
  buildPayload: () => Promise<T>,
  legacySeed = true
): Promise<SharedBoardPublishResult> {
  const ref = itemRef(shareId, item.kind, item.ownerUid, item.itemId);
  const existing = await getDoc(ref);
  const shareSnap = await getDoc(doc(db, 'shared_boards', shareId));
  const nonce: unknown = shareSnap.data()?.createdNonce;
  const shareNonce = typeof nonce === 'string' ? nonce : undefined;
  const stored = existing.exists()
    ? (existing.data() as Partial<SharedBoardItemDoc>)
    : null;
  const fromThisShare = stored !== null && stored.shareNonce === shareNonce;
  if (fromThisShare && stored.version === item.version) return 'current';
  if (!fromThisShare) {
    const key = boardItemPickKey(item.kind, item.itemId);
    const picked =
      (await isBoardItemPicked(item.ownerUid, shareId, key)) ||
      (legacySeed &&
        (await seedLegacyBoardItemPicks(item.ownerUid, shareId)) &&
        (await isBoardItemPicked(item.ownerUid, shareId, key)));
    if (!picked) return 'unpicked';
  }
  const payload = await buildPayload();
  const next: SharedBoardItemDoc<T> = {
    ...item,
    ...(shareNonce ? { shareNonce } : {}),
    publishedAt: Date.now(),
    payload,
  };
  await setDoc(ref, next);
  return 'written';
}

export { itemRef as sharedBoardItemRef };

export function sharedBoardQuizPayload(data: QuizData): SharedBoardQuizPayload {
  return {
    quiz: {
      id: data.id,
      title: data.title || 'Quiz',
      questions: Array.isArray(data.questions) ? data.questions : [],
      createdAt: data.createdAt ?? 0,
      updatedAt: data.updatedAt ?? 0,
      ...(data.stimuli ? { stimuli: data.stimuli } : {}),
      ...(data.language ? { language: data.language } : {}),
    },
    hasBankSlots: quizHasBankSlots(data),
  };
}

export function sharedBoardVideoActivityPayload(
  data: VideoActivityData
): SharedBoardVideoActivityPayload {
  return {
    activity: {
      id: data.id,
      title: data.title || 'Video activity',
      youtubeUrl: data.youtubeUrl ?? '',
      questions: Array.isArray(data.questions) ? data.questions : [],
      createdAt: data.createdAt ?? 0,
      updatedAt: data.updatedAt ?? 0,
      ...(data.videoDuration ? { videoDuration: data.videoDuration } : {}),
      ...videoActivityPlayback(data),
    },
  };
}

const LIBRARY_COLLECTION: Record<SharedBoardItemKind, string> = {
  quiz: 'quizzes',
  videoActivity: 'video_activities',
  guidedLearning: 'guided_learning',
  flashcards: 'flashcard_sets',
  notebook: 'notebooks',
  project: 'projects',
};

export async function hasSharedBoardCopy(
  uid: string,
  kind: SharedBoardItemKind,
  copyId: string
): Promise<boolean> {
  const snap = await getDoc(
    doc(db, 'users', uid, LIBRARY_COLLECTION[kind], copyId)
  );
  return snap.exists();
}
