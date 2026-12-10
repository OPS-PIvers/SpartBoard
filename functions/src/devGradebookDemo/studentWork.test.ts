import { describe, expect, it } from 'vitest';
import {
  answerFor,
  pickState,
  planWork,
  sessionPhase,
  wrongAnswer,
  type FillKeyQuestion,
  type FillStudent,
} from './studentWork';
import { CLASSES, MOCK_STUDENT_EMAIL, demoEmail } from './data';

const NOW = Date.UTC(2026, 11, 10, 18);
const DAY = 86_400_000;

const key: FillKeyQuestion[] = [
  { id: 'q1', type: 'MC', correctAnswer: 'A', incorrectAnswers: ['B', 'C'] },
  {
    id: 'q2',
    type: 'MA',
    correctAnswer: 'A|B',
    incorrectAnswers: ['C', 'D'],
  },
  {
    id: 'q3',
    type: 'Ordering',
    correctAnswer: 'one|two|three',
    incorrectAnswers: [],
  },
  {
    id: 'q4',
    type: 'free-response',
    correctAnswer: '',
    incorrectAnswers: [],
    points: 4,
  },
];

const students: FillStudent[] = Array.from({ length: 30 }, (_, i) => ({
  uid: `uid-${i}`,
  email: `s${i}@x.invalid`,
  classId: 'gbdemo-science-p1',
  classPeriod: 'Science 8 Period 1',
}));

describe('sample classes', () => {
  it('has five classes of 20 to 34 students with unique emails', () => {
    expect(CLASSES).toHaveLength(5);
    for (const c of CLASSES) {
      expect(c.names.length).toBeGreaterThanOrEqual(20);
      expect(c.names.length).toBeLessThanOrEqual(34);
    }
    const emails = CLASSES.flatMap((c) => c.names.map(demoEmail));
    expect(new Set(emails).size).toBe(emails.length);
    expect(emails).not.toContain(MOCK_STUDENT_EMAIL);
  });
});

describe('sessionPhase', () => {
  it('reads the run the way the teacher sees it', () => {
    expect(sessionPhase({ status: 'ended' }, NOW)).toBe('ended');
    expect(sessionPhase({ status: 'active', openAt: NOW + DAY }, NOW)).toBe(
      'scheduled'
    );
    expect(sessionPhase({ status: 'paused' }, NOW)).toBe('paused');
    expect(sessionPhase({ status: 'active', dueAt: NOW - DAY }, NOW)).toBe(
      'ended'
    );
    expect(sessionPhase({ status: 'active', dueAt: NOW + DAY }, NOW)).toBe(
      'live'
    );
  });
});

describe('answers', () => {
  it('keeps each type in its own answer format', () => {
    const r = () => 0.1;
    expect(wrongAnswer(key[0], r)).toBe('B');
    expect(wrongAnswer(key[1], r)).toBe('A|C');
    expect(wrongAnswer(key[2], r)).toBe('two|one|three');
    expect(answerFor(key[0], 1, () => 0.5)).toEqual({
      answer: 'A',
      isCorrect: true,
    });
    expect(answerFor(key[3], 1, () => 0.5).answer.length).toBeGreaterThan(0);
  });
});

