import { describe, expect, it } from 'vitest';
import type { ClassRoster } from '@/types';
import {
  missingStudents,
  openFlashcardChecks,
  openQuizAssignments,
  sampleTargeting,
  toActivityWall,
  toFlashcardSet,
  toGuidedLearningSet,
  toMiniApp,
  toWritingAssignment,
  toQuizData,
  toVideoActivityData,
  type SampleClass,
  type SampleItem,
} from './sampleDataPlan';

const cls: SampleClass = {
  slug: 'gbdemo-science-p1',
  title: 'Science 8 Period 1',
  students: [
    { firstName: 'Ana', lastName: 'Diaz', email: 'ana.diaz@x.invalid' },
    { firstName: 'Bo', lastName: 'Lee', email: 'bo.lee@x.invalid' },
    { firstName: 'Cy', lastName: 'Park', email: 'cy.park@x.invalid' },
  ],
};

const item: SampleItem = {
  key: 'a12',
  kind: 'quiz',
  title: 'Exit Ticket',
  attemptLimit: 1,
  dueAt: 1_000,
  modifications: true,
  questions: ['q1', 'q2', 'q3', 'q4'].map((id) => ({
    id,
    type: 'MC' as const,
    text: id,
    correctAnswer: 'right',
    incorrectAnswers: ['w1', 'w2', 'w3'],
    points: 1,
    targets: [],
  })),
};

const roster = (emails: string[]): ClassRoster =>
  ({
    id: 'r1',
    name: 'Science 8 Period 1',
    testClassId: 'gbdemo-science-p1',
    students: emails.map((email, i) => ({
      id: `s${i}`,
      firstName: email,
      lastName: '',
      pin: '',
      email,
    })),
    defaultOverridesByStudentId: { s0: { timeMultiplier: 1.5 } },
  }) as unknown as ClassRoster;

describe('missingStudents', () => {
  it('adds only the students a roster lacks, numbered after it', () => {
    const added = missingStudents(
      cls,
      [
        {
          id: 'x',
          firstName: 'Ana',
          lastName: 'Diaz',
          pin: '01',
          email: 'ana.diaz@x.invalid',
        },
      ],
      () => 'id'
    );
    expect(added.map((s) => s.email)).toEqual([
      'bo.lee@x.invalid',
      'cy.park@x.invalid',
    ]);
    expect(added.map((s) => s.pin)).toEqual(['02', '03']);
  });
});

describe('sampleTargeting', () => {
  it('keeps accommodations and adds fewer choices and fewer questions', () => {
    const t = sampleTargeting(item, [
      roster([
        'a@x.invalid',
        'b@x.invalid',
        'c@x.invalid',
        'd@x.invalid',
        'sstudent25@orono.k12.mn.us',
      ]),
    ]);
    expect(t.dueAt).toBe(1_000);
    expect(t.overridesByKey['test:a@x.invalid']).toEqual({
      timeMultiplier: 1.5,
    });
    expect(
      t.overridesByKey['test:b@x.invalid'].hiddenOptionIdsByQuestion?.q1
    ).toEqual(['w1']);
    expect(t.overridesByKey['test:d@x.invalid'].questionIds).toEqual([
      'q1',
      'q2',
    ]);
    expect(t.overridesByKey['test:sstudent25@orono.k12.mn.us']).toBeUndefined();
  });

  it('adds nothing when the item has no modifications', () => {
    const t = sampleTargeting({ ...item, modifications: false }, [
      roster(['a@x.invalid']),
    ]);
    expect(t.overridesByKey).toEqual({});
  });
});

describe('library shapes', () => {
  it('keeps the stable question ids the server answers from', () => {
    expect(toQuizData(item, 'quiz-1', 5).questions.map((q) => q.id)).toEqual([
      'q1',
      'q2',
      'q3',
      'q4',
    ]);
    const va = toVideoActivityData(
      { ...item, kind: 'video-activity', youtubeUrl: 'https://y' },
      'va-1',
      5
    );
    expect(va.youtubeUrl).toBe('https://y');
    expect(va.questions[1].timestamp).toBe(75);
  });
});

describe('openQuizAssignments', () => {
  it('keeps open runs on a sample class only', () => {
    const list = [
      { id: '1', status: 'active', mode: 'submissions', rosterIds: ['r1'] },
      { id: '2', status: 'inactive', mode: 'submissions', rosterIds: ['r1'] },
      { id: '3', status: 'active', mode: 'submissions', rosterIds: ['r9'] },
      { id: '4', status: 'paused', mode: 'view-only', rosterIds: ['r1'] },
    ] as unknown as Parameters<typeof openQuizAssignments>[0];
    expect(openQuizAssignments(list, new Set(['r1'])).map((a) => a.id)).toEqual(
      ['1']
    );
  });
});

