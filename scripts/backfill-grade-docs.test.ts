import { describe, expect, it } from 'vitest';
import { FieldValue } from 'firebase-admin/firestore';
import {
  exitCode,
  glBackfillDoc,
  parseArgs,
  retryWrite,
  quizBackfillDoc,
  runBackfill,
  vaBackfillDoc,
} from './backfill-grade-docs.mjs';
import { quizGradeDoc as serverQuizGradeDoc } from '@/functions/src/quizGradeDocs';
import { readQuizGrade } from '@/functions/src/shared/readQuizGrade';
import { readVideoActivityGrade } from '@/functions/src/shared/readVideoActivityGrade';
import { readGuidedLearningGrade } from '@/functions/src/shared/readGuidedLearningGrade';
import { quizGradeDoc as clientQuizGradeDoc } from '@/hooks/quizAssignments/gradeDocs';
import { vaGradeDoc } from '@/utils/videoActivityGradeDocs';
import { glGradeDoc } from '@/utils/guidedLearningGradeDocs';
import type {
  GuidedLearningResponse,
  QuizResponse,
  QuizScoreVisibility,
  VideoActivityResponse,
} from '@/types';

type Doc = Record<string, unknown>;

const NOW = 1_000_000;
const VISIBILITIES: QuizScoreVisibility[] = [
  'none',
  'score-only',
  'score-and-responses',
  'score-responses-and-answers',
] as QuizScoreVisibility[];

const quizResponses: Doc[] = [
  { status: 'in-progress', completedAttempts: 1, score: 40 },
  { status: 'completed' },
  { status: 'completed', completedAttempts: 1, score: 40, submittedAt: 5 },
  {
    status: 'completed',
    completedAttempts: 2,
    score: 80,
    submittedAt: NOW + 50_000,
    turnIn: { at: NOW + 60_000 },
    scorePoints: { earned: 4, possible: 5, attempt: 2 },
    grading: { q1: { points: 1 } },
    answers: [
      { questionId: 'q1', answer: 'A', isCorrect: false },
      { questionId: 'q2', answer: 'B', isCorrect: true },
      { questionId: 'q3', answer: 'C' },
    ],
  },
  {
    status: 'completed',
    completedAttempts: 1,
    score: 70,
    submittedAt: 10,
    resultsOverride: { mode: 'hidden', publishedAt: 1 },
    answers: [{ questionId: 'q1', answer: 'A', isCorrect: true }],
    grading: { q1: { points: 1 } },
  },
  {
    status: 'completed',
    completedAttempts: 1,
    score: 70,
    submittedAt: 10,
    resultsOverride: { mode: 'shown', visibility: 'score-and-responses' },
    answers: [{ questionId: 'q1', answer: 'A', isCorrect: true }],
  },
  {
    status: 'completed',
    completedAttempts: 1,
    score: 70,
    submittedAt: 10,
    resultsOverride: {
      mode: 'shown',
      visibility: 'score-and-responses',
      expiresAt: NOW - 1,
    },
    answers: [{ questionId: 'q1', answer: 'A', isCorrect: true }],
  },
];

const vaResponses: Doc[] = [
  { completedAt: null, score: 50 },
  { completedAt: 100, completedAttempts: 1, score: 50 },
  {
    completedAt: NOW + 30_000,
    completedAttempts: 2,
    score: 75,
    verdictsWithheld: true,
    answers: [
      { questionId: 'q1', answer: 'a', isCorrect: true, answeredAt: 1 },
      { questionId: 'q1', answer: 'b', isCorrect: false, answeredAt: 2 },
      { questionId: 'q2', answer: 'c', answeredAt: 3 },
    ],
    grading: { q2: { points: 1, answeredAt: 3 }, q3: { answeredAt: 9 } },
  },
  {
    completedAt: 100,
    score: 20,
    resultsOverride: { mode: 'hidden', publishedAt: 1 },
    answers: [{ questionId: 'q1', answer: 'a', isCorrect: true }],
  },
];

const glResponses: Doc[] = [
  { completedAt: 100 },
  { completedAt: null, score: 3 },
  { completedAt: 100, score: 3 },
  { completedAt: 100, score: 4, turnIn: { at: NOW + 20_000 } },
  { completedAt: { toMillis: () => 200 }, score: 5 },
];

