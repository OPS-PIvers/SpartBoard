import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));

import type { VideoActivityQuestion, VideoActivityResponse } from '@/types';
import {
  computeQuestionAccuracy,
  countCorrectAnswers,
} from '@/components/widgets/VideoActivityWidget/components/questionAccuracyStats';
import { videoActivityLiveRaw } from '@/utils/gradebook/liveRawScores';
import { videoItemRows } from '@/hooks/gradebook/useItemAnalysis';
import {
  vaGradeForAnswer,
  vaGraderQuiz,
  vaGraderResponses,
} from '@/utils/videoActivityGraderShape';
import { questionOptions } from '@/utils/videoActivityOptions';
import { buildVideoActivityResultsSheetData } from '@/utils/videoActivityDriveService';

const sa: VideoActivityQuestion = {
  id: 'sa',
  type: 'SA',
  text: 'Why?',
  timestamp: 10,
  timeLimit: 0,
  correctAnswer: '',
  incorrectAnswers: [],
  points: 2,
};

const response = (
  over: Partial<VideoActivityResponse> = {}
): VideoActivityResponse => ({
  studentUid: 'u1',
  joinedAt: 0,
  completedAt: 5,
  score: null,
  answers: [{ questionId: 'sa', answer: 'Because', answeredAt: 1 }],
  ...over,
});

const marked = (pointsAwarded: number) =>
  response({ grading: { sa: { pointsAwarded, gradedBy: 't', gradedAt: 1 } } });

describe('short answer in teacher views', () => {
  it('leaves unmarked answers out of accuracy and counts marked ones', () => {
    expect(computeQuestionAccuracy(sa, [response()])).toBe(0);
    expect(computeQuestionAccuracy(sa, [response(), marked(2)])).toBe(100);
    expect(countCorrectAnswers(marked(2), [sa])).toBe(1);
    expect(countCorrectAnswers(response(), [sa])).toBe(0);
  });

  it('scores a live response only on answers the check recorded', () => {
    const mc = {
      id: 'q1',
      type: 'MC',
      text: 'q',
      timestamp: 0,
      timeLimit: 0,
      correctAnswer: 'a',
      incorrectAnswers: ['b'],
      points: 1,
    } as VideoActivityQuestion;
    const r = response({
      answers: [{ questionId: 'q1', answer: 'a', answeredAt: 1 }],
      checkedAnswers: {},
    });
    expect(videoActivityLiveRaw(r, [mc], true)).toMatchObject({ points: 0 });
    expect(videoActivityLiveRaw(r, [mc])).toMatchObject({ points: 1 });
  });

  it('keeps the live gradebook raw provisional until marked', () => {
    expect(videoActivityLiveRaw(response(), [sa])).toMatchObject({
      points: null,
      max: 2,
      state: 'awaiting-grade',
    });
    expect(videoActivityLiveRaw(marked(1), [sa])).toMatchObject({
      points: 1,
      max: 2,
      state: 'scored',
    });
  });

  it('item analysis skips unmarked answers without crashing', () => {
    expect(videoItemRows([sa], [response()])[0].pct).toBeNull();
    expect(videoItemRows([sa], [response(), marked(1)])[0].pct).toBe(50);
  });

  it('exports the teacher mark as the points', () => {
    const { dataRows } = buildVideoActivityResultsSheetData([marked(1)], [sa]);
    expect(dataRows[0][7]).toBe('1');
    expect(dataRows[0][6]).toBe('50%');
  });

  it('hands the grader only short answers students wrote, escaped', () => {
    const quiz = vaGraderQuiz('s1', 'Video', [sa]);
    expect(quiz.questions.map((q) => [q.id, q.type, q.points])).toEqual([
      [sa.id, 'free-response', sa.points ?? 1],
    ]);
    const done = {
      ...response(),
      answers: [{ questionId: sa.id, answer: 'a < b', answeredAt: 5 }],
    };
    const [row] = vaGraderResponses([done], [sa]);
    expect(row.answers[0].answer).toBe('a &lt; b');
    const [multi] = vaGraderResponses(
      [
        {
          ...done,
          answers: [{ ...done.answers[0], answer: 'one\r\ntwo\nthree' }],
        },
      ],
      [sa]
    );
    expect(multi.answers[0].answer).toBe('one<br>two<br>three');
    expect(row.servedQuestionIds).toEqual([sa.id]);
    expect(vaGraderResponses([{ ...done, answers: [] }], [sa])).toEqual([]);
  });

  it('ties a saved grade to the answer it marks', () => {
    const done = {
      ...response(),
      answers: [{ questionId: sa.id, answer: 'x', answeredAt: 42 }],
    };
    expect(
      vaGradeForAnswer(
        { pointsAwarded: 1, gradedBy: 't', gradedAt: 1 },
        done,
        sa.id
      ).answeredAt
    ).toBe(42);
  });

  it('gives a short answer no options', () => {
    expect(
      questionOptions({ id: 'sa', type: 'SA', text: 'Why?', timestamp: 0 })
    ).toEqual([]);
  });
});
