// Claude connector usage for Admin Analytics, read from the server-written log and grants.
import * as admin from './firebaseAdmin';
import { addDays } from './adminAnalyticsHistory';

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 30;
const MAX_USER_ROWS = 500;

export interface ClaudeUsage {
  windowDays: 30;
  connected: number;
  makers: number;
  changes: number;
  byItemType: Record<string, number>;
  byAction: { create: number; update: number; restore: number };
  days: { date: string; changes: number; users: number }[];
  users: {
    email: string;
    changes: number;
    creates: number;
    lastAt: number;
    connected: boolean;
  }[];
}

export interface ClaudeActivityRow {
  uid: string;
  action: string;
  itemType: string;
  at: number;
}

export interface ClaudeGrantRow {
  uid: string;
  createdAt: number;
  lastRefreshedAt: number;
  revokedAt: number | null;
}

const chicagoDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago',
});

const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

export function summarizeClaudeUsage(input: {
  now: number;
  activity: ClaudeActivityRow[];
  grants: ClaudeGrantRow[];
  emailByUid: Map<string, string>;
}): ClaudeUsage {
  const { now, activity, grants, emailByUid } = input;
  const start = now - WINDOW_DAYS * DAY_MS;
  const inWindow = (ms: number) => ms >= start && ms <= now;

  const connectedUids = new Set<string>();
  for (const g of grants) {
    if (g.revokedAt != null) continue;
    const last = Math.max(
      isNum(g.createdAt) ? g.createdAt : 0,
      isNum(g.lastRefreshedAt) ? g.lastRefreshedAt : 0
    );
    if (inWindow(last)) connectedUids.add(g.uid);
  }

  const today = chicagoDay.format(now);
  const dayKeys: string[] = [];
  for (let i = WINDOW_DAYS - 1; i >= 0; i--) dayKeys.push(addDays(today, -i));
  const dayChanges = new Map<string, number>(dayKeys.map((d) => [d, 0]));
  const dayUsers = new Map<string, Set<string>>(
    dayKeys.map((d) => [d, new Set<string>()])
  );

  const byItemType: Record<string, number> = {};
  const byAction = { create: 0, update: 0, restore: 0 };
  const perUser = new Map<
    string,
    { changes: number; creates: number; lastAt: number }
  >();
  let changes = 0;

  for (const row of activity) {
    if (!isNum(row.at) || !inWindow(row.at)) continue;
    changes++;
    byItemType[row.itemType] = (byItemType[row.itemType] ?? 0) + 1;
    if (
      row.action === 'create' ||
      row.action === 'update' ||
      row.action === 'restore'
    ) {
      byAction[row.action]++;
    }
    const stats = perUser.get(row.uid) ?? { changes: 0, creates: 0, lastAt: 0 };
    stats.changes++;
    if (row.action === 'create') stats.creates++;
    stats.lastAt = Math.max(stats.lastAt, row.at);
    perUser.set(row.uid, stats);
    const key = chicagoDay.format(row.at);
    const count = dayChanges.get(key);
    if (count !== undefined) {
      dayChanges.set(key, count + 1);
      dayUsers.get(key)?.add(row.uid);
    }
  }

  const users: ClaudeUsage['users'] = [];
  for (const uid of new Set([...connectedUids, ...perUser.keys()])) {
    const email = emailByUid.get(uid);
    if (!email) continue;
    const stats = perUser.get(uid);
    users.push({
      email,
      changes: stats?.changes ?? 0,
      creates: stats?.creates ?? 0,
      lastAt: stats?.lastAt ?? 0,
      connected: connectedUids.has(uid),
    });
  }
  users.sort((a, b) => b.changes - a.changes || a.email.localeCompare(b.email));

  return {
    windowDays: WINDOW_DAYS,
    connected: connectedUids.size,
    makers: perUser.size,
    changes,
    byItemType,
    byAction,
    days: dayKeys.map((date) => ({
      date,
      changes: dayChanges.get(date) ?? 0,
      users: dayUsers.get(date)?.size ?? 0,
    })),
    users: users.slice(0, MAX_USER_ROWS),
  };
}

async function streamMemberDocs(
  db: admin.firestore.Firestore,
  group: string,
  fields: string[],
  memberUids: Set<string>,
  onDoc: (uid: string, data: admin.firestore.DocumentData) => void
): Promise<void> {
  const stream = db
    .collectionGroup(group)
    .select(...fields)
    .stream() as unknown as AsyncIterable<admin.firestore.QueryDocumentSnapshot>;
  for await (const doc of stream) {
    const owner = doc.ref.parent.parent;
    if (!owner || owner.parent.id !== 'users') continue;
    if (!memberUids.has(owner.id)) continue;
    onDoc(owner.id, doc.data());
  }
}

export async function readClaudeUsage(
  db: admin.firestore.Firestore,
  memberUids: Set<string>,
  emailByUid: Map<string, string>,
  now: number
): Promise<ClaudeUsage> {
  const activity: ClaudeActivityRow[] = [];
  const grants: ClaudeGrantRow[] = [];
  await Promise.all([
    streamMemberDocs(
      db,
      'claude_activity',
      ['action', 'itemType', 'at'],
      memberUids,
      (uid, d) => {
        activity.push({
          uid,
          action: typeof d.action === 'string' ? d.action : '',
          itemType: typeof d.itemType === 'string' ? d.itemType : 'unknown',
          at: isNum(d.at) ? d.at : Number.NaN,
        });
      }
    ),
    streamMemberDocs(
      db,
      'mcp_grants',
      ['createdAt', 'lastRefreshedAt', 'revokedAt'],
      memberUids,
      (uid, d) => {
        grants.push({
          uid,
          createdAt: isNum(d.createdAt) ? d.createdAt : 0,
          lastRefreshedAt: isNum(d.lastRefreshedAt) ? d.lastRefreshedAt : 0,
          revokedAt: d.revokedAt == null ? null : Number(d.revokedAt),
        });
      }
    ),
  ]);
  return summarizeClaudeUsage({ now, activity, grants, emailByUid });
}
