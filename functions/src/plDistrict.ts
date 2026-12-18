// Professional Learning district report for Managers (docs/plans/PROFESSIONAL_LEARNING.md L28, L36): one school year's hours and required-training completion, as counts.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import type * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { OPERATOR_ORG_ID } from './authz';
import { plEditorRole } from './plRoles';
import { readPlConfig } from './plAuthoring';
import { readAssignment, type PlAssignment } from './plProgressLogic';
import { isPathData } from './plPathLogic';
import { assignedPeople } from './plReportLogic';
import { activeMembers, learnerProgress, reportCaller } from './plReports';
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

/** The district report for one school year. */
export async function buildDistrictReport(
  db: Db,
  schoolYear: number
): Promise<PlDistrictReport> {
  const { start, end } = schoolYearRange(schoolYear);
  const [members, buildings, config, recordSnap, assignSnap] =
    await Promise.all([
      activeMembers(db),
      db.collection(`organizations/${OPERATOR_ORG_ID}/buildings`).get(),
      db.doc('pl_config/settings').get(),
      db
        .collection('pl_records')
        .where('completedAt', '>=', start)
        .where('completedAt', '<', end)
        .select('email', 'hours')
        .get(),
      db.collection('pl_assignments').get(),
    ]);
  const records: PlRecordFact[] = recordSnap.docs.flatMap((d) => {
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
    const finished = new Set(
      [...progress[i]]
        .filter(([, p]) => p.state === 'completed')
        .map(([email]) => email)
    );
    return [
      {
        id: snap.id,
        title: typeof title === 'string' ? title : '',
        kind: isPathData(data) ? 'path' : 'module',
        assigned: assignedPeople(byItem.get(snap.id) ?? [], members),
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
  return districtCounts({
    schoolYear,
    members,
    records,
    required,
    buildingName: (id) => (id ? (buildingNames.get(id) ?? id) : 'No building'),
    positionName: (id) =>
      id
        ? (positions.find((p) => p.id === id)?.name ?? 'Removed position')
        : 'No position',
  });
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
    if (role !== 'manager' && role !== 'admin') {
      throw new HttpsError('permission-denied', 'Managers only.');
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
    return buildDistrictReport(db, year);
  }
);
