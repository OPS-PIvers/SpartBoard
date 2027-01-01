import {
  onCall,
  HttpsError,
  type CallableRequest,
} from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { OPERATOR_ORG_ID, isLiveCaller, isRevokedMemberStatus } from './authz';
import { isDistrictStaffToken, isStaffMemberData } from './districtStaff';
import { isGlobalFeatureGranted } from './featureGrant';
import { plCanEdit, plEditorRole, type PlEditorRole } from './plRoles';
import { plOwner, readSessionEntries, SESSION_COLLECTIONS } from './plSessions';
import {
  currentCycle,
  isStuck,
  readAssignment,
  readModule,
  readProgress,
  type PlAssignment,
  type PlMember,
  type PlProgress,
} from './plProgressLogic';
import { isPathData, readPath, type WalkLearnerFacts } from './plPathLogic';
import {
  REPORTED_KINDS,
  assignedPeople,
  feedbackAverages,
  moduleCounts,
  pathCounts,
  type PlModuleCounts,
  type PlPathReport,
  type PlStatementAverage,
} from './plReportLogic';
import {
  MIN_RESPONSES,
  quizSessionSummary,
  videoSessionSummary,
} from './mcp/resultsTools';
import { finiteOrNull } from './utils/guards';

type Db = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

export interface PlPartResults {
  partId: string;
  title: string;
  kind: string;
  hidden: boolean;
  finished: number;
  average: number | null;
  bands: { label: string; count: number }[];
  questions: { number: number; text: string; percentCorrect: number | null }[];
  statements?: PlStatementAverage[];
}

export interface PlModuleReport extends PlModuleCounts {
  minGroup: number;
  stuck: number;
  parts: PlPartResults[];
}

const rec = (v: unknown): Doc =>
  v && typeof v === 'object' && !Array.isArray(v) ? { ...v } : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string =>
  typeof v === 'string' || typeof v === 'number' ? String(v) : '';

export function partResults(
  part: { id: string; title: string; kind: string },
  summary: Doc
): PlPartResults {
  const hidden = summary.suppressed === true;
  return {
    partId: part.id,
    title: part.title,
    kind: part.kind,
    hidden,
    finished: hidden ? 0 : (finiteOrNull(summary.completed_responses) ?? 0),
    average: hidden ? null : finiteOrNull(summary.average_percent),
    bands: hidden
      ? []
      : list(summary.score_bands).map((b) => ({
          label: text(rec(b).percent),
          count: finiteOrNull(rec(b).students) ?? 0,
        })),
    questions: hidden
      ? []
      : list(summary.questions).map((q, i) => ({
          number: finiteOrNull(rec(q).number) ?? i + 1,
          text: text(rec(q).text),
          percentCorrect: finiteOrNull(rec(q).percent_correct),
        })),
  };
}

export interface PlStaff {
  members: PlMember[];
  left: Set<string>;
  staffEmails: Set<string>;
}

export async function staffMembers(db: Db): Promise<PlStaff> {
  const snap = await db
    .collection(`organizations/${OPERATOR_ORG_ID}/members`)
    .get();
  const gone = (d: (typeof snap.docs)[number]) =>
    isRevokedMemberStatus(d.get('status'));
  const left = new Set(snap.docs.filter(gone).map((d) => d.id.toLowerCase()));
  const members = snap.docs
    .filter((d) => !gone(d))
    .map((d) => ({
      email: d.id.toLowerCase(),
      positionId: text(d.get('positionId')),
      buildingIds: list(d.get('buildingIds')).filter(
        (x): x is string => typeof x === 'string'
      ),
    }));
  const staffEmails = new Set(
    snap.docs
      .filter((d) => isStaffMemberData(d.data()))
      .map((d) => d.id.toLowerCase())
  );
  return { members, left, staffEmails };
}

