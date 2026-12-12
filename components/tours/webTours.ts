import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
  updateDoc,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  deleteObject,
  getBytes,
  getMetadata,
  listAll,
  ref,
  uploadBytes,
} from 'firebase/storage';
import { auth, db, storage } from '@/config/firebase';
import type {
  GuidedLearningSet,
  GuidedLearningStep,
  WebTourCheckRun,
  WebTourRevisionPicture,
} from '@/types';
import { normalizeGuidedLearningSet } from '@/components/widgets/GuidedLearning/utils/setMigration';
import { assertGuidedLearningDocFits } from '@/utils/firestoreDocSize';
import { logError } from '@/utils/logError';
import { buildTourContent, GL_TOURS_COLLECTION } from './tourSnapshot';
import { newWebTour } from './web/recordedSteps';
import { firstTargetedIndex } from './web/tourSequence';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import { uploadDistrictMetadata } from '@/utils/sessionDistrict';

// Web tour storage (docs/plans/CHROME_EXTENSION.md T6): admin-only drafts, staff-only snapshots and pictures.
export const WEB_TOURS_COLLECTION = 'building_web_tours';
export const WEB_TOUR_PICTURES_PREFIX = 'web_tour_pictures';
export const WEB_TOUR_PICTURE_MAX_BYTES = 5 * 1024 * 1024;

const PICTURE_TYPES = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
} as const;
export type WebTourPictureType = keyof typeof PICTURE_TYPES;

const draftRef = (setId: string) => doc(db, WEB_TOURS_COLLECTION, setId);
const snapshotRef = (setId: string) => doc(db, GL_TOURS_COLLECTION, setId);

/** Firestore-safe copy of a set (no undefined values). */
const stored = (set: GuidedLearningSet): Record<string, unknown> =>
  JSON.parse(JSON.stringify(normalizeGuidedLearningSet(set))) as Record<
    string,
    unknown
  >;

/** True when a path is a picture file inside this set's own folder. */
export function isWebTourPicturePath(setId: string, path: string): boolean {
  const prefix = `${WEB_TOUR_PICTURES_PREFIX}/${setId}/`;
  return (
    setId.length > 0 &&
    !setId.includes('/') &&
    path.startsWith(prefix) &&
    path.length > prefix.length &&
    !path.slice(prefix.length).includes('/')
  );
}

/** Every picture path the set's web steps point at, limited to the set's own folder. */
export function webTourPicturePaths(
  setId: string,
  set: { steps?: unknown } | null | undefined
): Set<string> {
  const out = new Set<string>();
  if (!set || !Array.isArray(set.steps)) return out;
  for (const step of set.steps as unknown[]) {
    const picture = (
      step as {
        web?: { picture?: { path?: unknown; original?: { path?: unknown } } };
      } | null
    )?.web?.picture;
    // A draft's uncropped capture counts too; a published copy never has one.
    for (const path of [picture?.path, picture?.original?.path]) {
      if (typeof path === 'string' && isWebTourPicturePath(setId, path))
        out.add(path);
    }
  }
  return out;
}

// The server sets `until`; a browser clock running ahead must not sweep a picture a restore still needs.
const CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

/** The draft's live revision picture entries (X18); expired or malformed ones drop out. */
const liveRevisionPictures = (
  kept: unknown,
  now: number
): WebTourRevisionPicture[] =>
  (Array.isArray(kept) ? (kept as unknown[]) : []).flatMap((entry) => {
    const { path, until } = (entry ?? {}) as {
      path?: unknown;
      until?: unknown;
    };
    return typeof path === 'string' &&
      typeof until === 'number' &&
      until + CLOCK_SKEW_MS > now
      ? [{ path, until }]
      : [];
  });

/** Pictures a Claude step-list revision still references, until that revision expires (X18). */
export function revisionPicturePaths(
  setId: string,
  set: { webRevisionPictures?: unknown } | null | undefined,
  now = Date.now()
): Set<string> {
  return new Set(
    liveRevisionPictures(set?.webRevisionPictures, now)
      .map((e) => e.path)
      .filter((p) => isWebTourPicturePath(setId, p))
  );
}

// Stamps this tab wrote, so the open editor's watch tells its own saves from Claude's.
const ownStamps = new Map<string, Set<number>>();

/** True when this tab saved the draft with this updatedAt. */
export const isOwnWebTourStamp = (setId: string, updatedAt: number): boolean =>
  ownStamps.get(setId)?.has(updatedAt) ?? false;

const stampFor = (setId: string): number => {
  const stamps = ownStamps.get(setId) ?? new Set<number>();
  let now = Date.now();
  while (stamps.has(now)) now++;
  stamps.add(now);
  ownStamps.set(setId, stamps);
  return now;
};