describe('builders match the writers', () => {
  it('quiz matches the server and client quizGradeDoc', () => {
    for (const visibility of VISIBILITIES)
      for (const r of quizResponses) {
        const doc = quizBackfillDoc(r, visibility, NOW);
        if (r.status !== 'completed') {
          expect(doc).toBeNull();
          continue;
        }
        expect(doc).toEqual(serverQuizGradeDoc(r, visibility, NOW));
        expect(doc).toEqual(
          clientQuizGradeDoc(
            r as unknown as QuizResponse,
            null,
            visibility,
            NOW
          )
        );
      }
  });

  it('video activity matches vaGradeDoc', () => {
    for (const visibility of VISIBILITIES)
      for (const r of vaResponses) {
        const doc = vaBackfillDoc(r, visibility, NOW);
        if (r.completedAt == null) {
          expect(doc).toBeNull();
          continue;
        }
        const response = r as unknown as VideoActivityResponse;
        expect(doc).toEqual(
          vaGradeDoc(
            response,
            { verdictsWithheld: response.verdictsWithheld },
            visibility,
            NOW
          )
        );
      }
  });

  it('guided learning matches glGradeDoc for scored, submitted responses', () => {
    for (const r of glResponses) {
      const doc = glBackfillDoc(r, NOW);
      if (typeof r.score !== 'number' || r.completedAt == null) {
        expect(doc).toBeNull();
        continue;
      }
      expect(doc).toEqual(
        glGradeDoc(r as unknown as GuidedLearningResponse, r.score, NOW)
      );
    }
  });
});

describe('readers accept the backfilled docs', () => {
  const withoutScore = ({ score: _s, ...rest }: Doc): Doc => rest;

  it('quiz', () => {
    for (const r of quizResponses.filter(
      (x) => x.status === 'completed' && typeof x.score === 'number'
    ))
      expect(
        readQuizGrade(withoutScore(r), quizBackfillDoc(r, 'score-only', NOW))
          .score
      ).toBe(r.score);
  });

  it('video activity', () => {
    for (const r of vaResponses.filter((x) => x.completedAt != null))
      expect(
        readVideoActivityGrade(
          withoutScore(r),
          vaBackfillDoc(r, 'score-only', NOW)
        ).score
      ).toBe(r.score);
  });

  it('guided learning', () => {
    for (const r of glResponses.filter(
      (x) => x.completedAt != null && typeof x.score === 'number'
    ))
      expect(
        readGuidedLearningGrade(withoutScore(r), glBackfillDoc(r, NOW)).score
      ).toBe(r.score);
  });
});

interface FakeSnap {
  id: string;
  ref: { id: string; path: string };
  data: () => Doc;
  updateTime: number;
}

interface Stored {
  data: Doc;
  updateTime: number;
}

class FakeDb {
  docs = new Map<string, Stored>();
  writes = 0;
  private clock = 1;

  seed(path: string, data: Doc) {
    this.docs.set(path, {
      data: structuredClone(data),
      updateTime: this.clock++,
    });
  }

  dump(prefix: string): Record<string, Doc> {
    return Object.fromEntries(
      [...this.docs]
        .filter(([p]) => p.startsWith(prefix))
        .map(([p, s]) => [p, s.data])
    );
  }

  ref(path: string) {
    const id = path.split('/').pop() as string;
    return {
      id,
      path,
      collection: (name: string) => this.collection(`${path}/${name}`),
    };
  }

  collection(path: string) {
    const depth = path.split('/').length + 1;
    const query = {
      after: null as string | null,
      size: Infinity,
      orderBy: () => query,
      select: () => query,
      limit: (n: number) => {
        query.size = n;
        return query;
      },
      startAfter: (id: string) => {
        query.after = id;
        return query;
      },
      doc: (id: string) => this.ref(`${path}/${id}`),
      get: async (): Promise<{ docs: FakeSnap[]; empty: boolean }> => {
        const docs: FakeSnap[] = [...this.docs]
          .filter(
            ([p]) => p.startsWith(`${path}/`) && p.split('/').length === depth
          )
          .map(([p, s]) => ({
            id: p.split('/').pop() as string,
            ref: this.ref(p),
            data: () => structuredClone(s.data),
            updateTime: s.updateTime,
          }))
          .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
          .filter((d) => query.after === null || d.id > query.after)
          .slice(0, query.size);
        return { docs, empty: docs.length === 0 };
      },
    };
    return query;
  }

  bulkWriter() {
    const fail = (code: number) =>
      Promise.reject({ code, message: `code ${code}` });
    return {
      onWriteError: () => undefined,
      close: async () => undefined,
      create: (ref: { path: string }, data: Doc) => {
        if (this.docs.has(ref.path)) return fail(6);
        this.writes++;
        this.seed(ref.path, data);
        return Promise.resolve();
      },
      update: (
        ref: { path: string },
        data: Doc,
        pre: { lastUpdateTime: number }
      ) => {
        const current = this.docs.get(ref.path);
        if (!current) return fail(5);
        if (current.updateTime !== pre.lastUpdateTime) return fail(9);
        const next: Doc = { ...current.data };
        for (const [k, v] of Object.entries(data))
          if (v instanceof FieldValue && v.isEqual(FieldValue.delete()))
            delete next[k];
          else next[k] = v;
        this.writes++;
        this.seed(ref.path, next);
        return Promise.resolve();
      },
    };
  }
}

