import { describe, expect, it } from 'vitest';
import { KIND_CONFIG } from '@/hooks/useStudentAssignments';
import { qualifyClassId } from '@/functions/src/shared/districtClassId';
import {
  classIdFitsDistrict,
  classListState,
  COLLECTIONS,
  exitCode,
  parseArgs,
  runBackfill,
} from './backfill-session-class-ids.mjs';

type Doc = Record<string, unknown>;

const QUIZ = 'quiz_sessions';
const WALL = 'activity_wall_sessions';

class FakeDb {
  docs = new Map<string, { data: Doc; version: number }>();
  writes: { path: string; data: Doc }[] = [];
  beforeWrite: (path: string) => void = () => undefined;
  failWrites = new Set<string>();
  sectionReads: string[] = [];

  constructor(seed: Record<string, Doc>) {
    for (const [path, data] of Object.entries(seed)) this.put(path, data);
  }

  put(path: string, data: Doc) {
    const version = (this.docs.get(path)?.version ?? 0) + 1;
    this.docs.set(path, { data, version });
  }

  async getAll(...args: { path?: string }[]) {
    return args.flatMap(({ path }) => {
      if (!path) return [];
      this.sectionReads.push(path);
      const doc = this.docs.get(path);
      return [{ exists: !!doc, data: () => doc?.data }];
    });
  }

  collection(name: string) {
    const query = {
      doc: (id: string) => ({ path: `${name}/${id}` }),
      after: null as string | null,
      size: Infinity,
      fields: [] as string[],
      orderBy: () => query,
      select: (...fields: string[]) => {
        query.fields = fields;
        return query;
      },
      limit: (n: number) => {
        query.size = n;
        return query;
      },
      startAfter: (id: string) => {
        query.after = id;
        return query;
      },
      get: async () => {
        const docs = [...this.docs]
          .filter(([path]) => path.slice(0, path.lastIndexOf('/')) === name)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([path, { data, version }]) => ({
            id: path.slice(path.lastIndexOf('/') + 1),
            ref: {
              path,
              collection: (sub: string): unknown =>
                this.collection(`${path}/${sub}`),
            },
            updateTime: version,
            data: () =>
              Object.fromEntries(
                Object.entries(data).filter(([k]) => query.fields.includes(k))
              ),
          }))
          .filter((d) => query.after === null || d.id > query.after)
          .slice(0, query.size);
        return { docs, empty: docs.length === 0 };
      },
    };
    return query;
  }

  bulkWriter() {
    return {
      onWriteError: () => undefined,
      update: async (
        ref: { path: string },
        data: Doc,
        precondition: { lastUpdateTime: number }
      ) => {
        this.beforeWrite(ref.path);
        if (this.failWrites.has(ref.path))
          throw Object.assign(new Error('unavailable'), { code: 14 });
        const doc = this.docs.get(ref.path);
        if (!doc) throw Object.assign(new Error('gone'), { code: 5 });
        if (doc.version !== precondition.lastUpdateTime)
          throw Object.assign(new Error('changed'), { code: 9 });
        this.writes.push({ path: ref.path, data });
        this.put(ref.path, { ...doc.data, ...data });
      },
      flush: async () => undefined,
      close: async () => undefined,
    };
  }
}

const seed = (): Record<string, Doc> => ({
  [`${QUIZ}/a`]: { classId: 'c1', status: 'ended', quizTitle: 'A' },
  [`${QUIZ}/b`]: { classId: 'c1', classIds: ['c1', 'c2'] },
  [`${QUIZ}/c`]: { classId: '', classIds: [] },
  [`${QUIZ}/d`]: { classId: 'wayzata:c9', orgId: 'wayzata', status: 'active' },
  [`${QUIZ}/e`]: { classId: 'c9', orgId: 'wayzata' },
  [`${WALL}/a`]: { classId: 'c3' },
  [`${WALL}/b`]: { classId: 'c3', classIds: [] },
  'mini_app_sessions/a': { classId: 'c1' },
});

interface RunOptions {
  apply?: boolean;
  includeOutsideStudents?: boolean;
  pageSize?: number;
  log?: (line: string) => void;
}

