import React, { useState } from 'react';
import { flushSync } from 'react-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, render, fireEvent } from '@testing-library/react';
import { useHoldAccelerate } from './useHoldAccelerate';

describe('useHoldAccelerate', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('fires onTick(1) immediately on pointerdown', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const fakeEvent = {
      preventDefault: vi.fn(),
    } as unknown as React.PointerEvent;

    act(() => {
      result.current.onPointerDown(fakeEvent);
    });

    expect(onTick).toHaveBeenCalledTimes(1);
    expect(onTick).toHaveBeenCalledWith(1);
  });

  it('does not start the interval on a quick tap (pointerup before 400ms)', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const fakeEvent = {
      preventDefault: vi.fn(),
    } as unknown as React.PointerEvent;

    act(() => {
      result.current.onPointerDown(fakeEvent);
      result.current.onPointerUp();
      vi.advanceTimersByTime(1000);
    });

    expect(onTick).toHaveBeenCalledTimes(1);
  });

  it('starts ticking at 1× after 400ms hold', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const fakeEvent = {
      preventDefault: vi.fn(),
    } as unknown as React.PointerEvent;

    act(() => {
      result.current.onPointerDown(fakeEvent);
    });

    onTick.mockClear();

    act(() => {
      vi.advanceTimersByTime(650);
    });

    expect(onTick).toHaveBeenCalledTimes(1);
    expect(onTick).toHaveBeenCalledWith(1);
  });

  it('ramps to 2× multiplier after 1s of ticking', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const fakeEvent = {
      preventDefault: vi.fn(),
    } as unknown as React.PointerEvent;

    act(() => {
      result.current.onPointerDown(fakeEvent);
    });

    onTick.mockClear();

    act(() => {
      vi.advanceTimersByTime(1400);
    });

    const calls = onTick.mock.calls.map((c) => c[0] as number);
    expect(calls.some((m) => m === 2)).toBe(true);
  });

  it('ramps to 5× multiplier after 2s of ticking', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const fakeEvent = {
      preventDefault: vi.fn(),
    } as unknown as React.PointerEvent;

    act(() => {
      result.current.onPointerDown(fakeEvent);
    });

    onTick.mockClear();

    act(() => {
      vi.advanceTimersByTime(2400);
    });

    const calls = onTick.mock.calls.map((c) => c[0] as number);
    expect(calls.some((m) => m === 5)).toBe(true);
  });

  it('stops ticking on pointerup', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const fakeEvent = {
      preventDefault: vi.fn(),
    } as unknown as React.PointerEvent;

    act(() => {
      result.current.onPointerDown(fakeEvent);
      vi.advanceTimersByTime(650);
      result.current.onPointerUp();
      vi.advanceTimersByTime(1000);
    });

    expect(onTick).toHaveBeenCalledTimes(2);
  });

  it('stops ticking on pointercancel', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const fakeEvent = {
      preventDefault: vi.fn(),
    } as unknown as React.PointerEvent;

    act(() => {
      result.current.onPointerDown(fakeEvent);
      vi.advanceTimersByTime(650);
      result.current.onPointerCancel();
      vi.advanceTimersByTime(1000);
    });

    expect(onTick).toHaveBeenCalledTimes(2);
  });

  it('stops ticking on pointerleave', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const fakeEvent = {
      preventDefault: vi.fn(),
    } as unknown as React.PointerEvent;

    act(() => {
      result.current.onPointerDown(fakeEvent);
      vi.advanceTimersByTime(650);
      result.current.onPointerLeave();
      vi.advanceTimersByTime(1000);
    });

    expect(onTick).toHaveBeenCalledTimes(2);
  });

  it('cancels the hold timeout when pointerup fires before 400ms', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const fakeEvent = {
      preventDefault: vi.fn(),
    } as unknown as React.PointerEvent;

    act(() => {
      result.current.onPointerDown(fakeEvent);
      vi.advanceTimersByTime(300);
      result.current.onPointerUp();
      vi.advanceTimersByTime(2000);
    });

    expect(onTick).toHaveBeenCalledTimes(1);
  });

  it('cancels interval on unmount', () => {
    const onTick = vi.fn();
    const { result, unmount } = renderHook(() => useHoldAccelerate(onTick));

    const fakeEvent = {
      preventDefault: vi.fn(),
    } as unknown as React.PointerEvent;

    act(() => {
      result.current.onPointerDown(fakeEvent);
      vi.advanceTimersByTime(650);
    });

    unmount();
    onTick.mockClear();

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(onTick).not.toHaveBeenCalled();
  });

  it('fires onTick(1) on Enter keydown', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const enterEvent = {
      key: 'Enter',
      preventDefault: vi.fn(),
    } as unknown as React.KeyboardEvent;

    act(() => {
      result.current.onKeyDown(enterEvent);
    });

    expect(onTick).toHaveBeenCalledTimes(1);
    expect(onTick).toHaveBeenCalledWith(1);
  });

  it('fires onTick(1) on Space keydown', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const spaceEvent = {
      key: ' ',
      preventDefault: vi.fn(),
    } as unknown as React.KeyboardEvent;

    act(() => {
      result.current.onKeyDown(spaceEvent);
    });

    expect(onTick).toHaveBeenCalledTimes(1);
    expect(onTick).toHaveBeenCalledWith(1);
  });

  it('does not fire onTick for other keys', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const tabEvent = {
      key: 'Tab',
      preventDefault: vi.fn(),
    } as unknown as React.KeyboardEvent;

    act(() => {
      result.current.onKeyDown(tabEvent);
    });

    expect(onTick).not.toHaveBeenCalled();
  });

  it('ignores OS key-repeat keydown events on Enter, firing only once per press', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const firstPress = {
      key: 'Enter',
      repeat: false,
      preventDefault: vi.fn(),
    } as unknown as React.KeyboardEvent;
    const repeatPress = {
      key: 'Enter',
      repeat: true,
      preventDefault: vi.fn(),
    } as unknown as React.KeyboardEvent;

    act(() => {
      result.current.onKeyDown(firstPress);
      result.current.onKeyDown(repeatPress);
      result.current.onKeyDown(repeatPress);
      result.current.onKeyDown(repeatPress);
    });

    expect(onTick).toHaveBeenCalledTimes(1);
    expect(onTick).toHaveBeenCalledWith(1);
  });

  it('ignores OS key-repeat keydown events on Space, firing only once per press', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const firstPress = {
      key: ' ',
      repeat: false,
      preventDefault: vi.fn(),
    } as unknown as React.KeyboardEvent;
    const repeatPress = {
      key: ' ',
      repeat: true,
      preventDefault: vi.fn(),
    } as unknown as React.KeyboardEvent;

    act(() => {
      result.current.onKeyDown(firstPress);
      result.current.onKeyDown(repeatPress);
      result.current.onKeyDown(repeatPress);
    });

    expect(onTick).toHaveBeenCalledTimes(1);
  });

  it('fires again on a genuinely new (non-repeat) keydown after the key is released', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const press = {
      key: 'Enter',
      repeat: false,
      preventDefault: vi.fn(),
    } as unknown as React.KeyboardEvent;

    act(() => {
      result.current.onKeyDown(press);
      result.current.onKeyDown(press);
    });

    expect(onTick).toHaveBeenCalledTimes(2);
  });

  it('interval always calls the latest onTick after a prop change', () => {
    const onTickA = vi.fn();
    const onTickB = vi.fn();

    let currentOnTick = onTickA;

    const { result, rerender } = renderHook(() =>
      useHoldAccelerate(currentOnTick)
    );

    const fakeEvent = {
      preventDefault: vi.fn(),
    } as unknown as React.PointerEvent;

    act(() => {
      result.current.onPointerDown(fakeEvent);
    });

    act(() => {
      vi.advanceTimersByTime(400);
    });

    onTickA.mockClear();
    onTickB.mockClear();

    currentOnTick = onTickB;
    rerender();

    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect(onTickB).toHaveBeenCalledTimes(1);
    expect(onTickA).not.toHaveBeenCalled();
  });

  it('a second pointerdown resets the hold cycle', () => {
    const onTick = vi.fn();
    const { result } = renderHook(() => useHoldAccelerate(onTick));

    const fakeEvent = {
      preventDefault: vi.fn(),
    } as unknown as React.PointerEvent;

    act(() => {
      result.current.onPointerDown(fakeEvent);
      vi.advanceTimersByTime(650);
      result.current.onPointerDown(fakeEvent);
      vi.advanceTimersByTime(399);
    });

    expect(onTick).toHaveBeenCalledTimes(3);
  });
});

