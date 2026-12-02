/**
 * gcGuidedLearningMedia — delete Firebase Storage slides that nothing
 * references any more (GUIDED_LEARNING_STUDIO.md P5-3).
 *
 * A file is kept while any personal set lists it in `imagePaths`, any
 * building or Help Center set mentions it, any assignment session or
 * sub-share bundle points at it, or an open tombstone holds it. Duplicates
 * share files on purpose, so this check runs before every delete.
 */
import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { isRulesAdmin } from './glBuildingIndex';
import { isDistrictStaffToken } from './districtStaff';
import {
  GL_MEDIA_MARKER,
  glMediaOwner,
  isGlMediaPath,
  loadSharedReferences,
  ownerHasUnrecordedSet,
  personalSetListsPath,
  type IgnoredPersonalSet,
} from './glMediaReferences';
import './functionsInit';
import { assertViewAsAllowed } from './viewAsGuard';
import { safeErr } from './safeLog';

const PERSONAL_COLLECTION = 'guided_learning';
const BUILDING_COLLECTION = 'building_guided_learning';
const MAX_RELEASE_PATHS = 200;

export function readImagePaths(data: unknown): string[] {
  if (!data || typeof data !== 'object') return [];
  const raw = (data as { imagePaths?: unknown }).imagePaths;
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw.filter((p): p is string => typeof p === 'string' && p.length > 0)
    ),
  ];
}

export interface GcOptions {
  /** A personal set whose own listing does not count. */
  ignorePersonal?: IgnoredPersonalSet;
  /** A building set whose own listing does not count. */
  ignoreBuildingSetId?: string;
  /** Scan every user's Claude revisions (building sets and admin releases). */
  allRevisions?: boolean;
}

function revisionOwners(paths: string[], editorUid?: string): string[] {
  const owners = paths.map(glMediaOwner).filter((u): u is string => !!u);
  if (editorUid) owners.push(editorUid);
  return [...new Set(owners)];
}

async function deletableCandidates(
  db: admin.firestore.Firestore,
  bucket: ReturnType<ReturnType<typeof admin.storage>['bucket']>,
  paths: string[],
  opts: GcOptions
): Promise<string[]> {
  const out: string[] = [];
  const unrecorded = new Map<string, Promise<boolean>>();
  for (const path of paths) {
    try {
      if (await personalSetListsPath(db, path, opts.ignorePersonal)) continue;
      const owner = glMediaOwner(path);
      if (owner) {
        if (!unrecorded.has(owner))
          unrecorded.set(owner, ownerHasUnrecordedSet(db, owner));
        if (await unrecorded.get(owner)) continue;
      }
      const [meta] = await bucket.file(path).getMetadata();
      if (meta.metadata?.[GL_MEDIA_MARKER] !== '1') continue;
      out.push(path);
    } catch {
      // A missing or unreadable file has nothing to release.
    }
  }
  return out;
}

// Returns the paths that were deleted.
export async function gcOrphanedSlidePaths(
  requested: string[],
  opts: GcOptions = {}
): Promise<string[]> {
  if (requested.length === 0) return [];
  const db = admin.firestore();
  const bucket = admin.storage().bucket();
  // Cheap per-path checks first, so only a deletable file pays for the project-wide scan.
  const paths = await deletableCandidates(db, bucket, requested, opts);
  if (paths.length === 0) return [];
  let shared: Set<string>;
  try {
    shared = await loadSharedReferences(db, {
      ignoreBuildingSetId: opts.ignoreBuildingSetId,
      // Revisions sit under the editor's uid; admin and building files can belong to anyone, so scan all.
      revisions: opts.allRevisions
        ? 'all'
        : {
            ownerUids: revisionOwners(
              paths,
              opts.ignorePersonal ? opts.ignorePersonal.uid : undefined
            ),
          },
    });
  } catch (err) {
    // Without a full reference picture nothing is provably unused.
    logger.warn('[gcGuidedLearningMedia] reference scan failed; kept all', {
      count: paths.length,
      err: safeErr(err),
    });
    return [];
  }
  const deleted: string[] = [];
  const unrecorded = new Map<string, Promise<boolean>>();
  for (const path of paths) {
    try {
      if (shared.has(path)) continue;
      if (await personalSetListsPath(db, path, opts.ignorePersonal)) continue;
      // Older clients never listed shared files, so an owner with such a set keeps everything.
      const owner = glMediaOwner(path);
      if (owner) {
        if (!unrecorded.has(owner))
          unrecorded.set(owner, ownerHasUnrecordedSet(db, owner));
        if (await unrecorded.get(owner)) continue;
      }
      const file = bucket.file(path);
      // Files uploaded before GL uploads were marked may be shared with sets that never listed them.
      const [meta] = await file.getMetadata();
      if (meta.metadata?.[GL_MEDIA_MARKER] !== '1') continue;
      await file.delete({ ignoreNotFound: true });
      deleted.push(path);
    } catch (err) {
      logger.warn('[gcGuidedLearningMedia] failed to gc slide', {
        path,
        err: safeErr(err),
      });
    }
  }
  return deleted;
}

