import { randomBytes } from 'node:crypto';
import { safeErr } from '../safeLog';

export const SCHOOLOGY_API_ORIGIN = 'https://api.schoology.com';
const API_BASE = `${SCHOOLOGY_API_ORIGIN}/v1`;
const NET_TIMEOUT_MS = 15000;
const MAX_REDIRECTS = 3;
const MAX_PAGES = 20;
const PAGE_LIMIT = 200;
const ID_RE = /^\d{1,20}$/;

export const SCHOOLOGY_EXCEPTION = {
  NONE: 0,
  EXCUSED: 1,
  INCOMPLETE: 2,
  MISSING: 3,
} as const;

export interface SchoologyApiCredentials {
  consumerKey: string;
  consumerSecret: string;
}

export class SchoologyRestError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = 'SchoologyRestError';
  }
}

const enc = (s: string): string =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );

export function schoologyOAuthHeader(
  creds: SchoologyApiCredentials,
  nonce: string = randomBytes(8).toString('hex'),
  timestamp: number = Math.floor(Date.now() / 1000)
): string {
  const params: Record<string, string> = {
    oauth_consumer_key: creds.consumerKey,
    oauth_token: '',
    oauth_nonce: nonce,
    oauth_timestamp: String(timestamp),
    oauth_signature_method: 'PLAINTEXT',
    oauth_version: '1.0',
    oauth_signature: `${enc(creds.consumerSecret)}&`,
  };
  return (
    'OAuth realm="Schoology API", ' +
    Object.entries(params)
      .map(([k, v]) => `${k}="${enc(v)}"`)
      .join(', ')
  );
}

export function isSchoologyApiUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.protocol === 'https:' &&
      u.host === 'api.schoology.com' &&
      u.username === '' &&
      u.password === ''
    );
  } catch {
    return false;
  }
}

function assertId(id: string, what: string): void {
  if (!ID_RE.test(id)) throw new SchoologyRestError(`Invalid ${what}.`, 0);
}

type Method = 'GET' | 'POST' | 'PUT';

async function sgyFetch(
  creds: SchoologyApiCredentials,
  method: Method,
  pathOrUrl: string,
  body?: unknown
): Promise<{ status: number; json: unknown }> {
  let url = pathOrUrl.startsWith('/') ? `${API_BASE}${pathOrUrl}` : pathOrUrl;
  let currentMethod: Method = method;
  let currentBody = body;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isSchoologyApiUrl(url)) {
      throw new SchoologyRestError('Refused a non-Schoology API URL.', 0);
    }
    let res: Response;
    try {
      res = await fetch(url, {
        method: currentMethod,
        headers: {
          Authorization: schoologyOAuthHeader(creds),
          Accept: 'application/json',
          ...(currentBody !== undefined
            ? { 'Content-Type': 'application/json' }
            : {}),
        },
        body:
          currentBody !== undefined ? JSON.stringify(currentBody) : undefined,
        signal: AbortSignal.timeout(NET_TIMEOUT_MS),
        redirect: 'manual',
      });
    } catch (err) {
      console.warn(
        `[schoologyRest] ${currentMethod} failed (network):`,
        safeErr(err)
      );
      throw new SchoologyRestError(`Schoology ${currentMethod} failed.`, 0);
    }
    if (res.status === 302 || res.status === 303) {
      await res.text().catch(() => '');
      const location = res.headers.get('location') ?? '';
      if (!location || !isSchoologyApiUrl(location)) {
        throw new SchoologyRestError('Refused a Schoology redirect.', 0);
      }
      url = location;
      currentMethod = 'GET';
      currentBody = undefined;
      continue;
    }
    const text = await res.text().catch(() => '');
    if (!res.ok) {
      throw new SchoologyRestError(
        `Schoology ${currentMethod} failed (${res.status}).`,
        res.status
      );
    }
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    return { status: res.status, json };
  }
  throw new SchoologyRestError('Too many Schoology redirects.', 0);
}

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const asIdString = (v: unknown): string =>
  typeof v === 'number' || (typeof v === 'string' && ID_RE.test(v))
    ? String(v)
    : '';
