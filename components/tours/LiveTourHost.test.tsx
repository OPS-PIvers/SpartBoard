import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuidedLearningSet } from '@/types';
import type { TourStartRequest } from './tourState';

const h = vi.hoisted(() => ({
  runs: [] as unknown[],
  mounts: 0,
  imports: 0,
  waiting: [] as { open: () => void; fail: () => void }[],
}));

vi.mock('./liveTourRunnerLoader', async () => {
  const { useEffect } = await import('react');
  const LiveTourRunner = ({
    firstStart,
  }: {
    firstStart?: TourStartRequest | null;
  }) => {
    useEffect(() => {
      h.mounts++;
    }, []);
    useEffect(() => {
      if (firstStart) h.runs.push(firstStart);
    }, [firstStart]);
    useEffect(() => {
      const on = (e: Event) => h.runs.push((e as CustomEvent).detail);
      window.addEventListener('spart:start-tour', on);
      return () => window.removeEventListener('spart:start-tour', on);
    }, []);
    return <div data-testid="runner" />;
  };
  let pending: Promise<unknown> | null = null;
  const loadLiveTourRunner = () => {
    pending ??= new Promise((resolve, reject) => {
      h.imports++;
      h.waiting.push({
        open: () => resolve({ LiveTourRunner }),
        fail: () => {
          pending = null;
          reject(new Error('Failed to fetch dynamically imported module'));
        },
      });
    });
    return pending;
  };
  return {
    loadLiveTourRunner,
    preloadLiveTourRunner: () => void loadLiveTourRunner(),
    forget: () => {
      pending = null;
    },
  };
});

import * as loader from './liveTourRunnerLoader';
import { LiveTourHost } from './LiveTourHost';
import { writeSavedTour, clearSavedTour } from './tourResume';
import { requestStartTour, TOUR_START_EVENT } from './tourState';
import { clearTourEdit, setTourEdit } from './editor/tourEditStore';

const { forget } = loader as unknown as { forget: () => void };
const addToast = vi.fn();
const settle = async (how: 'open' | 'fail') => {
  await act(async () => {
    h.waiting.splice(0).forEach((w) => w[how]());
    await Promise.resolve();
  });
};
const start = (setId: string) => act(() => requestStartTour({ setId }));
const show = (helpOpen = false) =>
  render(<LiveTourHost addToast={addToast} helpOpen={helpOpen} />);

beforeEach(() => {
  forget();
  h.runs = [];
  h.mounts = 0;
  h.imports = 0;
  h.waiting = [];
  addToast.mockClear();
  delete window.__liveTourRun;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  clearSavedTour();
  clearTourEdit();
  vi.restoreAllMocks();
});

describe('LiveTourHost', () => {
  it('downloads no tour code on a board nobody tours', () => {
    show();
    expect(h.imports).toBe(0);
    expect(screen.queryByTestId('runner')).toBeNull();
  });

  it('runs a tour asked for while loading once, without a second start event', async () => {
    const events = vi.fn();
    window.addEventListener(TOUR_START_EVENT, events);
    show();
    start('first');
    start('second');
    await settle('open');
    window.removeEventListener(TOUR_START_EVENT, events);
    expect(h.runs).toEqual([{ setId: 'first' }]);
    expect(h.imports).toBe(1);
    expect(events).toHaveBeenCalledTimes(2);
  });

  it('keeps the runner mounted and hands it later tours directly', async () => {
    show();
    start('first');
    await settle('open');
    start('later');
    expect(h.runs).toEqual([{ setId: 'first' }, { setId: 'later' }]);
    expect(h.mounts).toBe(1);
    expect(screen.getByTestId('runner')).toBeTruthy();
  });

  it('says the tour is unavailable when the download fails, then tries again', async () => {
    show();
    start('first');
    await settle('fail');
    expect(addToast).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      'error'
    );
    expect(h.runs).toEqual([]);
    start('again');
    await settle('open');
    expect(h.runs).toEqual([{ setId: 'again' }]);
    expect(addToast).toHaveBeenCalledTimes(1);
  });

  it('loads at once when a reload left a tour to resume', async () => {
    writeSavedTour({ setId: 'saved', index: 1, addedIds: [] });
    show();
    expect(h.imports).toBe(1);
    await settle('open');
    expect(screen.getByTestId('runner')).toBeTruthy();
    expect(h.runs).toEqual([]);
  });

  it('runs a start that lands while a resumed tour is still loading', async () => {
    writeSavedTour({ setId: 'saved', index: 1, addedIds: [] });
    show();
    start('first');
    await settle('open');
    expect(h.runs).toEqual([{ setId: 'first' }]);
  });

  it('loads when the tour editor opens a tour', async () => {
    show();
    act(() =>
      setTourEdit({
        set: { id: 'edited', steps: [] } as unknown as GuidedLearningSet,
        selected: 0,
        replay: 0,
        readAloud: false,
      })
    );
    await settle('open');
    expect(screen.getByTestId('runner')).toBeTruthy();
  });

  it('fetches the runner without mounting it when Help opens', async () => {
    const { rerender } = show();
    rerender(<LiveTourHost addToast={addToast} helpOpen />);
    expect(h.imports).toBe(1);
    await settle('open');
    expect(screen.queryByTestId('runner')).toBeNull();
  });

  it('gives the browser tour runner its hook before any tour loads', () => {
    show();
    expect(window.__liveTourRun).toBeDefined();
    expect(h.imports).toBe(0);
  });
});
