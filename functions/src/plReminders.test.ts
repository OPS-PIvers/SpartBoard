import { describe, expect, it } from 'vitest';
import {
  liveAudience,
  sendAssignedEmails,
  sendScheduledReminders,
  type ReminderAudience,
} from './plReminders';
import { DAY_MS } from './plReminderLogic';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

const NOW = Date.UTC(2026, 9, 5, 15);
const MEMBERS = 'organizations/orono/members';

function audience(open = true) {
  const asked: [string, string][] = [];
  const a: ReminderAudience = {
    anyoneMayGet: () => Promise.resolve(open),
    mayGet: (email, uid) => {
      asked.push([email, uid]);
      return Promise.resolve(true);
    },
    uidsFor: (emails) =>
      Promise.resolve(new Map(emails.map((e) => [e, `uid-${e[0]}`]))),
  };
  return { a, asked };
}

function seeded(extra: Record<string, StubData> = {}) {
  return makeStubFirestore({
    [`${MEMBERS}/pat@x.org`]: { roleId: 'teacher' },
    [`${MEMBERS}/kid@x.org`]: { roleId: 'student' },
    [`${MEMBERS}/gone@x.org`]: { roleId: 'teacher', status: 'inactive' },
    'pl_modules/m1': { status: 'published', title: 'Privacy' },
    ...extra,
  });
}

const mailTo = (stub: ReturnType<typeof seeded>) =>
  stub.writes
    .filter((w) => w.path.startsWith('mail/'))
    .map((w) => (w.data?.to as string[])[0])
    .sort();

describe('PL reminder recipients', () => {
  const assignment = {
    moduleId: 'm1',
    emails: ['pat@x.org', 'kid@x.org', 'gone@x.org', 'someone@elsewhere.com'],
    dueAt: NOW + 10 * DAY_MS,
    createdAt: NOW,
  };

  it('mails only district staff named on an assignment, with their uid', async () => {
    const stub = seeded({ 'pl_assignments/a1': assignment });
    const { a, asked } = audience();
    const sent = await sendAssignedEmails(
      stub.db as never,
      'a1',
      assignment,
      NOW,
      a
    );
    expect(sent).toBe(1);
    expect(mailTo(stub)).toEqual(['pat@x.org']);
    expect(asked).toEqual([['pat@x.org', 'uid-p']]);
  });

  it('reads no assignments when nobody can get reminders', async () => {
    const stub = seeded({ 'pl_assignments/a1': assignment });
    const { a, asked } = audience(false);
    expect(
      await sendScheduledReminders(stub.db as never, NOW, true, a)
    ).toEqual({ dueSoon: 0, digests: 0 });
    expect(
      await sendAssignedEmails(stub.db as never, 'a1', assignment, NOW, a)
    ).toBe(0);
    expect(stub.reads.some((r) => r.includes('pl_assignments'))).toBe(false);
    expect(asked).toEqual([]);
    expect(mailTo(stub)).toEqual([]);
  });

  it('warns that a reopened repeat is due soon', async () => {
    const lastDone = Date.UTC(2025, 9, 3, 15);
    const stub = seeded({
      'pl_assignments/a1': {
        moduleId: 'm1',
        emails: ['pat@x.org'],
        repeat: { kind: 'after', months: 12 },
        createdAt: Date.UTC(2025, 8, 1, 15),
        dueAt: Date.UTC(2025, 8, 5, 15),
      },
      'pl_progress/pat@x.org/items/m1': {
        moduleId: 'm1',
        state: 'completed',
        parts: {},
        startedAt: lastDone,
        updatedAt: lastDone,
        completedAt: lastDone,
      },
    });
    const { a } = audience();
    expect(
      await sendScheduledReminders(stub.db as never, NOW, false, a)
    ).toEqual({ dueSoon: 1, digests: 0 });
    expect(mailTo(stub)).toEqual(['pat@x.org']);
  });
});