const asNumber = (v: unknown): number => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
};
const isOkCode = (v: unknown): boolean => {
  const n = asNumber(v);
  return n >= 200 && n < 300;
};

async function listAll(
  creds: SchoologyApiCredentials,
  path: string,
  key: string
): Promise<unknown[]> {
  const out: unknown[] = [];
  const sep = path.includes('?') ? '&' : '?';
  let next: string | null = `${path}${sep}start=0&limit=${PAGE_LIMIT}`;
  for (let page = 0; next && page < MAX_PAGES; page++) {
    const { json }: { json: unknown } = await sgyFetch(creds, 'GET', next);
    const rec = asRecord(json);
    out.push(...asArray(rec[key]));
    const link = asRecord(rec.links).next;
    next = typeof link === 'string' && isSchoologyApiUrl(link) ? link : null;
  }
  return out;
}

export interface GradingCategory {
  id: string;
  title: string;
  weight: number;
}

function toCategory(raw: unknown): GradingCategory | null {
  const r = asRecord(raw);
  const id = asIdString(r.id);
  if (!id) return null;
  return {
    id,
    title: typeof r.title === 'string' ? r.title : '',
    weight: asNumber(r.weight),
  };
}

export async function listGradingCategories(
  creds: SchoologyApiCredentials,
  sectionId: string
): Promise<GradingCategory[]> {
  assertId(sectionId, 'section id');
  const { json } = await sgyFetch(
    creds,
    'GET',
    `/sections/${sectionId}/grading_categories`
  );
  return asArray(asRecord(json).grading_category)
    .map(toCategory)
    .filter((c): c is GradingCategory => c !== null);
}

export async function createGradingCategories(
  creds: SchoologyApiCredentials,
  sectionId: string,
  categories: { title: string; weight: number }[]
): Promise<GradingCategory[]> {
  assertId(sectionId, 'section id');
  const { json } = await sgyFetch(
    creds,
    'POST',
    `/sections/${sectionId}/grading_categories`,
    {
      grading_categories: {
        grading_category: categories.map((c) => ({
          title: c.title,
          weight: c.weight,
          calculation_type: 2,
        })),
      },
    }
  );
  const rows = asArray(asRecord(json).grading_category);
  const failed = rows.filter((r) => !isOkCode(asRecord(r).response_code));
  if (failed.length > 0) {
    throw new SchoologyRestError(
      `Schoology refused ${failed.length} grading categor${failed.length === 1 ? 'y' : 'ies'}.`,
      207
    );
  }
  return listGradingCategories(creds, sectionId);
}

export async function setColumnCategory(
  creds: SchoologyApiCredentials,
  sectionId: string,
  columnId: string,
  categoryId: string,
  maxPoints?: number
): Promise<void> {
  assertId(sectionId, 'section id');
  assertId(columnId, 'column id');
  assertId(categoryId, 'category id');
  await sgyFetch(
    creds,
    'PUT',
    `/sections/${sectionId}/assignments/${columnId}`,
    {
      grading_category: Number(categoryId),
      ...maxPointsBody(maxPoints),
    }
  );
}

export async function publishColumn(
  creds: SchoologyApiCredentials,
  sectionId: string,
  columnId: string
): Promise<void> {
  assertId(sectionId, 'section id');
  assertId(columnId, 'column id');
  await sgyFetch(
    creds,
    'PUT',
    `/sections/${sectionId}/assignments/${columnId}`,
    { published: 1 }
  );
}

export async function setColumnDue(
  creds: SchoologyApiCredentials,
  sectionId: string,
  columnId: string,
  dueDate: string,
  maxPoints?: number
): Promise<void> {
  assertId(sectionId, 'section id');
  assertId(columnId, 'column id');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    throw new Error('Invalid due date.');
  }
  await sgyFetch(
    creds,
    'PUT',
    `/sections/${sectionId}/assignments/${columnId}`,
    { due: `${dueDate} 23:59:00`, ...maxPointsBody(maxPoints) }
  );
}