function seeded(): FakeDb {
  const db = new FakeDb();
  db.seed('quiz_sessions/qs1', { scoreVisibility: 'score-only' });
  db.seed('quiz_sessions/qs1/responses/fresh', {
    status: 'completed',
    completedAttempts: 1,
    score: 90,
    submittedAt: 10,
  });
  db.seed('quiz_sessions/qs1/responses/stale', {
    status: 'completed',
    completedAttempts: 2,
    score: 60,
    submittedAt: 20,
  });
  db.seed('quiz_sessions/qs1/grades/stale', {
    score: 95,
    comments: 'old',
    attempt: 2,
    updatedAt: 30,
  });
  db.seed('quiz_sessions/qs1/responses/working', {
    status: 'in-progress',
    completedAttempts: 0,
  });
  db.seed('quiz_sessions/qs2', { scoreVisibility: 'none' });
  db.seed('quiz_sessions/qs2/responses/r', {
    status: 'completed',
    completedAttempts: 1,
    score: 50,
  });
  db.seed('video_activity_sessions/va1', {
    scoreVisibility: 'score-and-responses',
  });
  db.seed('video_activity_sessions/va1/responses/r', {
    completedAt: 40,
    completedAttempts: 1,
    score: 80,
    answers: [{ questionId: 'q1', answer: 'a', isCorrect: true }],
  });
  db.seed('guided_learning_sessions/gl1', {});
  db.seed('guided_learning_sessions/gl1/responses/u1', {
    completedAt: 50,
    score: 7,
  });
  db.seed('guided_learning_sessions/gl1/responses/u2', { completedAt: null });
  return db;
}

const quiet = () => undefined;

const withoutGrades = (db: FakeDb) =>
  Object.fromEntries(
    Object.entries(db.dump('')).filter(([p]) => !p.includes('/grades/'))
  );

function failingCreates(db: FakeDb, onCreate: (path: string) => unknown) {
  const original = db.bulkWriter.bind(db);
  db.bulkWriter = () => {
    const writer = original();
    return {
      ...writer,
      create: (ref, data) => {
        const failure = onCreate(ref.path);
        return failure ? Promise.reject(failure) : writer.create(ref, data);
      },
    };
  };
}

describe('runBackfill against a fake Firestore', () => {
  it('a dry run counts without writing', async () => {
    const db = seeded();
    const before = db.dump('');
    const totals = await runBackfill(db, { now: () => NOW, log: quiet });
    expect(db.writes).toBe(0);
    expect(db.dump('')).toEqual(before);
    expect(totals.quiz).toMatchObject({
      sessions: 2,
      responses: 4,
      create: 2,
      replace: 1,
      same: 0,
      notSubmitted: 1,
      wrote: 0,
    });
    expect(totals['video-activity']).toMatchObject({ create: 1 });
    expect(totals['guided-learning']).toMatchObject({
      create: 1,
      notSubmitted: 1,
    });
  });

  it('--apply writes matching grade docs, replacing a stale one whole', async () => {
    const db = seeded();
    const sessionsAndResponses = withoutGrades(db);
    await runBackfill(db, { apply: true, now: () => NOW, log: quiet });
    expect(withoutGrades(db)).toEqual(sessionsAndResponses);
    expect(db.dump('quiz_sessions/qs1/grades/')).toEqual({
      'quiz_sessions/qs1/grades/fresh': {
        score: 90,
        attempt: 1,
        updatedAt: NOW,
      },
      'quiz_sessions/qs1/grades/stale': {
        score: 60,
        attempt: 2,
        updatedAt: NOW,
      },
    });
    expect(db.dump('video_activity_sessions/va1/grades/')).toEqual({
      'video_activity_sessions/va1/grades/r': {
        score: 80,
        isCorrect: { q1: true },
        attempt: 1,
        updatedAt: NOW,
      },
    });
    expect(db.dump('guided_learning_sessions/gl1/grades/')).toEqual({
      'guided_learning_sessions/gl1/grades/u1': {
        score: 7,
        attempt: 0,
        updatedAt: NOW,
      },
    });
    expect(db.writes).toBe(5);
  });

  it('a second run leaves the same docs and writes nothing', async () => {
    const db = seeded();
    await runBackfill(db, { apply: true, now: () => NOW, log: quiet });
    const first = db.dump('');
    const writes = db.writes;
    const totals = await runBackfill(db, {
      apply: true,
      now: () => NOW + 5_000,
      log: quiet,
    });
    expect(db.writes).toBe(writes);
    expect(db.dump('')).toEqual(first);
    expect(totals.quiz).toMatchObject({ same: 3, create: 0, replace: 0 });
  });

  it('pages through sessions and resumes after a session id', async () => {
    const db = seeded();
    const lines: string[] = [];
    const totals = await runBackfill(db, {
      apply: true,
      kinds: ['quiz'],
      after: 'qs1',
      pageSize: 1,
      now: () => NOW,
      log: (l: string) => lines.push(l),
    });
    expect(totals.quiz).toMatchObject({ sessions: 1, wrote: 1 });
    expect(Object.keys(db.dump('quiz_sessions/qs1/grades/'))).toEqual([
      'quiz_sessions/qs1/grades/stale',
    ]);
    expect(lines.some((l) => l.includes('--kind quiz --after qs2'))).toBe(true);
  });

  it('counts a grade doc changed during the run instead of overwriting it', async () => {
    const db = seeded();
    const update = db.bulkWriter().update;
    const original = db.bulkWriter.bind(db);
    db.bulkWriter = () => ({
      ...original(),
      update: (ref, data, pre) => {
        db.seed(ref.path, { score: 99, attempt: 2, updatedAt: NOW });
        return update(ref, data, pre);
      },
    });
    const totals = await runBackfill(db, {
      apply: true,
      kinds: ['quiz'],
      now: () => NOW,
      log: quiet,
    });
    expect(totals.quiz).toMatchObject({ changedMeanwhile: 1, failed: 0 });
    expect(db.dump('quiz_sessions/qs1/grades/stale')).toEqual({
      'quiz_sessions/qs1/grades/stale': {
        score: 99,
        attempt: 2,
        updatedAt: NOW,
      },
    });
  });
});