export const gcGuidedLearningMedia = onDocumentDeleted(
  {
    document: `users/{uid}/${PERSONAL_COLLECTION}/{setId}`,
    timeoutSeconds: 300,
  },
  async (event) => {
    const { uid, setId } = event.params;
    // A personal set can only release its owner's uploads.
    const paths = readImagePaths(event.data?.data()).filter((p) =>
      isGlMediaPath(p, uid)
    );
    const deleted = await gcOrphanedSlidePaths(paths);
    if (deleted.length > 0) {
      logger.info('[gcGuidedLearningMedia] deleted orphaned slides', {
        setId,
        paths: deleted,
      });
    }
  }
);

export const gcBuildingGuidedLearningMedia = onDocumentDeleted(
  { document: `${BUILDING_COLLECTION}/{setId}`, timeoutSeconds: 300 },
  async (event) => {
    const paths = readImagePaths(event.data?.data()).filter((p) =>
      isGlMediaPath(p)
    );
    const deleted = await gcOrphanedSlidePaths(paths, { allRevisions: true });
    if (deleted.length > 0) {
      logger.info('[gcGuidedLearningMedia] deleted orphaned building slides', {
        setId: event.params.setId,
        paths: deleted,
      });
    }
  }
);

interface ReleaseRequest {
  setId?: unknown;
  building?: unknown;
  paths?: unknown;
}

// The editor's close flush: files its set no longer uses, deleted only if nothing else does.
export const releaseGuidedLearningMediaV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 300,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request);
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign in required.');
    const data = (request.data ?? {}) as ReleaseRequest;
    const setId = typeof data.setId === 'string' ? data.setId : '';
    const rawPaths = Array.isArray(data.paths) ? data.paths : [];
    if (!setId || rawPaths.length > MAX_RELEASE_PATHS) {
      throw new HttpsError('invalid-argument', 'Bad release request.');
    }
    const uid = request.auth.uid;
    const db = admin.firestore();
    const building = data.building === true;
    const needsAdmin =
      building ||
      rawPaths.some((p) => typeof p === 'string' && !isGlMediaPath(p, uid));
    const isAdmin = needsAdmin
      ? await isRulesAdmin(db, request.auth.token)
      : false;
    // Only staff own Guided Learning media; students and anonymous sessions never start a scan.
    const allowed =
      isAdmin ||
      (await isDistrictStaffToken(db, request.auth.token)) ||
      (!needsAdmin && (await isRulesAdmin(db, request.auth.token)));
    if (!allowed) {
      throw new HttpsError('permission-denied', 'Staff access required.');
    }
    if (building && !isAdmin) {
      throw new HttpsError('permission-denied', 'Admin access required.');
    }
    // Teachers release only their own uploads; admins edit sets that hold other admins' files.
    const paths = [
      ...new Set(
        rawPaths.filter(
          (p): p is string =>
            typeof p === 'string' && isGlMediaPath(p, isAdmin ? undefined : uid)
        )
      ),
    ];
    const deleted = await gcOrphanedSlidePaths(
      paths,
      building
        ? { ignoreBuildingSetId: setId, allRevisions: true }
        : { ignorePersonal: { uid, setId }, allRevisions: isAdmin }
    );
    if (deleted.length > 0) {
      logger.info('[gcGuidedLearningMedia] released editor media', {
        setId,
        by: uid,
        paths: deleted,
      });
    }
    return { deleted: deleted.length };
  }
);
