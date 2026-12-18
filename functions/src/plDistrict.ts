// Professional Learning district report (docs/plans/PROFESSIONAL_LEARNING.md L17, L28, L36): one school year's hours and required-training completion, as counts; a building admin sees their buildings' required training.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import type * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { OPERATOR_ORG_ID, isRevokedMemberStatus } from './authz';
import {
  buildingIdVariants,
  canonicalizeBuildingIdsServer,
} from './buildingIds';
import { plEditorRole } from './plRoles';
import { readPlConfig } from './plAuthoring';
import {
  currentCycle,
  readAssignment,
  type PlAssignment,
} from './plProgressLogic';
import { isPathData } from './plPathLogic';
import { assignedPeople } from './plReportLogic';
import { learnerProgress, reportCaller, staffMembers } from './plReports';
import { MIN_RESPONSES } from './mcp/resultsTools';
import {
  readLicensure,
  topicCounts,
  type PlTopicCounts,
  type PlTopicRecord,
} from './plLicensureLogic';
import {
  FIRST_SCHOOL_YEAR,
  districtCounts,
  schoolYearOf,
  schoolYearRange,
  type PlDistrictReport,
  type PlRecordFact,
  type PlRequiredItem,
} from './plDistrictLogic';

type Db = admin.firestore.Firestore;

/** A building admin's buildings, every stored form of each id, or null for anyone else (L17). */
export async function buildingAdminScope(
  db: Db,
  email: string
): Promise<Set<string> | null> {
  const snap = await db
    .doc(`organizations/${OPERATOR_ORG_ID}/members/${email}`)
    .get();
  if (
    !snap.exists ||
    snap.get('roleId') !== 'building_admin' ||
    isRevokedMemberStatus(snap.get('status'))
  ) {
    return null;
  }
  const raw: unknown = snap.get('buildingIds');
  const ids = canonicalizeBuildingIdsServer(Array.isArray(raw) ? raw : []);
  return ids.length ? new Set(ids.flatMap(buildingIdVariants)) : null;
}

/** How many current staff still need each mandatory topic, from the private licensure profiles (L19); counts only. */
export async function licensureTopicCounts(
  db: Db,
  staff: ReadonlySet<string>
): Promise<PlTopicCounts> {
  const snap = await db
    .collectionGroup('userProfile')
    .where('plLicensure', '==', true)
    .get();
  const profiles = snap.docs.flatMap((d) => {
    const p = d.id === 'licensure' ? readLicensure(d.data()) : null;
    return p && staff.has(p.email) ? [p] : [];
  });
  const emails = [...new Set(profiles.map((p) => p.email))];
  const records = new Map<string, PlTopicRecord[]>();
  for (let i = 0; i < emails.length; i += 30) {
    const chunk = await db
      .collection('pl_records')
      .where('email', 'in', emails.slice(i, i + 30))
      .select('email', 'completedAt', 'topics')
      .get();
    for (const d of chunk.docs) {
      const email: unknown = d.get('email');
      const at: unknown = d.get('completedAt');
      const topics: unknown = d.get('topics');
      if (typeof email !== 'string' || typeof at !== 'number') continue;
      const key = email.toLowerCase();
      const list = records.get(key) ?? [];
      list.push({
        completedAt: at,
        topics: Array.isArray(topics)
          ? topics.filter((t): t is string => typeof t === 'string')
          : [],
      });
      records.set(key, list);
    }
  }
  return topicCounts({ profiles, records, staff, minGroup: MIN_RESPONSES });
}

