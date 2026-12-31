import { useEffect, useState } from 'react';
import {
  deleteField,
  doc,
  onSnapshot,
  runTransaction,
  type DocumentReference,
  type Transaction,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { logError } from '@/utils/logError';
import {
  myDistrictIndexRef,
  watchMyDistrictIndex,
} from '@/utils/districtLibraryDistrict';
import {
  DISTRICT_LIBRARY_COLLECTION,
  DISTRICT_LIBRARY_INDEX_DOC,
} from '@/utils/districtLibraryPublish';
import {
  buildDistrictLibraryIndex,
  normalizeTargeting,
  type TargetingBuilding,
} from '@/utils/districtLibraryTargeting';
import {
  DISTRICT_AUDIENCES_DOC,
  DISTRICT_FOLDERS_DOC,
  childFolders,
  folderAudienceFor,
  isInFolder,
  NO_FOLDER_AUDIENCE,
  itemFolderId,
  nextFolderOrder,
  sameAudience,
  wouldNestInSelf,
  type FolderAudience,
  type FolderMap,
} from '@/utils/districtLibraryFolders';
import type {
  DistrictLibraryFolderAudiences,
  DistrictLibraryFolders,
  DistrictLibraryItem,
  DistrictLibraryTargeting,
} from '@/types/districtLibrary';

const myFoldersRef = () => myDistrictIndexRef(DISTRICT_FOLDERS_DOC);
const myAudiencesRef = () => myDistrictIndexRef(DISTRICT_AUDIENCES_DOC);
const myIndexRef = () => myDistrictIndexRef(DISTRICT_LIBRARY_INDEX_DOC);
const itemRef = (id: string) => doc(db, DISTRICT_LIBRARY_COLLECTION, id);

const NO_FOLDERS: FolderMap = {};
const NO_AUDIENCES: DistrictLibraryFolderAudiences['folders'] = {};

export function useDistrictFolders(enabled: boolean): FolderMap {
  const [folders, setFolders] = useState<FolderMap>(NO_FOLDERS);
  useEffect(() => {
    if (!enabled) return;
    return watchMyDistrictIndex(DISTRICT_FOLDERS_DOC, (ref) =>
      onSnapshot(
        ref,
        (snap) =>
          setFolders(
            snap.exists()
              ? ((snap.data() as DistrictLibraryFolders).folders ?? NO_FOLDERS)
              : NO_FOLDERS
          ),
        (err) => logError('useDistrictFolders', err)
      )
    );
  }, [enabled]);
  return enabled ? folders : NO_FOLDERS;
}

export function useDistrictFolderAudiences(
  enabled: boolean
): DistrictLibraryFolderAudiences['folders'] {
  const [audiences, setAudiences] =
    useState<DistrictLibraryFolderAudiences['folders']>(NO_AUDIENCES);
  useEffect(() => {
    if (!enabled) return;
    return watchMyDistrictIndex(DISTRICT_AUDIENCES_DOC, (ref) =>
      onSnapshot(
        ref,
        (snap) =>
          setAudiences(
            snap.exists()
              ? ((snap.data() as DistrictLibraryFolderAudiences).folders ??
                  NO_AUDIENCES)
              : NO_AUDIENCES
          ),
        (err) => logError('useDistrictFolderAudiences', err)
      )
    );
  }, [enabled]);
  return enabled ? audiences : NO_AUDIENCES;
}

export async function createDistrictFolder(
  folders: FolderMap,
  name: string,
  parentId: string | null
): Promise<string> {
  const id = crypto.randomUUID();
  await setDoc(
    await myFoldersRef(),
    {
      folders: {
        [id]: {
          name: name.trim(),
          parentId,
          order: nextFolderOrder(folders, parentId),
        },
      },
      updatedAt: Date.now(),
    },
    { merge: true }
  );
  return id;
}

export async function renameDistrictFolder(
  folderId: string,
  name: string
): Promise<void> {
  const foldersRef = await myFoldersRef();
  await runTransaction(db, async (tx) => {
    await requireFolder(tx, foldersRef, folderId);
    tx.set(
      foldersRef,
      { folders: { [folderId]: { name: name.trim() } }, updatedAt: Date.now() },
      { merge: true }
    );
  });
}

async function requireFolder(
  tx: Transaction,
  foldersRef: DocumentReference,
  folderId: string
): Promise<FolderMap> {
  const snap = await tx.get(foldersRef);
  const folders = snap.exists()
    ? (snap.data() as DistrictLibraryFolders).folders
    : undefined;
  if (!folders?.[folderId]) throw new Error('This folder no longer exists.');
  return folders;
}

export async function deleteDistrictFolder(
  folders: FolderMap,
  items: readonly DistrictLibraryItem[],
  folderId: string
): Promise<void> {
  if (
    childFolders(folders, folderId).length > 0 ||
    items.some((i) => itemFolderId(folders, i) === folderId)
  ) {
    throw new Error('Move or delete what is inside this folder first.');
  }
  const [foldersRef, audiencesRef] = await Promise.all([
    myFoldersRef(),
    myAudiencesRef(),
  ]);
  const batch = writeBatch(db);
  const now = Date.now();
  batch.set(
    foldersRef,
    { folders: { [folderId]: deleteField() }, updatedAt: now },
    { merge: true }
  );
  batch.set(
    audiencesRef,
    { folders: { [folderId]: deleteField() }, updatedAt: now },
    { merge: true }
  );
  await batch.commit();
}

const indexPatchFor = (item: DistrictLibraryItem, now: number) => {
  const entry = buildDistrictLibraryIndex([item], now).items[item.id];
  return { items: { [item.id]: entry ?? deleteField() }, updatedAt: now };
};

async function writeItem(
  itemId: string,
  fields: {
    folderId?: string | null;
    ownTargeting?: boolean;
    audience?: FolderAudience;
  },
  uid: string
): Promise<void> {
  const indexRef = await myIndexRef();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(itemRef(itemId));
    if (!snap.exists())
      throw new Error('This item is no longer in the library.');
    const current = snap.data() as DistrictLibraryItem;
    const now = Date.now();
    const update: Record<string, unknown> = { updatedAt: now, updatedBy: uid };
    const merged: DistrictLibraryItem = { ...current, updatedAt: now };
    if (fields.folderId !== undefined) {
      update.folderId = fields.folderId ?? deleteField();
      merged.folderId = fields.folderId ?? undefined;
    }
    if (fields.ownTargeting !== undefined) {
      update.ownTargeting = fields.ownTargeting ? true : deleteField();
      merged.ownTargeting = fields.ownTargeting || undefined;
    }
    const keepsOwn =
      fields.ownTargeting === undefined && current.ownTargeting === true;
    if (fields.audience && !keepsOwn) {
      const { everyone, targetBuildings, targetGrades, targetEmails } =
        fields.audience;
      const audience = {
        everyone,
        targetBuildings: [...targetBuildings],
        targetGrades: [...targetGrades],
        targetEmails: [...targetEmails],
        gradeBuildings: [...fields.audience.gradeBuildings],
      };
      Object.assign(update, audience);
      Object.assign(merged, audience);
    }
    tx.update(itemRef(itemId), update);
    tx.set(indexRef, indexPatchFor(merged, now), { merge: true });
  });
}

