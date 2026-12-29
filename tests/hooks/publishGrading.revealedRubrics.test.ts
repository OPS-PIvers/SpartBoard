import { describe, it, expect, vi } from 'vitest';
import type { QuizData, QuizResponse, Rubric } from '@/types';

vi.mock('firebase/firestore', () => ({
  deleteField: () => '__delete__',
}));

import {
  buildRevealedRubrics,
  buildResponseGradingContext,
  classPublishPatch,
  gradeResponseForPublish,
  hiddenResultsPatch,
  refreshedKeyFields,
  revealedRubricsFor,
} from '@/hooks/quizAssignments/publishGrading';
import { resolveResultsVisibility } from '@/utils/quizResultsVisibility';
import { applyRevealedRubric } from '@/utils/quizOverrideServing';
import { retakeKeyStrip } from '@/hooks/quizSession/responseKeys';

const guide = (id: string): Rubric => ({
  id,
  title: `Guide ${id}`,
  description: 'Read the whole answer.',
  createdAt: 0,
  updatedAt: 0,
  criteria: [
    {
      id: `${id}-c`,
      name: 'Claim',
      description: 'States a claim about the text.',
      guide: { examples: ['The author argues X.'] },
      levels: [
        { id: `${id}-0`, label: '0 of 1', points: 0 },
        { id: `${id}-1`, label: '1 of 1', points: 1, description: 'Clear' },
      ],
    },
  ],
});

const frq = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  timeLimit: 0,
  text: id,
  type: 'free-response' as const,
  correctAnswer: '',
  incorrectAnswers: [],
  points: 1,
  rubricSnapshot: guide(id),
  ...extra,
});

const quiz = {
  id: 'quiz',
  title: 'Q',
  questions: [
    frq('hidden'),
    frq('shown', { rubricVisibleToStudents: true }),
    frq('modified', { modifiedRubricSnapshot: guide('modified-alt') }),
    { ...frq('plain'), rubricSnapshot: undefined },
  ],
  createdAt: 0,
  updatedAt: 0,
} as unknown as QuizData;

const response = (extra: Partial<QuizResponse> = {}) =>
  ({
    studentUid: 's1',
    status: 'completed',
    answers: [{ questionId: 'hidden', answer: 'text', answeredAt: 1 }],
    ...extra,
  }) as unknown as QuizResponse;

const opts = (
  visibility: 'score-only' | 'score-and-responses',
  rubrics = buildRevealedRubrics(quiz)
) => ({
  visibility,
  now: 1,
  session: { attemptLimit: 1, status: 'active' as const },
  answerKey: null,
  rubricExamples: null,
  explanations: null,
  rubrics,
});

describe('buildRevealedRubrics', () => {
  it('publishes only rubrics hidden while answering, in full but without examples', () => {
    const out = buildRevealedRubrics(quiz);
    if (!out) throw new Error('expected rubrics');
    expect(Object.keys(out).sort()).toEqual(['hidden', 'modified']);
    const rubric = out.hidden.rubric;
    expect(rubric.description).toBe('Read the whole answer.');
    expect(rubric.criteria[0].description).toBe(
      'States a claim about the text.'
    );
    expect(rubric.criteria[0].levels[1].description).toBe('Clear');
    expect(rubric.criteria[0].guide).toEqual({});
    expect(out.hidden.modified).toBeUndefined();
    expect(out.modified.modified?.id).toBe('modified-alt');
    expect(out.modified.modified?.criteria[0].guide).toEqual({});
  });

  it('gives each student only the version they were graded on', () => {
    const all = buildRevealedRubrics(quiz);
    const base = revealedRubricsFor(all, 0);
    const mod = revealedRubricsFor(all, 1);
    expect(base?.modified.rubric.id).toBe('modified');
    expect(mod?.modified.rubric.id).toBe('modified-alt');
    expect(mod?.hidden.rubric.id).toBe('hidden');
    expect(Object.keys(mod?.modified ?? {})).toEqual(['rubric']);
  });

  it('is null when every rubric was shown while answering', () => {
    expect(
      buildRevealedRubrics({
        ...quiz,
        questions: [frq('a', { rubricVisibleToStudents: true })],
      })
    ).toBeNull();
  });
});

describe('class publish', () => {
  const ctx = buildResponseGradingContext(quiz, undefined);

  it('writes the rubrics when responses show, limited to served questions', () => {
    const data = response({ servedQuestionIds: ['hidden', 'shown'] });
    const patch = classPublishPatch(
      data,
      gradeResponseForPublish(data, ctx, 'k'),
      opts('score-and-responses')
    );
    expect(Object.keys(patch.revealedRubrics as object)).toEqual(['hidden']);
  });

  it('removes the rubrics at score only', () => {
    const data = response();
    const patch = classPublishPatch(
      data,
      gradeResponseForPublish(data, ctx, 'k'),
      opts('score-only')
    );
    expect(patch.revealedRubrics).toBe('__delete__');
  });

  it('keeps the rubrics off an attempt still in progress', () => {
    const data = response({ status: 'in-progress' });
    const patch = classPublishPatch(
      data,
      gradeResponseForPublish(data, ctx, 'k'),
      opts('score-and-responses')
    );
    expect(patch.revealedRubrics).toBe('__delete__');
  });

  it('hiding a student removes the rubrics', () => {
    expect(hiddenResultsPatch(response(), {}).revealedRubrics).toBe(
      '__delete__'
    );
  });

  it('a rubric edit refreshes a published copy', () => {
    const data = response({
      revealedRubrics: { hidden: { rubric: guide('stale') } },
    });
    const out = refreshedKeyFields(
      data,
      gradeResponseForPublish(data, ctx, 'k'),
      quiz,
      'k',
      ctx,
      false
    );
    expect(
      (out.revealedRubrics as Record<string, { rubric: Rubric }>).hidden.rubric
        .id
    ).toBe('hidden');
  });
});

describe('student side', () => {
  const revealed = { hidden: { rubric: guide('full') } };

  it('reads the rubrics only at the levels that show responses', () => {
    expect(
      resolveResultsVisibility(
        { scoreVisibility: 'score-and-responses' },
        { revealedRubrics: revealed }
      ).revealedRubrics
    ).toEqual(revealed);
    expect(
      resolveResultsVisibility(
        { scoreVisibility: 'score-only' },
        { revealedRubrics: revealed }
      ).revealedRubrics
    ).toBeUndefined();
    expect(
      resolveResultsVisibility(
        { scoreVisibility: 'none' },
        {
          resultsOverride: {
            mode: 'shown',
            visibility: 'score-and-responses',
            publishedAt: 1,
            revealedRubrics: revealed,
          },
        },
        5
      ).revealedRubrics
    ).toEqual(revealed);
  });

  it('swaps the published rubric into the question', () => {
    const q = {
      id: 'hidden',
      rubricSnapshot: guide('stripped'),
      rubricHidden: true,
    } as never;
    expect(applyRevealedRubric(q, revealed.hidden).rubricSnapshot?.id).toBe(
      'full'
    );
    expect(applyRevealedRubric(q, undefined)).toBe(q);
  });

  it('a retake strips the published rubrics', () => {
    expect(
      Object.keys(
        retakeKeyStrip({
          revealedRubrics: revealed,
          resultsOverride: {
            mode: 'shown',
            visibility: 'score-and-responses',
            publishedAt: 1,
            revealedRubrics: revealed,
          },
        })
      ).sort()
    ).toEqual(['resultsOverride.revealedRubrics', 'revealedRubrics']);
  });
});
