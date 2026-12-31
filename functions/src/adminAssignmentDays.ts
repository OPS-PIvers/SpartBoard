import * as admin from './firebaseAdmin';
import { addDays, chicagoDateKey, chicagoHour } from './adminAnalyticsHistory';
import { chunk } from './utils/chunk';

type Db = admin.firestore.Firestore;
type DocRef = admin.firestore.DocumentReference;
type Snap = admin.firestore.QueryDocumentSnapshot;

const HOUR_MS = 60 * 60 * 1000;
export const ASSIGNMENT_DAYS = 'analytics_assignment_days';
export const ALL_BUILDINGS = '_all';
const SERIES_WEEKS = 26;
const RECENT_DAYS = 30;
const CATCH_UP_DAYS = 3;
const MAX_LAGS_PER_DAY = 200;

export type AssignmentEventKind = 'created' | 'started' | 'submitted';

export interface AssignmentCounts {
  created: number;
  started: number;
  submitted: number;
}

export interface AssignmentEvent {
  kind: AssignmentEventKind;
  type: string;
  at: number;
  teacherUid: string;
}

export interface ScoreLag {
  type: string;
  at: number;
  teacherUid: string;
  hours: number;
}

export type BuildingTypeCounts = Record<
  string,
  Record<string, AssignmentCounts>
>;

export interface AssignmentDayDoc {
  date: string;
  buildings: BuildingTypeCounts;
  teacherUids: string[];
  lagHours: Record<string, number[]>;
}

export interface AssignmentTotals {
  since: string;
  weeks: { week: string; buildings: BuildingTypeCounts }[];
  recentDays: number;
  recent: BuildingTypeCounts;
  previous: BuildingTypeCounts | null;
  assigningTeachers: Record<string, number>;
  scoreLag: Record<string, { medianHours: number; assignments: number }>;
}

interface AssignmentSource {
  type: string;
  collection: string;
  publishes?: { sessions: string; group: string; submittedField: string };
}

const ASSIGNMENT_SOURCES: readonly AssignmentSource[] = [
  {
    type: 'quiz',
    collection: 'quiz_assignments',
    publishes: {
      sessions: 'quiz_sessions',
      group: 'responses',
      submittedField: 'submittedAt',
    },
  },
  {
    type: 'video-activity',
    collection: 'video_activity_assignments',
    publishes: {
      sessions: 'video_activity_sessions',
      group: 'responses',
      submittedField: 'completedAt',
    },
  },
  {
    type: 'guided-learning',
    collection: 'guided_learning_assignments',
    publishes: {
      sessions: 'guided_learning_sessions',
      group: 'responses',
      submittedField: 'completedAt',
    },
  },
  {
    type: 'miniApp',
    collection: 'miniapp_assignments',
    publishes: {
      sessions: 'mini_app_sessions',
      group: 'submissions',
      submittedField: 'submittedAt',
    },
  },
  { type: 'flashcards', collection: 'flashcard_assignments' },
  { type: 'activity-wall', collection: 'activity_wall_assignments' },
];

const ROOT_ASSIGNMENT_SOURCES = [
  { type: 'writing', collection: 'writing_assignment_sessions' },
  { type: 'projects', collection: 'project_runs' },
] as const;

const SESSION_TYPES: Record<string, string> = {
  quiz_sessions: 'quiz',
  video_activity_sessions: 'video-activity',
  guided_learning_sessions: 'guided-learning',
  writing_assignment_sessions: 'writing',
  mini_app_sessions: 'miniApp',
  activity_wall_sessions: 'activity-wall',
  flashcard_sessions: 'flashcards',
};

export const WORK_SOURCES: readonly {
  group: 'responses' | 'submissions' | 'progress';
  field: string;
  kind: 'started' | 'submitted';
}[] = [
  { group: 'responses', field: 'joinedAt', kind: 'started' },
  { group: 'responses', field: 'startedAt', kind: 'started' },
  { group: 'responses', field: 'submittedAt', kind: 'submitted' },
  { group: 'responses', field: 'completedAt', kind: 'submitted' },
  { group: 'responses', field: 'turnedInAt', kind: 'submitted' },
  { group: 'submissions', field: 'submittedAt', kind: 'submitted' },
  { group: 'progress', field: 'submittedAt', kind: 'submitted' },
];

