import { describe, expect, it, vi } from 'vitest';
import { createEmptySketch } from '@/functions/src/shared/sketch/parse';
import type { Sketch, SketchPiece } from '@/functions/src/shared/sketch/types';
import type { SketchSnapshot } from '@/components/playground/useSketchEditor';
import {
  createChatStore,
  PICTURE_KEPT,
  readCanvasView,
  saveArgs,
  CANVAS_SKETCH_META,
  CHAT_RETRY_MS,
  type CallTool,
  type CanvasView,
} from './chatStore';
import { chatWidgetSrc, CHAT_WIDGET_PAGE } from './canvasHost';
import { canvasMessage } from './canvasMessages';

const person = { uid: 'u1', name: 'Ada', email: 'a@example.com' };
const box = (id: string, picture?: string): SketchPiece => ({
  id,
  frameId: 'f1',
  parentId: null,
  order: 0,
  x: 0,
  y: 0,
  w: 10,
  h: 10,
  kind: 'box',
  ...(picture ? { picture } : {}),
});

const sketch = (pieces: SketchPiece[] = []): Sketch => ({
  ...createEmptySketch('s1', person, 1),
  pieces,
});

const view = (s: Sketch): CanvasView => ({
  view: 'sketch-canvas',
  sketch_id: s.id,
  updated_at: '2026-12-06T00:00:00.000Z',
  open_url: 'https://app.example/playground/s1',
  sketch: s,
});

const reply = (value: unknown) => ({
  content: [{ type: 'text', text: JSON.stringify(value) }],
});

describe('sketch canvas store', () => {
  it('reads only a canvas view, with its Sketch from _meta, parsed', () => {
    expect(readCanvasView({ structuredContent: { view: 'quiz' } })).toBeNull();
    const structuredContent = {
      view: 'sketch-canvas',
      sketch_id: 's1',
      updated_at: 'u',
    };
    expect(readCanvasView({ structuredContent })).toBeNull();
    const got = readCanvasView({
      structuredContent,
      _meta: { [CANVAS_SKETCH_META]: { ...sketch(), frames: 'junk' } },
    });
    expect(got?.sketch.frames).toEqual([]);
    expect(got?.open_url).toBe('');
  });

  it('sends a picture the server already has as kept, and a new one in full', () => {
    const args = saveArgs(
      sketch([box('a', 'data:a'), box('b', 'data:b2')]),
      'u1',
      new Map([
        ['a', 'data:a'],
        ['b', 'data:b'],
      ])
    );
    expect(args).toMatchObject({ sketch_id: 's1', updated_at: 'u1' });
    const pieces = args.pieces as { id: string; picture?: string }[];
    expect(pieces.map((p) => p.picture)).toEqual([PICTURE_KEPT, 'data:b2']);
  });

  it('saves one at a time, each naming the updated_at the last save returned', async () => {
    const seen: string[] = [];
    let n = 0;
    const call = vi.fn<CallTool>(async (_name, args) => {
      seen.push(String(args.updated_at));
      await Promise.resolve();
      n += 1;
      return reply({ saved: true, updated_at: `t${n}` });
    });
    const onSaved = vi.fn();
    const store = createChatStore(view(sketch()), call, { onSaved });
    const results = await Promise.all([
      store.write(sketch()),
      store.write(sketch()),
    ]);
    expect(results).toEqual(['saved', 'saved']);
    expect(seen).toEqual(['2026-12-06T00:00:00.000Z', 't1']);
    expect(onSaved).toHaveBeenLastCalledWith('t2');
  });

  it.each([
    ['conflict', 'stale'],
    ['missing', 'gone'],
    ['too_large', 'refused'],
  ])('stops for good when the server answers %s', async (reason, result) => {
    const call = vi.fn<CallTool>(() =>
      Promise.resolve(reply({ saved: false, reason }))
    );
    const onStopped = vi.fn();
    const store = createChatStore(view(sketch()), call, {
      onSaved: () => undefined,
      onStopped,
    });
    expect(await store.write(sketch())).toBe(result);
    expect(await store.write(sketch())).toBe(result);
    expect(call).toHaveBeenCalledTimes(1);
    expect(onStopped).toHaveBeenCalledWith(result);
    expect(store.stopped()).toBe(result);
  });

  it('retries a failed save of the newest edit on its own, after the editor is gone', async () => {
    vi.useFakeTimers();
    try {
      const answers = [
        { isError: true, content: [{ type: 'text', text: 'Daily limit' }] },
        reply({ saved: true, updated_at: 't1' }),
      ];
      const call = vi.fn<CallTool>(() =>
        Promise.resolve(answers.shift() ?? reply({}))
      );
      const onSaved = vi.fn();
      const store = createChatStore(view(sketch()), call, { onSaved });
      const edited = { ...sketch(), title: 'Edited' };
      await expect(store.write(edited)).rejects.toThrow('Daily limit');
      await vi.advanceTimersByTimeAsync(CHAT_RETRY_MS + 10);
      expect(call).toHaveBeenCalledTimes(2);
      expect(call.mock.lastCall?.[1].title).toBe('Edited');
      expect(onSaved).toHaveBeenCalledWith('t1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops saving once a newer canvas took over', async () => {
    const call = vi.fn<CallTool>();
    const store = createChatStore(view(sketch()), call, {
      onSaved: () => undefined,
      retired: () => true,
    });
    expect(await store.write(sketch())).toBe('stale');
    expect(call).not.toHaveBeenCalled();
  });

  it('hands the editor the Sketch from the tool result, then the last edit it saw', async () => {
    const next = vi.fn<(snap: SketchSnapshot) => void>();
    const s = sketch();
    const store = createChatStore(
      view(s),
      () => Promise.resolve(reply({ saved: true, updated_at: 't1' })),
      { onSaved: () => undefined }
    );
    store.subscribe('s1', next, () => undefined);
    expect(next).toHaveBeenLastCalledWith({
      sketch: s,
      fromCache: false,
      hasPendingWrites: false,
    });
    const edited = { ...s, title: 'Edited' };
    await store.write(edited);
    store.subscribe('s1', next, () => undefined);
    expect(next.mock.lastCall?.[0].sketch).toBe(edited);
  });
});

describe('sketch canvas host', () => {
  it("loads working widgets from the chat's widget page on the app's hosting", () => {
    expect(
      chatWidgetSrc('/playground-widget?type=quiz&scene=results', 'https://a.b')
    ).toBe(`https://a.b${CHAT_WIDGET_PAGE}?type=quiz&scene=results`);
  });

  it('sends only the admin words and the sketch id', () => {
    expect(canvasMessage('s1', '  make it wider ')).toBe(
      'From the sketch canvas: about the sketch with sketch_id s1: make it wider'
    );
    expect(canvasMessage('s1', '')).toMatch(
      /I changed the sketch with sketch_id s1/
    );
  });
});
