import { describe, expect, it } from 'vitest';
import {
  type ClaudeActivityRow,
  type ClaudeGrantRow,
  summarizeClaudeUsage,
} from './adminAnalyticsClaude';

const DAY = 24 * 60 * 60 * 1000;
// Noon Central (CDT) on 2026-10-15.
const NOW = Date.UTC(2026, 9, 15, 17);

const emails = new Map([
  ['u1', 'a@orono.k12.mn.us'],
  ['u2', 'b@orono.k12.mn.us'],
  ['u3', 'c@orono.k12.mn.us'],
]);

const act = (
  uid: string,
  at: number,
  action = 'create',
  itemType = 'quiz'
): ClaudeActivityRow => ({ uid, action, itemType, at });

const grant = (
  uid: string,
  lastRefreshedAt: number,
  revokedAt: number | null = null
): ClaudeGrantRow => ({
  uid,
  createdAt: lastRefreshedAt - DAY,
  lastRefreshedAt,
  revokedAt,
});

const run = (activity: ClaudeActivityRow[], grants: ClaudeGrantRow[] = []) =>
  summarizeClaudeUsage({ now: NOW, activity, grants, emailByUid: emails });

describe('summarizeClaudeUsage', () => {
  it('counts changes, makers and actions inside the window only', () => {
    const usage = run([
      act('u1', NOW - DAY, 'create'),
      act('u1', NOW - 2 * DAY, 'update'),
      act('u2', NOW - 3 * DAY, 'restore'),
      act('u2', NOW - 31 * DAY, 'create'),
      act('u3', Number.NaN, 'create'),
    ]);
    expect(usage.windowDays).toBe(30);
    expect(usage.changes).toBe(3);
    expect(usage.makers).toBe(2);
    expect(usage.byAction).toEqual({ create: 1, update: 1, restore: 1 });
  });

  it('counts an unknown action in changes but not byAction', () => {
    const usage = run([act('u1', NOW - DAY, 'delete')]);
    expect(usage.changes).toBe(1);
    expect(usage.byAction).toEqual({ create: 0, update: 0, restore: 0 });
  });

  it('builds 30 Central days oldest first with zeros', () => {
    const lateNight = Date.UTC(2026, 9, 11, 4, 30); // 11:30 PM CDT on Oct 10
    const usage = run([act('u1', lateNight)]);
    expect(usage.days).toHaveLength(30);
    expect(usage.days[0].date).toBe('2026-09-16');
    expect(usage.days[29].date).toBe('2026-10-15');
    expect(usage.days.find((d) => d.date === '2026-10-10')).toEqual({
      date: '2026-10-10',
      changes: 1,
      users: 1,
    });
    expect(usage.days.find((d) => d.date === '2026-10-11')?.changes).toBe(0);
    expect(usage.days.filter((d) => d.changes === 0)).toHaveLength(29);
  });

  it('counts distinct members per day', () => {
    const t = NOW - 60 * 60 * 1000;
    const usage = run([act('u1', t), act('u1', t - 1000), act('u2', t)]);
    const today = usage.days[29];
    expect(today).toEqual({ date: '2026-10-15', changes: 3, users: 2 });
  });

  it('decides who is connected', () => {
    const usage = run(
      [],
      [
        grant('u1', NOW - 2 * DAY),
        grant('u1', NOW - DAY),
        grant('u2', NOW - DAY, NOW - 1000),
        grant('u3', NOW - 40 * DAY),
      ]
    );
    expect(usage.connected).toBe(1);
    expect(usage.users.map((u) => u.email)).toEqual(['a@orono.k12.mn.us']);
  });

  it('lists a connected member with no changes', () => {
    const usage = run([act('u2', NOW - DAY)], [grant('u1', NOW - DAY)]);
    expect(usage.users).toEqual([
      {
        email: 'b@orono.k12.mn.us',
        changes: 1,
        creates: 1,
        lastAt: NOW - DAY,
        connected: false,
      },
      {
        email: 'a@orono.k12.mn.us',
        changes: 0,
        creates: 0,
        lastAt: 0,
        connected: true,
      },
    ]);
  });

  it('sorts users by changes then email', () => {
    const usage = run([
      act('u2', NOW - DAY),
      act('u1', NOW - DAY),
      act('u3', NOW - DAY),
      act('u3', NOW - 2 * DAY, 'update'),
    ]);
    expect(usage.users.map((u) => u.email)).toEqual([
      'c@orono.k12.mn.us',
      'a@orono.k12.mn.us',
      'b@orono.k12.mn.us',
    ]);
    expect(usage.users[0]).toMatchObject({ changes: 2, creates: 1 });
  });

  it('skips a uid without an email and keeps an unknown item type', () => {
    const usage = run([
      act('ghost', NOW - DAY),
      act('u1', NOW - DAY, 'create', 'hologram'),
    ]);
    expect(usage.users.map((u) => u.email)).toEqual(['a@orono.k12.mn.us']);
    expect(usage.byItemType).toEqual({ quiz: 1, hologram: 1 });
  });
});
