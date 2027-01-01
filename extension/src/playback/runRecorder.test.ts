import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TourRun } from '@/components/tours/tourRunLog';
import { createRunRecorder } from './runRecorder';
import type { SavedPosition } from './savedPosition';

const noPositions = {
  save: () => Promise.resolve(),
  drop: () => Promise.resolve(),
};

const recorder = (
  store = new Map<string, unknown>(),
  kept = new Map<string, { at: SavedPosition; run: TourRun }>()
) => {
  const sent: TourRun[] = [];
  const r = createRunRecorder({
    load: <T>(k: string) => Promise.resolve(store.get(k) as T | undefined),
    save: (e) => {
      for (const [k, v] of Object.entries(e)) store.set(k, structuredClone(v));
      return Promise.resolve();
    },
    remove: (keys) => {
      keys.forEach((k) => store.delete(k));
      return Promise.resolve();
    },
    send: (_setId, run) => {
      sent.push(structuredClone(run));
      return Promise.resolve();
    },
    positions: {
      save: (setId, at, run) => {
        kept.set(setId, structuredClone({ at, run }));
        return Promise.resolve();
      },
      drop: (setId) => {
        kept.delete(setId);
        return Promise.resolve();
      },
    },
  });
  return { r, store, sent, kept };
};

const pages = ['p1', 'p2', 'p2', 'p2'];
const stepPost = (stepIndex: number) => ({
  type: 'web-tour/step' as const,
  setId: 'set1',
  stepIndex,
  stepId: `s${stepIndex}`,
  match: 'role' as const,
});
const locators = { a: { role: 'button', name: 'Save' } };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('createRunRecorder', () => {
  it('records a run the extension opened: start, steps and done', async () => {
    const { r, sent, store } = recorder();
    await r.begin('set1', 1700, locators, pages);
    expect(sent.at(-1)).toMatchObject({ v: 1700, furthest: 0, done: false });
    expect(store.has('wt:run:set1')).toBe(true);
    await r.onPost({
      type: 'web-tour/step',
      setId: 'set1',
      stepIndex: 1,
      stepId: 'b',
      match: 'none',
    });
    await r.onPost({ type: 'web-tour/done', setId: 'set1' });
    expect(sent.at(-1)).toMatchObject({
      furthest: 1,
      done: true,
      misses: ['b'],
      surface: 'web',
    });
    expect(store.has('wt:run:set1')).toBe(false);
  });

  it('records where the learner left', async () => {
    const { r, sent } = recorder();
    await r.begin('set1', 1700, locators, pages);
    await r.onPost({ type: 'web-tour/exit', setId: 'set1', stepIndex: 2 });
    expect(sent.at(-1)).toMatchObject({ done: false, exit: 2 });
  });

  it('continues a run after the worker restarts', async () => {
    const first = recorder();
    await first.r.begin('set1', 1700, locators, pages);
    const second = createRunRecorder({
      load: <T>(k: string) =>
        Promise.resolve(first.store.get(k) as T | undefined),
      save: () => Promise.resolve(),
      remove: () => Promise.resolve(),
      send: (_s, run) => {
        first.sent.push(run);
        return Promise.resolve();
      },
      positions: noPositions,
    });
    await second.onPost({ type: 'web-tour/done', setId: 'set1' });
    expect(first.sent.at(-1)).toMatchObject({ v: 1700, done: true });
  });

  it("ignores tours it didn't open and check runs", async () => {
    const { r, sent } = recorder();
    await r.onPost({ type: 'web-tour/done', setId: 'other' });
    await r.begin('set1', 1700, locators, pages);
    const count = sent.length;
    await r.onPost({
      type: 'web-tour/check-end',
      setId: 'set1',
      runId: 'r1',
      stepIndex: 0,
      done: true,
    });
    await r.onPost({
      type: 'web-tour/suggest',
      setId: 'set1',
      stepIndex: 0,
      stepId: 'a',
      locator: { role: 'button', name: 'Keep' },
      runId: 'r1',
    });
    expect(sent.length).toBe(count);
  });

  it('stops recording a tour that was handed over another way', async () => {
    const { r, sent } = recorder();
    await r.begin('set1', 1700, locators, pages);
    await r.forget('set1', 'drop');
    const count = sent.length;
    await r.onPost({ type: 'web-tour/done', setId: 'set1' });
    expect(sent.length).toBe(count);
  });

  it('keeps the position at every step, and none at step 1', async () => {
    const { r, kept } = recorder();
    await r.begin('set1', 1700, locators, pages);
    await r.onPost(stepPost(0));
    expect(kept.size).toBe(0);
    await r.onPost(stepPost(3));
    expect(kept.get('set1')).toMatchObject({
      at: { index: 3, first: 1, page: 'p2', steps: 4 },
      run: { v: 1700, furthest: 3 },
    });
    await r.onPost(stepPost(0));
    expect(kept.size).toBe(0);
  });

  it('keeps the position when the tab closes or the teacher stops, and drops it when the tour is done', async () => {
    for (const type of ['web-tour/closed', 'web-tour/exit'] as const) {
      const { r, kept, store } = recorder();
      await r.begin('set1', 1700, locators, pages);
      await r.onPost({ type, setId: 'set1', stepIndex: 2 });
      expect(kept.get('set1')?.at.index).toBe(2);
      expect(store.has('wt:run:set1')).toBe(false);
      await r.onPost({ type: 'web-tour/done', setId: 'set1' });
      expect(kept.size).toBe(0);
    }
  });

  it('keeps saving the position after the worker restarts between steps', async () => {
    const first = recorder();
    await first.r.begin('set1', 1700, locators, pages);
    await first.r.onPost(stepPost(1));
    const second = recorder(first.store, first.kept);
    await second.r.onPost(stepPost(2));
    expect(first.kept.get('set1')?.at.index).toBe(2);
  });

  it('counts a resumed run as the same play, after Chrome restarted', async () => {
    const first = recorder();
    await first.r.begin('set1', 1700, locators, pages);
    await first.r.onPost(stepPost(3));
    const from = first.kept.get('set1')?.run;
    vi.advanceTimersByTime(86_400_000);
    const second = recorder(new Map(), first.kept);
    if (!from) throw new Error('nothing kept');
    await second.r.begin('set1', 1700, locators, pages, {
      run: from,
      landing: 1,
    });
    expect(second.sent[0]).toMatchObject({
      startedAt: first.sent[0].startedAt,
      furthest: 3,
    });
    expect(first.kept.has('set1')).toBe(true);
  });

  it('keeps a miss and its fix with the position before the next write', async () => {
    const { r, kept, sent } = recorder();
    await r.begin('set1', 1700, { s2: { role: 'button' } }, pages);
    await r.onPost({ ...stepPost(2), match: 'none' });
    expect(kept.get('set1')?.run.misses).toEqual(['s2']);
    await r.onPost({
      type: 'web-tour/suggest',
      setId: 'set1',
      stepIndex: 2,
      stepId: 's2',
      locator: { role: 'button', name: 'Keep' },
    });
    expect(kept.get('set1')?.run.fixes).toHaveProperty('s2');
    expect(sent).toHaveLength(1);
  });

  it.each([
    ['in the middle of the tour', 1, pages],
    ['at step 1', 0, ['p2', 'p2', 'p2', 'p2']],
  ])(
    'leaves the position alone until a Resume that lands %s shows a step',
    async (_, landing, stepsOn) => {
      const missed = { ...stepPost(landing), match: 'none' as const };
      for (const type of ['web-tour/closed', 'web-tour/exit'] as const)
        for (const before of [[], [missed]]) {
          const first = recorder();
          await first.r.begin('set1', 1700, locators, stepsOn);
          await first.r.onPost(stepPost(3));
          const was = first.kept.get('set1');
          if (!was) throw new Error('nothing kept');
          const resumed = { run: was.run, landing };
          const second = recorder(first.store, first.kept);
          await second.r.begin('set1', 1700, locators, stepsOn, resumed);
          for (const post of before) await second.r.onPost(post);
          const third = recorder(first.store, first.kept);
          await third.r.onPost({ type, setId: 'set1', stepIndex: landing });
          expect(first.kept.get('set1')).toEqual(was);
        }
      const { r, kept } = recorder();
      await r.begin('set1', 1700, locators, stepsOn);
      await r.onPost(stepPost(3));
      const run = kept.get('set1')?.run;
      if (!run) throw new Error('nothing kept');
      await r.begin('set1', 1700, locators, stepsOn, { run, landing });
      await r.onPost(stepPost(landing));
      expect(kept.get('set1')?.at.index).toBe(landing || undefined);
    }
  );

  it('drops the position when a page plays the tour itself, and keeps it through a check', async () => {
    const { r, kept } = recorder();
    await r.begin('set1', 1700, locators, pages);
    void r.onPost({ type: 'web-tour/exit', setId: 'set1', stepIndex: 2 });
    await r.forget('set1', 'keep');
    expect(kept.get('set1')?.at.index).toBe(2);
    await r.forget('set1', 'drop');
    await r.onPost({ type: 'web-tour/closed', setId: 'set1', stepIndex: 3 });
    expect(kept.size).toBe(0);
  });

  it('drops the position when the tour starts over', async () => {
    const { r, kept, sent } = recorder();
    await r.begin('set1', 1700, locators, pages);
    await r.onPost(stepPost(3));
    vi.advanceTimersByTime(1000);
    await r.begin('set1', 1700, locators, pages);
    expect(kept.size).toBe(0);
    expect(sent.at(-1)?.startedAt).not.toBe(sent[0].startedAt);
  });
});