/** Who made the tour: the stored author wins, and a tour saved for the first time gets the signed-in person. */
function authorOf(
  set: GuidedLearningSet,
  saved: { exists: boolean; authorUid: unknown; authorName: unknown } | null
): { authorUid?: string; authorName?: string } {
  const pair = (uid: unknown, name: unknown) =>
    typeof uid === 'string' && uid
      ? {
          authorUid: uid,
          ...(typeof name === 'string' && name ? { authorName: name } : {}),
        }
      : null;
  const kept =
    pair(saved?.authorUid, saved?.authorName) ??
    pair(set.authorUid, set.authorName);
  if (kept) return kept;
  // An offline save can't tell a new tour from an old one, so it never stamps.
  if (!saved || saved.exists) return {};
  const me = auth.currentUser;
  return pair(me?.uid, me?.displayName ?? me?.email) ?? {};
}

/** Who is saving now, and when; nothing when signed out. */
function changedBy(at: number): {
  updatedByUid?: string;
  updatedByName?: string;
  updatedByAt?: number;
} {
  const me = auth.currentUser;
  if (!me) return {};
  const name = me.displayName ?? me.email;
  return {
    updatedByUid: me.uid,
    ...(name ? { updatedByName: name } : {}),
    updatedByAt: at,
  };
}

/** Someone else saved this tour after the copy being saved was loaded. */
export class WebTourSaveConflict extends Error {}

/** Saves a web tour draft; with `base`, refuses to overwrite a save made elsewhere since then. Admins only (rules). */
export async function saveWebTourDraft(
  set: GuidedLearningSet,
  opts?: { base?: number }
): Promise<void> {
  // A copy loaded before a Claude step edit lacks its revision pictures, so the stored list is merged in.
  // Offline the read fails; the write still has to queue, so it keeps the copy's own list.
  const saved = await getDoc(draftRef(set.id)).then(
    (snap) => ({
      exists: snap.exists(),
      list: snap.get('webRevisionPictures') as unknown,
      authorUid: snap.get('authorUid') as unknown,
      authorName: snap.get('authorName') as unknown,
      updatedAt: snap.get('updatedAt') as unknown,
    }),
    () => null
  );
  const storedAt = saved?.exists ? saved.updatedAt : undefined;
  if (
    opts?.base !== undefined &&
    typeof storedAt === 'number' &&
    storedAt !== opts.base &&
    !isOwnWebTourStamp(set.id, storedAt)
  )
    throw new WebTourSaveConflict();
  const now = stampFor(set.id);
  const savedList = saved?.exists ? saved.list : undefined;
  const byPath = new Map<string, number>();
  for (const e of [
    ...liveRevisionPictures(set.webRevisionPictures, now),
    ...liveRevisionPictures(savedList, now),
  ])
    byPath.set(e.path, Math.max(e.until, byPath.get(e.path) ?? 0));
  const webRevisionPictures = [...byPath].map(([path, until]) => ({
    path,
    until,
  }));
  const data = {
    ...stored({ ...set, webRevisionPictures: undefined }),
    ...(webRevisionPictures.length ? { webRevisionPictures } : {}),
    ...authorOf(set, saved),
    ...changedBy(now),
    surface: 'web',
    updatedAt: now,
  };
  assertGuidedLearningDocFits(`${WEB_TOURS_COLLECTION}/${set.id}`, data);
  await setDoc(draftRef(set.id), data);
}

/** Saves a blank web tour draft so the editor can open on it. */
export async function createWebTourDraft(): Promise<GuidedLearningSet> {
  // Stamped up front so the editor that made it knows its author (Delete) and an offline first save still carries it.
  const me = auth.currentUser;
  const name = me?.displayName ?? me?.email;
  const set: GuidedLearningSet = {
    ...newWebTour(),
    ...(me ? { authorUid: me.uid, ...(name ? { authorName: name } : {}) } : {}),
  };
  await saveWebTourDraft(set);
  return set;
}

/** The saved draft, or null when there is none. */
export async function loadWebTourDraft(
  setId: string
): Promise<GuidedLearningSet | null> {
  const snap = await getDoc(draftRef(setId));
  if (!snap.exists()) return null;
  return normalizeGuidedLearningSet({
    ...(snap.data() as GuidedLearningSet),
    id: setId,
  });
}

/** Watches one draft for saves made outside this tab (Claude, another tab); returns the unsubscribe. */
export function watchWebTourDraft(
  setId: string,
  onSaved: (set: GuidedLearningSet) => void
): () => void {
  return onSnapshot(
    draftRef(setId),
    (snap) => {
      // Pending writes count too: this tab's own saves carry its stamps, and a side save keeps the stamp it sits on.
      if (!snap.exists()) return;
      const updatedAt: unknown = snap.get('updatedAt');
      if (typeof updatedAt !== 'number' || isOwnWebTourStamp(setId, updatedAt))
        return;
      onSaved(
        normalizeGuidedLearningSet({
          ...(snap.data() as GuidedLearningSet),
          id: setId,
        })
      );
    },
    (err) => logError('watchWebTourDraft', err, { setId })
  );
}

