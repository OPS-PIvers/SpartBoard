import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { librarySharePath } from '@/utils/shareRoutes';
import { readAnswerKey, readManifest } from '@/utils/miniAppGrading';
import type {
  MiniAppAnswerKey,
  MiniAppHtmlFile,
  MiniAppItem,
  MiniAppManifest,
} from '@/types';
import { stampSubmitCheck } from '@/utils/miniAppSubmitCheck';

export const SHARED_MINI_APPS_COLLECTION = 'shared_mini_apps';

/** A copy of one app that a colleague imports from a share link. */
export interface SharedMiniApp {
  title: string;
  html: string;
  /** A big app shares its Drive file (link-shared) instead of inline HTML. */
  htmlFile?: MiniAppHtmlFile;
  submitCheck?: MiniAppItem['submitCheck'];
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
    ...(!app.html && app.htmlFile
      ? {
          htmlFile: app.htmlFile,
          ...(app.submitCheck ? { submitCheck: app.submitCheck } : {}),
        }
      : {}),
    ...(app.collectsResults ? { collectsResults: true } : {}),
    ...(app.manifest ? { manifest: app.manifest } : {}),
    ...(answerKey ? { answerKey } : {}),
    originalAuthor: uid,
    sharedAt: Date.now(),
  };
  const ref = await addDoc(collection(db, SHARED_MINI_APPS_COLLECTION), {
    ...shared,
    ...(await sessionDistrictStamp()),
  });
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
  // The share doc has no schema, so keep only well-formed questions and key entries.
  const questions = readManifest(shared.manifest);
  const collectsResults = shared.collectsResults === true;
  const now = Date.now();
  const htmlFile = readHtmlFile(shared.htmlFile);
  const app: MiniAppItem = stampSubmitCheck({
    id: crypto.randomUUID(),
    title: shared.title,
    html: shared.html,
    ...(!shared.html && htmlFile
      ? {
          htmlFile,
          ...(readSubmitCheck(shared.submitCheck)
            ? { submitCheck: readSubmitCheck(shared.submitCheck) }
            : {}),
        }
      : {}),
    createdAt: now,
    // Manual order sorts ascending, so a negative time lands it at the top.
    order: -now,
    ...(collectsResults ? { collectsResults: true } : {}),
    ...(questions.length > 0 ? { manifest: { questions } } : {}),
  });
  const key = readAnswerKey(shared.answerKey);
  // One batch: a results app never lands without its key.
  const batch = writeBatch(db);
  if (collectsResults && key.size > 0) {
    batch.set(doc(db, 'users', uid, 'mini_app_keys', app.id), {
      questions: Object.fromEntries(key),
    });
  }
  batch.set(doc(db, 'users', uid, 'miniapps', app.id), app);
  await batch.commit();
  return app;
}

function readHtmlFile(value: unknown): MiniAppHtmlFile | null {
  if (typeof value !== 'object' || value === null) return null;
  const { driveFileId, bytes } = value as Record<string, unknown>;
  return typeof driveFileId === 'string' &&
    driveFileId.length > 0 &&
    typeof bytes === 'number'
    ? { driveFileId, bytes }
    : null;
}

function readSubmitCheck(value: unknown): MiniAppItem['submitCheck'] {
  if (typeof value !== 'object' || value === null) return undefined;
  const { len, submits } = value as Record<string, unknown>;
  return typeof len === 'number' && typeof submits === 'boolean'
    ? { len, submits }
    : undefined;
}