const run = (db: FakeDb, opts: RunOptions = {}) =>
  runBackfill(db as never, { log: () => undefined, ...opts });

const GL = 'guided_learning_sessions';
const student = (...classIds: string[]) => ({ orgId: 'orono', classIds });

describe('backfill-session-class-ids', () => {
  it('covers every collection the student list queries by classId', () => {
    expect([...COLLECTIONS].sort()).toEqual(
      Object.values(KIND_CONFIG)
        .filter((c) => c.dualQuery)
        .map((c) => c.collectionName)
        .sort()
    );
  });

  it('writes nothing on a dry run and counts what it would fill', async () => {
    const db = new FakeDb(seed());
    const totals = await run(db);
    expect(db.writes).toEqual([]);
    expect(totals[QUIZ]).toMatchObject({
      docs: 5,
      missing: 2,
      missingNotEnded: 1,
      listed: 1,
      none: 1,
      wrongDistrict: 1,
      written: 0,
    });
    expect(totals[WALL]).toMatchObject({ docs: 2, missing: 1, cleared: 1 });
  });

  it.each([1, 2, 200])(
    'fills only docs with no list, across pages of %i',
    async (pageSize) => {
      const db = new FakeDb(seed());
      const totals = await run(db, { apply: true, pageSize });
      expect(db.writes).toEqual([
        { path: `${QUIZ}/a`, data: { classIds: ['c1'] } },
        { path: `${QUIZ}/d`, data: { classIds: ['wayzata:c9'] } },
        { path: `${WALL}/a`, data: { classIds: ['c3'] } },
      ]);
      expect(totals[QUIZ].written).toBe(2);
      expect(exitCode(totals)).toBe(0);
    }
  );

  it('writes nothing on a second run', async () => {
    const db = new FakeDb(seed());
    await run(db, { apply: true });
    db.writes = [];
    const totals = await run(db, { apply: true });
    expect(db.writes).toEqual([]);
    expect(totals[QUIZ].missing).toBe(0);
  });

  it('picks up the rest on the next run after a failed write', async () => {
    const db = new FakeDb(seed());
    db.failWrites.add(`${QUIZ}/a`);
    const first = await run(db, { apply: true });
    expect(first[QUIZ]).toMatchObject({ written: 1, failed: 1 });
    expect(exitCode(first)).toBe(1);
    db.failWrites.clear();
    db.writes = [];
    await run(db, { apply: true });
    expect(db.writes).toEqual([
      { path: `${QUIZ}/a`, data: { classIds: ['c1'] } },
    ]);
  });

  it('never overwrites a session that changed after it was read', async () => {
    const db = new FakeDb(seed());
    db.beforeWrite = (path) => {
      if (path === `${QUIZ}/a`)
        db.put(path, { classId: 'c2', classIds: ['c2'] });
      if (path === `${WALL}/a`) db.docs.delete(path);
    };
    const totals = await run(db, { apply: true });
    expect(db.docs.get(`${QUIZ}/a`)?.data.classIds).toEqual(['c2']);
    expect(totals[QUIZ]).toMatchObject({ changedMeanwhile: 1, failed: 0 });
    expect(totals[WALL]).toMatchObject({ changedMeanwhile: 1, failed: 0 });
  });

  it.each([
    ['none', {}],
    ['none', { classIds: ['c1'] }],
    ['listed', { classId: 'c1', classIds: ['c2', 'c1'] }],
    ['missing', { classId: 'c1' }],
    ['missing', { classId: 'c1', classIds: null }],
    ['missing', { classId: 'c1', classPeriodByClassId: { c1: 'P1' } }],
    ['cleared', { classId: 'c1', classIds: [] }],
    ['differs', { classId: 'c1', classIds: ['schoology:9'] }],
    ['odd', { classId: 'c1', classIds: 'c1' }],
    ['otherClasses', { classId: 'c1', periodAccess: { c1: {}, c2: {} } }],
    ['otherClasses', { classId: 'c1', studentTargetClassIds: ['c2'] }],
    ['missing', { classId: 'c1', studentTargetClassIds: ['c1'] }],
    ['otherClasses', { classId: 'c1', periodNames: ['P1', 'P3'] }],
    ['otherClasses', { classId: 'c1', rosterIds: ['r1', 'r3'] }],
    ['missing', { classId: 'c1', periodNames: ['P1'], rosterIds: ['r1'] }],
    ['targeted', { classId: 'c1', individualTargeting: true }],
    ['otherClasses', { classId: 'c1', memberClassIds: { uid: ['c2'] } }],
    ['wrongDistrict', { classId: 'c1', orgId: 'wayzata' }],
    ['wrongDistrict', { classId: 'wayzata:c1' }],
    ['wrongDistrict', { classId: 'edina:c1', orgId: 'wayzata' }],
    ['wrongDistrict', { classId: 'c1', orgId: '' }],
  ])('reads %s from %j', (state, data) => {
    expect(classListState(QUIZ, data)).toBe(state);
  });

  it.each([
    [QUIZ, { mode: 'view-only' }, 'viewOnly'],
    [WALL, { mode: 'view-only' }, 'viewOnly'],
    [GL, { assignmentMode: 'view-only', mode: 'guided' }, 'viewOnly'],
    [GL, { mode: 'view-only' }, 'missing'],
    [QUIZ, { mode: 'submissions' }, 'missing'],
    [QUIZ, { mode: 'view-only', classIds: ['c1'] }, 'listed'],
  ])('reads a %s with %j as %s', (name, data, state) => {
    expect(classListState(name, { classId: 'c1', ...data })).toBe(state);
  });

  it('counts view-only sessions and never fills them', async () => {
    const db = new FakeDb({
      [`${QUIZ}/s`]: { classId: 'c1', mode: 'view-only' },
      [`${GL}/s`]: { classId: 'c1', assignmentMode: 'view-only' },
    });
    const totals = await run(db, { apply: true, includeOutsideStudents: true });
    expect(db.writes).toEqual([]);
    expect(totals[QUIZ]).toMatchObject({ viewOnly: 1, missing: 0 });
    expect(totals[GL]).toMatchObject({ viewOnly: 1, missing: 0 });
  });

  it.each(['orono', 'wayzata'])(
    'accepts each class id as the app stores it for %s',
    (orgId) => {
      for (const id of ['c1', 'schoology:1', 'classroom:1', 'local:1'])
        expect(classIdFitsDistrict(qualifyClassId(orgId, id), orgId)).toBe(
          true
        );
    }
  );

  it.each<[string, string, Doc, Record<string, Doc>]>([
    [
      'a student from another class',
      QUIZ,
      { classId: 'c1' },
      { 'student_sections/u': student('c3'), 'responses/u': {} },
    ],
    [
      'a student from another class whose response claims this one',
      QUIZ,
      { classId: 'c1' },
      { 'student_sections/u': student('c3'), 'responses/u': { classId: 'c1' } },
    ],
    [
      'a student with no student_sections doc',
      'video_activity_sessions',
      { classId: 'c1' },
      { 'responses/u': { studentUid: 'u' } },
    ],
    [
      'an anonymous Guided Learning uid',
      GL,
      { classId: 'c1' },
      { 'responses/anon': { studentAnonymousId: 'anon', pin: '12' } },
    ],
    [
      'an outside student who claimed a PIN seat',
      QUIZ,
      { classId: 'c1' },
      {
        'student_sections/u': student('c3'),
        'responses/pin-p1-12': { studentUid: 'u' },
      },
    ],
    [
      'the same section id in another district',
      QUIZ,
      { classId: 'wayzata:c1', orgId: 'wayzata' },
      { 'student_sections/u': student('c1'), 'responses/u': {} },
    ],
    [
      'an outside wall author',
      WALL,
      { classId: 'c1' },
      {
        'student_sections/u': student('c3'),
        'submissions/x': { authorUid: 'u' },
      },
    ],
    [
      'an outside student who only stepped through a Guided Learning set',
      GL,
      { classId: 'c1' },
      {
        'student_sections/in': student('c1'),
        'student_sections/u': student('c3'),
        'responses/in': {},
        'progress/u': { furthestStepIdx: 2 },
      },
    ],
    [
      'an outside student who only liked a wall post',
      WALL,
      { classId: 'c1' },
      {
        'student_sections/u': student('c3'),
        'likes/x__u': { submissionId: 'x', authorUid: 'u' },
      },
    ],
    [
      'an outside student who only commented on a wall',
      WALL,
      { classId: 'c1' },
      {
        'student_sections/in': student('c1'),
        'student_sections/u': student('c3'),
        'submissions/x': { authorUid: 'in' },
        'comments/y': { authorUid: 'u' },
      },
    ],
    [
      'a wall post with no author',
      WALL,
      { classId: 'c1' },
      { 'submissions/x': {} },
    ],
  ])('holds a session with work from %s', async (_c, name, session, docs) => {
    const db = new FakeDb({
      [`${name}/s`]: session,
      ...Object.fromEntries(
        Object.entries(docs).map(([path, data]) => [
          path.startsWith('student_sections/') ? path : `${name}/s/${path}`,
          data,
        ])
      ),
    });
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);
    const held = await run(db, { apply: true, log });
    expect(db.writes).toEqual([]);
    expect(held[name]).toMatchObject({ outsideStudents: 1, missing: 0 });
    expect(lines).toContain(`  ${name}/s: outsideStudents`);

    const forced = await run(db, { apply: true, includeOutsideStudents: true });
    expect(db.writes).toEqual([
      { path: `${name}/s`, data: { classIds: [session.classId] } },
    ]);
    expect(forced[name]).toMatchObject({ outsideStudents: 0, written: 1 });
  });

  it('holds a one-class session whose other period joined by code, even with the override', async () => {
    const db = new FakeDb({
      [`${QUIZ}/s`]: { classId: 'c1', periodNames: ['P1', 'P3'] },
      [`${QUIZ}/s/responses/u`]: {},
      'student_sections/u': student('c3'),
    });
    const totals = await run(db, { apply: true, includeOutsideStudents: true });
    expect(db.writes).toEqual([]);
    expect(totals[QUIZ].otherClasses).toBe(1);
  });

  it('fills a session whose work is all from its class, its teacher or a PIN', async () => {
    const db = new FakeDb({
      [`${QUIZ}/s`]: { classId: 'c1', teacherUid: 't' },
      [`${QUIZ}/s/responses/u`]: { studentUid: 'u' },
      [`${QUIZ}/s/responses/pin-p1-12`]: { studentUid: 'anon' },
      [`${QUIZ}/w`]: { classId: 'wayzata:c1', orgId: 'wayzata' },
      [`${QUIZ}/w/responses/raw`]: {},
      [`${QUIZ}/w/responses/qualified`]: {},
      [`${WALL}/s`]: { classId: 'c1', teacherUid: 't' },
      [`${WALL}/s/submissions/x`]: { authorUid: 'u' },
      [`${WALL}/s/submissions/y`]: { authorUid: 't' },
      'student_sections/u': student('c0', 'c1'),
      'student_sections/raw': { orgId: 'wayzata', classIds: ['c1'] },
      'student_sections/qualified': {
        orgId: 'wayzata',
        classIds: ['wayzata:c1'],
      },
    });
    const totals = await run(db, { apply: true, pageSize: 1 });
    expect(db.writes.map((w) => w.path)).toEqual([
      `${QUIZ}/s`,
      `${QUIZ}/w`,
      `${WALL}/s`,
    ]);
    expect(totals[QUIZ].outsideStudents).toBe(0);
    expect(db.sectionReads.filter((p) => p.endsWith('/u'))).toHaveLength(1);
  });

  it('needs a project and refuses one that does not match cloud-run', () => {
    const env = {
      FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ type: 'cloud-proxy' }),
      GOOGLE_CLOUD_PROJECT: 'spartboard-dev',
    };
    expect(() => parseArgs([])).toThrow('--project');
    expect(parseArgs(['--project', 'prod'])).toEqual({
      apply: false,
      includeOutsideStudents: false,
      projectId: 'spartboard',
    });
    expect(parseArgs(['--apply', '--include-outside-students'], env)).toEqual({
      apply: true,
      includeOutsideStudents: true,
      projectId: 'spartboard-dev',
    });
    expect(() => parseArgs(['--project', 'prod'], env)).toThrow('match');
    expect(() => parseArgs(['--aply'], env)).toThrow('Unknown');
  });
});
