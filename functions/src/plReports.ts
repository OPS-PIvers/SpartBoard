// Professional Learning reports (docs/plans/PROFESSIONAL_LEARNING.md L28, L36): counts and group results for a module's editors.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { OPERATOR_ORG_ID, isLiveCaller, isRevokedMemberStatus } from './authz';
import { isDistrictStaffToken } from './districtStaff';
import { isGlobalFeatureGranted } from './featureGrant';
import { plCanEdit, plEditorRole } from './plRoles';
import { plOwner, readSessionEntries, SESSION_COLLECTIONS } from './plSessions';
import {
  readAssignment,
  readModule,
  readProgress,
  type PlAssignment,
  type PlMember,
} from './plProgressLogic';
import { isPathData } from './plPathLogic';
import {
  REPORTED_KINDS,
  assignedPeople,
  moduleCounts,
  type PlModuleCounts,
} from './plReportLogic';
import {
  MIN_RESPONSES,
  quizSessionSummary,
  videoSessionSummary,
} from './mcp/resultsTools';

type Db = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

/** One scored Part's group results; hidden until MIN_RESPONSES people finish. */
export interface PlPartResults {
  partId: string;
  title: string;
  kind: string;
  hidden: boolean;
  finished: number;
  average: number | null;
  bands: { label: string; count: number }[];
  questions: { number: number; text: string; percentCorrect: number | null }[];
}

export interface PlModuleReport extends PlModuleCounts {
  minGroup: number;
  parts: PlPartResults[];
}

const rec = (v: unknown): Doc =>
  v && typeof v === 'object' && !Array.isArray(v) ? { ...v } : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string =>
  typeof v === 'string' || typeof v === 'number' ? String(v) : '';
const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

/** The connector's summary shape, cut to what the report shows. */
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
    finished: hidden ? 0 : (num(summary.completed_responses) ?? 0),
    average: hidden ? null : num(summary.average_percent),
    bands: hidden
      ? []
      : list(summary.score_bands).map((b) => ({
          label: text(rec(b).percent),
          count: num(rec(b).students) ?? 0,
        })),
    questions: hidden
      ? []
      : list(summary.questions).map((q, i) => ({
          number: num(rec(q).number) ?? i + 1,
          text: text(rec(q).text),
          percentCorrect: num(rec(q).percent_correct),
        })),
  };
}

async function activeMembers(db: Db): Promise<PlMember[]> {
  const snap = await db
    .collection(`organizations/${OPERATOR_ORG_ID}/members`)
    .get();
  return snap.docs
    .filter((d) => !isRevokedMemberStatus(d.get('status')))
    .map((d) => ({
      email: d.id.toLowerCase(),
      positionId: text(d.get('positionId')),
      buildingIds: list(d.get('buildingIds')).filter(
        (x): x is string => typeof x === 'string'
      ),
    }));
}

/** Each learner's state with this module, from their progress docs. */
async function learnerStates(
  db: Db,
  moduleId: string
): Promise<Map<string, 'in-progress' | 'completed'>> {
  const snap = await db
    .collectionGroup('items')
    .where('moduleId', '==', moduleId)
    .get();
  const out = new Map<string, 'in-progress' | 'completed'>();
  for (const d of snap.docs) {
    const owner = d.ref.parent.parent;
    if (!owner || owner.parent.id !== 'pl_progress') continue;
    const progress = readProgress(d.data());
    if (progress) out.set(owner.id.toLowerCase(), progress.state);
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

/** The module report: who has it and the group results of its scored Parts. */
export async function buildModuleReport(
  db: Db,
  moduleId: string,
  moduleData: Doc
): Promise<PlModuleReport> {
  const module = readModule(moduleData);
  const [assignSnap, members, states, sessions] = await Promise.all([
    db.collection('pl_assignments').where('moduleId', '==', moduleId).get(),
    activeMembers(db),
    learnerStates(db, moduleId),
    db.doc(`pl_sessions/${moduleId}`).get(),
  ]);
  const assignments = assignSnap.docs
    .map((d) => readAssignment(d.data()))
    .filter((a): a is PlAssignment => a !== null);
  const counts = moduleCounts(assignedPeople(assignments, members), states);
  const entries = readSessionEntries(sessions.data());
  const titles = new Map(
    list(moduleData.parts).map((p) => [text(rec(p).id), text(rec(p).title)])
  );
  const scored = (module?.parts ?? []).filter(
    (p) => REPORTED_KINDS.includes(p.kind) && entries[p.id]
  );
  const parts = await Promise.all(
    scored.map(async (p) => {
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
  return { ...counts, minGroup: MIN_RESPONSES, parts };
}

export const plModuleReportV1 = onCall(
  { memory: '512MiB', cors: ALLOWED_ORIGINS, invoker: 'public' },
  async (request) => {
    // A view-as tab never counts as an editor, as in the rules' plSees.
    if (await assertViewAsAllowed(request, { read: true })) {
      throw new HttpsError('permission-denied', 'Open your own account.');
    }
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
    const body = rec(request.data);
    const moduleId = typeof body.moduleId === 'string' ? body.moduleId : '';
    if (!moduleId || moduleId.length > 200 || moduleId.includes('/')) {
      throw new HttpsError('invalid-argument', 'Module required.');
    }
    const snap = await db.doc(`pl_modules/${moduleId}`).get();
    const data = snap.data();
    if (
      !data ||
      !plCanEdit(
        await plEditorRole(db, email),
        email,
        String(data.ownerEmail ?? '')
      )
    ) {
      throw new HttpsError('not-found', 'Module not found.');
    }
    if (isPathData(data)) {
      throw new HttpsError('invalid-argument', 'This is a path.');
    }
    return buildModuleReport(db, moduleId, data);
  }
);