export async function getColumnCategory(
  creds: SchoologyApiCredentials,
  sectionId: string,
  columnId: string
): Promise<string | null> {
  assertId(sectionId, 'section id');
  assertId(columnId, 'column id');
  const items = await listAll(
    creds,
    `/sections/${sectionId}/grade_items`,
    'assignment'
  );
  const item = items.find((i) => asIdString(asRecord(i).id) === columnId);
  if (!item) return null;
  return asIdString(asRecord(item).grading_category) || '0';
}

export async function getColumnTotal(
  creds: SchoologyApiCredentials,
  sectionId: string,
  columnId: string
): Promise<{ maxPoints: number | null; categoryId: string } | null> {
  assertId(sectionId, 'section id');
  assertId(columnId, 'column id');
  const items = await listAll(
    creds,
    `/sections/${sectionId}/grade_items`,
    'assignment'
  );
  const item = items.find((i) => asIdString(asRecord(i).id) === columnId);
  if (!item) return null;
  const rec = asRecord(item);
  const raw = rec.max_points;
  const n = typeof raw === 'string' ? Number(raw) : raw;
  return {
    maxPoints: typeof n === 'number' && Number.isFinite(n) ? n : null,
    categoryId: asIdString(rec.grading_category) || '0',
  };
}

const maxPointsBody = (maxPoints?: number): { max_points?: number } =>
  maxPoints !== undefined && Number.isFinite(maxPoints) && maxPoints > 0
    ? { max_points: maxPoints }
    : {};

export async function setColumnMaxPoints(
  creds: SchoologyApiCredentials,
  sectionId: string,
  columnId: string,
  maxPoints: number,
  categoryId?: string
): Promise<void> {
  assertId(sectionId, 'section id');
  assertId(columnId, 'column id');
  if (!Number.isFinite(maxPoints) || maxPoints <= 0) {
    throw new Error('Invalid max points.');
  }
  const keepCategory = !!categoryId && categoryId !== '0';
  if (keepCategory) assertId(categoryId, 'category id');
  await sgyFetch(
    creds,
    'PUT',
    `/sections/${sectionId}/assignments/${columnId}`,
    {
      max_points: maxPoints,
      ...(keepCategory ? { grading_category: Number(categoryId) } : {}),
    }
  );
}

export interface ColumnGrade {
  enrollmentId: string;
  grade: number | null;
  exception: number;
  comment: string;
}

export async function listColumnGrades(
  creds: SchoologyApiCredentials,
  sectionId: string,
  columnId: string
): Promise<ColumnGrade[]> {
  assertId(sectionId, 'section id');
  assertId(columnId, 'column id');
  const { json } = await sgyFetch(
    creds,
    'GET',
    `/sections/${sectionId}/grades?assignment_id=${columnId}`
  );
  const out: ColumnGrade[] = [];
  for (const raw of asArray(asRecord(asRecord(json).grades).grade)) {
    const r = asRecord(raw);
    const enrollmentId = asIdString(r.enrollment_id);
    if (!enrollmentId) continue;
    const grade =
      r.grade === null ||
      r.grade === undefined ||
      (typeof r.grade === 'string' && r.grade.trim() === '')
        ? null
        : asNumber(r.grade);
    out.push({
      enrollmentId,
      grade,
      exception: asNumber(r.exception),
      comment: typeof r.comment === 'string' ? r.comment : '',
    });
  }
  return out;
}

export interface ExceptionWrite {
  columnId: string;
  enrollmentId: string;
  exception: number;
}

export async function setExceptions(
  creds: SchoologyApiCredentials,
  sectionId: string,
  rows: ExceptionWrite[]
): Promise<boolean[]> {
  assertId(sectionId, 'section id');
  if (rows.length === 0) return [];
  for (const r of rows) {
    assertId(r.columnId, 'column id');
    assertId(r.enrollmentId, 'enrollment id');
  }
  const { json } = await sgyFetch(
    creds,
    'PUT',
    `/sections/${sectionId}/grades`,
    {
      grades: {
        grade: rows.map((r) => ({
          type: 'assignment',
          assignment_id: Number(r.columnId),
          enrollment_id: Number(r.enrollmentId),
          exception: r.exception,
        })),
      },
    }
  );
  const results = asArray(asRecord(asRecord(json).grades).grade);
  return rows.map((_, i) => isOkCode(asRecord(results[i]).response_code));
}

