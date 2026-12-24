import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/config/firebase', () => ({ functions: {}, db: {} }));

import type {
  CaseloadNowSession,
  CaseloadSource,
} from '@/utils/supportStaff/caseload';
import { CASELOAD_POLL_MS, useCaseloadNow } from './useCaseload';

const SESSION: CaseloadNowSession = {
  teacherUid: 't1',
  kind: 'quiz',
  sessionId: 'q1',
  createdAt: 1,
};

describe('useCaseloadNow', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('looks for newly assigned work within half a minute', async () => {
    const loadNow = vi.fn<NonNullable<CaseloadSource['loadNow']>>(() =>
      Promise.resolve({ rows: [], sessions: [SESSION] })
    );
    const source = { loadNow } as unknown as CaseloadSource;
    const { unmount } = renderHook(() => useCaseloadNow(source, true));
    await act(() => vi.advanceTimersByTimeAsync(CASELOAD_POLL_MS * 4));
    expect(loadNow.mock.calls).toEqual([
      [],
      [[SESSION], false],
      [[SESSION], true],
      [[SESSION], false],
      [[SESSION], true],
    ]);
    unmount();
  });
});