const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

export function chicagoDayStartMs(date: string): number {
  const at = Date.parse(`${date}T06:00:00Z`);
  return at - chicagoHour(at) * HOUR_MS;
}

const inRange = (
  query: admin.firestore.Query,
  field: string,
  from: number,
  to: number
) => query.where(field, '>=', from).where(field, '<', to);

async function teachersBySession(
  db: Db,
  refs: readonly DocRef[]
): Promise<Map<string, string>> {
  const unique = [...new Map(refs.map((r) => [r.path, r])).values()];
  const out = new Map<string, string>();
  for (const batch of chunk(unique, 300)) {
    const snaps = await db.getAll(...batch, { fieldMask: ['teacherUid'] });
    for (const s of snaps) {
      const uid: unknown = s.get('teacherUid');
      if (typeof uid === 'string' && uid) out.set(s.ref.path, uid);
    }
  }
  return out;
}

async function readCreated(
  db: Db,
  from: number,
  to: number
): Promise<AssignmentEvent[]> {
  const nested = ASSIGNMENT_SOURCES.map(async ({ type, collection }) => {
    const snap = await inRange(
      db.collectionGroup(collection),
      'createdAt',
      from,
      to
    )
      .select('createdAt')
      .get();
    return snap.docs.flatMap((d): AssignmentEvent[] => {
      const owner = d.ref.parent.parent;
      if (owner?.parent.id !== 'users') return [];
      return [
        {
          kind: 'created',
          type,
          at: d.get('createdAt') as number,
          teacherUid: owner.id,
        },
      ];
    });
  });
  const root = ROOT_ASSIGNMENT_SOURCES.map(async ({ type, collection }) => {
    const snap = await inRange(db.collection(collection), 'createdAt', from, to)
      .select('createdAt', 'teacherUid')
      .get();
    return snap.docs.flatMap((d): AssignmentEvent[] => {
      const teacherUid: unknown = d.get('teacherUid');
      return typeof teacherUid === 'string'
        ? [
            {
              kind: 'created',
              type,
              at: d.get('createdAt') as number,
              teacherUid,
            },
          ]
        : [];
    });
  });
  return (await Promise.all([...nested, ...root])).flat();
}

async function readWork(
  db: Db,
  from: number,
  to: number
): Promise<AssignmentEvent[]> {
  const found: {
    kind: AssignmentEventKind;
    type: string;
    at: number;
    session: DocRef;
  }[] = [];
  await Promise.all(
    WORK_SOURCES.map(async ({ group, field, kind }) => {
      const snap = await inRange(db.collectionGroup(group), field, from, to)
        .select(field, 'staffEmail', 'authorRole')
        .get();
      for (const d of snap.docs) {
        const session = d.ref.parent.parent;
        const type = session ? SESSION_TYPES[session.parent.id] : undefined;
        if (!session || !type || d.get('staffEmail')) continue;
        if (d.get('authorRole') === 'teacher') continue;
        found.push({ kind, type, at: d.get(field) as number, session });
      }
    })
  );
  const teachers = await teachersBySession(
    db,
    found.map((f) => f.session)
  );
  return found.flatMap(({ session, ...event }) => {
    const teacherUid = teachers.get(session.path);
    return teacherUid ? [{ ...event, teacherUid }] : [];
  });
}

