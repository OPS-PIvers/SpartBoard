import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { httpsCallable } from 'firebase/functions';
import { useQuizScoreOnSubmit } from '@/hooks/useQuizScoreOnSubmit';
import type { QuizResponse } from '@/types';

vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('@/config/firebase', () => ({ functions: {} }));
vi.mock('@/utils/viewAsTab', () => ({
  studentPreviewBlocksWrite: () => false,
}));

type Res = Pick<
  QuizResponse,
  'status' | 'score' | 'completedAttempts' | 'submittedAt'
>;

const call = vi.fn(() => Promise.resolve({ data: { score: 80 } }));

beforeEach(() => {
  call.mockClear();
  (httpsCallable as unknown as ReturnType<typeof vi.fn>).mockReturnValue(call);
});

const session = { id: 's1', showScoreOnSubmit: true };

describe('useQuizScoreOnSubmit', () => {
  it('scores a reopened attempt again when it is resubmitted in the same tab', () => {
    const { rerender } = renderHook(
      ({ r }: { r: Res }) => useQuizScoreOnSubmit(session, r),
      {
        initialProps: {
          r: {
            status: 'completed',
            score: null,
            completedAttempts: 1,
            submittedAt: 1000,
          },
        },
      }
    );
    expect(call).toHaveBeenCalledTimes(1);
    // Scored, then the teacher reopens: score cleared, count refunded.
    rerender({
      r: {
        status: 'completed',
        score: 40,
        completedAttempts: 1,
        submittedAt: 1000,
      },
    });
    rerender({
      r: {
        status: 'in-progress',
        score: null,
        completedAttempts: 0,
        submittedAt: null,
      },
    });
    // Resubmit lands under the same attempt number.
    rerender({
      r: {
        status: 'completed',
        score: null,
        completedAttempts: 1,
        submittedAt: 5000,
      },
    });
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('asks once per submit', () => {
    const r: Res = {
      status: 'completed',
      score: null,
      completedAttempts: 1,
      submittedAt: 1000,
    };
    const { rerender } = renderHook(() => useQuizScoreOnSubmit(session, r));
    rerender();
    expect(call).toHaveBeenCalledTimes(1);
  });
});
