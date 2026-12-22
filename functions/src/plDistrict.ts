import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import * as logger from 'firebase-functions/logger';
import './functionsInit';
import { safeErr } from './safeLog';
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

export type VerifiedStaffEmails = (
  uids: readonly string[]
) => Promise<Map<string, string>>;

const AUTH_BATCH = 100;

export const authVerifiedEmails: VerifiedStaffEmails = async (uids) => {
  const out = new Map<string, string>();
  for (let i = 0; i < uids.length; i += AUTH_BATCH) {
    const { users } = await admin
      .auth()
      .getUsers(uids.slice(i, i + AUTH_BATCH).map((uid) => ({ uid })));
    for (const u of users) {
      if (
        !u.disabled &&
        u.emailVerified &&
        typeof u.email === 'string' &&
        u.customClaims?.studentRole !== true
      )
        out.set(u.uid, u.email.trim().toLowerCase());
    }
  }
  return out;
};

function licensureOwnerUid(
  ref: admin.firestore.DocumentReference
): string | null {
  const owner = ref.parent.parent;
  return ref.id === 'licensure' &&
    ref.parent.id === 'userProfile' &&
    owner !== null &&
    owner.parent.id === 'users' &&
    owner.parent.parent === null
    ? owner.id
    : null;
}

export async function licensureTopicCounts(
  db: Db,
  staff: ReadonlySet<string>,
  verifiedEmails: VerifiedStaffEmails = authVerifiedEmails
): Promise<PlTopicCounts> {
  const snap = await db
    .collectionGroup('userProfile')
    .where('plLicensure', '==', true)
    .get();
  const owned = snap.docs.flatMap((d) => {
    const uid = licensureOwnerUid(d.ref);
    const p = uid ? readLicensure(d.data()) : null;
    return uid && p ? [{ uid, p }] : [];
  });
  const authEmails = await verifiedEmails([
    ...new Set(owned.map((o) => o.uid)),
  ]);
  const seen = new Set<string>();
  const profiles = owned.flatMap(({ uid, p }) => {
    const email = authEmails.get(uid);
    if (!email || email !== p.email || !staff.has(email) || seen.has(email))
      return [];
    seen.add(email);
    return [p];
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
      ).catch((err: unknown) => {
        logger.error('plDistrictReport: topic counts failed', {
          err: safeErr(err),
        });
        return null;
      });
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