async function readScoreLags(
  db: Db,
  from: number,
  to: number
): Promise<ScoreLag[]> {
  const published: {
    snap: Snap;
    type: string;
    source: NonNullable<AssignmentSource['publishes']>;
  }[] = [];
  await Promise.all(
    ASSIGNMENT_SOURCES.map(async ({ type, collection, publishes }) => {
      if (!publishes) return;
      const snap = await inRange(
        db.collectionGroup(collection),
        'scorePublishedAt',
        from,
        to
      )
        .select('scorePublishedAt', 'sessionId')
        .get();
      for (const d of snap.docs)
        published.push({ snap: d, type, source: publishes });
    })
  );
  const lags: ScoreLag[] = [];
  for (const batch of chunk(published, 20)) {
    await Promise.all(
      batch.map(async ({ snap, type, source }) => {
        const owner = snap.ref.parent.parent;
        if (owner?.parent.id !== 'users') return;
        const at = snap.get('scorePublishedAt') as number;
        const sessionId: unknown = snap.get('sessionId');
        const last = await db
          .collection(source.sessions)
          .doc(typeof sessionId === 'string' && sessionId ? sessionId : snap.id)
          .collection(source.group)
          .where(source.submittedField, '<=', at)
          .where(source.submittedField, '>', 0)
          .orderBy(source.submittedField, 'desc')
          .limit(5)
          .select(source.submittedField, 'staffEmail')
          .get();
        const submitted: unknown = last.docs
          .find((d) => !d.get('staffEmail'))
          ?.get(source.submittedField);
        if (!isNum(submitted)) return;
        lags.push({
          type,
          at,
          teacherUid: owner.id,
          hours: Math.round(((at - submitted) / HOUR_MS) * 10) / 10,
        });
      })
    );
  }
  const returned = await inRange(
    db.collectionGroup('responses'),
    'returnedAt',
    from,
    to
  )
    .select('returnedAt', 'turnedInAt', 'staffEmail')
    .get();
  const writing = returned.docs.filter(
    (d) =>
      d.ref.parent.parent?.parent.id === 'writing_assignment_sessions' &&
      !d.get('staffEmail') &&
      isNum(d.get('turnedInAt'))
  );
  const teachers = await teachersBySession(
    db,
    writing.map((d) => d.ref.parent.parent as DocRef)
  );
  const byAssignment = new Map<string, ScoreLag>();
  for (const d of writing) {
    const session = d.ref.parent.parent as DocRef;
    const teacherUid = teachers.get(session.path);
    const at = d.get('returnedAt') as number;
    const hours = (at - (d.get('turnedInAt') as number)) / HOUR_MS;
    if (!teacherUid || hours < 0) continue;
    const prev = byAssignment.get(session.path);
    if (!prev || prev.hours < hours)
      byAssignment.set(session.path, {
        type: 'writing',
        at,
        teacherUid,
        hours: Math.round(hours * 10) / 10,
      });
  }
  return [...lags, ...byAssignment.values()];
}

const emptyCounts = (): AssignmentCounts => ({
  created: 0,
  started: 0,
  submitted: 0,
});

function addCounts(
  into: BuildingTypeCounts,
  building: string,
  type: string,
  counts: Partial<AssignmentCounts>
): void {
  const row = ((into[building] ??= {})[type] ??= emptyCounts());
  row.created += counts.created ?? 0;
  row.started += counts.started ?? 0;
  row.submitted += counts.submitted ?? 0;
}

export function foldAssignmentDays(input: {
  dates: readonly string[];
  events: readonly AssignmentEvent[];
  lags: readonly ScoreLag[];
  buildingsByUid: ReadonlyMap<string, readonly string[]>;
}): AssignmentDayDoc[] {
  const days = new Map<
    string,
    AssignmentDayDoc & { teacherSet: Set<string> }
  >();
  for (const date of input.dates)
    days.set(date, {
      date,
      buildings: {},
      teacherUids: [],
      lagHours: {},
      teacherSet: new Set(),
    });
  for (const e of input.events) {
    const ids = input.buildingsByUid.get(e.teacherUid);
    const day = days.get(chicagoDateKey(e.at));
    if (!ids || !day) continue;
    if (e.kind === 'created') day.teacherSet.add(e.teacherUid);
    const buildings = ids.length > 0 ? new Set(ids) : ['none'];
    for (const id of [ALL_BUILDINGS, ...buildings])
      addCounts(day.buildings, id, e.type, { [e.kind]: 1 });
  }
  for (const lag of input.lags) {
    const day = days.get(chicagoDateKey(lag.at));
    if (!day || !input.buildingsByUid.has(lag.teacherUid)) continue;
    const list = (day.lagHours[lag.type] ??= []);
    if (list.length < MAX_LAGS_PER_DAY) list.push(lag.hours);
  }
  return [...days.values()].map(({ teacherSet, ...day }) => ({
    ...day,
    teacherUids: [...teacherSet].sort(),
  }));
}

export const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export const weekStartOf = (date: string): string =>
  addDays(date, -new Date(`${date}T12:00:00Z`).getUTCDay());

