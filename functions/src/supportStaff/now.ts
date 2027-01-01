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
  dueAtForClass,
  schoolYearStart,
  sessionClassIdsIn,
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
import { teacherIssuerOrgs } from '../issuerClassId';
import { withQuizStudentTimes } from '../quizStudentTimes';

type Doc = Record<string, unknown>;

const DAY = 86_400_000;
const RECENT_MS = 30 * DAY;
const JUST_ASSIGNED_MS = 10 * 60_000;
export const NOW_MAX_ROWS = 300;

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
  activeAt: number | null;
}

export interface NowSessionRef {
  teacherUid: string;
  kind: CaseloadKind;
  sessionId: string;
  createdAt: number | null;
}

export const NOW_MAX_SESSIONS = 100;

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

export const wantsJustAssigned = (raw: unknown): boolean =>
  (raw as { justAssigned?: unknown } | null)?.justAssigned === true;

export interface NowDeps {
  now: number;
  classLive: ClassLive;
  studentUid: (sourcedId: string) => string;
  timeMultiplier: (session: Doc, studentUid: string) => Promise<unknown>;
}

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

export async function buildCaseloadNow(
  db: Firestore,
  staffEmail: string,
  deps: NowDeps,
  only: NowSessionRef[] | null = null,
  justAssigned = false
): Promise<{ rows: CaseloadNowRow[]; sessions: NowSessionRef[] }> {
  const none = { rows: [], sessions: [] };
  const grants = await loadStaffGrants(db, staffEmail, deps.now);
  if (grants.length === 0) return none;
  const groups = await liveGroups(groupGrants(grants), deps.classLive);
  if (groups.length === 0) return none;
  const teachers = new Set(groups.map((g) => g.teacherUid));
  const start = schoolYearStart(deps.now);

  const openSince = async (since: number): Promise<NowSessionRef[]> => {
    const byTeacher = teacherSessions(db, groups, since);
    return (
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
  };
  const listed = only?.filter((r) => teachers.has(r.teacherUid));
  const known = new Set(listed?.map((r) => `${r.kind}:${r.sessionId}`));
  const refs = !listed
    ? await openSince(start)
    : justAssigned
      ? [
          ...listed,
          ...(
            await openSince(Math.max(start, deps.now - JUST_ASSIGNED_MS))
          ).filter((r) => !known.has(`${r.kind}:${r.sessionId}`)),
        ]
      : listed;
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
  const issuerOrgs = teacherIssuerOrgs(db);
  const issuerOrgOf = new Map(
    await Promise.all(
      [...new Set(sessions.map((s) => s.teacherUid))].map(
        async (teacherUid) =>
          [
            teacherUid,
            await issuerOrgs(
              teacherUid,
              sessions
                .filter((s) => s.teacherUid === teacherUid)
                .flatMap((s) => sessionClassIdsIn(s.data))
            ),
          ] as const
      )
    )
  );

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
        p.group,
        issuerOrgOf.get(p.s.teacherUid) ?? null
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
              await withQuizStudentTimes(
                db.collection(SESSION_COLLECTION[s.kind]).doc(s.sessionId),
                s.data,
                undefined,
                uid
              ),
              uid,
              found,
              deps,
              holdOf.get(sid) ?? null
            )
          : NO_CLOCK;
      const dueAt = dueAtForClass(
        s.data,
        group.classlinkClassId,
        issuerOrgOf.get(s.teacherUid) ?? null
      );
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