describe('planWork', () => {
  const plan = (session: Record<string, unknown>) =>
    planWork({
      kind: 'quiz',
      sessionId: 's1',
      session,
      key,
      students,
      teacherUid: 't1',
      now: NOW,
    });

  it('writes nothing for a scheduled run', () => {
    expect(plan({ status: 'active', openAt: NOW + DAY })).toHaveLength(0);
  });

  it('gives a live run a mix of not started, in progress and submitted', () => {
    const work = plan({ status: 'active', dueAt: NOW + 2 * DAY });
    const states = new Set(work.map((w) => w.state));
    expect(states.has('progress')).toBe(true);
    expect(states.has('done')).toBe(true);
    expect(work.length).toBeLessThan(students.length);
    for (const w of work) {
      expect(w.data.studentUid).toBe(w.uid);
      expect(w.data.classId).toBe('gbdemo-science-p1');
      expect(w.data.status).toBe(
        w.state === 'progress' ? 'in-progress' : 'completed'
      );
      expect(w.data.grading).toBeUndefined();
    }
  });

  it('grades most written answers on a past run and leaves some waiting', () => {
    const work = plan({ status: 'ended', dueAt: NOW - 3 * DAY });
    const done = work.filter((w) => w.state !== 'progress');
    const graded = done.filter((w) => w.data.grading);
    expect(graded.length).toBeGreaterThan(0);
    expect(graded.length).toBeLessThan(done.length);
    for (const w of done) expect(Number(w.data.submittedAt)).toBeLessThan(NOW);
  });

  it('writes Guided Learning answers by step id', () => {
    const work = planWork({
      kind: 'guided-learning',
      sessionId: 'g1',
      session: { dueAt: NOW - 3 * DAY },
      key,
      students,
      teacherUid: 't1',
      now: NOW,
    });
    expect(work.length).toBeGreaterThan(0);
    for (const w of work) {
      expect(w.data.sessionId).toBe('g1');
      const answers = w.data.answers as {
        stepId: string;
        isCorrect: unknown;
      }[];
      expect(answers[0].stepId).toBe(key[0].id);
      expect(typeof answers[0].isCorrect).toBe('boolean');
      expect(w.data.completedAt === null).toBe(w.state === 'progress');
    }
  });

  it('writes a graded flashcard Check for done students and saved answers for the rest', () => {
    const work = planWork({
      kind: 'flashcards',
      sessionId: 'f1',
      session: { status: 'active', dueAt: NOW + DAY },
      key,
      students,
      teacherUid: 't1',
      now: NOW,
    });
    expect(work.some((w) => w.state === 'progress')).toBe(true);
    for (const w of work) {
      expect(Number(w.data.studyMs)).toBeGreaterThan(0);
      if (w.state === 'progress') {
        expect(w.data.submittedAt).toBeUndefined();
        expect(Object.keys(w.data.checkLog as object).length).toBeGreaterThan(
          0
        );
        continue;
      }
      const log = w.data.answerLog as { cardId: string; correct: boolean }[];
      expect(log.map((e) => e.cardId)).toEqual(key.map((q) => q.id));
      expect(w.data.total).toBe(key.length);
      expect(w.data.score).toBe(log.filter((e) => e.correct).length);
    }
  });

  it('writes one scored Mini App attempt for each student who submitted', () => {
    const work = planWork({
      kind: 'mini-app',
      sessionId: 'm1',
      session: { status: 'inactive', dueAt: NOW - DAY },
      key,
      students,
      teacherUid: 't1',
      now: NOW,
    });
    expect(work.length).toBeGreaterThan(0);
    for (const w of work) {
      expect(w.state).not.toBe('progress');
      const best = w.data.best as { score: number; maxScore: number };
      const attempt = w.children?.['attempts/1'] as {
        score: number;
        items: { earned: number }[];
      };
      expect(attempt.score).toBe(best.score);
      expect(attempt.items.reduce((n, i) => n + i.earned, 0)).toBe(best.score);
      expect(w.data.attemptCount).toBe(1);
    }
  });

  it('writes Writing drafts and submitted copies, grading most past pieces', () => {
    const essay = [
      {
        id: 'piece',
        type: 'free-response',
        correctAnswer: '',
        incorrectAnswers: [],
        points: 10,
      },
    ];
    const past = planWork({
      kind: 'writing',
      sessionId: 'w1',
      session: { status: 'ended', dueAt: NOW - DAY },
      key: essay,
      students,
      teacherUid: 't1',
      now: NOW,
    });
    const returned = past.filter((w) => w.data.status === 'returned');
    expect(returned.length).toBeGreaterThan(0);
    for (const w of returned) {
      const grade = w.data.grade as {
        pointsAwarded: number;
        maxPoints: number;
      };
      expect(grade.maxPoints).toBe(10);
      expect(grade.pointsAwarded).toBeLessThanOrEqual(10);
      expect(w.children?.['drafts/1']).toMatchObject({ grade });
    }
    const live = planWork({
      kind: 'writing',
      sessionId: 'w2',
      session: { status: 'active', dueAt: NOW + DAY },
      key: essay,
      students,
      teacherUid: 't1',
      now: NOW,
    });
    for (const w of live)
      expect(w.data.status).toBe(
        w.state === 'progress' ? 'draft' : 'turned-in'
      );
  });

  it('writes one approved Activity Wall post per posting student, named when the wall shows names', () => {
    const work = planWork({
      kind: 'activity-wall',
      sessionId: 'aw1',
      session: { activityId: 'wall-1', showNames: true },
      key: [],
      students: students.map((s) => ({ ...s, name: 'Ana Diaz' })),
      teacherUid: 't1',
      now: NOW,
    });
    expect(work.length).toBeGreaterThan(0);
    for (const w of work) {
      expect(w.data).toMatchObject({
        activityId: 'wall-1',
        authorUid: w.uid,
        participantLabel: 'Ana Diaz',
        status: 'approved',
      });
    }
  });

  it('is the same every run', () => {
    expect(pickState('live', 'uid-3', 's1')).toBe(
      pickState('live', 'uid-3', 's1')
    );
    expect(plan({ status: 'ended', dueAt: NOW - DAY })).toEqual(
      plan({ status: 'ended', dueAt: NOW - DAY })
    );
  });
});