/** The district report for one school year, or a building admin's part of it. */
export async function buildDistrictReport(
  db: Db,
  schoolYear: number,
  buildingScope?: ReadonlySet<string>
): Promise<PlDistrictReport> {
  const { start, end } = schoolYearRange(schoolYear);
  const [staff, buildings, config, recordSnap, assignSnap] = await Promise.all([
    staffMembers(db),
    db.collection(`organizations/${OPERATOR_ORG_ID}/buildings`).get(),
    db.doc('pl_config/settings').get(),
    buildingScope
      ? null
      : db
          .collection('pl_records')
          .where('completedAt', '>=', start)
          .where('completedAt', '<', end)
          .select('email', 'hours')
          .get(),
    db.collection('pl_assignments').get(),
  ]);
  const records: PlRecordFact[] = (recordSnap?.docs ?? []).flatMap((d) => {
    const email: unknown = d.get('email');
    const hours: unknown = d.get('hours');
    return typeof email === 'string'
      ? [
          {
            email: email.toLowerCase(),
            hours: typeof hours === 'number' && hours > 0 ? hours : 0,
          },
        ]
      : [];
  });

  const byItem = new Map<string, PlAssignment[]>();
  for (const d of assignSnap.docs) {
    const a = readAssignment(d.data());
    if (a) byItem.set(a.moduleId, [...(byItem.get(a.moduleId) ?? []), a]);
  }
  const ids = [...byItem.keys()];
  const [items, progress] = await Promise.all([
    ids.length
      ? db.getAll(...ids.map((id) => db.doc(`pl_modules/${id}`)))
      : Promise.resolve([]),
    Promise.all(ids.map((id) => learnerProgress(db, id))),
  ]);
  const required: PlRequiredItem[] = items.flatMap((snap, i) => {
    const data = snap.data();
    if (!data) return [];
    const title: unknown = data.title;
    // A completion past a repeat's reopen date no longer counts (L14).
    const repeats = (byItem.get(snap.id) ?? []).flatMap((a) =>
      a.repeat ? [a.repeat] : []
    );
    const now = Date.now();
    const finished = new Set(
      [...progress[i]]
        .filter(([, p]) => currentCycle(p, repeats, now)?.state === 'completed')
        .map(([email]) => email)
    );
    return [
      {
        id: snap.id,
        title: typeof title === 'string' ? title : '',
        kind: isPathData(data) ? 'path' : 'module',
        assigned: assignedPeople(byItem.get(snap.id) ?? [], staff),
        finished,
      },
    ];
  });

  const buildingNames = new Map(
    buildings.docs.map((b) => {
      const name: unknown = b.get('name');
      return [b.id, typeof name === 'string' && name ? name : b.id];
    })
  );
  const positions = readPlConfig(config.data()).positions;
  const topics = buildingScope
    ? null
    : await licensureTopicCounts(
        db,
        new Set(staff.members.map((m) => m.email))
      );
  const counts = districtCounts({
    schoolYear,
    members: staff.members,
    records,
    required,
    buildingName: (id) => (id ? (buildingNames.get(id) ?? id) : 'No building'),
    positionName: (id) =>
      id
        ? (positions.find((p) => p.id === id)?.name ?? 'Removed position')
        : 'No position',
    buildings: buildingScope,
  });
  return { ...counts, topics };
}

export const plDistrictReportV1 = onCall(
  { memory: '1GiB', cors: ALLOWED_ORIGINS, invoker: 'public' },
  async (request) => {
    // A view-as tab never counts as a Manager, as in the rules' plSees.
    if (await assertViewAsAllowed(request, { read: true })) {
      throw new HttpsError('permission-denied', 'Open your own account.');
    }
    const { db, email } = await reportCaller(request);
    const role = await plEditorRole(db, email);
    const scope =
      role === 'manager' || role === 'admin'
        ? undefined
        : await buildingAdminScope(db, email);
    if (scope === null) {
      throw new HttpsError(
        'permission-denied',
        'Managers and building admins only.'
      );
    }
    const data: unknown = request.data;
    const asked: unknown =
      data && typeof data === 'object' && 'schoolYear' in data
        ? data.schoolYear
        : undefined;
    const now = schoolYearOf(Date.now());
    const year =
      typeof asked === 'number' && Number.isInteger(asked) ? asked : now;
    if (year < FIRST_SCHOOL_YEAR || year > now) {
      throw new HttpsError('invalid-argument', 'School year out of range.');
    }
    return buildDistrictReport(db, year, scope);
  }
);