const fromDraftDoc = (
  snap: QueryDocumentSnapshot<DocumentData>
): GuidedLearningSet =>
  normalizeGuidedLearningSet({
    ...(snap.data() as GuidedLearningSet),
    id: snap.id,
  });

/** Every web tour draft, once. Admins only (rules). */
export async function listWebTourDrafts(): Promise<GuidedLearningSet[]> {
  const snap = await getDocs(collection(db, WEB_TOURS_COLLECTION));
  return snap.docs.map(fromDraftDoc);
}

/** Watches every web tour draft until the returned cleanup runs. Admins only (rules). */
export function watchWebTourDrafts(
  onChange: (sets: GuidedLearningSet[]) => void,
  onError?: (err: unknown) => void
): () => void {
  return onSnapshot(
    collection(db, WEB_TOURS_COLLECTION),
    (snap) => onChange(snap.docs.map(fromDraftDoc)),
    (err) => {
      logError('watchWebTourDrafts', err);
      onError?.(err);
    }
  );
}

/** Deletes the draft; the server then removes its snapshot and pictures. */
export async function deleteWebTourDraft(setId: string): Promise<void> {
  await deleteDoc(draftRef(setId));
}

/** Saves the draft's check run (C13) without counting as an edit. */
export async function setWebTourCheckRun(
  setId: string,
  run: WebTourCheckRun
): Promise<void> {
  await updateDoc(draftRef(setId), { webTourChecked: run });
}

/** Saves the draft's suggested fixes and dismissals (C14) without counting as an edit. */
export async function setWebTourFixes(
  set: Pick<GuidedLearningSet, 'id' | 'webSuggestions' | 'webFixDismissed'>
): Promise<void> {
  await updateDoc(draftRef(set.id), {
    webSuggestions: set.webSuggestions ?? {},
    webFixDismissed: set.webFixDismissed ?? {},
  });
}

/** Saves a copy of the draft under a new id, with its own copies of the pictures; never published. */
export async function duplicateWebTourDraft(
  set: GuidedLearningSet
): Promise<GuidedLearningSet> {
  const copy: GuidedLearningSet = {
    ...newWebTour(),
    title: suggestDuplicateTitle(set.title),
    helpCenter: set.helpCenter,
    ...(set.webGoal ? { webGoal: set.webGoal } : {}),
    ...(set.webStartUrl ? { webStartUrl: set.webStartUrl } : {}),
  };
  const uploaded: string[] = [];
  try {
    // Every upload settles first, so a failure can't leave one finishing after the cleanup.
    const steps = await Promise.allSettled(
      set.steps.map(async (step) => {
        const picture = step.web?.picture;
        if (!step.web || !picture) return step;
        const ext = picture.path.slice(picture.path.lastIndexOf('.') + 1);
        const type = (Object.keys(PICTURE_TYPES) as WebTourPictureType[]).find(
          (k) => PICTURE_TYPES[k] === ext
        );
        // A picture outside the set's own folder can't be copied, so the copy goes without it.
        if (!type || !isWebTourPicturePath(set.id, picture.path)) {
          return { ...step, web: { ...step.web, picture: undefined } };
        }
        const bytes = await loadWebTourPicture(picture.path);
        const path = await uploadWebTourPicture(
          copy.id,
          new Blob([bytes], { type }),
          type
        );
        uploaded.push(path);
        // The uncropped capture stays with the source tour, so the copy starts without one.
        const { original: _original, ...kept } = picture;
        return { ...step, web: { ...step.web, picture: { ...kept, path } } };
      })
    );
    const failed = steps.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
    copy.steps = steps.map(
      (r) => (r as PromiseFulfilledResult<GuidedLearningStep>).value
    );
    await saveWebTourDraft(copy);
  } catch (err) {
    // No draft means no delete trigger, so remove the pictures already copied.
    await Promise.allSettled(
      uploaded.map((p) => deleteObject(ref(storage, p)))
    );
    throw err;
  }
  return copy;
}

/** Uploads one step picture under a new random name and returns its Storage path (never a download URL). */
export async function uploadWebTourPicture(
  setId: string,
  bytes: Blob,
  contentType: WebTourPictureType
): Promise<string> {
  if (bytes.size > WEB_TOUR_PICTURE_MAX_BYTES) {
    throw new Error('Picture is larger than 5 MB');
  }
  const path = `${WEB_TOUR_PICTURES_PREFIX}/${setId}/${crypto.randomUUID()}.${PICTURE_TYPES[contentType]}`;
  if (!isWebTourPicturePath(setId, path)) {
    throw new Error('Invalid set id');
  }
  await uploadBytes(ref(storage, path), bytes, {
    contentType,
    ...(await uploadDistrictMetadata()),
  });
  return path;
}

