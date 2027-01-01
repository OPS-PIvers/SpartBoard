import { addDoc, collection, doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { fitSpeakToDoc } from '@/functions/src/shared/fitSpeakToDoc';
import type {
  FlashcardSet,
  QuestionTargetTag,
  VideoActivityContent,
  VideoActivityData,
} from '@/types';
import { flashcardImageFields } from '@/utils/flashcardImageUrls';
import { normalizeFlashcardSet } from '@/utils/normalizeFlashcardSet';
import { normalizeSharedRubricSnapshots } from '@/utils/quizQuestionNormalize';
import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { librarySharePath } from '@/utils/shareRoutes';
import { videoActivityPlayback } from '@/utils/videoActivityClip';
import { normalizeVideoActivityQuestions } from '@/utils/videoActivityNormalize';

export const SHARED_LIBRARY_ITEMS_COLLECTION = 'shared_library_items';

type SharedFlashcardContent = Pick<
  FlashcardSet,
  | 'description'
  | 'termLanguage'
  | 'definitionLanguage'
  | 'cards'
  | 'speak'
  | 'targets'
>;

interface SharedContent {
  videoActivity: Omit<VideoActivityContent, 'title'>;
  flashcards: SharedFlashcardContent;
}

export type SharedItemLibrary = keyof SharedContent;

const standardsOnly = <T extends { targets?: QuestionTargetTag[] }>({
  targets,
  ...rest
}: T) => {
  const standards = targets?.filter((t) => t.kind === 'standard') ?? [];
  return { ...rest, ...(standards.length > 0 ? { targets: standards } : {}) };
};

async function publishItem<L extends SharedItemLibrary>(
  uid: string,
  library: L,
  title: string,
  content: SharedContent[L]
): Promise<string> {
  const ref = await addDoc(collection(db, SHARED_LIBRARY_ITEMS_COLLECTION), {
    library,
    title,
    content,
    originalAuthor: uid,
    sharedAt: Date.now(),
    ...(await sessionDistrictStamp()),
  });
  return `${window.location.origin}${librarySharePath(
    library === 'flashcards' ? 'flashcards' : 'videoActivityCopy',
    ref.id
  )}`;
}

async function readItem<L extends SharedItemLibrary>(
  library: L,
  shareId: string,
  noun: string
): Promise<{ title: string; content: Partial<SharedContent[L]> }> {
  const snap = await getDoc(doc(db, SHARED_LIBRARY_ITEMS_COLLECTION, shareId));
  if (!snap.exists() || snap.data().library !== library) {
    throw new Error(`Shared ${noun} not found.`);
  }
  const { title, content } = snap.data() as {
    title?: unknown;
    content?: Partial<SharedContent[L]> | null;
  };
  if (typeof title !== 'string' || !content) {
    throw new Error(`Shared ${noun} is incomplete.`);
  }
  return { title, content };
}

export function shareVideoActivity(
  uid: string,
  activity: VideoActivityData
): Promise<string> {
  return publishItem(uid, 'videoActivity', activity.title, {
    youtubeUrl: activity.youtubeUrl,
    ...videoActivityPlayback(activity),
    questions: activity.questions.map((q) => standardsOnly(q)),
  });
}

export async function importSharedVideoActivity(
  shareId: string,
  saveActivity: (activity: VideoActivityData) => Promise<{ id: string }>
): Promise<{ id: string; title: string }> {
  const { title, content } = await readItem(
    'videoActivity',
    shareId,
    'video activity'
  );
  if (
    typeof content.youtubeUrl !== 'string' ||
    !Array.isArray(content.questions)
  ) {
    throw new Error('Shared video activity is incomplete.');
  }
  const now = Date.now();
  const { id } = await saveActivity({
    id: crypto.randomUUID(),
    title,
    youtubeUrl: content.youtubeUrl,
    ...videoActivityPlayback(content),
    questions: normalizeSharedRubricSnapshots(
      normalizeVideoActivityQuestions(content.questions)
    ),
    createdAt: now,
    updatedAt: now,
  });
  return { id, title };
}

export function shareFlashcardSet(
  uid: string,
  set: FlashcardSet
): Promise<string> {
  const content: SharedFlashcardContent = {
    ...(set.description ? { description: set.description } : {}),
    termLanguage: set.termLanguage,
    definitionLanguage: set.definitionLanguage,
    cards: set.cards.map((card) => ({
      id: card.id,
      term: card.term,
      definition: card.definition,
      ...flashcardImageFields(card),
      ...(card.speak ? { speak: card.speak } : {}),
    })),
    ...(set.speak ? { speak: set.speak } : {}),
    ...(set.targets ? { targets: set.targets } : {}),
  };
  return publishItem(
    uid,
    'flashcards',
    set.title,
    fitSpeakToDoc(SHARED_LIBRARY_ITEMS_COLLECTION, standardsOnly(content))
  );
}

export async function importSharedFlashcardSet(
  uid: string,
  shareId: string
): Promise<{ id: string; title: string }> {
  const { title, content } = await readItem(
    'flashcards',
    shareId,
    'flashcard set'
  );
  const { cards, termLanguage, definitionLanguage } = content;
  if (
    !Array.isArray(cards) ||
    typeof termLanguage !== 'string' ||
    typeof definitionLanguage !== 'string'
  ) {
    throw new Error('Shared flashcard set is incomplete.');
  }
  const now = Date.now();
  const id = crypto.randomUUID();
  const path = `users/${uid}/flashcard_sets/${id}`;
  const set = fitSpeakToDoc(
    path,
    normalizeFlashcardSet({
      id,
      title,
      ...(content.description ? { description: content.description } : {}),
      termLanguage,
      definitionLanguage,
      cards,
      ...(content.speak ? { speak: content.speak } : {}),
      ...(content.targets ? { targets: content.targets } : {}),
      createdAt: now,
      updatedAt: now,
    })
  );
  await setDoc(doc(db, 'users', uid, 'flashcard_sets', id), set);
  return { id, title: set.title };
}
