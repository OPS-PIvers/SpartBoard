import { describe, it, expect } from 'vitest';
import {
  courseRow,
  firstRecentDay,
  formatReport,
  parseArgs,
  projectMismatch,
  readPilot,
} from './report-course-pilot.mjs';

const at = (iso: string) => Date.parse(iso);
const NOW = at('2026-12-14T18:00:00Z');

const course = (checkedAt: string, modifiedAt: string | null) => ({
  name: 'Biology',
  agenda: { fileId: 'f', title: 'Week' },
  rosterIds: ['roster-1'],
  rosterClassIds: { 'roster-1': 'class-1' },
  deckCheck: {
    checkedAt: at(checkedAt),
    modifiedAt: modifiedAt === null ? null : at(modifiedAt),
    sharing: 'domain',
  },
});

describe('parseArgs', () => {
  it('requires a known project', () => {
    expect(parseArgs([]).error).toBe('--project is required.');
    expect(parseArgs(['--project', 'spartboard']).error).toBe(
      '--project must be dev or prod.'
    );
    expect(parseArgs(['--project', 'dev'])).toMatchObject({
      project: 'spartboard-dev',
      days: 5,
      error: null,
    });
  });

  it('refuses a bad day count, a partial email and an unknown flag', () => {
    for (const extra of [
      ['--days', '0'],
      ['--teacher-email', 'pat'],
      ['--apply'],
    ])
      expect(parseArgs(['--project', 'prod', ...extra]).error).toBeTruthy();
  });
});

describe('projectMismatch', () => {
  it('refuses a GOOGLE_CLOUD_PROJECT that differs from --project', () => {
    expect(projectMismatch('spartboard', 'spartboard-dev')).toContain(
      'refusing to run'
    );
    expect(projectMismatch('spartboard', 'spartboard')).toBeNull();
    expect(projectMismatch('spartboard-dev', undefined)).toBeNull();
  });
});

describe('firstRecentDay', () => {
  it('skips the weekend', () => {
    expect(firstRecentDay(NOW, 1)).toBe('2026-12-11');
    expect(firstRecentDay(NOW, 3)).toBe('2026-12-09');
  });

  it('uses the Central date, not the UTC date', () => {
    expect(firstRecentDay(at('2026-12-15T03:00:00Z'), 1)).toBe('2026-12-11');
  });
});

describe('courseRow', () => {
  const status = (data: unknown) => courseRow(data, NOW, 3).status;

  it('is current when a recently checked deck changed recently', () => {
    expect(status(course('2026-12-14T14:00:00Z', '2026-12-10T14:00:00Z'))).toBe(
      'current'
    );
  });

  it('keeps one verdict for as long as the check counts', () => {
    const data = course('2026-12-14T14:00:00Z', '2026-12-11T21:00:00Z');
    for (const now of ['2026-12-14T18:00:00Z', '2026-12-17T18:00:00Z'])
      expect(courseRow(data, at(now), 3).status).toBe('current');
  });

  it('is current for a deck prepared Sunday and checked Thursday', () => {
    const data = course('2026-12-17T14:00:00Z', '2026-12-14T00:00:00Z');
    expect(courseRow(data, at('2026-12-17T18:00:00Z'), 5).status).toBe(
      'current'
    );
  });

  it('is not current when a recently checked deck is old', () => {
    expect(status(course('2026-12-14T14:00:00Z', '2026-12-01T14:00:00Z'))).toBe(
      'not current'
    );
  });

  it('is not known, never not current, without a recent check', () => {
    expect(status(course('2026-12-02T14:00:00Z', '2026-12-01T14:00:00Z'))).toBe(
      'not known'
    );
    expect(status(course('2026-12-14T14:00:00Z', null))).toBe('not known');
    expect(status({ name: 'Art', agenda: { fileId: 'f' } })).toBe('not known');
  });

  it('reports a Course with no deck', () => {
    expect(status({ name: 'Art', agenda: null, deckCheck: null })).toBe(
      'no deck'
    );
  });
});

type Docs = Record<string, unknown>[];

function fakeDb(
  betaUsers: string[],
  users: Record<string, string>,
  courses: Record<string, Docs>
) {
  const reads: string[] = [];
  const snap = (docs: { id: string; data: () => unknown }[]) => ({ docs });
  return {
    reads,
    collection(path: string) {
      reads.push(path);
      return {
        doc: () => ({
          get: () =>
            Promise.resolve({ exists: true, data: () => ({ betaUsers }) }),
        }),
        where: (_field: string, _op: string, email: string) => ({
          get: () =>
            Promise.resolve(
              snap(users[email] ? [{ id: users[email], data: () => ({}) }] : [])
            ),
        }),
        get: () =>
          Promise.resolve(
            snap(
              (courses[path] ?? []).map((data, i) => ({
                id: String(i),
                data: () => data,
              }))
            )
          ),
      };
    },
  };
}

describe('readPilot', () => {
  const db = () =>
    fakeDb(
      ['Pat@example.org', 'gone@example.org'],
      { 'pat@example.org': 'u1' },
      {
        'users/u1/courses': [
          course('2026-12-14T14:00:00Z', '2026-12-14T13:00:00Z'),
        ],
      }
    );

  it('reads the Beta users and reads only permissions, users and courses', async () => {
    const store = db();
    const teachers = await readPilot(store, { emails: [], days: 3 }, NOW);
    expect(teachers.map((t) => [t.email, t.found, t.courses.length])).toEqual([
      ['gone@example.org', false, 0],
      ['pat@example.org', true, 1],
    ]);
    expect([...new Set(store.reads)].sort()).toEqual([
      'global_permissions',
      'users',
      'users/u1/courses',
    ]);
  });

  it('prints both times and no roster or class ids', async () => {
    const teachers = await readPilot(
      db(),
      { emails: ['pat@example.org'], days: 3 },
      NOW
    );
    const report = formatReport(teachers, NOW, 3, 'spartboard-dev');
    expect(report).toContain('Courses and Agenda pilot, spartboard-dev,');
    expect(report).toContain('Holidays are not skipped; use --days');
    expect(report).toContain(
      'Biology | current | deck modified Mon, Dec 14, 2026'
    );
    expect(report).toContain('| checked Mon, Dec 14, 2026');
    expect(report).toContain(
      '1 current, 0 not current, 0 not known, 0 no deck'
    );
    expect(report).not.toMatch(/roster-1|class-1/);
  });
});