export async function learnerProgress(
  db: Db,
  moduleId: string
): Promise<Map<string, PlProgress>> {
  const snap = await db
    .collectionGroup('items')
    .where('moduleId', '==', moduleId)
    .get();
  const out = new Map<string, PlProgress>();
  for (const d of snap.docs) {
    const owner = d.ref.parent.parent;
    if (!owner || owner.parent.id !== 'pl_progress') continue;
    const progress = readProgress(d.data());
    if (progress) out.set(owner.id.toLowerCase(), progress);
  }
  return out;
}

async function partSummary(
  db: Db,
  moduleId: string,
  kind: string,
  sessionId: string
): Promise<Doc | null> {
  const collection = SESSION_COLLECTIONS[kind];
  if (!collection) return null;
  const snap = await db.doc(`${collection}/${sessionId}`).get();
  if (!snap.exists) return null;
  const owner = { db, uid: plOwner(moduleId) };
  if (kind === 'video-activity') return videoSessionSummary(owner, snap);
  return quizSessionSummary(owner, snap, async () =>
    list(
      (
        await db
          .doc(`users/${owner.uid}/quiz_assignments/${sessionId}/key/answers`)
          .get()
      ).get('questions')
    )
  );
}

async function moduleAssignments(db: Db, id: string) {
  const snap = await db
    .collection('pl_assignments')
    .where('moduleId', '==', id)
    .get();
  return snap.docs
    .map((d) => readAssignment(d.data()))
    .filter((a): a is PlAssignment => a !== null);
}

async function assignedTo(db: Db, id: string, staff: PlStaff) {
  return assignedPeople(await moduleAssignments(db, id), staff);
}

export async function buildModuleReport(
  db: Db,
  moduleId: string,
  moduleData: Doc
): Promise<PlModuleReport> {
  const module = readModule(moduleData);
  const [staff, assignments, progress, sessions] = await Promise.all([
    staffMembers(db),
    moduleAssignments(db, moduleId),
    learnerProgress(db, moduleId),
    db.doc(`pl_sessions/${moduleId}`).get(),
  ]);
  const assigned = assignedPeople(assignments, staff);
  const repeats = assignments.flatMap((a) => (a.repeat ? [a.repeat] : []));
  const now = Date.now();
  const states = new Map(
    [...progress].flatMap(([e, p]) => {
      const current = currentCycle(p, repeats, now);
      return current ? [[e, current.state] as const] : [];
    })
  );
  const counts = moduleCounts(assigned, states);
  const entries = readSessionEntries(sessions.data());
  const titles = new Map(
    list(moduleData.parts).map((p) => [text(rec(p).id), text(rec(p).title)])
  );
  const reported = (module?.parts ?? []).filter(
    (p) =>
      p.kind === 'feedback' ||
      (REPORTED_KINDS.includes(p.kind) && entries[p.id])
  );
  const parts = await Promise.all(
    reported.map(async (p): Promise<PlPartResults> => {
      if (p.kind === 'feedback') {
        return {
          partId: p.id,
          title: titles.get(p.id) ?? '',
          kind: p.kind,
          average: null,
          bands: [],
          questions: [],
          ...feedbackAverages(p, progress.values(), MIN_RESPONSES),
        };
      }
      const summary = await partSummary(
        db,
        moduleId,
        p.kind,
        entries[p.id].sessionId
      );
      return partResults(
        { id: p.id, title: titles.get(p.id) ?? '', kind: p.kind },
        summary ?? { suppressed: true }
      );
    })
  );
  const stuck = [...progress.values()].filter((p) =>
    (module?.parts ?? []).some((part) => isStuck(part, p))
  ).length;
  return { ...counts, minGroup: MIN_RESPONSES, stuck, parts };
}

async function reportableModules(
  db: Db,
  viewer: { email: string; role: PlEditorRole | null },
  moduleIds: readonly string[]
): Promise<Set<string>> {
  const snaps =
    moduleIds.length > 0
      ? await db.getAll(...moduleIds.map((id) => db.doc(`pl_modules/${id}`)))
      : [];
  return new Set(
    moduleIds.filter((_, i) => {
      const data = snaps[i]?.data();
      return (
        !!data &&
        !isPathData(data) &&
        plCanEdit(viewer.role, viewer.email, text(data.ownerEmail))
      );
    })
  );
}

