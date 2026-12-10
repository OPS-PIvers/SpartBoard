import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useSpeechToTextMonthlyUsage } from './useSpeechToTextMonthlyUsage';

const paths: string[] = [];
const shardData: Record<string, Record<string, unknown>> = {};
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
const failing = new Set<string>();
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  onSnapshot: (
    path: string,
    next: (snap: { data: () => Record<string, unknown> | undefined }) => void,
    fail: () => void
  ) => {
    paths.push(path);
    if (failing.has(path)) fail();
    else next({ data: () => shardData[path] });
    return () => undefined;
  },
}));

describe('useSpeechToTextMonthlyUsage', () => {
  afterEach(() => {
    vi.useRealTimers();
    paths.length = 0;
    for (const key of Object.keys(shardData)) delete shardData[key];
    failing.clear();
  });

  it('switches to the new month doc when the month rolls over while mounted', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T23:00:00Z'));
    renderHook(() => useSpeechToTextMonthlyUsage());
    expect(paths).toContain('ai_usage/global_speech_to_text_2026-12');
    act(() => {
      vi.advanceTimersByTime(2 * 60 * 60 * 1000);
    });
    expect(paths).toContain('ai_usage/global_speech_to_text_2027-01');
  });

  it('adds up every shard of the month, the unsharded doc included', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    shardData['ai_usage/global_speech_to_text_2026-12'] = {
      seconds: 100,
      clips: 10,
    };
    shardData['ai_usage/global_speech_to_text_2026-12_3'] = {
      seconds: 20,
      clips: 2,
      tidyCalls: 4,
    };
    shardData['ai_usage/global_speech_to_text_2026-12_9'] = { tidyCalls: 1 };
    const { result } = renderHook(() => useSpeechToTextMonthlyUsage());
    expect(paths).toHaveLength(10);
    expect(result.current).toEqual({ seconds: 120, clips: 12, tidyCalls: 5 });
  });

  it('shows no figure when any shard cannot be read', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    shardData['ai_usage/global_speech_to_text_2026-12'] = { seconds: 100 };
    failing.add('ai_usage/global_speech_to_text_2026-12_5');
    const { result } = renderHook(() => useSpeechToTextMonthlyUsage());
    expect(result.current).toBeNull();
  });
});
