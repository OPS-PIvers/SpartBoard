import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useSpeechToTextMonthlyUsage } from './useSpeechToTextMonthlyUsage';

const paths: string[] = [];
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  onSnapshot: (path: string) => {
    paths.push(path);
    return () => undefined;
  },
}));

describe('useSpeechToTextMonthlyUsage', () => {
  afterEach(() => {
    vi.useRealTimers();
    paths.length = 0;
  });

  it('switches to the new month doc when the month rolls over while mounted', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T23:00:00Z'));
    renderHook(() => useSpeechToTextMonthlyUsage());
    expect(paths.at(-1)).toBe('ai_usage/global_speech_to_text_2026-12');
    act(() => {
      vi.advanceTimersByTime(2 * 60 * 60 * 1000);
    });
    expect(paths.at(-1)).toBe('ai_usage/global_speech_to_text_2027-01');
  });
});