describe('PL assigned emails', () => {
  const finishedOn = (email: string, at: number) => ({
    [`pl_progress/${email}/items/m1`]: {
      moduleId: 'm1',
      state: 'completed',
      parts: {},
      startedAt: at,
      updatedAt: at,
      completedAt: at,
    },
  });

  it('sends nothing to someone who finished with no repeat reopened', async () => {
    const once = {
      moduleId: 'm1',
      emails: ['pat@x.org'],
      createdAt: NOW,
      dueAt: NOW + 10 * DAY_MS,
    };
    const stub = seeded({
      'pl_assignments/yearly': {
        ...once,
        repeat: { kind: 'after', months: 12 },
        createdAt: NOW - 60 * DAY_MS,
      },
      'pl_assignments/once': once,
      ...finishedOn('pat@x.org', NOW - 30 * DAY_MS),
    });
    const { a } = audience();
    expect(
      await sendAssignedEmails(stub.db as never, 'once', once, NOW, a)
    ).toBe(0);
    expect(mailTo(stub)).toEqual([]);
  });

  it('mails only the people the new assignment reaches', async () => {
    const fresh = {
      moduleId: 'm1',
      emails: ['pat@x.org'],
      createdAt: NOW,
      dueAt: NOW + 10 * DAY_MS,
    };
    const stub = seeded({
      [`${MEMBERS}/lee@x.org`]: { roleId: 'teacher' },
      'pl_assignments/other': { ...fresh, emails: ['lee@x.org'] },
      'pl_assignments/fresh': fresh,
    });
    const { a } = audience();
    expect(
      await sendAssignedEmails(stub.db as never, 'fresh', fresh, NOW, a)
    ).toBe(1);
    expect(mailTo(stub)).toEqual(['pat@x.org']);
  });

  it('mails a one-time assignment made after a repeat reopened the module', async () => {
    const lastDone = Date.UTC(2025, 8, 3, 15);
    const once = {
      moduleId: 'm1',
      emails: ['pat@x.org'],
      createdAt: NOW,
      dueAt: NOW + 10 * DAY_MS,
    };
    const stub = seeded({
      'pl_assignments/yearly': {
        moduleId: 'm1',
        emails: ['pat@x.org'],
        repeat: { kind: 'after', months: 12 },
        createdAt: Date.UTC(2025, 8, 1, 15),
        dueAt: Date.UTC(2025, 8, 5, 15),
      },
      'pl_assignments/once': once,
      'pl_progress/pat@x.org/items/m1': {
        moduleId: 'm1',
        state: 'completed',
        parts: {},
        startedAt: lastDone,
        updatedAt: lastDone,
        completedAt: lastDone,
      },
    });
    const { a } = audience();
    expect(
      await sendAssignedEmails(stub.db as never, 'once', once, NOW, a)
    ).toBe(1);
    expect(mailTo(stub)).toEqual(['pat@x.org']);
  });
});

describe('PL due-soon emails during a repeat round', () => {
  it('warns about a one-time assignment made during the round', async () => {
    const lastDone = Date.UTC(2025, 8, 3, 15);
    const stub = seeded({
      'pl_assignments/yearly': {
        moduleId: 'm1',
        emails: ['pat@x.org'],
        repeat: { kind: 'after', months: 12 },
        createdAt: Date.UTC(2025, 8, 1, 15),
      },
      'pl_assignments/once': {
        moduleId: 'm1',
        emails: ['pat@x.org'],
        createdAt: NOW - 2 * DAY_MS,
        dueAt: NOW + 2 * DAY_MS,
      },
      'pl_progress/pat@x.org/items/m1': {
        moduleId: 'm1',
        state: 'in-progress',
        parts: {},
        cycleFrom: lastDone,
        startedAt: NOW - 20 * DAY_MS,
        updatedAt: NOW - 20 * DAY_MS,
        completedAt: null,
      },
    });
    const { a } = audience();
    expect(
      await sendScheduledReminders(stub.db as never, NOW, false, a)
    ).toEqual({ dueSoon: 1, digests: 0 });
    expect(mailTo(stub)).toEqual(['pat@x.org']);
  });
});

describe('PL reminder flags', () => {
  it('can reach someone only while both flags can pass', async () => {
    const preview = makeStubFirestore();
    expect(await liveAudience(preview.db as never).anyoneMayGet()).toBe(true);
    const off = makeStubFirestore({
      'global_permissions/professional-learning': { enabled: true },
      'global_permissions/pl-reminder-emails': { enabled: false },
    });
    expect(await liveAudience(off.db as never).anyoneMayGet()).toBe(false);
  });
});
