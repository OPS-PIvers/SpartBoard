import type {
  WritingResponse,
  WritingResponseStatus,
  WritingResponseSummary,
} from '@/types';
import type { StudentName } from '@/hooks/useAssignmentPseudonyms';
import { deriveWritingStatus } from '@/functions/src/shared/writingResponseState';
import { lastFirst } from '@/functions/src/shared/studentName';

const SUMMARY_NUMBERS = [
  'wordCount',
  'savedAt',
  'writingMs',
  'sessions',
  'pasteCount',
  'pastedChars',
  'untypedCount',
  'untypedChars',
  'awayMs',
  'awayCount',
] as const;

export function safeWritingSummary(
  raw: unknown
): WritingResponseSummary | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  const out = Object.fromEntries(
    SUMMARY_NUMBERS.map((k) => [k, num(r[k]) ?? 0])
  ) as Record<(typeof SUMMARY_NUMBERS)[number], number>;
  const stopped = num(r.logStoppedAt);
  const dictated = num(r.dictatedCount);
  return {
    ...out,
    ...(stopped === undefined ? {} : { logStoppedAt: stopped }),
    ...(dictated === undefined
      ? {}
      : { dictatedCount: dictated, dictatedChars: num(r.dictatedChars) ?? 0 }),
  };
}

export function readWritingResponse(
  data: Record<string, unknown>,
  studentUid: string
): WritingResponse {
  return {
    ...data,
    studentUid,
    summary: safeWritingSummary(data.summary),
  } as WritingResponse;
}

export type WritingMonitorBucket = 'notStarted' | 'inProgress' | 'done';

export interface WritingMonitorRow {
  key: string;
  name: string;
  sortName: string;
  bucket: WritingMonitorBucket;
  status: WritingResponseStatus | null;
  response: WritingResponse | null;
  wordCount: number;
  awayMs: number;
  awayCount: number;
  savedAt: number | null;
  idleMs: number | null;
}

export const WRITING_IDLE_MS = 120_000;
export const WRITING_IDLE_WINDOW_MS = 30 * 60_000;

const bucketOf = (
  status: WritingResponseStatus,
  r: WritingResponse
): WritingMonitorBucket => {
  if (status === 'turned-in' || status === 'returned') return 'done';
  return (r.saveCount ?? 0) > 0 || (r.summary?.wordCount ?? 0) > 0
    ? 'inProgress'
    : 'notStarted';
};

const nameOf = (
  uid: string,
  names: Map<string, StudentName>
): { name: string; sortName: string } => {
  const n = names.get(uid);
  if (!n) return { name: 'Student', sortName: '' };
  const name = `${n.givenName} ${n.familyName}`.trim() || 'Student';
  return {
    name,
    sortName: lastFirst(n).toLowerCase(),
  };
};

export function buildWritingMonitorRows(params: {
  responses: WritingResponse[];
  names: Map<string, StudentName>;
  rosterUids: Iterable<string>;
  classId: string;
  now: number;
  seenAt?: Record<string, number>;
}): WritingMonitorRow[] {
  const { responses, names, rosterUids, classId, now, seenAt = {} } = params;
  const rows: WritingMonitorRow[] = [];
  const seen = new Set<string>();
  for (const r of responses) {
    seen.add(r.studentUid);
    if (classId && r.classId !== classId) continue;
    const status = deriveWritingStatus(r);
    const bucket = bucketOf(status, r);
    const seenSave = (r.saveCount ?? 0) > 0 ? seenAt[r.studentUid] : undefined;
    const savedAt =
      seenSave ??
      (typeof r.summary?.savedAt === 'number' && (r.saveCount ?? 0) > 0
        ? Math.min(r.summary.savedAt, now)
        : null);
    const since = savedAt ?? r.startedAt;
    rows.push({
      key: r.studentUid,
      ...nameOf(r.studentUid, names),
      bucket,
      status,
      response: r,
      wordCount: r.summary?.wordCount ?? 0,
      awayMs: r.summary?.awayMs ?? 0,
      awayCount: r.summary?.awayCount ?? 0,
      savedAt,
      idleMs:
        bucket === 'inProgress' &&
        typeof since === 'number' &&
        now - since > WRITING_IDLE_MS &&
        (seenSave != null || now - since < WRITING_IDLE_WINDOW_MS)
          ? now - since
          : null,
    });
  }
  for (const uid of rosterUids) {
    if (seen.has(uid)) continue;
    seen.add(uid);
    rows.push({
      key: uid,
      ...nameOf(uid, names),
      bucket: 'notStarted',
      status: null,
      response: null,
      wordCount: 0,
      awayMs: 0,
      awayCount: 0,
      savedAt: null,
      idleMs: null,
    });
  }
  return rows.sort(
    (a, b) =>
      Number(!a.sortName) - Number(!b.sortName) ||
      a.sortName.localeCompare(b.sortName) ||
      a.key.localeCompare(b.key)
  );
}

export function countWritingBuckets(
  rows: WritingMonitorRow[]
): Record<WritingMonitorBucket, number> {
  const counts = { notStarted: 0, inProgress: 0, done: 0 };
  for (const row of rows) counts[row.bucket] += 1;
  return counts;
}

export function savedAgo(savedAt: number | null, now: number): string | null {
  if (savedAt == null) return null;
  const mins = Math.floor(Math.max(0, now - savedAt) / 60_000);
  if (mins < 1) return 'Saved just now';
  if (mins < 60) return `Saved ${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Saved ${hours} hr ago`;
  return `Saved ${new Date(savedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}
