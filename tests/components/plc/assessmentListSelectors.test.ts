import { describe, it, expect } from 'vitest';
import {
  aggregateStatus,
  buildAssessmentRows,
  countRowsByFolder,
  filterAssessmentRows,
  hasTeamAverage,
  reorderRows,
  sortQuestions,
  suggestedFolderNames,
} from '@/components/plc/assessments/assessmentListSelectors';
import type {
  PlcAssessmentAggregate,
  PlcCommonAssessment,
  PlcQuizEntry,
} from '@/types';

function makeAggregate(
  overrides: Partial<PlcAssessmentAggregate> = {}
): PlcAssessmentAggregate {
  return {
    assessmentId: 'a1',
    schemaVersion: 2,
    title: 'Unit 4 CFA',
    kind: 'quiz',
    teacherCount: 2,
    studentCount: 40,
    teamAveragePercent: 72,
    scoredStudentCount: 40,
    sessionCount: 2,
    linkedSessionCount: 2,
    publishedSessionCount: 2,
    perQuestion: [],
    contributorUids: [],
    ranAt: 5_000,
    ...overrides,
  };
}

function makeAssessment(
  overrides: Partial<PlcCommonAssessment> = {}
): PlcCommonAssessment {
  return {
    id: 'a1',
    title: 'Unit 4 CFA',
    kind: 'quiz',
    syncGroupId: 'g1',
    status: 'active',
    createdBy: 'uid-a',
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

function makeEntry(overrides: Partial<PlcQuizEntry> = {}): PlcQuizEntry {
  return {
    id: 'e1',
    title: 'Library quiz',
    questionCount: 8,
    syncGroupId: 'g-lib',
    sharedBy: 'uid-b',
    sharedByEmail: 'b@x',
    sharedByName: 'Bea',
    sharedAt: 500,
    updatedAt: 500,
    ...overrides,
  };
}

describe('aggregateStatus', () => {
  it('is notStarted without an aggregate or without linked sessions', () => {
    expect(aggregateStatus(null)).toBe('notStarted');
    expect(
      aggregateStatus(
        makeAggregate({ linkedSessionCount: 0, publishedSessionCount: 0 })
      )
    ).toBe('notStarted');
  });

  it('is inProgress while no student has a score yet', () => {
    expect(
      aggregateStatus(
        makeAggregate({ linkedSessionCount: 3, scoredStudentCount: 0 })
      )
    ).toBe('inProgress');
  });

  it('is scored once any student has a score, published or not', () => {
    expect(aggregateStatus(makeAggregate())).toBe('scored');
    expect(
      aggregateStatus(
        makeAggregate({ publishedSessionCount: 0, scoredStudentCount: 5 })
      )
    ).toBe('scored');
  });

  it('falls back to studentCount for schema-1 aggregates', () => {
    const legacy = makeAggregate({
      schemaVersion: 1,
      linkedSessionCount: undefined,
      scoredStudentCount: undefined,
    });
    expect(aggregateStatus(legacy)).toBe('inProgress');
    expect(aggregateStatus({ ...legacy, studentCount: 0 })).toBe('notStarted');
  });
});

describe('hasTeamAverage', () => {
  it('needs a scored student, published or not', () => {
    expect(hasTeamAverage(makeAggregate())).toBe(true);
    expect(hasTeamAverage(makeAggregate({ publishedSessionCount: 0 }))).toBe(
      true
    );
    expect(hasTeamAverage(makeAggregate({ scoredStudentCount: 0 }))).toBe(
      false
    );
    expect(hasTeamAverage(null)).toBe(false);
  });

  it('uses studentCount for schema-1 aggregates', () => {
    expect(
      hasTeamAverage(
        makeAggregate({
          scoredStudentCount: undefined,
        })
      )
    ).toBe(true);
  });
});

describe('buildAssessmentRows', () => {
  it('lists a Flashcards check without borrowing a Quiz library entry', () => {
    const rows = buildAssessmentRows({
      assessments: [
        makeAssessment({ kind: 'flashcard-check', syncGroupId: 'g-lib' }),
        makeAssessment({ id: 'v1', kind: 'video-activity' }),
      ],
      aggregates: [makeAggregate({ kind: 'flashcard-check' })],
      libraryEntries: [makeEntry()],
      memberUids: ['u1'],
    });
    const card = rows.find((r) => r.id === 'a1');
    expect(card).toMatchObject({
      kind: 'flashcard-check',
      plcQuizId: null,
      questionCount: null,
      sharedByName: null,
    });
    expect(rows.some((r) => r.id === 'library:g-lib')).toBe(true);
  });

  it('lists a video assessment with the video library question count', () => {
    const rows = buildAssessmentRows({
      assessments: [
        makeAssessment({
          id: 'v1',
          kind: 'video-activity',
          syncGroupId: 'g-vid',
          title: '',
        }),
      ],
      aggregates: [],
      libraryEntries: [makeEntry({ syncGroupId: 'g-vid', questionCount: 99 })],
      videoEntries: [
        {
          id: 'pv1',
          title: 'Cell video',
          youtubeUrl: '',
          questionCount: 6,
          syncGroupId: 'g-vid',
          sharedBy: 'u1',
          sharedByEmail: 'a@x.org',
          sharedByName: 'Ada',
          sharedAt: 1,
          updatedAt: 1,
        },
      ],
      memberUids: ['u1'],
    });
    expect(rows.find((r) => r.id === 'v1')).toMatchObject({
      kind: 'video-activity',
      title: 'Cell video',
      questionCount: 6,
      plcQuizId: null,
      sharedByName: null,
    });
    expect(rows.some((r) => r.id === 'library:g-vid')).toBe(true);
  });

  it('joins assessments to aggregates and library entries', () => {
    const rows = buildAssessmentRows({
      assessments: [makeAssessment()],
      aggregates: [makeAggregate()],
      libraryEntries: [makeEntry({ syncGroupId: 'g1', questionCount: 12 })],
      memberUids: ['u1', 'u2', 'u3', 'u4'],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'a1',
      assessmentId: 'a1',
      title: 'Unit 4 CFA',
      status: 'scored',
      questionCount: 12,
      teacherCount: 2,
      memberCount: 4,
      studentCount: 40,
      ranAt: 5_000,
      sharedByName: 'Bea',
    });
  });

  it('counts a linked non-member teacher in the member total', () => {
    const rows = buildAssessmentRows({
      assessments: [makeAssessment()],
      aggregates: [
        makeAggregate({
          teacherCount: 3,
          contributorUids: ['u1', 'outsider'],
        }),
      ],
      libraryEntries: [],
      memberUids: ['u1', 'u2'],
    });
    expect(rows[0]).toMatchObject({ teacherCount: 3, memberCount: 3 });
  });

  it('adds library-only rows for shared quizzes with no assessment', () => {
    const rows = buildAssessmentRows({
      assessments: [makeAssessment()],
      aggregates: [],
      libraryEntries: [makeEntry()],
      memberUids: ['u1', 'u2'],
    });
    const libraryRow = rows.find((r) => r.assessmentId === null);
    expect(libraryRow?.status).toBe('notStarted');
    expect(libraryRow).toMatchObject({
      id: 'library:g-lib',
      assessmentId: null,
      title: 'Library quiz',
      questionCount: 8,
    });
  });

  it('skips deleted assessments and deleted entries', () => {
    const rows = buildAssessmentRows({
      assessments: [makeAssessment({ id: 'gone', deletedAt: 10 })],
      aggregates: [],
      libraryEntries: [makeEntry({ deletedAt: 5 })],
      memberUids: ['u1'],
    });
    expect(rows).toHaveLength(0);
  });

  it('falls back to the aggregate title, then the library title', () => {
    const rows = buildAssessmentRows({
      assessments: [makeAssessment({ title: '' })],
      aggregates: [makeAggregate({ title: 'From aggregate' })],
      libraryEntries: [],
      memberUids: ['u1'],
    });
    expect(rows[0].title).toBe('From aggregate');
  });

  it('marks archived assessments and treats a pending ranAt as unknown', () => {
    const rows = buildAssessmentRows({
      assessments: [makeAssessment({ status: 'closed' })],
      aggregates: [makeAggregate({ ranAt: 0 })],
      libraryEntries: [],
      memberUids: ['u1'],
    });
    expect(rows[0].archived).toBe(true);
    expect(rows[0].ranAt).toBeNull();
  });

  it('sorts in-progress, then scored, then not started, then library only', () => {
    const rows = buildAssessmentRows({
      assessments: [
        makeAssessment({ id: 'scored-old', syncGroupId: 's1' }),
        makeAssessment({ id: 'scored-new', syncGroupId: 's2' }),
        makeAssessment({ id: 'running', syncGroupId: 'r1' }),
        makeAssessment({ id: 'idle', syncGroupId: 'i1' }),
        makeAssessment({ id: 'archived', syncGroupId: 'x1', status: 'closed' }),
      ],
      aggregates: [
        makeAggregate({ assessmentId: 'scored-old', ranAt: 100 }),
        makeAggregate({ assessmentId: 'scored-new', ranAt: 200 }),
        makeAggregate({
          assessmentId: 'running',
          ranAt: 50,
          scoredStudentCount: 0,
        }),
        makeAggregate({ assessmentId: 'archived', ranAt: 900 }),
      ],
      libraryEntries: [
        makeEntry({ id: 'l1', syncGroupId: 'lib-a', sharedAt: 10 }),
        makeEntry({ id: 'l2', syncGroupId: 'lib-b', sharedAt: 20 }),
      ],
      memberUids: ['u1', 'u2', 'u3'],
    });
    expect(rows.map((r) => r.id)).toEqual([
      'running',
      'scored-new',
      'scored-old',
      'idle',
      'library:lib-b',
      'library:lib-a',
      'archived',
    ]);
  });
});

describe('manual order', () => {
  const build = () =>
    buildAssessmentRows({
      assessments: [
        makeAssessment({ id: 'a', syncGroupId: 'ga', order: 1 }),
        makeAssessment({ id: 'b', syncGroupId: 'gb', order: 0 }),
        makeAssessment({ id: 'new', syncGroupId: 'gn' }),
        makeAssessment({ id: 'gone', syncGroupId: 'gx', status: 'closed' }),
      ],
      aggregates: [makeAggregate({ assessmentId: 'a', ranAt: 900 })],
      libraryEntries: [
        makeEntry({ id: 'l1', syncGroupId: 'lib', order: 2 }),
        makeEntry({ id: 'l2', syncGroupId: 'gb', order: 7 }),
      ],
      memberUids: ['u1'],
    });

  it('puts unordered rows first, then manual order, archived last', () => {
    expect(build().map((r) => r.id)).toEqual([
      'new',
      'b',
      'a',
      'library:lib',
      'gone',
    ]);
  });

  it('prefers the assessment order over its library entry', () => {
    expect(build().find((r) => r.id === 'b')?.order).toBe(0);
  });

  it('reorders the full list and only returns rows whose position changed', () => {
    const rows = build();
    const changes = reorderRows(rows, ['new', 'a', 'b', 'library:lib', 'gone']);
    expect(changes.map((c) => [c.row.id, c.order])).toEqual([
      ['new', 0],
      ['b', 2],
      ['library:lib', 3],
      ['gone', 4],
    ]);
    const settled = reorderRows(
      rows.map((r, i) => ({ ...r, order: i })),
      rows.map((r) => r.id)
    );
    expect(settled).toEqual([]);
  });

  it('keeps hidden rows in their slots when a filtered view is reordered', () => {
    const rows = build().map((r, i) => ({ ...r, order: i }));
    const changes = reorderRows(rows, ['library:lib', 'b']);
    expect(changes.map((c) => [c.row.id, c.order])).toEqual([
      ['library:lib', 1],
      ['b', 3],
    ]);
  });
});

describe('filterAssessmentRows', () => {
  const rows = buildAssessmentRows({
    assessments: [
      makeAssessment({ id: 'a', title: 'Fractions CFA', syncGroupId: 'g-a' }),
      makeAssessment({ id: 'b', title: 'Decimals quiz', syncGroupId: 'g-b' }),
    ],
    aggregates: [
      makeAggregate({
        assessmentId: 'a',
        perTarget: [
          {
            targetId: 'target-fractions',
            kind: 'plc',
            label: 'Model fractions',
            questionIds: ['q1'],
            attempted: 10,
            correctPercent: 80,
            lowSample: false,
          },
        ],
      }),
      makeAggregate({ assessmentId: 'b', scoredStudentCount: 0 }),
    ],
    libraryEntries: [makeEntry({ title: 'Ratios warm-up' })],
    memberUids: ['u1', 'u2'],
  });

  it('filters by status chip', () => {
    expect(filterAssessmentRows(rows, 'scored', '').map((r) => r.id)).toEqual([
      'a',
    ]);
    expect(
      filterAssessmentRows(rows, 'inProgress', '').map((r) => r.id)
    ).toEqual(['b']);
    expect(
      filterAssessmentRows(rows, 'notStarted', '').map((r) => r.id)
    ).toEqual(['library:g-lib']);
    expect(filterAssessmentRows(rows, 'all', '')).toHaveLength(3);
  });

  it('searches titles case-insensitively and combines with the chip', () => {
    expect(
      filterAssessmentRows(rows, 'all', '  RATIO').map((r) => r.id)
    ).toEqual(['library:g-lib']);
    expect(filterAssessmentRows(rows, 'scored', 'decimals')).toHaveLength(0);
  });

  it('carries target chips and filters by target id', () => {
    expect(rows.find((row) => row.id === 'a')?.targets[0]).toMatchObject({
      id: 'target-fractions',
      label: 'Model fractions',
    });
    expect(
      filterAssessmentRows(rows, 'all', '', 'target-fractions').map(
        (row) => row.id
      )
    ).toEqual(['a']);
  });
});

describe('folder inheritance', () => {
  it('assessment without a folderId inherits its library entry folder via syncGroupId', () => {
    const rows = buildAssessmentRows({
      assessments: [makeAssessment()],
      aggregates: [],
      libraryEntries: [
        makeEntry({ syncGroupId: 'g1', folderId: 'lib-folder' }),
      ],
      memberUids: ['u1'],
    });
    expect(rows[0].folderId).toBe('lib-folder');
    expect(rows[0].plcQuizId).toBe('e1');
  });

  it('the assessment’s own folderId wins over the library entry’s', () => {
    const rows = buildAssessmentRows({
      assessments: [makeAssessment({ folderId: 'own-folder' })],
      aggregates: [],
      libraryEntries: [
        makeEntry({ syncGroupId: 'g1', folderId: 'lib-folder' }),
      ],
      memberUids: ['u1'],
    });
    expect(rows[0].folderId).toBe('own-folder');
  });

  it('library-only rows carry their own folderId', () => {
    const rows = buildAssessmentRows({
      assessments: [],
      aggregates: [],
      libraryEntries: [makeEntry({ folderId: 'lib-folder' })],
      memberUids: ['u1'],
    });
    expect(rows[0].folderId).toBe('lib-folder');
  });

  it('countRowsByFolder buckets by folderId with root for unfoldered rows', () => {
    const rows = buildAssessmentRows({
      assessments: [
        makeAssessment({ id: 'a', folderId: 'f1', syncGroupId: 'g-a' }),
      ],
      aggregates: [],
      libraryEntries: [makeEntry({ syncGroupId: 'g-lib' })],
      memberUids: ['u1'],
    });
    expect(countRowsByFolder(rows)).toEqual({ f1: 1, root: 1 });
  });
});

describe('suggestedFolderNames', () => {
  it('dedupes, trims and sorts unitLabel values from non-deleted quiz assessments', () => {
    const names = suggestedFolderNames([
      makeAssessment({ id: 'a', unitLabel: '  Unit 4  ' }),
      makeAssessment({ id: 'b', unitLabel: 'Unit 2' }),
      makeAssessment({ id: 'c', unitLabel: 'Unit 4' }),
      makeAssessment({ id: 'd', unitLabel: '   ' }),
      makeAssessment({ id: 'e', unitLabel: undefined }),
      makeAssessment({ id: 'f', unitLabel: 'Unit 9', deletedAt: 5 }),
      makeAssessment({
        id: 'g',
        unitLabel: 'Unit 1',
        kind: 'video-activity',
      }),
    ]);
    expect(names).toEqual(['Unit 2', 'Unit 4']);
  });
});

describe('sortQuestions', () => {
  const perQuestion = [
    {
      questionId: 'q1',
      text: '',
      correctPercent: 0,
      points: 1,
      incorrectPercent: null,
    },
    {
      questionId: 'q2',
      text: '',
      correctPercent: 40,
      points: 1,
      incorrectPercent: 60,
    },
    {
      questionId: 'q3',
      text: '',
      correctPercent: 90,
      points: 1,
      incorrectPercent: 10,
    },
    {
      questionId: 'q4',
      text: '',
      correctPercent: 40,
      points: 1,
      incorrectPercent: 60,
    },
    {
      questionId: 'q-low-sample',
      text: '',
      correctPercent: 0,
      points: 1,
      incorrectPercent: 100,
      servedCount: 4,
    },
  ];

  it("keeps quiz order and each question's quiz position", () => {
    const sorted = sortQuestions(perQuestion, 'order');
    expect(sorted.map((r) => [r.question.questionId, r.index])).toEqual([
      ['q1', 0],
      ['q2', 1],
      ['q3', 2],
      ['q4', 3],
    ]);
  });

  it('puts the lowest % correct first with unscored questions last', () => {
    const sorted = sortQuestions(perQuestion, 'missed');
    expect(sorted.map((r) => r.question.questionId)).toEqual([
      'q2',
      'q4',
      'q3',
      'q1',
    ]);
  });
});