describe('toGuidedLearningSet', () => {
  it('makes one multiple choice step per question with the key on the step', () => {
    const set = toGuidedLearningSet(
      {
        key: 'a02',
        kind: 'guided-learning',
        title: 'Metric Measurement Tour',
        questions: [
          {
            id: 'a02-q1',
            type: 'MC',
            text: 'Which unit?',
            correctAnswer: 'Centimeters',
            incorrectAnswers: ['Liters', 'Grams'],
            points: 1,
            targets: [],
          },
          {
            id: 'a02-q2',
            type: 'MC',
            text: 'How many?',
            correctAnswer: '1,000',
            incorrectAnswers: ['100', '10'],
            points: 1,
            targets: [],
          },
        ],
        attemptLimit: 1,
        dueAt: 0,
      },
      'set-1',
      0,
      'https://example.test'
    );
    expect(set.imageUrls).toEqual([
      'https://example.test/playground-samples/cell.svg',
    ]);
    const questions = set.steps.filter((s) => s.interactionType === 'question');
    expect(questions.map((s) => s.id)).toEqual(['a02-q1', 'a02-q2']);
    expect(questions[1].question?.choices).toEqual(['100', '10', '1,000']);
    expect(questions[1].question?.correctAnswer).toBe('1,000');
  });
});

describe('toFlashcardSet', () => {
  it('makes term and definition cards with the questions ids and one copy of each target', () => {
    const target = {
      id: 'gbdemo-lt3',
      kind: 'personal' as const,
      label: 'LT3',
    };
    const set = toFlashcardSet(
      {
        key: 'a15',
        kind: 'flashcards',
        title: 'States of Matter Vocabulary',
        questions: ['Solid', 'Gas'].map((text, i) => ({
          id: `a15-q${i + 1}`,
          type: 'MC' as const,
          text,
          correctAnswer: `${text} definition`,
          incorrectAnswers: [],
          points: 1,
          targets: [target],
        })),
        attemptLimit: 1,
        dueAt: 0,
      },
      'set-1',
      0
    );
    expect(set.cards).toEqual([
      { id: 'a15-q1', term: 'Solid', definition: 'Solid definition' },
      { id: 'a15-q2', term: 'Gas', definition: 'Gas definition' },
    ]);
    expect(set.targets).toEqual([target]);
  });
});

describe('openFlashcardChecks', () => {
  it('keeps open Checks on a sample class only', () => {
    const list = [
      { id: '1', kind: 'check', status: 'active', rosterIds: ['r1'] },
      { id: '2', kind: 'study', status: 'active', rosterIds: ['r1'] },
      { id: '3', kind: 'check', status: 'ended', rosterIds: ['r1'] },
      { id: '4', kind: 'check', status: 'active', rosterIds: ['r9'] },
    ] as unknown as Parameters<typeof openFlashcardChecks>[0];
    expect(openFlashcardChecks(list, new Set(['r1'])).map((a) => a.id)).toEqual(
      ['1']
    );
  });
});

describe('toMiniApp', () => {
  it('reports every question through SpartBoard.submit and keeps the key out of the HTML', () => {
    const { app, key } = toMiniApp(
      {
        key: 'a17',
        kind: 'mini-app',
        title: 'Density <Lab>',
        questions: [
          {
            id: 'a17-q1',
            type: 'MC',
            text: 'Which floats?',
            correctAnswer: 'Cork',
            incorrectAnswers: ['Rock'],
            points: 1,
            targets: [],
          },
        ],
        attemptLimit: 1,
        dueAt: 0,
      },
      'app-1',
      0
    );
    expect(app.html).toContain('SpartBoard.submit');
    expect(app.html).toContain('Density &lt;Lab&gt;');
    expect(app.collectsResults).toBe(true);
    expect(app.manifest?.questions.map((q) => q.id)).toEqual(['a17-q1']);
    expect(key.questions['a17-q1']).toEqual({ correct: 'Cork' });
  });
});

describe('toWritingAssignment', () => {
  it('uses the written question as the prompt and its points as the grade', () => {
    const w = toWritingAssignment(
      {
        key: 'a19',
        kind: 'writing',
        title: 'Lab Report',
        questions: [
          {
            id: 'a19-fr',
            type: 'free-response',
            text: 'Write a lab report.',
            correctAnswer: '',
            incorrectAnswers: [],
            points: 10,
            targets: [],
          },
        ],
        attemptLimit: 1,
        dueAt: 0,
      },
      'w-1',
      0
    );
    expect(w.prompt).toBe('Write a lab report.');
    expect(w.grading).toEqual({ mode: 'points', points: 10 });
  });
});

describe('toActivityWall', () => {
  it('makes a named text wall with the written question as its prompt', () => {
    const wall = toActivityWall(
      {
        key: 'a21',
        kind: 'activity-wall',
        title: 'Density',
        questions: [
          {
            id: 'a21-fr',
            type: 'free-response',
            text: 'Post one place.',
            correctAnswer: '',
            incorrectAnswers: [],
            points: 1,
            targets: [],
          },
        ],
        attemptLimit: 1,
        dueAt: 0,
      },
      'wall-1',
      0
    );
    expect(wall).toMatchObject({
      id: 'wall-1',
      title: 'Density',
      prompt: 'Post one place.',
      showNames: true,
    });
  });
});