/** Reads a step picture through the SDK, so district staff rules apply. */
export async function loadWebTourPicture(path: string): Promise<ArrayBuffer> {
  return getBytes(ref(storage, path), WEB_TOUR_PICTURE_MAX_BYTES);
}

/** Publishes the saved draft as the staff-only snapshot, then deletes pictures only the previous one used, except any in `keep`. */
export async function publishWebTour(
  setId: string,
  uid: string,
  check?: (draft: GuidedLearningSet) => void,
  keep: Iterable<string> = []
): Promise<void> {
  const draft = await loadWebTourDraft(setId);
  if (!draft) throw new Error('Web tour draft not found');
  // A tour of Message steps alone has nowhere to open (X8).
  if (firstTargetedIndex(draft.steps) < 0)
    throw new Error('A web tour needs at least one step with a target');
  // The caller's publish gate runs on the exact draft being published; a throw aborts.
  check?.(draft);
  const previous = await getDoc(snapshotRef(setId));
  if (previous.exists() && previous.get('surface') !== 'web') {
    throw new Error('A SpartBoard tour already uses this id');
  }
  const data = {
    set: { ...buildTourContent(draft), surface: 'web' },
    surface: 'web',
    publishedAt: Date.now(),
    publishedBy: uid,
  };
  assertGuidedLearningDocFits(`${GL_TOURS_COLLECTION}/${setId}`, data);
  await setDoc(snapshotRef(setId), data);

  const before = webTourPicturePaths(
    setId,
    previous.exists() ? (previous.get('set') as { steps?: unknown }) : null
  );
  // Re-read the draft so a picture saved back into it since the publish started is kept.
  const latest = await loadWebTourDraft(setId);
  const kept = webTourPicturePaths(setId, draft);
  webTourPicturePaths(setId, latest).forEach((p) => kept.add(p));
  revisionPicturePaths(setId, draft).forEach((p) => kept.add(p));
  revisionPicturePaths(setId, latest).forEach((p) => kept.add(p));
  for (const p of keep) kept.add(p);
  const stale = [...before].filter((p) => !kept.has(p));
  await Promise.all(
    stale.map((p) =>
      deleteObject(ref(storage, p)).catch((err: unknown) => {
        // A leftover file is harmless; the draft delete trigger clears the folder.
        logError('publishWebTour picture cleanup', err, { path: p });
      })
    )
  );
}

/** Files younger than this may be uploads another session hasn't saved into the draft yet. */
export const ORPHAN_GRACE_MS = 10 * 60 * 1000;

/** Deletes the tour's stored pictures that neither the draft, the published copy, a Claude revision nor `keep` uses; `replaced` (this editor's own past pictures) skip the age wait. */
export async function sweepWebTourPictures(
  setId: string,
  opts: { keep?: Iterable<string>; replaced?: Iterable<string> } = {},
  now = Date.now()
): Promise<string[]> {
  const [listed, draft, snap] = await Promise.all([
    listAll(ref(storage, `${WEB_TOUR_PICTURES_PREFIX}/${setId}`)),
    loadWebTourDraft(setId),
    getDoc(snapshotRef(setId)),
  ]);
  // A deleted draft's folder goes with it on the server.
  if (!draft) return [];
  const used = webTourPicturePaths(setId, draft);
  revisionPicturePaths(setId, draft, now).forEach((p) => used.add(p));
  if (snap.exists())
    webTourPicturePaths(
      setId,
      snap.get('set') as { steps?: unknown } | null
    ).forEach((p) => used.add(p));
  for (const p of opts.keep ?? []) used.add(p);
  const replaced = new Set(opts.replaced ?? []);
  const unused = listed.items
    .map((item) => item.fullPath)
    .filter((p) => isWebTourPicturePath(setId, p) && !used.has(p));
  const stale = await Promise.all(
    unused.map(async (p) => {
      if (replaced.has(p)) return p;
      try {
        const { timeCreated } = await getMetadata(ref(storage, p));
        return now - Date.parse(timeCreated) >= ORPHAN_GRACE_MS ? p : null;
      } catch {
        return null;
      }
    })
  );
  const doomed = stale.filter((p): p is string => p !== null);
  await Promise.all(
    doomed.map((p) =>
      deleteObject(ref(storage, p)).catch((err: unknown) =>
        logError('sweepWebTourPictures', err, { path: p })
      )
    )
  );
  return doomed;
}
