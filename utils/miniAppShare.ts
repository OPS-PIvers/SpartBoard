import { addDoc, collection, doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { librarySharePath } from '@/utils/shareRoutes';
import type { MiniAppAnswerKey, MiniAppItem, MiniAppManifest } from '@/types';

export const SHARED_MINI_APPS_COLLECTION = 'shared_mini_apps';

/** A copy of one app that a colleague imports from a share link. */
export interface SharedMiniApp {
  title: string;
  html: string;
  collectsResults?: boolean;
  manifest?: MiniAppManifest;
  answerKey?: MiniAppAnswerKey;
  originalAuthor: string;
  sharedAt: number;
}

/** Publishes a copy of the app (and its answer key) and returns the share URL. */
export async function shareMiniApp(
  uid: string,
  app: MiniAppItem
): Promise<string> {
  // A failed key read throws so a results app is never shared without its key.
  const keySnap = app.collectsResults
    ? await getDoc(doc(db, 'users', uid, 'mini_app_keys', app.id))
    : null;
  const answerKey = keySnap?.exists()
    ? { questions: (keySnap.data() as MiniAppAnswerKey).questions ?? {} }
    : undefined;
  const shared: SharedMiniApp = {
    title: app.title,
    html: app.html,
    ...(app.collectsResults ? { collectsResults: true } : {}),
    ...(app.manifest ? { manifest: app.manifest } : {}),
    ...(answerKey ? { answerKey } : {}),
    originalAuthor: uid,
    sharedAt: Date.now(),
  };
  const ref = await addDoc(collection(db, SHARED_MINI_APPS_COLLECTION), shared);
  return `${window.location.origin}${librarySharePath('miniApp', ref.id)}`;
}

/** Copies a shared app into the signed-in teacher's library, key included. */
export async function importSharedMiniApp(
  uid: string,
  shareId: string
): Promise<MiniAppItem> {
  const snap = await getDoc(doc(db, SHARED_MINI_APPS_COLLECTION, shareId));
  if (!snap.exists()) throw new Error('Shared mini app not found.');
  const shared = snap.data() as Partial<SharedMiniApp>;
  if (typeof shared.html !== 'string' || typeof shared.title !== 'string') {
    throw new Error('Shared mini app is incomplete.');
  }
  const now = Date.now();
  const app: MiniAppItem = {
    id: crypto.randomUUID(),
    title: shared.title,
    html: shared.html,
    createdAt: now,
    // Manual order sorts ascending, so a negative time lands it at the top.
    order: -now,
    ...(shared.collectsResults ? { collectsResults: true } : {}),
    ...(shared.manifest ? { manifest: shared.manifest } : {}),
  };
  // Key first: a results app must never exist without its key.
  if (shared.collectsResults && shared.answerKey) {
    await setDoc(doc(db, 'users', uid, 'mini_app_keys', app.id), {
      questions: shared.answerKey.questions ?? {},
    });
  }
  await setDoc(doc(db, 'users', uid, 'miniapps', app.id), app);
  return app;
}