export class FolderAudienceError extends Error {
  constructor(
    readonly failedIds: readonly string[],
    cause: unknown
  ) {
    super(
      cause instanceof Error ? cause.message : 'Access could not be updated.'
    );
    this.name = 'FolderAudienceError';
  }
}

async function applyFolderAudiences(
  items: readonly DistrictLibraryItem[],
  folders: FolderMap,
  audiences: DistrictLibraryFolderAudiences['folders'],
  uid: string,
  rootId: string | null
): Promise<void> {
  const failures: { id: string; err: unknown }[] = [];
  for (const item of items) {
    if (item.ownTargeting) continue;
    const home = itemFolderId(folders, item);
    if (home === null) continue;
    if (rootId !== null && !isInFolder(folders, home, rootId)) continue;
    const audience =
      folderAudienceFor(folders, audiences, home)?.audience ??
      NO_FOLDER_AUDIENCE;
    if (!sameAudience(audience, item)) {
      try {
        await writeItem(item.id, { audience }, uid);
      } catch (err) {
        logError('applyFolderAudiences', err);
        failures.push({ id: item.id, err });
      }
    }
  }
  if (failures.length > 0) {
    throw new FolderAudienceError(
      failures.map((f) => f.id),
      failures[0].err
    );
  }
}

export interface DistrictFolderContext {
  folders: FolderMap;
  audiences: DistrictLibraryFolderAudiences['folders'];
  items: readonly DistrictLibraryItem[];
  uid: string;
}

