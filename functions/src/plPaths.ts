import { logger } from 'firebase-functions';
import { randomInt } from 'node:crypto';
import type * as admin from './firebaseAdmin';
import { OPERATOR_ORG_ID } from './authz';
import { safeErr } from './safeLog';
import { plEditorRole } from './plRoles';
import {
  assignmentReaches,
  certificateCode,
  CODE_ALPHABET_SIZE,
  CODE_LENGTH,
  completionDocs,
  readAssignment,
  readModuleInfo,
  readProgress,
  type PlMember,
  type PlProgress,
} from './plProgressLogic';
import {
  moduleFacts,
  pathProgress,
  readPath,
  walkPath,
  type PlPath,
  type WalkLearnerFacts,
} from './plPathLogic';

type Db = admin.firestore.Firestore;

export type PlLearnerFacts = PlMember & WalkLearnerFacts;

interface Person {
  email: string;
  uid: string;
  name: string;
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

export async function learnerFacts(
  db: Db,
  email: string
): Promise<PlLearnerFacts> {
  const member = (
    await db.doc(`organizations/${OPERATOR_ORG_ID}/members/${email}`).get()
  ).data();
  const buildingIds = strings(member?.buildingIds);
  const buildings =
    buildingIds.length > 0
      ? await db.getAll(
          ...buildingIds.map((id) =>
            db.doc(`organizations/${OPERATOR_ORG_ID}/buildings/${id}`)
          )
        )
      : [];
  const levels = new Set(
    buildings
      .map((b): unknown => b.data()?.type)
      .filter((t): t is string => typeof t === 'string')
  );
  return {
    email,
    positionId: typeof member?.positionId === 'string' ? member.positionId : '',
    buildingIds,
    buildingLevels: [...levels],
  };
}

export async function pathReach(
  db: Db,
  pathId: string,
  path: PlPath,
  me: PlMember
): Promise<string | null | undefined> {
  if (path.status !== 'published') return undefined;
  const assignments = await db
    .collection('pl_assignments')
    .where('moduleId', '==', pathId)
    .get();
  const reaching = assignments.docs.find((d) => {
    const a = readAssignment(d.data());
    return a !== null && assignmentReaches(a, me);
  });
  if (reaching) return reaching.id;
  return path.catalog ? null : undefined;
}

const lowerText = (v: unknown): string =>
  typeof v === 'string' ? v.trim().toLowerCase() : '';

export async function pathModuleAccess(
  db: Db,
  pathId: string,
  pathData: Record<string, unknown>,
  moduleIds: readonly string[]
): Promise<{ usable: Set<string>; foreign: boolean }> {
  const owner = lowerText(pathData.ownerEmail);
  const ids = [...new Set(moduleIds)].filter(Boolean);
  const [snaps, role, curation] = await Promise.all([
    ids.length > 0
      ? db.getAll(...ids.map((id) => db.doc(`pl_modules/${id}`)))
      : Promise.resolve([]),
    owner ? plEditorRole(db, owner) : Promise.resolve(null),
    db.doc(`${PATH_CURATION_COLLECTION}/${pathId}`).get(),
  ]);
  const curationData = curation.data();
  const curated = new Set(
    owner !== '' && lowerText(curationData?.ownerEmail) === owner
      ? strings(curationData?.moduleIds)
      : []
  );
  const broad = role === 'admin' || role === 'manager';
  const usable = new Set<string>();
  let foreign = false;
  ids.forEach((id, i) => {
    const snap = snaps[i];
    if (!snap?.exists) return;
    if (
      broad ||
      curated.has(id) ||
      (owner !== '' && lowerText(snap.data()?.ownerEmail) === owner)
    )
      usable.add(id);
    else foreign = true;
  });
  return { usable, foreign };
}

export const PATH_CURATION_COLLECTION = 'pl_path_curation';

export async function curatePath(
  db: Db,
  email: string,
  pathId: string,
  savedModuleIds: readonly string[]
): Promise<boolean> {
  const role = await plEditorRole(db, email);
  if (role !== 'admin' && role !== 'manager') return false;
  const data = (await db.doc(`pl_modules/${pathId}`).get()).data();
  const path = readPath(data);
  if (!path) return false;
  const saved = new Set(savedModuleIds);
  await db.doc(`${PATH_CURATION_COLLECTION}/${pathId}`).set({
    ownerEmail: lowerText(data?.ownerEmail),
    moduleIds: [...new Set(path.nodes.map((n) => n.moduleId))].filter(
      (id) => id && saved.has(id)
    ),
    by: email.toLowerCase(),
    at: Date.now(),
  });
  return true;
}

export interface ReachingPath {
  id: string;
  data: Record<string, unknown>;
  path: PlPath;
  assignmentId: string | null;
}

export async function pathsWithModule(
  db: Db,
  moduleId: string,
  me: PlMember
): Promise<ReachingPath[]> {
  const snap = await db
    .collection('pl_modules')
    .where('moduleIds', 'array-contains', moduleId)
    .get();
  const out: ReachingPath[] = [];
  for (const doc of snap.docs) {
    const data = doc.data();
    const path = readPath(data);
    if (!path || !path.nodes.some((n) => n.moduleId === moduleId)) continue;
    const access = await pathModuleAccess(
      db,
      doc.id,
      data,
      path.nodes.map((n) => n.moduleId)
    );
    if (access.foreign || !access.usable.has(moduleId)) continue;
    const assignmentId = await pathReach(db, doc.id, path, me);
    if (assignmentId === undefined) continue;
    out.push({ id: doc.id, data, path, assignmentId });
  }
  return out;
}

export type PathOutcome = 'completed' | 'open' | 'already';

export async function finishPath(
  db: Db,
  who: Person,
  me: WalkLearnerFacts,
  target: ReachingPath,
  now = Date.now()
): Promise<PathOutcome> {
  const { email } = who;
  const ids = [...new Set(target.path.nodes.map((n) => n.moduleId))].filter(
    Boolean
  );
  const snaps =
    ids.length > 0
      ? await db.getAll(
          ...ids.map((id) => db.doc(`pl_progress/${email}/items/${id}`))
        )
      : [];
  const progress = new Map<string, PlProgress | null>(
    ids.map((id, i) => [id, readProgress(snaps[i]?.data())])
  );
  const walk = walkPath(
    target.path.nodes,
    (id) => moduleFacts(progress.get(id) ?? null),
    me
  );
  if (!walk.finished) return 'open';

  const routeIds = walk.route.map((r) => r.moduleId);
  const moduleDocs = await db.getAll(
    ...routeIds.map((id) => db.doc(`pl_modules/${id}`))
  );
  const moduleTitles = moduleDocs.map(
    (d) => readModuleInfo(d.data()).title || 'Untitled module'
  );

  const ref = db.doc(`pl_progress/${email}/items/${target.id}`);
  return db.runTransaction(async (tx) => {
    const prior = readProgress((await tx.get(ref)).data());
    if (prior?.state === 'completed') return 'already';
    const next = pathProgress(
      target.id,
      target.path,
      walk,
      progress,
      target.assignmentId,
      now
    );
    const code = certificateCode(
      Uint8Array.from({ length: CODE_LENGTH }, () =>
        randomInt(CODE_ALPHABET_SIZE)
      )
    );
    const done = completionDocs(readModuleInfo(target.data), next, who, code);
    if (!done) return 'open';
    const recordRef = db.collection('pl_records').doc();
    tx.create(recordRef, { ...done.record, kind: 'path', moduleTitles });
    tx.create(db.doc(`pl_certificates/${code}`), {
      ...done.certificate,
      kind: 'path',
      moduleTitles,
    });
    tx.set(ref, { ...next, kind: 'path', recordId: recordRef.id });
    return 'completed';
  });
}

export async function completePathsWith(
  db: Db,
  who: Person,
  moduleId: string
): Promise<void> {
  try {
    const me = await learnerFacts(db, who.email);
    for (const target of await pathsWithModule(db, moduleId, me)) {
      await finishPath(db, who, me, target);
    }
  } catch (err) {
    logger.error('Professional Learning path completion failed', {
      moduleId,
      err: safeErr(err),
    });
  }
}
