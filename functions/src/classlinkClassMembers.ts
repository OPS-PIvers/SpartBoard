import * as admin from './firebaseAdmin';
import axios from 'axios';
import {
  ClassLinkStudent,
  ONEROSTER_BASE,
  getOAuthHeaders,
} from './classlinkShared';
import { BoundedLruMap } from './utils/boundedLruMap';

export const CLASS_MEMBERS_COLLECTION = 'classlink_class_members';

const DAY_MS = 24 * 60 * 60 * 1000;
export const FORMER_MEMBER_WINDOW_MS = 400 * DAY_MS;
export const MAX_FORMER_MEMBERS = 40;
export const FORMER_LOOKUP_BUDGET_MS = 6000;
const LOOKUP_CONCURRENCY = 8;
const NAME_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const nameCache = new BoundedLruMap<
  string,
  { at: number; student: ClassLinkStudent | null }
>(5000);

export type MemberMap = Record<string, number>;

export function classMembersDocId(teacherUid: string, classId: string): string {
  return `${teacherUid}__${encodeURIComponent(classId)}`;
}

function readMembers(raw: unknown): MemberMap {
  const out: MemberMap = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, at] of Object.entries(raw as Record<string, unknown>)) {
    if (id && typeof at === 'number' && Number.isFinite(at)) out[id] = at;
  }
  return out;
}

export function nextMembers(
  stored: MemberMap,
  seenIds: readonly string[],
  now: number
): MemberMap | null {
  const updates: MemberMap = {};
  for (const id of seenIds) {
    if (!id) continue;
    const prev = stored[id];
    if (prev === undefined || now - prev >= DAY_MS) updates[id] = now;
  }
  return Object.keys(updates).length > 0 ? updates : null;
}

export function formerMemberIds(
  stored: MemberMap,
  currentIds: ReadonlySet<string>,
  now: number
): string[] {
  return Object.entries(stored)
    .filter(
      ([id, at]) => !currentIds.has(id) && now - at <= FORMER_MEMBER_WINDOW_MS
    )
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_FORMER_MEMBERS)
    .map(([id]) => id);
}

const docRef = (
  db: admin.firestore.Firestore,
  teacherUid: string,
  classId: string
) =>
  db
    .collection(CLASS_MEMBERS_COLLECTION)
    .doc(classMembersDocId(teacherUid, classId));

export async function loadClassMembers(
  db: admin.firestore.Firestore,
  teacherUid: string,
  classId: string
): Promise<MemberMap> {
  const snap = await docRef(db, teacherUid, classId).get();
  return readMembers(snap.get('members'));
}

export async function recordClassMembers(
  db: admin.firestore.Firestore,
  teacherUid: string,
  classId: string,
  seenIds: readonly string[],
  now: number,
  stored?: MemberMap
): Promise<void> {
  if (!teacherUid || !classId || seenIds.length === 0) return;
  const known = stored ?? (await loadClassMembers(db, teacherUid, classId));
  const updates = nextMembers(known, seenIds, now);
  if (!updates) return;
  const members: Record<string, unknown> = { ...updates };
  for (const [id, at] of Object.entries(known)) {
    if (now - at > FORMER_MEMBER_WINDOW_MS && !(id in updates)) {
      members[id] = admin.firestore.FieldValue.delete();
    }
  }
  await docRef(db, teacherUid, classId).set(
    { members, updatedAt: now },
    { merge: true }
  );
}

export async function fetchFormerStudents(
  ids: readonly string[],
  creds: {
    tenantUrl: string;
    classlinkClientId: string;
    classlinkClientSecret: string;
  },
  budgetMs: number = FORMER_LOOKUP_BUDGET_MS
): Promise<ClassLinkStudent[]> {
  const base = creds.tenantUrl.replace(/\/$/, '');
  const found: ClassLinkStudent[] = [];
  const queue: string[] = [];
  const now = Date.now();
  for (const id of ids) {
    const hit = nameCache.get(id);
    if (hit && now - hit.at < NAME_CACHE_TTL_MS) {
      if (hit.student) found.push(hit.student);
    } else queue.push(id);
  }
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), budgetMs);
  const lookup = async (id: string): Promise<void> => {
    const url = `${base}${ONEROSTER_BASE}/users/${encodeURIComponent(id)}`;
    try {
      const res = await axios.get<{
        user?: ClassLinkStudent & { role?: string };
      }>(url, {
        headers: getOAuthHeaders(
          url,
          {},
          'GET',
          creds.classlinkClientId,
          creds.classlinkClientSecret
        ),
        timeout: budgetMs,
        signal: abort.signal,
      });
      const user = res.data?.user;
      const student =
        user?.sourcedId === id && user.role === 'student'
          ? {
              sourcedId: id,
              givenName: user.givenName,
              familyName: user.familyName,
            }
          : null;
      nameCache.set(id, { at: Date.now(), student });
      if (student) found.push(student);
    } catch {
      // Best effort: a missing or slow lookup leaves that student unnamed.
    }
  };
  try {
    await Promise.all(
      Array.from(
        { length: Math.min(LOOKUP_CONCURRENCY, queue.length) },
        async () => {
          for (
            let id = queue.shift();
            id !== undefined && !abort.signal.aborted;
            id = queue.shift()
          ) {
            await lookup(id);
          }
        }
      )
    );
  } finally {
    clearTimeout(timer);
  }
  return found;
}