function HoldButton({ onTick }: { onTick: (multiplier: number) => void }) {
  const handlers = useHoldAccelerate(onTick);
  return <button {...handlers}>Hold me</button>;
}

describe('useHoldAccelerate (component integration)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('immediate tap fires when pointerdown is triggered on a real button', () => {
    const onTick = vi.fn();

    const { getByText } = render(<HoldButton onTick={onTick} />);
    const btn = getByText('Hold me');

    fireEvent.pointerDown(btn);

    expect(onTick).toHaveBeenCalledTimes(1);
    expect(onTick).toHaveBeenCalledWith(1);
  });

  it('ticks stop when pointerup is fired on a real button', () => {
    const onTick = vi.fn();

    const { getByText } = render(<HoldButton onTick={onTick} />);
    const btn = getByText('Hold me');

    act(() => {
      fireEvent.pointerDown(btn);
      vi.advanceTimersByTime(650);
      fireEvent.pointerUp(btn);
      vi.advanceTimersByTime(1000);
    });

    expect(onTick).toHaveBeenCalledTimes(2);
  });

  it('updates onTick correctly when parent re-renders with a new callback', () => {
    const callLog: string[] = [];
    const onTickA = vi.fn(() => callLog.push('A'));
    const onTickB = vi.fn(() => callLog.push('B'));

    function Parent() {
      const [useB, setUseB] = useState(false);
      return (
        <>
          <HoldButton onTick={useB ? onTickB : onTickA} />
          <button onClick={() => setUseB(true)}>swap</button>
        </>
      );
    }

    const { getByText } = render(<Parent />);
    const holdBtn = getByText('Hold me');
    const swapBtn = getByText('swap');

    act(() => {
      fireEvent.pointerDown(holdBtn);
      vi.advanceTimersByTime(400);
    });

    callLog.length = 0;

    act(() => {
      fireEvent.click(swapBtn);
    });

    callLog.length = 0;

    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect(callLog).toContain('B');
    expect(callLog).not.toContain('A');
  });

  it('interval always calls the latest onTick after a flushSync + timer advance', () => {
    const callLog: string[] = [];
    const onTickA = vi.fn(() => callLog.push('A'));
    const onTickB = vi.fn(() => callLog.push('B'));

    function Parent() {
      const [useB, setUseB] = useState(false);
      return (
        <>
          <HoldButton onTick={useB ? onTickB : onTickA} />
          <button onClick={() => setUseB(true)}>swap</button>
        </>
      );
    }

    const { getByText } = render(<Parent />);
    const holdBtn = getByText('Hold me');
    const swapBtn = getByText('swap');

    act(() => {
      fireEvent.pointerDown(holdBtn);
      vi.advanceTimersByTime(400);
    });

    callLog.length = 0;

    flushSync(() => {
      fireEvent.click(swapBtn);
    });

    callLog.length = 0;

    vi.advanceTimersByTime(250);

    expect(callLog).toContain('B');
    expect(callLog).not.toContain('A');
  });
});