describe('write errors', () => {
  it('counts a grade doc created during the run as changed meanwhile', async () => {
    const db = seeded();
    failingCreates(db, (path) => {
      if (path !== 'quiz_sessions/qs1/grades/fresh') return null;
      db.seed(path, { score: 99, attempt: 1, updatedAt: NOW });
      return null;
    });
    const totals = await runBackfill(db, {
      apply: true,
      kinds: ['quiz'],
      now: () => NOW,
      log: quiet,
    });
    expect(totals.quiz).toMatchObject({ changedMeanwhile: 1, failed: 0 });
    expect(db.dump('quiz_sessions/qs1/grades/fresh')).toEqual({
      'quiz_sessions/qs1/grades/fresh': {
        score: 99,
        attempt: 1,
        updatedAt: NOW,
      },
    });
    expect(exitCode(totals, true)).toBe(0);
  });

  it('counts any other error as failed and exits 1', async () => {
    const db = seeded();
    failingCreates(db, (path) =>
      path === 'quiz_sessions/qs2/grades/r'
        ? { code: 7, message: 'permission denied' }
        : null
    );
    const lines: string[] = [];
    const totals = await runBackfill(db, {
      apply: true,
      kinds: ['quiz'],
      now: () => NOW,
      log: (l: string) => lines.push(l),
    });
    expect(totals.quiz).toMatchObject({ failed: 1, changedMeanwhile: 0 });
    expect(lines.some((l) => l.includes('permission denied'))).toBe(true);
    expect(exitCode(totals, true)).toBe(1);
    expect(exitCode(totals, false)).toBe(0);
  });

  it('retries transient errors, never precondition ones', () => {
    expect(retryWrite({ code: 14, failedAttempts: 1 })).toBe(true);
    expect(retryWrite({ code: 14, failedAttempts: 5 })).toBe(false);
    for (const code of [5, 6, 9])
      expect(retryWrite({ code, failedAttempts: 1 })).toBe(false);
  });
});

describe('parseArgs', () => {
  it('maps dev and prod and requires a project', () => {
    expect(parseArgs(['--project', 'dev']).projectId).toBe('spartboard-dev');
    expect(parseArgs(['--project', 'prod', '--apply'])).toMatchObject({
      projectId: 'spartboard',
      apply: true,
    });
    expect(() => parseArgs([])).toThrow('--project');
    expect(() => parseArgs(['--project', 'dev', '--after', 'x'])).toThrow(
      '--kind'
    );
    expect(() =>
      parseArgs(['--project', 'dev', '--kind', 'flashcards'])
    ).toThrow('Unknown --kind');
  });

  it('takes the project from scripts/cloud-run.sh', () => {
    const env = {
      FIREBASE_SERVICE_ACCOUNT:
        '{"type":"cloud-proxy","project_id":"spartboard"}',
      GOOGLE_CLOUD_PROJECT: 'spartboard',
    };
    expect(parseArgs([], env).projectId).toBe('spartboard');
    expect(() => parseArgs(['--project', 'dev'], env)).toThrow(
      'does not match'
    );
    expect(() => parseArgs([], { GOOGLE_CLOUD_PROJECT: 'spartboard' })).toThrow(
      '--project'
    );
  });
});