export function summarizeAssignmentDays(
  docs: readonly AssignmentDayDoc[],
  today: string,
  buildingsByUid: ReadonlyMap<string, readonly string[]>
): AssignmentTotals | undefined {
  const days = docs
    .filter((d) => d.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (days.length === 0) return undefined;
  const recentFrom = addDays(today, -(RECENT_DAYS - 1));
  const previousFrom = addDays(recentFrom, -RECENT_DAYS);
  const weeks = new Map<string, BuildingTypeCounts>();
  const recent: BuildingTypeCounts = {};
  const previous: BuildingTypeCounts = {};
  const assigning = new Set<string>();
  const lags: Record<string, number[]> = {};
  for (const day of days) {
    const week = weekStartOf(day.date);
    let bucket = weeks.get(week);
    if (!bucket) weeks.set(week, (bucket = {}));
    for (const [id, types] of Object.entries(day.buildings))
      for (const [type, counts] of Object.entries(types)) {
        addCounts(bucket, id, type, counts);
        if (day.date >= recentFrom) addCounts(recent, id, type, counts);
        else if (day.date >= previousFrom)
          addCounts(previous, id, type, counts);
      }
    if (day.date < recentFrom) continue;
    for (const uid of day.teacherUids) assigning.add(uid);
    for (const [type, hours] of Object.entries(day.lagHours))
      (lags[type] ??= []).push(...hours);
  }
  const assigningTeachers: Record<string, number> = { [ALL_BUILDINGS]: 0 };
  for (const uid of assigning) {
    const ids = buildingsByUid.get(uid);
    if (!ids) continue;
    const buildings = ids.length > 0 ? new Set(ids) : ['none'];
    for (const id of [ALL_BUILDINGS, ...buildings])
      assigningTeachers[id] = (assigningTeachers[id] ?? 0) + 1;
  }
  return {
    since: days[0].date,
    weeks: [...weeks]
      .slice(-SERIES_WEEKS)
      .map(([week, buildings]) => ({ week, buildings })),
    recentDays: RECENT_DAYS,
    recent,
    previous: days[0].date <= previousFrom ? previous : null,
    assigningTeachers,
    scoreLag: Object.fromEntries(
      Object.entries(lags).map(([type, hours]) => [
        type,
        { medianHours: median(hours), assignments: hours.length },
      ])
    ),
  };
}

const daysCollection = (db: Db, orgId: string) =>
  db.collection(`organizations/${orgId}/${ASSIGNMENT_DAYS}`);

export async function measureAssignmentDays(
  db: Db,
  fromDate: string,
  toDate: string,
  buildingsByUid: ReadonlyMap<string, readonly string[]>
): Promise<AssignmentDayDoc[]> {
  const dates: string[] = [];
  for (let d = fromDate; d <= toDate; d = addDays(d, 1)) dates.push(d);
  const from = chicagoDayStartMs(fromDate);
  const to = chicagoDayStartMs(addDays(toDate, 1));
  const [created, work, lags] = await Promise.all([
    readCreated(db, from, to),
    readWork(db, from, to),
    readScoreLags(db, from, to),
  ]);
  return foldAssignmentDays({
    dates,
    events: [...created, ...work],
    lags,
    buildingsByUid,
  });
}

export async function writeAssignmentDays(
  db: Db,
  orgId: string,
  days: readonly AssignmentDayDoc[]
): Promise<void> {
  const col = daysCollection(db, orgId);
  for (const part of chunk(days, 200)) {
    const batch = db.batch();
    for (const day of part) batch.set(col.doc(day.date), day);
    await batch.commit();
  }
}

export async function recordAndSummarizeAssignments(input: {
  db: Db;
  orgId: string;
  today: string;
  saveDay: boolean;
  buildingsByUid: ReadonlyMap<string, readonly string[]>;
}): Promise<AssignmentTotals | undefined> {
  const { db, orgId, today, buildingsByUid } = input;
  if (input.saveDay) {
    await writeAssignmentDays(
      db,
      orgId,
      await measureAssignmentDays(
        db,
        addDays(today, -(CATCH_UP_DAYS - 1)),
        today,
        buildingsByUid
      )
    );
  }
  const since = weekStartOf(addDays(today, -7 * (SERIES_WEEKS - 1)));
  const snap = await daysCollection(db, orgId).where('date', '>=', since).get();
  return summarizeAssignmentDays(
    snap.docs.map((d) => d.data() as AssignmentDayDoc),
    today,
    buildingsByUid
  );
}