export interface GradeWrite {
  columnId: string;
  enrollmentId: string;
  grade: number;
  exception?: number;
}

export async function setGrades(
  creds: SchoologyApiCredentials,
  sectionId: string,
  rows: GradeWrite[]
): Promise<boolean[]> {
  assertId(sectionId, 'section id');
  if (rows.length === 0) return [];
  for (const r of rows) {
    assertId(r.columnId, 'column id');
    assertId(r.enrollmentId, 'enrollment id');
    if (!Number.isFinite(r.grade) || r.grade < 0) {
      throw new Error('Invalid grade.');
    }
  }
  const { json } = await sgyFetch(
    creds,
    'PUT',
    `/sections/${sectionId}/grades`,
    {
      grades: {
        grade: rows.map((r) => ({
          type: 'assignment',
          assignment_id: Number(r.columnId),
          enrollment_id: Number(r.enrollmentId),
          grade: r.grade,
          ...(r.exception === undefined ? {} : { exception: r.exception }),
        })),
      },
    }
  );
  const results = asArray(asRecord(asRecord(json).grades).grade);
  return rows.map((_, i) => isOkCode(asRecord(results[i]).response_code));
}

export interface Enrollment {
  enrollmentId: string;
  uid: string;
  isAdmin: boolean;
}

export async function listEnrollments(
  creds: SchoologyApiCredentials,
  sectionId: string
): Promise<Enrollment[]> {
  assertId(sectionId, 'section id');
  const rows = await listAll(
    creds,
    `/sections/${sectionId}/enrollments`,
    'enrollment'
  );
  const out: Enrollment[] = [];
  for (const raw of rows) {
    const r = asRecord(raw);
    const enrollmentId = asIdString(r.id);
    const uid = asIdString(r.uid);
    if (!enrollmentId || !uid) continue;
    out.push({ enrollmentId, uid, isAdmin: String(r.admin) === '1' });
  }
  return out;
}

export function schoologyUidFromSub(sub: string): string | null {
  const sep = sub.indexOf('::');
  if (sep < 0) return null;
  const prefix = sub.slice(0, sep);
  return ID_RE.test(prefix) ? prefix : null;
}

const SIS_ID_RE = /^[A-Za-z0-9:_.-]{1,256}$/;

export interface SchoologySection {
  id: string;
  title: string;
  sisId: string;
  gradingPeriodIds: string[];
}

export async function getSectionBySisId(
  creds: SchoologyApiCredentials,
  sisId: string
): Promise<SchoologySection | null> {
  if (!SIS_ID_RE.test(sisId) || /^\.+$/.test(sisId)) return null;
  let json: unknown;
  try {
    ({ json } = await sgyFetch(
      creds,
      'GET',
      `/sections/ext/${encodeURIComponent(sisId)}`
    ));
  } catch (err) {
    if (err instanceof SchoologyRestError && err.status === 404) return null;
    throw err;
  }
  const r = asRecord(json);
  const id = asIdString(r.id);
  if (!id) return null;
  const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  const course = str(r.course_title);
  const section = str(r.section_title);
  return {
    id,
    title: course && section ? `${course}: ${section}` : course || section,
    sisId: str(r.section_school_code),
    gradingPeriodIds: asArray(r.grading_periods)
      .map(asIdString)
      .filter((g) => g.length > 0),
  };
}

export interface GradingPeriod {
  id: string;
  title: string;
  start: string;
  end: string;
}

export async function getGradingPeriod(
  creds: SchoologyApiCredentials,
  periodId: string
): Promise<GradingPeriod | null> {
  assertId(periodId, 'grading period id');
  let json: unknown;
  try {
    ({ json } = await sgyFetch(creds, 'GET', `/gradingperiods/${periodId}`));
  } catch (err) {
    if (err instanceof SchoologyRestError && err.status === 404) return null;
    throw err;
  }
  const r = asRecord(json);
  const date = (v: unknown): string =>
    typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '';
  return {
    id: asIdString(r.id) || periodId,
    title: typeof r.title === 'string' ? r.title : '',
    start: date(r.start),
    end: date(r.end),
  };
}
