import { describe, expect, it } from 'vitest';
import {
  cleanHelpQuery,
  maskIds,
  parseAppSignals,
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

describe('counting', () => {
  it('uses one document per day, audience and error', () => {
    const [signal] = parseAppSignals({ rows: [error] }, 'teacher');
    expect(signalDocId('2026-12-30', 'teacher', signal)).toBe(
      signalDocId('2026-12-30', 'teacher', { ...signal, count: 7 })
    );
    expect(signalDocId('2026-12-30', 'teacher', signal)).not.toBe(
      signalDocId('2026-12-30', 'student', signal)
    );
  });

  it('stops counting one person after the daily cap', () => {
    for (let i = 0; i < 40; i++)
      expect(underDailyCap('u1', '2026-12-30')).toBe(true);
    expect(underDailyCap('u1', '2026-12-30')).toBe(false);
    expect(underDailyCap('u1', '2026-12-31')).toBe(true);
  });
});