export async function saveDistrictFolderAudience(
  folderId: string,
  targeting: DistrictLibraryTargeting,
  buildings: readonly TargetingBuilding[],
  ctx: DistrictFolderContext
): Promise<void> {
  const clean = normalizeTargeting(targeting, buildings);
  await setDoc(
    await myAudiencesRef(),
    { folders: { [folderId]: clean }, updatedAt: Date.now() },
    { merge: true }
  );
  await applyFolderAudiences(
    ctx.items,
    ctx.folders,
    { ...ctx.audiences, [folderId]: clean },
    ctx.uid,
    folderId
  );
}

export async function repairDistrictFolderAudiences(
  itemIds: readonly string[],
  ctx: DistrictFolderContext
): Promise<void> {
  const ids = new Set(itemIds);
  await applyFolderAudiences(
    ctx.items.filter((i) => ids.has(i.id)),
    ctx.folders,
    ctx.audiences,
    ctx.uid,
    null
  );
}

export async function moveDistrictItems(
  itemIds: readonly string[],
  folderId: string | null,
  ctx: DistrictFolderContext
): Promise<void> {
  const audience =
    folderAudienceFor(ctx.folders, ctx.audiences, folderId)?.audience ??
    NO_FOLDER_AUDIENCE;
  for (const id of itemIds) {
    const item = ctx.items.find((i) => i.id === id);
    const follows = !item?.ownTargeting && folderId !== null;
    await writeItem(
      id,
      { folderId, ...(follows ? { audience } : {}) },
      ctx.uid
    );
  }
}

export async function moveDistrictFolder(
  folderId: string,
  parentId: string | null,
  ctx: DistrictFolderContext
): Promise<void> {
  if (folderId === parentId)
    throw new Error('A folder cannot go inside itself.');
  const foldersRef = await myFoldersRef();
  const latest = await runTransaction(db, async (tx) => {
    const current = await requireFolder(tx, foldersRef, folderId);
    if (parentId !== null) await requireFolder(tx, foldersRef, parentId);
    if (wouldNestInSelf(current, folderId, parentId))
      throw new Error('A folder cannot go inside itself.');
    tx.set(
      foldersRef,
      {
        folders: {
          [folderId]: { parentId, order: nextFolderOrder(current, parentId) },
        },
        updatedAt: Date.now(),
      },
      { merge: true }
    );
    return current;
  });
  const moved: FolderMap = {
    ...latest,
    [folderId]: { ...latest[folderId], parentId },
  };
  await applyFolderAudiences(
    ctx.items,
    moved,
    ctx.audiences,
    ctx.uid,
    folderId
  );
}

export async function setDistrictItemFollowsFolder(
  item: DistrictLibraryItem,
  follows: boolean,
  ctx: {
    folders: FolderMap;
    audiences: DistrictLibraryFolderAudiences['folders'];
    uid: string;
  }
): Promise<void> {
  const audience = follows
    ? (folderAudienceFor(ctx.folders, ctx.audiences, item.folderId ?? null)
        ?.audience ?? NO_FOLDER_AUDIENCE)
    : null;
  await writeItem(
    item.id,
    { ownTargeting: !follows, ...(audience ? { audience } : {}) },
    ctx.uid
  );
}
