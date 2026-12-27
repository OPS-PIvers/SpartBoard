import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuizTimeLimitClock } from './QuizTimeLimitClock';

const spoken = () =>
  document.querySelector('[aria-live="polite"]')?.textContent;
const pass = (seconds: number) => {
  for (let i = 0; i < seconds; i++)
    act(() => {
      vi.advanceTimersByTime(1000);
    });
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('QuizTimeLimitClock announcements', () => {
  it('speaks once at a minute and once at ten seconds', () => {
    const deadline = Date.now() + 90_000;
    const view = render(<QuizTimeLimitClock deadline={deadline} light />);
    const heard: string[] = [];
    for (let i = 0; i < 90; i++) {
      pass(1);
      view.rerender(<QuizTimeLimitClock deadline={deadline} light />);
      const line = spoken();
      if (line && line !== heard[heard.length - 1]) heard.push(line);
    }
    expect(heard).toEqual(['60 seconds left', '10 seconds left']);
  });

  it('stays quiet on a reload inside the last minute until ten seconds', () => {
    render(<QuizTimeLimitClock deadline={Date.now() + 45_000} light />);
    expect(spoken()).toBe('');
    pass(34);
    expect(spoken()).toBe('');
    pass(1);
    expect(spoken()).toBe('10 seconds left');
  });

  it('clears when the teacher adds time and speaks again later', () => {
    const now = Date.now();
    const view = render(<QuizTimeLimitClock deadline={now + 61_000} light />);
    pass(1);
    expect(spoken()).toBe('60 seconds left');
    view.rerender(<QuizTimeLimitClock deadline={now + 121_000} light />);
    expect(spoken()).toBe('');
    pass(60);
    expect(spoken()).toBe('60 seconds left');
  });
});
