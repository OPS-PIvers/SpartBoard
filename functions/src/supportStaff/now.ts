// Caseload "Right now": every attached student's open work in one read, with the clock and hold each live view shows.
import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { loadStaffGrants } from './grants';
import {
  CASELOAD_KINDS,
  SESSION_COLLECTION,
  assignedInClass,
  cleanId,
  groupGrants,
  liveGroups,
  pointerKey,
  schoolYearStart,
  studentDoc,
  teacherSessions,
  titleOf,
  toMillis,
  workRow,
  type CaseloadKind,
  type CaseloadRowStatus,
  type ClassLive,
} from './caseload';
import { runLiveState, type RunLiveState } from './run';
import {
  readGlProgress,
  sessionProgressInfo,
  type CaseloadProgress,
  type SessionProgressInfo,
} from './progress';
import { startHoldRef } from './startHold';

type Doc = Record<string, unknown>;

const DAY = 86_400_000;
/** Work older than this with no due date in reach is history, not "right now". */
const RECENT_MS = 30 * DAY;
/** Reads per call stay bounded however many old assignments were never ended. */
export const NOW_MAX_ROWS = 400;

export interface CaseloadNowRow extends RunLiveState {
  teacherUid: string;
  rosterId: string;
  classlinkClassId: string;
  className: string;
  studentSourcedId: string;
  kind: CaseloadKind;
  sessionId: string;
  title: string;
  dueAt: number | null;
  status: CaseloadRowStatus;
  answered: number | null;
  submittedAt: number | null;
  progress: CaseloadProgress | null;
  /** When the student last did something on this work. */
  activeAt: number | null;
}

/** One open session, so later polls read only these. */
export interface NowSessionRef {
  teacherUid: string;
  kind: CaseloadKind;
  sessionId: string;
  /** Quiz sessions carry no createdAt; their assignment's stands in. */
  createdAt: number | null;
}

/** The most sessions a poll may name. */
export const NOW_MAX_SESSIONS = 100;

/** A poll's session list, or null for a full look across this school year. */
export function parseNowInput(raw: unknown): NowSessionRef[] | null {
  const list = (raw as { sessions?: unknown } | null)?.sessions;
  if (list === undefined || list === null) return null;
  if (!Array.isArray(list) || list.length > NOW_MAX_SESSIONS)
    throw new HttpsError('invalid-argument', 'Invalid request.');
  return list.map((item: unknown) => {
    const r = (typeof item === 'object' && item !== null ? item : {}) as Doc;
    const teacherUid = cleanId(r.teacherUid);
    const sessionId = cleanId(r.sessionId);
    const kind = CASELOAD_KINDS.find((k) => k === r.kind);
    if (!teacherUid || !sessionId || !kind)
      throw new HttpsError('invalid-argument', 'Invalid request.');
    const createdAt =
      typeof r.createdAt === 'number' && Number.isFinite(r.createdAt)
        ? r.createdAt
        : null;
    return { teacherUid, kind, sessionId, createdAt };
  });
}

export interface NowDeps {
  now: number;
  classLive: ClassLive;
  studentUid: (sourcedId: string) => string;
  timeMultiplier: (session: Doc, studentUid: string) => Promise<unknown>;
}

/** Open for students now: not ended, not closed, already open, and recent. */
export function isOpenNow(data: Doc, now: number): boolean {
  if (data.status === 'ended' || toMillis(data.endedAt) !== null) return false;
  const closeAt = toMillis(data.closeAt);
  if (closeAt !== null && closeAt <= now) return false;
  const openAt = toMillis(data.openAt);
  if (openAt !== null && openAt > now) return false;
  const createdAt = toMillis(data.createdAt) ?? toMillis(data.startedAt);
  const dueAt = toMillis(data.dueAt);
  return (
    (createdAt !== null && createdAt >= now - RECENT_MS) ||
    (dueAt !== null && dueAt >= now - DAY)
  );
}