export async function buildPathReport(
  db: Db,
  pathId: string,
  pathData: Doc,
  viewer: { email: string; role: PlEditorRole | null }
): Promise<PlPathReport> {
  const path = readPath(pathData);
  if (!path) throw new HttpsError('invalid-argument', 'This is not a path.');
  const moduleIds = [...new Set(path.nodes.map((n) => n.moduleId))];
  const reportable = await reportableModules(db, viewer, moduleIds);
  const [staff, buildings, progress] = await Promise.all([
    staffMembers(db),
    db.collection(`organizations/${OPERATOR_ORG_ID}/buildings`).get(),
    Promise.all(
      moduleIds.map((id) =>
        reportable.has(id)
          ? learnerProgress(db, id)
          : Promise.resolve(new Map<string, PlProgress>())
      )
    ),
  ]);
  const assigned = await assignedTo(db, pathId, staff);
  const levelOf = new Map(
    buildings.docs.map((b) => [b.id, text(b.get('type'))])
  );
  const facts = new Map<string, WalkLearnerFacts>(
    staff.members.map((m) => [
      m.email,
      {
        positionId: m.positionId,
        buildingLevels: m.buildingIds
          .map((id) => levelOf.get(id) ?? '')
          .filter(Boolean),
      },
    ])
  );
  return pathCounts(
    path,
    assigned,
    new Map(moduleIds.map((id, i) => [id, progress[i]])),
    (email) => facts.get(email),
    MIN_RESPONSES
  );
}

export async function reportCaller(
  request: CallableRequest
): Promise<{ db: Db; email: string }> {
  const auth = request.auth;
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const email = (auth.token.email ?? '').toLowerCase();
  const db = admin.firestore();
  if (
    !email ||
    auth.token.email_verified !== true ||
    !(await isDistrictStaffToken(db, auth.token)) ||
    !(await isLiveCaller(db, auth.token)) ||
    !(await isGlobalFeatureGranted(
      db,
      'professional-learning',
      email,
      auth.uid
    ))
  ) {
    throw new HttpsError('permission-denied', 'Staff account required.');
  }
  return { db, email };
}

async function reportTarget(request: CallableRequest): Promise<{
  db: Db;
  id: string;
  data: Doc;
  viewer: { email: string; role: PlEditorRole | null };
}> {
  const { db, email } = await reportCaller(request);
  const body = rec(request.data);
  const id = typeof body.moduleId === 'string' ? body.moduleId : '';
  if (!id || id.length > 200 || id.includes('/')) {
    throw new HttpsError('invalid-argument', 'Module required.');
  }
  const data = (await db.doc(`pl_modules/${id}`).get()).data();
  const role = await plEditorRole(db, email);
  if (!data || !plCanEdit(role, email, text(data.ownerEmail))) {
    throw new HttpsError('not-found', 'Module not found.');
  }
  return { db, id, data, viewer: { email, role } };
}

export const plModuleReportV1 = onCall(
  { memory: '512MiB', cors: ALLOWED_ORIGINS, invoker: 'public' },
  async (request) => {
    if (await assertViewAsAllowed(request, { read: true })) {
      throw new HttpsError('permission-denied', 'Open your own account.');
    }
    const { db, id, data } = await reportTarget(request);
    if (isPathData(data)) {
      throw new HttpsError('invalid-argument', 'This is a path.');
    }
    return buildModuleReport(db, id, data);
  }
);

export const plPathReportV1 = onCall(
  { memory: '512MiB', cors: ALLOWED_ORIGINS, invoker: 'public' },
  async (request) => {
    if (await assertViewAsAllowed(request, { read: true })) {
      throw new HttpsError('permission-denied', 'Open your own account.');
    }
    const { db, id, data, viewer } = await reportTarget(request);
    return buildPathReport(db, id, data, viewer);
  }
);
