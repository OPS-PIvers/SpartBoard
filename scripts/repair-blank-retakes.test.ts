import { describe, expect, it } from 'vitest';
import {
  attemptHasAnswers,
  planRestore,
  restorePatch,
} from './repair-blank-retakes.mjs';
import { orphanedArchive } from './inspect-quiz-recordings.mjs';

const blank = [{ questionId: 'q1', answer: '', unresponded: 'abandoned' }];
const take = (id: string) => [
  { questionId: 'q1', answer: '', artifacts: [{ id, kind: 'audio' }] },
];
const live = { status: 'completed', completedAttempts: 2, answers: blank };
const copy = (n: number, data: Record<string, unknown>) => ({
  id: String(n),
  data: { n, ...data },
});

describe('planRestore', () => {
  it('brings back the last answered attempt and drops the blank ones after it', () => {
    const plan = planRestore(live, [
      copy(1, { closed: true, answers: take('a1') }),
      copy(2, { answers: blank }),
    ]);
    expect(plan?.keep.n).toBe(1);
    expect(plan?.later.map((c: { n: number }) => c.n)).toEqual([2]);
  });

  it('leaves alone a live attempt with answers, an open copy, or an answered later copy', () => {
    const copies = [
      copy(1, { closed: true, answers: take('a1') }),
      copy(2, { answers: blank }),
    ];
    expect(planRestore({ ...live, answers: take('a2') }, copies)).toBeNull();
    expect(
      planRestore(live, [copy(1, { answers: take('a1') }), copies[1]])
    ).toBeNull();
    expect(
      planRestore(live, [
        copies[0],
        copy(2, { closed: true, answers: take('a2') }),
      ])?.keep.n
    ).toBe(2);
    expect(planRestore({ ...live, status: 'in-progress' }, copies)).toBeNull();
  });

  it('counts a paper answer waiting on its scan as answered', () => {
    expect(
      attemptHasAnswers({
        answers: [{ questionId: 'q1', answer: '', paperTranscript: {} }],
      })
    ).toBe(true);
    expect(attemptHasAnswers({ answers: blank })).toBe(false);
  });
});

describe('restorePatch', () => {
  it('copies the attempt back, keeps identity, and clears the stored score', () => {
    const del = Symbol('delete');
    const patch = restorePatch(
      { studentUid: 'x', answers: take('a1'), grading: { q1: {} }, score: 5 },
      1,
      del
    );
    expect(patch).toMatchObject({
      status: 'completed',
      completedAttempts: 1,
      unlocked: false,
      answers: take('a1'),
      grading: { q1: {} },
      score: null,
      autoSubmitted: del,
    });
    expect('studentUid' in patch).toBe(false);
    expect('artifactArchive' in patch).toBe(false);
  });
});

describe('orphanedArchive', () => {
  it('lists archived recordings no answer points at', () => {
    const orphans = orphanedArchive(
      {
        answers: take('a1'),
        artifactArchive: {
          a1: { archiveStatus: 'archived' },
          a2: { archiveStatus: 'archived', driveFileId: 'D2' },
          a3: { archiveStatus: 'archived' },
        },
      },
      [{ answers: take('a3') }]
    );
    expect(orphans).toEqual([
      { id: 'a2', archiveStatus: 'archived', driveFileId: 'D2' },
    ]);
  });
});
