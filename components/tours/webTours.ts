import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
  type Query,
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
import { webTourListing } from './webTourListing';
import { newWebTour } from './web/recordedSteps';
import {
  isWebTourPicturePath,
  WEB_TOUR_PICTURES_PREFIX,
} from './web/picturePaths';
import { loadAdminTourRuns, type TourRun } from './tourRuns';
import { firstTargetedIndex } from './web/tourSequence';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import { isGlobalAdminDoc, type AdminDocProvenance } from '@/utils/superAdmin';
import {
  districtOf,
  sessionDistrictStamp,
  uploadDistrictMetadata,
} from '@/utils/sessionDistrict';
import { OPERATOR_ORG_ID } from '@/functions/src/shared/organization';

export const WEB_TOURS_COLLECTION = 'building_web_tours';
export { isWebTourPicturePath, WEB_TOUR_PICTURES_PREFIX };
export const WEB_TOUR_PICTURE_MAX_BYTES = 5 * 1024 * 1024;

const PICTURE_TYPES = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
} as const;
export type WebTourPictureType = keyof typeof PICTURE_TYPES;

const draftRef = (setId: string) => doc(db, WEB_TOURS_COLLECTION, setId);
const snapshotRef = (setId: string) => doc(db, GL_TOURS_COLLECTION, setId);

const stored = (set: GuidedLearningSet): Record<string, unknown> =>
  JSON.parse(JSON.stringify(normalizeGuidedLearningSet(set))) as Record<
    string,
    unknown
  >;

type PictureShape =
  { path?: unknown; original?: { path?: unknown } | null } | null | undefined;

export function webTourPicturePaths(
  setId: string,
  set: { steps?: unknown; webSuggestions?: unknown } | null | undefined
): Set<string> {
  const out = new Set<string>();
  if (!set) return out;
  const add = (picture: PictureShape) => {
    for (const path of [picture?.path, picture?.original?.path]) {
      if (typeof path === 'string' && isWebTourPicturePath(setId, path))
        out.add(path);
    }
  };
  for (const step of Array.isArray(set.steps) ? (set.steps as unknown[]) : [])
    add((step as { web?: { picture?: PictureShape } } | null)?.web?.picture);
  const suggestions = set.webSuggestions;
  if (suggestions && typeof suggestions === 'object')
    for (const fix of Object.values(suggestions as Record<string, unknown>))
      add((fix as { picture?: PictureShape } | null)?.picture);
  return out;
}

const CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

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

const ownStamps = new Map<string, Set<number>>();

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
  if (!saved || saved.exists) return {};
  const me = auth.currentUser;
  return pair(me?.uid, me?.displayName ?? me?.email) ?? {};
}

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

type DistrictDraft = GuidedLearningSet & { orgId?: unknown };

const districtId = (doc: unknown): string =>
  districtOf(doc).orgId ?? OPERATOR_ORG_ID;

const districtForSave = async (
  set: DistrictDraft,
  saved: { exists: boolean; orgId: unknown } | null
): Promise<string> => {
  if (saved?.exists) return districtId(saved);
  if (set.orgId !== undefined) return districtId(set);
  return districtId(await sessionDistrictStamp());
};

export class WebTourSaveConflict extends Error {}

