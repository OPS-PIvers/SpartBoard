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
import {
  readAnswerKey,
  readManifest,
} from '@/functions/src/shared/miniAppGrading';
import type {
  MiniAppAnswerKey,
  MiniAppHtmlFile,
  MiniAppItem,
  MiniAppManifest,
} from '@/types';
import { stampSubmitCheck } from '@/utils/miniAppSubmitCheck';

export const SHARED_MINI_APPS_COLLECTION = 'shared_mini_apps';

export interface SharedMiniApp {
  title: string;
  html: string;
  htmlFile?: MiniAppHtmlFile;
  submitCheck?: MiniAppItem['submitCheck'];
  collectsResults?: boolean;
  manifest?: MiniAppManifest;
  answerKey?: MiniAppAnswerKey;
  originalAuthor: string;
  sharedAt: number;
}

export async function shareMiniApp(
  uid: string,
  app: MiniAppItem
): Promise<string> {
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
    order: -now,
    ...(collectsResults ? { collectsResults: true } : {}),
    ...(questions.length > 0 ? { manifest: { questions } } : {}),
  });
  const key = readAnswerKey(shared.answerKey);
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
