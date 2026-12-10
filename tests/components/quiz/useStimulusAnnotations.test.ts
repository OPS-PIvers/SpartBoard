import { describe, it, expect, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useStimulusAnnotations } from '@/components/quiz/useStimulusAnnotations';

const span = { stimulusId: 's1', part: 'text', start: 0, end: 5 };

describe('useStimulusAnnotations', () => {
  beforeEach(() => window.localStorage.clear());

  it('keeps highlights and notes for the same attempt after a reload', () => {
    const first = renderHook(() => useStimulusAnnotations('k1'));
    let id = '';
    act(() => {
      id = first.result.current.highlight([span], 'blue') ?? '';
    });
    act(() => first.result.current.setNote(id, '  check this  '));
    first.unmount();

    const again = renderHook(() => useStimulusAnnotations('k1'));
    expect(again.result.current.list).toEqual([
      { ...span, id, color: 'blue', note: 'check this' },
    ]);
  });

  it('starts empty for a new attempt and removes cleanly', () => {
    const { result, rerender } = renderHook(
      ({ k }) => useStimulusAnnotations(k),
      { initialProps: { k: 'k1' } }
    );
    let id = '';
    act(() => {
      id = result.current.highlight([span], 'yellow') ?? '';
    });
    rerender({ k: 'k2' });
    expect(result.current.list).toEqual([]);
    rerender({ k: 'k1' });
    act(() => result.current.remove(id));
    expect(window.localStorage.getItem('k1')).toBeNull();
  });

  it('keeps highlights in memory only without a key', () => {
    const { result } = renderHook(() => useStimulusAnnotations(null));
    act(() => {
      result.current.highlight([span], 'pink');
    });
    expect(result.current.list).toHaveLength(1);
    expect(window.localStorage.length).toBe(0);
  });
});