export async function saveWebTourDraft(
  set: GuidedLearningSet,
  opts?: { base?: number }
): Promise<void> {
  const saved = await getDoc(draftRef(set.id)).then(
    (snap) => ({
      exists: snap.exists(),
      list: snap.get('webRevisionPictures') as unknown,
      authorUid: snap.get('authorUid') as unknown,
      authorName: snap.get('authorName') as unknown,
      updatedAt: snap.get('updatedAt') as unknown,
      orgId: snap.get('orgId') as unknown,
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
  const orgId = await districtForSave(set, saved);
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
    orgId,
    surface: 'web',
    updatedAt: now,
  };
  assertGuidedLearningDocFits(`${WEB_TOURS_COLLECTION}/${set.id}`, data);
  await setDoc(draftRef(set.id), data);
}

export async function createWebTourDraft(): Promise<GuidedLearningSet> {
  const me = auth.currentUser;
  const name = me?.displayName ?? me?.email;
  const set: GuidedLearningSet = {
    ...newWebTour(),
    ...(me ? { authorUid: me.uid, ...(name ? { authorName: name } : {}) } : {}),
  };
  await saveWebTourDraft(set);
  return set;
}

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

export function watchWebTourDraft(
  setId: string,
  onSaved: (set: GuidedLearningSet) => void
): () => void {
  return onSnapshot(
    draftRef(setId),
    (snap) => {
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

async function districtDrafts(adminDoc: AdminDocProvenance | null): Promise<{
  drafts: Query;
  listed: (snap: QueryDocumentSnapshot<DocumentData>) => boolean;
}> {
  const drafts = collection(db, WEB_TOURS_COLLECTION);
  if (adminDoc && isGlobalAdminDoc(adminDoc))
    return { drafts, listed: () => true };
  const { orgId } = await sessionDistrictStamp();
  return orgId
    ? { drafts: query(drafts, where('orgId', '==', orgId)), listed: () => true }
    : { drafts, listed: (snap) => !districtOf(snap.data()).orgId };
}

export async function listWebTourDrafts(
  adminDoc: AdminDocProvenance | null
): Promise<GuidedLearningSet[]> {
  const { drafts, listed } = await districtDrafts(adminDoc);
  const snap = await getDocs(drafts);
  return snap.docs.filter(listed).map(fromDraftDoc);
}

export function watchWebTourDrafts(
  adminDoc: AdminDocProvenance | null,
  onChange: (sets: GuidedLearningSet[]) => void,
  onError?: (err: unknown) => void
): () => void {
  let stopped = false;
  let stop: (() => void) | null = null;
  void districtDrafts(adminDoc).then(({ drafts, listed }) => {
    if (stopped) return;
    stop = onSnapshot(
      drafts,
      (snap) => onChange(snap.docs.filter(listed).map(fromDraftDoc)),
      (err) => {
        logError('watchWebTourDrafts', err);
        onError?.(err);
      }
    );
  });
  return () => {
    stopped = true;
    stop?.();
  };
}

export async function deleteWebTourDraft(setId: string): Promise<void> {
  await deleteDoc(draftRef(setId));
}

export async function setWebTourCheckRun(
  setId: string,
  run: WebTourCheckRun
): Promise<void> {
  await updateDoc(draftRef(setId), { webTourChecked: run });
}

export async function setWebTourFixes(
  set: Pick<GuidedLearningSet, 'id' | 'webSuggestions' | 'webFixDismissed'>
): Promise<void> {
  await updateDoc(draftRef(set.id), {
    webSuggestions: set.webSuggestions ?? {},
    webFixDismissed: set.webFixDismissed ?? {},
  });
}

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
    const steps = await Promise.allSettled(
      set.steps.map(async (step) => {
        const picture = step.web?.picture;
        if (!step.web || !picture) return step;
        const ext = picture.path.slice(picture.path.lastIndexOf('.') + 1);
        const type = (Object.keys(PICTURE_TYPES) as WebTourPictureType[]).find(
          (k) => PICTURE_TYPES[k] === ext
        );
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
    await Promise.allSettled(
      uploaded.map((p) => deleteObject(ref(storage, p)))
    );
    throw err;
  }
  return copy;
}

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
  const draft = await getDoc(draftRef(setId)).catch(() => null);
  await uploadBytes(ref(storage, path), bytes, {
    contentType,
    ...(await uploadDistrictMetadata(undefined, draft?.data())),
  });
  return path;
}

export async function loadWebTourPicture(path: string): Promise<ArrayBuffer> {
  return getBytes(ref(storage, path), WEB_TOUR_PICTURE_MAX_BYTES);
}

export async function publishWebTour(
  setId: string,
  uid: string,
  check?: (draft: GuidedLearningSet) => void,
  keep: Iterable<string> = []
): Promise<void> {
  const draft = await loadWebTourDraft(setId);
  if (!draft) throw new Error('Web tour draft not found');
  if (firstTargetedIndex(draft.steps) < 0)
    throw new Error('A web tour needs at least one step with a target');
  check?.(draft);
  const previous = await getDoc(snapshotRef(setId));
  if (previous.exists() && previous.get('surface') !== 'web') {
    throw new Error('A Spartboard tour already uses this id');
  }
  const content = buildTourContent(draft);
  const orgId = districtId(
    previous.exists() ? { orgId: previous.get('orgId') as unknown } : draft
  );
  const publishedAt = Date.now();
  const data = {
    orgId,
    set: { ...content, surface: 'web' },
    surface: 'web',
    publishedAt,
    publishedBy: uid,
    listing: { at: publishedAt, ...webTourListing(content.steps) },
  };
  assertGuidedLearningDocFits(`${GL_TOURS_COLLECTION}/${setId}`, data);
  await setDoc(snapshotRef(setId), data);

  const before = webTourPicturePaths(
    setId,
    previous.exists() ? (previous.get('set') as { steps?: unknown }) : null
  );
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
        logError('publishWebTour picture cleanup', err, { path: p });
      })
    )
  );
}

const runPicturePaths = (
  runs: readonly TourRun[],
  publishedAt: unknown
): string[] =>
  runs
    .filter((run) => run.v === publishedAt)
    .flatMap((run) => Object.values(run.pictures ?? {}))
    .flatMap((p) => (p.original ? [p.path, p.original.path] : [p.path]));

export const ORPHAN_GRACE_MS = 10 * 60 * 1000;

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
  if (!draft) return [];
  const used = webTourPicturePaths(setId, draft);
  revisionPicturePaths(setId, draft, now).forEach((p) => used.add(p));
  if (snap.exists())
    webTourPicturePaths(
      setId,
      snap.get('set') as { steps?: unknown } | null
    ).forEach((p) => used.add(p));
  if (snap.exists())
    runPicturePaths(
      await loadAdminTourRuns(setId),
      snap.get('publishedAt') as unknown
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
