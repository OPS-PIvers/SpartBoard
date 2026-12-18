import * as admin from './firebaseAdmin';
import './functionsInit';

type Firestore = admin.firestore.Firestore;
type Query = admin.firestore.Query;

const PERSONAL_COLLECTION = 'guided_learning';
const BUILDING_COLLECTION = 'building_guided_learning';
const TOURS_COLLECTION = 'building_guided_learning_tours';
const SESSIONS_COLLECTION = 'guided_learning_sessions';
const TOMBSTONES_COLLECTION = 'gl_media_tombstones';
const ASSIGNMENTS_COLLECTION = 'guided_learning_assignments';
const MAX_DEPTH = 16;

export const GL_MEDIA_MARKER = 'glMedia';
const GL_MEDIA_PATH = /^users\/([^/]+)\/hotspot_images\/.+$/s;

export function isGlMediaPath(path: string, ownerUid?: string): boolean {
  const owner = GL_MEDIA_PATH.exec(path)?.[1];
  if (!owner || path.includes('/../')) return false;
  return ownerUid === undefined || owner === ownerUid;
}

export function storagePathFromUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const encoded =
    parsed.hostname === 'firebasestorage.googleapis.com'
      ? /\/o\/([^?#]+)/.exec(parsed.pathname)?.[1]
      : parsed.hostname === 'storage.googleapis.com'
        ? /^\/[^/]+\/(.+)$/.exec(parsed.pathname)?.[1]
        : undefined;
  if (!encoded) return null;
  try {
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => {
  if (!v || typeof v !== 'object') return false;
  const proto: unknown = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

export function collectReferences(
  value: unknown,
  into: Set<string>,
  depth = 0
): void {
  if (depth > MAX_DEPTH || value === null || value === undefined) return;
  if (typeof value === 'string') {
    if (!value) return;
    into.add(value);
    const path = storagePathFromUrl(value);
    if (path) into.add(path);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectReferences(item, into, depth + 1);
    return;
  }
  if (!isPlainObject(value)) return;
  for (const [key, item] of Object.entries(value)) {
    collectReferences(key, into, depth + 1);
    collectReferences(item, into, depth + 1);
  }
}

async function scan(
  query: Query,
  visit: (doc: admin.firestore.QueryDocumentSnapshot) => void | Promise<void>
): Promise<void> {
  for await (const doc of query.stream() as unknown as AsyncIterable<admin.firestore.QueryDocumentSnapshot>) {
    await visit(doc);
  }
}

async function tombstoneHolds(
  db: Firestore,
  doc: admin.firestore.QueryDocumentSnapshot
): Promise<boolean> {
  const uid = doc.ref.parent.parent?.id;
  const ids: unknown = doc.get('assignmentIds');
  if (!uid || !Array.isArray(ids) || ids.length === 0) return true;
  if (!ids.every((id): id is string => typeof id === 'string' && id !== ''))
    return true;
  const snaps = await db.getAll(
    ...ids.map((id) => db.doc(`users/${uid}/${ASSIGNMENTS_COLLECTION}/${id}`))
  );
  return snaps.some((s) => s.exists && s.get('status') !== 'archived');
}

async function addTombstoneHolds(
  db: Firestore,
  into: Set<string>
): Promise<void> {
  await scan(db.collectionGroup(TOMBSTONES_COLLECTION), async (doc) => {
    if (await tombstoneHolds(db, doc)) collectReferences(doc.data(), into);
  });
}

async function addSessionReferences(
  db: Firestore,
  into: Set<string>
): Promise<void> {
  await scan(db.collection(SESSIONS_COLLECTION), async (doc) => {
    collectReferences(doc.data(), into);
    if (doc.get('stepsInContent') === true) {
      const content = await doc.ref.collection('content').doc('steps').get();
      collectReferences(content.data(), into);
    }
  });
}

async function addSubShareReferences(
  db: Firestore,
  into: Set<string>
): Promise<void> {
  await scan(db.collectionGroup('keys'), (doc) => {
    if (doc.ref.parent.parent?.parent.id !== 'shared_collections') return;
    collectReferences(doc.data(), into);
  });
}

const REVISIONS_COLLECTION = 'claude_revisions';
const REVISION_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

async function addRevisionReferences(
  db: Firestore,
  into: Set<string>,
  now: number,
  only?: IgnoredPersonalSet | RevisionOwners
): Promise<void> {
  const visit = (doc: admin.firestore.QueryDocumentSnapshot) => {
    const createdAt: unknown = doc.get('createdAt');
    if (typeof createdAt !== 'number' || createdAt < now - REVISION_KEEP_MS)
      return;
    collectReferences(doc.data(), into);
  };
  if (only && 'ownerUids' in only) {
    await Promise.all(
      only.ownerUids.map((uid) =>
        scan(
          db
            .collection(`users/${uid}/${REVISIONS_COLLECTION}`)
            .where('createdAt', '>=', now - REVISION_KEEP_MS),
          visit
        )
      )
    );
    return;
  }
  const query = only
    ? db
        .collection(`users/${only.uid}/${REVISIONS_COLLECTION}`)
        .where('itemId', '==', only.setId)
    : db
        .collectionGroup(REVISIONS_COLLECTION)
        .where('itemType', '==', 'guided_learning');
  await scan(query, visit);
}

export interface RevisionOwners {
  ownerUids: string[];
}

export interface ReferenceScanOptions {
  ignoreBuildingSetId?: string;
  now?: number;
  revisions?: 'all' | IgnoredPersonalSet | RevisionOwners;
}

export async function loadSharedReferences(
  db: Firestore,
  opts: ReferenceScanOptions = {}
): Promise<Set<string>> {
  const refs = new Set<string>();
  await Promise.all([
    scan(db.collection(BUILDING_COLLECTION), (doc) => {
      if (doc.id !== opts.ignoreBuildingSetId)
        collectReferences(doc.data(), refs);
    }),
    scan(db.collection(TOURS_COLLECTION), (doc) =>
      collectReferences(doc.data(), refs)
    ),
    addSessionReferences(db, refs),
    addSubShareReferences(db, refs),
    addTombstoneHolds(db, refs),
    ...(opts.revisions
      ? [
          addRevisionReferences(
            db,
            refs,
            opts.now ?? Date.now(),
            opts.revisions === 'all' ? undefined : opts.revisions
          ),
        ]
      : []),
  ]);
  return refs;
}

export async function loadAllReferences(
  db: Firestore,
  now?: number
): Promise<Set<string>> {
  const [shared, personal] = await Promise.all([
    loadSharedReferences(db, { now, revisions: 'all' }),
    (async () => {
      const refs = new Set<string>();
      await scan(db.collectionGroup(PERSONAL_COLLECTION), (doc) =>
        collectReferences(doc.data(), refs)
      );
      return refs;
    })(),
  ]);
  for (const ref of personal) shared.add(ref);
  return shared;
}

export interface IgnoredPersonalSet {
  uid: string;
  setId: string;
}

export async function personalSetListsPath(
  db: Firestore,
  path: string,
  ignore?: IgnoredPersonalSet
): Promise<boolean> {
  const snap = await db
    .collectionGroup(PERSONAL_COLLECTION)
    .where('imagePaths', 'array-contains', path)
    .limit(2)
    .get();
  return snap.docs.some(
    (doc) =>
      !ignore ||
      doc.id !== ignore.setId ||
      doc.ref.parent.parent?.id !== ignore.uid
  );
}

export async function ownerHasUnrecordedSet(
  db: Firestore,
  uid: string
): Promise<boolean> {
  const snap = await db.collection(`users/${uid}/${PERSONAL_COLLECTION}`).get();
  return snap.docs.some((doc) => !Array.isArray(doc.get('driveFileIds')));
}

export function glMediaOwner(path: string): string | undefined {
  return GL_MEDIA_PATH.exec(path)?.[1];
}
