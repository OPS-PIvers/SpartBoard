export const STUDENT_TIMES_COLLECTION = 'student_times';

export const STUDENT_TIME_FIELDS = [
  'studentAccess',
  'studentAccessFrom',
  'studentOwnTimes',
  'ownTimesTaken',
  'studentLetIn',
  'studentWorked',
] as const;

export type StudentTimeField = (typeof STUDENT_TIME_FIELDS)[number];

export type StudentTimePatch = Partial<Record<StudentTimeField, unknown>> & {
  letInDone?: number;
  reopenedFor?: unknown;
};

export type StudentTimePatches = Readonly<Record<string, StudentTimePatch>>;

type Doc = Record<string, unknown>;
export type StudentTimeDocs = Readonly<Record<string, Doc | null | undefined>>;

const MAX_ID_BYTES = 1500;

export const hasStudentTimesDoc = (uid: string): boolean =>
  uid !== '' &&
  uid !== '.' &&
  uid !== '..' &&
  !uid.includes('/') &&
  !/^__.*__$/.test(uid) &&
  new TextEncoder().encode(uid).length <= MAX_ID_BYTES;

export const readsStudentTimeDocs = (
  session: object | null | undefined
): boolean =>
  (session as { studentTimesHidden?: unknown } | null | undefined)
    ?.studentTimesHidden === true;

export const sessionPassHold = <H extends { until: number }>(
  session: object | null | undefined,
  hold: H
): H | { until: number } =>
  readsStudentTimeDocs(session) ? { until: hold.until } : hold;

const mapOf = (raw: unknown): Doc =>
  typeof raw === 'object' && raw !== null ? (raw as Doc) : {};

const listOf = (raw: unknown): unknown[] => (Array.isArray(raw) ? raw : []);

function heldStudentsOf(session: Doc): Doc {
  const from = mapOf(session.studentAccessFrom);
  return Object.fromEntries(
    Object.entries(mapOf(session.studentAccess)).map(([uid, until]) => [
      uid,
      { from: from[uid] ?? null, until },
    ])
  );
}

export function withStudentTimeDocs<T extends object>(
  session: T,
  docs: StudentTimeDocs
): T {
  if (!readsStudentTimeDocs(session)) return session;
  const known = Object.entries(docs).flatMap(([uid, d]) =>
    d ? [[uid, d] as const] : []
  );
  if (known.length === 0) return session;
  const out: Doc = Object.fromEntries(Object.entries(session));
  for (const field of STUDENT_TIME_FIELDS) {
    const merged = { ...mapOf(out[field]) };
    for (const [uid, d] of known) {
      const value = mapOf(d[field])[uid];
      if (value === undefined) delete merged[uid];
      else merged[uid] = value;
    }
    if (Object.keys(merged).length > 0) out[field] = merged;
    else delete out[field];
  }
  const hold = mapOf(out.passHold);
  if (typeof hold.until === 'number' && hold.students === undefined)
    out.passHold = { ...hold, students: heldStudentsOf(out) };
  const reopened = new Set(listOf(out.reopenedFor));
  for (const [uid, d] of known)
    if (listOf(d.reopenedFor).includes(uid)) reopened.add(uid);
    else reopened.delete(uid);
  if (reopened.size > 0) out.reopenedFor = [...reopened];
  else delete out.reopenedFor;
  return out as T;
}

export function studentTimeDocWrite(
  uid: string,
  patch: StudentTimePatch
): { data: Doc; fields: string[][] } {
  const data: Doc = {};
  const fields: string[][] = [];
  for (const field of STUDENT_TIME_FIELDS) {
    if (!(field in patch)) continue;
    data[field] = { [uid]: patch[field] };
    fields.push([field, uid]);
  }
  if (patch.letInDone !== undefined && !('studentLetIn' in patch)) {
    data.studentLetIn = { [uid]: { done: patch.letInDone } };
    fields.push(['studentLetIn', uid, 'done']);
  }
  if ('reopenedFor' in patch) {
    data.reopenedFor = patch.reopenedFor;
    fields.push(['reopenedFor']);
  }
  return { data, fields };
}