const RANK: Record<string, number> = { inProgress: 0, notStarted: 1, done: 2 };

const NO_CLOCK: RunLiveState = {
  locked: false,
  paused: false,
  waitingForStart: false,
  timed: false,
  deadline: null,
  handRaised: false,
};

/** Takes rows a student at a time in turn, so the cap never leaves a student with nothing. */
export function fairCap<T extends { sid: string }>(
  rows: T[],
  max: number
): T[] {
  const bySid = new Map<string, T[]>();
  for (const r of rows) bySid.set(r.sid, [...(bySid.get(r.sid) ?? []), r]);
  const queues = [...bySid.values()];
  const out: T[] = [];
  for (let i = 0; out.length < max && queues.some((q) => i < q.length); i++)
    for (const q of queues) {
      if (out.length >= max) break;
      if (i < q.length) out.push(q[i]);
    }
  return out;
}

/** One row per attached student and open piece of work, working students first; `only` skips the school-year scan. */
export async function buildCaseloadNow(
  db: Firestore,
  staffEmail: string,
  deps: NowDeps,
  only: NowSessionRef[] | null = null
): Promise<{ rows: CaseloadNowRow[]; sessions: NowSessionRef[] }> {
  const none = { rows: [], sessions: [] };
  const grants = await loadStaffGrants(db, staffEmail, deps.now);
  if (grants.length === 0) return none;
  const groups = await liveGroups(groupGrants(grants), deps.classLive);
  if (groups.length === 0) return none;
  const teachers = new Set(groups.map((g) => g.teacherUid));
  const start = schoolYearStart(deps.now);

  let refs: NowSessionRef[];
  if (only) {
    refs = only.filter((r) => teachers.has(r.teacherUid));
  } else {
    const byTeacher = teacherSessions(db, groups, start);
    refs = (
      await Promise.all(
        [...byTeacher].map(async ([teacherUid, list]) =>
          (await list)
            .filter((s) => isOpenNow(s.data, deps.now))
            .map((s) => ({
              teacherUid,
              kind: s.kind,
              sessionId: s.id,
              createdAt: toMillis(s.data.createdAt),
            }))
        )
      )
    ).flat();
  }
  // The scan reads a few fields; the clock needs the whole session.
  const docs =
    refs.length === 0
      ? []
      : await db.getAll(
          ...refs.map((r) =>
            db.collection(SESSION_COLLECTION[r.kind]).doc(r.sessionId)
          )
        );
  const sessions = refs
    .map((ref, i) => {
      const data = docs[i]?.data();
      return {
        ...ref,
        data:
          data && data.createdAt === undefined
            ? { ...data, createdAt: ref.createdAt }
            : data,
      };
    })
    .filter(
      (s): s is NowSessionRef & { data: Doc } =>
        !!s.data &&
        s.data.teacherUid === s.teacherUid &&
        (toMillis(s.data.createdAt) ?? toMillis(s.data.startedAt) ?? start) >=
          start &&
        isOpenNow(s.data, deps.now)
    )
    .sort(
      (a, b) =>
        (toMillis(b.data.createdAt) ?? 0) - (toMillis(a.data.createdAt) ?? 0)
    );
  const keep = sessions.map(({ teacherUid, kind, sessionId, createdAt }) => ({
    teacherUid,
    kind,
    sessionId,
    createdAt,
  }));
  if (sessions.length === 0) return { rows: [], sessions: keep };

  // Every attached student on every open session of their teacher, newest work first.
  const pairs = groups.flatMap((group) =>
    sessions
      .filter((s) => s.teacherUid === group.teacherUid)
      .flatMap((s) => group.studentIds.map((sid) => ({ group, sid, s })))
  );
  const uidOf = new Map(
    [...new Set(pairs.map((p) => p.sid))].map((sid) => [
      sid,
      deps.studentUid(sid),
    ])
  );
  const pointerDocs = pairs.length
    ? await db.getAll(
        ...pairs.map((p) =>
          db
            .collection('student_assignments')
            .doc(uidOf.get(p.sid) ?? '')
            .collection('items')
            .doc(pointerKey(p.s.kind, p.s.sessionId, p.s.data))
        )
      )
    : [];
  const seen = new Set<string>();
  const given = pairs.filter((p, i) => {
    const key = `${p.sid}|${p.s.kind}:${p.s.sessionId}`;
    if (seen.has(key)) return false;
    if (
      !assignedInClass(
        p.s.kind,
        p.s.sessionId,
        p.s.data,
        pointerDocs[i]?.data(),
        p.group
      )
    )
      return false;
    seen.add(key);
    return true;
  });
  const capped = fairCap(given, NOW_MAX_ROWS);

  const held = [
    ...new Set(capped.filter((p) => p.s.kind === 'quiz').map((p) => p.sid)),
  ];
  const holdDocs = held.length
    ? await db.getAll(
        ...held.map((sid) => startHoldRef(db, uidOf.get(sid) ?? ''))
      )
    : [];
  const holdOf = new Map(
    held.map((sid, i) => [sid, holdDocs[i]?.data() ?? null])
  );
  const classNames = new Map(
    await Promise.all(
      groups.map(async (g) => {
        const roster = await db
          .doc(`users/${g.teacherUid}/rosters/${g.rosterId}`)
          .get();
        return [
          `${g.teacherUid}/${g.rosterId}`,
          (roster.get('name') as string | undefined) || 'Class',
        ] as const;
      })
    )
  );

  const infos = new Map<string, Promise<SessionProgressInfo | null>>();
  const infoOf = (s: (typeof sessions)[number]) => {
    const key = `${s.kind}:${s.sessionId}`;
    let info = infos.get(key);
    if (!info) {
      info = sessionProgressInfo(
        s.kind,
        db.collection(SESSION_COLLECTION[s.kind]).doc(s.sessionId),
        s.data
      ).catch(() => null);
      infos.set(key, info);
    }
    return info;
  };

  const rows = await Promise.all(
    capped.map(async ({ group, sid, s }) => {
      const uid = uidOf.get(sid) ?? '';
      const [found, gl, info] = await Promise.all([
        studentDoc(db, s.kind, s.sessionId, uid),
        s.kind === 'guided-learning'
          ? readGlProgress(db, s.sessionId, uid)
          : null,
        infoOf(s),
      ]);
      const row = workRow(sid, uid, found, null, { kind: s.kind, info, gl });
      const state =
        s.kind === 'quiz' || s.kind === 'writing'
          ? await runLiveState(
              db,
              s.kind,
              s.sessionId,
              s.data,
              uid,
              found,
              deps,
              holdOf.get(sid) ?? null
            )
          : NO_CLOCK;
      const dueAt =
        toMillis(
          (s.data.dueAtByClassId as Doc | undefined)?.[group.classlinkClassId]
        ) ?? toMillis(s.data.dueAt);
      const out: CaseloadNowRow = {
        teacherUid: group.teacherUid,
        rosterId: group.rosterId,
        classlinkClassId: group.classlinkClassId,
        className:
          classNames.get(`${group.teacherUid}/${group.rosterId}`) ?? 'Class',
        studentSourcedId: sid,
        kind: s.kind,
        sessionId: s.sessionId,
        title: titleOf(s.kind, s.data),
        dueAt,
        status: row.status,
        answered: row.answered,
        submittedAt: row.submittedAt,
        progress: row.progress,
        activeAt: row.activeAt,
        ...state,
      };
      return out;
    })
  );
  return {
    rows: rows.sort(
      (a, b) =>
        (RANK[a.status] ?? 3) - (RANK[b.status] ?? 3) ||
        a.title.localeCompare(b.title)
    ),
    sessions: keep,
  };
}
