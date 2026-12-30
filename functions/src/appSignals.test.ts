import { describe, expect, it, vi } from 'vitest';
import type * as admin from './firebaseAdmin';

const staff = vi.hoisted(() => vi.fn<() => Promise<boolean>>());
vi.mock('./aiCallerGate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./aiCallerGate')>()),
  isAiTeacherCaller: staff,
}));

import {
  cleanHelpQuery,
  maskIds,
  mergeSignals,
  personKey,
  parseAppSignals,
  signalAudience,
  signalDocId,
  underDailyCap,
} from './appSignals';

const error = {
  kind: 'error',
  scope: 'saveBoard',
  code: 'permission-denied',
  page: '/quiz',
  count: 2,
};

describe('parseAppSignals', () => {
  it('keeps a well-formed error and caps its count', () => {
    expect(
      parseAppSignals({ rows: [{ ...error, count: 9999 }] }, 'student')
    ).toEqual([{ ...error, count: 50 }]);
  });

  it('drops malformed rows and replaces an unsafe code or page', () => {
    expect(
      parseAppSignals(
        {
          rows: [
            null,
            { kind: 'other' },
            { ...error, scope: '<b>x</b>' },
            { ...error, code: 'a b', page: '/quiz?code=1' },
          ],
        },
        'teacher'
      )
    ).toEqual([{ ...error, code: 'unknown', page: '/' }]);
  });

  it('takes help searches from teachers only', () => {
    const data = { rows: [{ kind: 'help-search', query: ' Bell  Times ' }] };
    expect(parseAppSignals(data, 'teacher')).toEqual([
      { kind: 'help-search', query: 'bell times', count: 1 },
    ]);
    expect(parseAppSignals(data, 'student')).toEqual([]);
  });
});

describe('privacy guards', () => {
  it('refuses searches that could name a person or hold an id', () => {
    expect(cleanHelpQuery('sam@example.org')).toBeNull();
    expect(cleanHelpQuery('student 120394')).toBeNull();
    expect(cleanHelpQuery('ab')).toBeNull();
  });

  it('masks document ids in a scope', () => {
    expect(maskIds('board.a1B2c3D4e5F6g7H8.save')).toBe('board.id.save');
    expect(maskIds('useQuizAssignments.load')).toBe('useQuizAssignments.load');
  });
});

describe('signalAudience', () => {
  const db = {} as admin.firestore.Firestore;
  const token = { email: 'a@example.org', email_verified: true };

  it('counts staff as teachers and ignores other email accounts', async () => {
    staff.mockResolvedValueOnce(true);
    expect(await signalAudience(db, token)).toBe('teacher');
    staff.mockResolvedValueOnce(false);
    expect(await signalAudience(db, token)).toBeNull();
  });

  it('counts a student sign-in as a student', async () => {
    expect(await signalAudience(db, { studentRole: true })).toBe('student');
  });
});

describe('counting', () => {
  it('uses one document per day, audience and error', () => {
    const [signal] = parseAppSignals({ rows: [error] }, 'teacher');
    expect(signalDocId('2026-12-30', 'teacher', signal, 'a1')).toBe(
      signalDocId('2026-12-30', 'teacher', { ...signal, count: 7 }, 'a1')
    );
    expect(signalDocId('2026-12-30', 'teacher', signal, 'a1')).not.toBe(
      signalDocId('2026-12-30', 'student', signal, 'a1')
    );
  });

  it('adds up rows that become the same error and spreads people over shards', () => {
    const rows = parseAppSignals(
      { rows: [error, { ...error, count: 3 }] },
      'teacher'
    );
    const merged = mergeSignals('2026-12-30', 'teacher', rows, 'a1');
    expect([...merged.values()].map((s) => s.count)).toEqual([5]);
    expect(signalDocId('2026-12-30', 'teacher', rows[0], 'a1')).not.toBe(
      signalDocId('2026-12-30', 'teacher', rows[0], 'b1')
    );
  });

  it('refuses free text as a student error name', () => {
    const data = { rows: [{ ...error, scope: 'jane doe is here' }] };
    expect(parseAppSignals(data, 'student')).toEqual([]);
  });

  it('stops counting one person after the daily cap', () => {
    for (let i = 0; i < 40; i++)
      expect(underDailyCap('u1', '2026-12-30')).toBe(true);
    expect(underDailyCap('u1', '2026-12-30')).toBe(false);
    expect(underDailyCap('u1', '2026-12-31')).toBe(true);
  });

  it('hides who a person is without the server secret', () => {
    expect(personKey('uid-1', 'a')).toMatch(/^[0-9a-f]{16}$/);
    expect(personKey('uid-1', 'a')).toBe(personKey('uid-1', 'a'));
    expect(personKey('uid-1', 'a')).not.toBe(personKey('uid-1', 'b'));
  });
});
