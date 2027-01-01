import { describe, expect, it } from 'vitest';
import {
  ARM_MS,
  createPlaybackController,
  framesForStep,
  SESSION_BUDGET,
  CHECK_END_KEEP_MS,
  CHECK_ENDS_KEPT,
  type HostFrame,
  type PlaybackHost,
  type ProgressPost,
} from './controller';
import type { ParsedStart } from './startMessage';

function fakeHost(
  frames: HostFrame[] = [{ frameId: 0, parentFrameId: -1, url: '' }]
) {
  const store = new Map<string, unknown>();
  const sent: {
    tabId: number;
    frameId: number;
    msg: { type: string } & Record<string, unknown>;
  }[] = [];
  const tabUrls = new Map<number, string>();
  const focused: number[] = [];
  const posts: ProgressPost[] = [];
  const timers: (() => void)[] = [];
  const injected: { frameIds: number[]; overlay: boolean }[] = [];
  const opened: string[] = [];
  const navigated: { tabId: number; url: string; saved: boolean }[] = [];
  const clock = { now: 1000 };
  let nextTab = 7;
  let backstops = 0;
  const host: PlaybackHost = {
    openTab: (url) => {
      opened.push(url);
      return Promise.resolve(nextTab++);
    },
    navigate: (tabId, url) => {
      navigated.push({ tabId, url, saved: store.has(`wt:tab:${tabId}`) });
      return Promise.resolve();
    },
    closeTab: () => Promise.resolve(),
    focusTab: (tabId) => {
      focused.push(tabId);
      return Promise.resolve(tabUrls.has(tabId));
    },
    tabUrl: (tabId) => Promise.resolve(tabUrls.get(tabId) ?? null),
    backstop: () => {
      backstops += 1;
    },
    frames: () => Promise.resolve(frames),
    inject: (_t, frameIds, overlay) => {
      injected.push({ frameIds, overlay });
      return Promise.resolve();
    },
    sendToFrame: (tabId, frameId, msg) =>
      sent.push({ tabId, frameId, msg: { ...msg } }),
    load: <T>(k: string) => Promise.resolve(structuredClone(store.get(k)) as T),
    save: (e) => {
      for (const [k, v] of Object.entries(e)) store.set(k, structuredClone(v));
      return Promise.resolve();
    },
    remove: (keys) => {
      for (const k of keys) store.delete(k);
      return Promise.resolve();
    },
    post: (_s, msg) => posts.push(msg),
    setTimer: (_ms, cb) => timers.push(cb),
    now: () => clock.now,
  };
  const lastRenderIn = (tabId: number) =>
    (
      [...sent]
        .reverse()
        .find(
          (s) =>
            s.tabId === tabId &&
            s.frameId === 0 &&
            s.msg.type === 'overlay/render'
        )!.msg as unknown as { state: Record<string, unknown> }
    ).state;
  const lastSeek = () =>
    [...sent].reverse().find((s) => s.msg.type === 'wt:seek')!;
  const lastRender = (frameId = 0) =>
    (
      [...sent]
        .reverse()
        .find((s) => s.frameId === frameId && s.msg.type === 'overlay/render')!
        .msg as unknown as { state: Record<string, unknown> }
    ).state;
  return {
    host,
    store,
    sent,
    posts,
    timers,
    injected,
    opened,
    navigated,
    clock,
    lastSeek,
    lastRender,
    lastRenderIn,
    tabUrls,
    focused,
    backstops: () => backstops,
  };
}

const parsed = (): ParsedStart => ({
  version: 1,
  stepIndex: 0,
  pictures: { b: { mime: 'image/png', data: 'AAAA', w: 10, h: 10 } },
  tour: {
    id: 'set1',
    title: 'Post an update',
    startUrl: 'https://a.example/home',
    steps: [
      {
        id: 'a',
        title: 'Open',
        text: 'Click Open',
        urlPattern: 'https://a.example/home',
        frames: [],
        clues: { role: 'button', name: 'Open' },
        action: 'click',
        hasPicture: false,
      },
      {
        id: 'b',
        title: 'Read',
        text: 'Look here',
        urlPattern: 'https://a.example/course/*',
        frames: [],
        clues: { text: 'Grades' },
        action: 'observe',
        hasPicture: true,
      },
    ],
  },
});

describe('playback controller', () => {
  it('seeks the step on its page, spotlights it and moves on when the learner clicks', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    expect(await c.start(parsed())).toBe(7);
    await c.committed(7, 0, 'https://a.example/home');
    expect(h.injected[0]).toEqual({ frameIds: [0], overlay: true });
    const seek = h.lastSeek();
    expect(seek.frameId).toBe(0);
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: seek.msg.token as string,
      weak: false,
      url: '',
    });
    expect(h.lastRender()).toMatchObject({
      status: 'shown',
      targetHere: true,
      current: 1,
      title: 'Open',
      observe: false,
    });
    expect(h.posts).toContainEqual({
      type: 'web-tour/step',
      setId: 'set1',
      stepIndex: 0,
      stepId: 'a',
      match: 'role',
    });
    await c.frameReport(7, 0, {
      type: 'wt:acted',
      token: seek.msg.token as string,
    });
    expect(h.lastRender()).toMatchObject({ current: 2 });
  });

  it('hands each seek the next step on the same page, so a frame can find it before the worker answers', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const tour = parsed();
    tour.tour.steps[1].urlPattern = 'https://a.example/home';
    await c.start(tour);
    await c.committed(7, 0, 'https://a.example/home');
    const seek = h.lastSeek().msg;
    const next = seek.next as { token: string; clues: unknown };
    expect(next.clues).toEqual({ text: 'Grades' });
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: seek.token as string,
      weak: false,
      url: '',
    });
    expect(h.lastRender().ahead).toEqual({
      token: next.token,
      title: 'Read',
      text: 'Look here',
      observe: true,
    });
    const before = h.sent.length;
    await c.frameReport(7, 0, {
      type: 'wt:acted',
      token: seek.token as string,
    });
    const after = h.sent.slice(before);
    expect(after.some((s) => s.frameId === 0 && s.msg.type === 'wt:stop')).toBe(
      false
    );
    expect(h.lastSeek().msg.token).toBe(next.token);
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: next.token,
      weak: false,
      url: '',
    });
    expect(h.lastRender()).toMatchObject({ status: 'shown', current: 2 });
  });

  it('gives no next step when it plays on another page or is only looked at', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    expect(h.lastSeek().msg.next).toBeUndefined();
  });

  it('replays the current step for a page that starts watching late', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    const seek = h.lastSeek();
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: seek.msg.token as string,
      weak: true,
      url: '',
    });
    expect(await c.replay('set1')).toEqual([
      {
        type: 'web-tour/step',
        setId: 'set1',
        stepIndex: 0,
        stepId: 'a',
        match: 'score',
      },
    ]);
    expect(await c.replay('other')).toEqual([]);
  });

  it('ignores reports for an older seek', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: 'stale',
      weak: false,
      url: '',
    });
    expect(h.lastRender()).toMatchObject({ status: 'seeking' });
  });

  it('shows the picture after the fallback timer and posts a miss', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start({ ...parsed(), stepIndex: 1 });
    await c.committed(7, 0, 'https://a.example/course/3');
    h.timers.at(-1)!();
    await new Promise((r) => setTimeout(r, 0));
    await c.isPlaying(7);
    await new Promise((r) => setTimeout(r, 0));
    expect(h.lastRender()).toMatchObject({
      status: 'fallback',
      picture: { mime: 'image/png', data: 'AAAA' },
    });
    expect(h.posts).toContainEqual({
      type: 'web-tour/step',
      setId: 'set1',
      stepIndex: 1,
      stepId: 'b',
      match: 'none',
    });
  });

  it('waits on the wrong page and seeks after an in-app route change', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    await c.overlayAction(7, 0, 'next');
    await c.historyChanged(7, 0, 'https://a.example/settings');
    expect(h.lastRender()).toMatchObject({
      status: 'wrong-page',
      picture: { data: 'AAAA' },
    });
    const seeks = h.sent.filter((s) => s.msg.type === 'wt:seek').length;
    await c.historyChanged(7, 0, 'https://a.example/course/1');
    expect(h.sent.filter((s) => s.msg.type === 'wt:seek').length).toBe(
      seeks + 1
    );
    expect(h.lastRender()).toMatchObject({ status: 'seeking' });
  });

  it('draws the spotlight in the frame that holds the target and the tip in the top frame', async () => {
    const h = fakeHost([
      { frameId: 0, parentFrameId: -1, url: 'https://a.example/home' },
      { frameId: 4, parentFrameId: 0, url: 'https://b.example/inner' },
    ]);
    const c = createPlaybackController(h.host);
    const p = parsed();
    p.tour.steps[0].frames = [
      { urlPattern: 'https://b.example/inner', index: 0 },
    ];
    await c.start(p);
    await c.committed(7, 0, 'https://a.example/home');
    const seek = h.lastSeek();
    expect(seek.frameId).toBe(4);
    expect(h.injected.at(-1)).toEqual({ frameIds: [4], overlay: true });
    expect(h.lastRender(4)).toMatchObject({
      role: 'target',
      targetHere: false,
      status: 'seeking',
    });
    await c.frameReport(7, 4, {
      type: 'wt:found',
      token: seek.msg.token as string,
      weak: true,
      url: '',
    });
    expect(h.injected.at(-1)).toEqual({ frameIds: [4], overlay: true });
    expect(h.lastRender(0)).toMatchObject({
      role: 'top',
      targetHere: false,
      status: 'shown',
    });
    expect(h.lastRender(4)).toMatchObject({ role: 'target', targetHere: true });
    const injections = h.injected.length;
    await c.frameReport(7, 4, {
      type: 'wt:found',
      token: seek.msg.token as string,
      weak: true,
      url: '',
      overlay: true,
    });
    expect(h.injected).toHaveLength(injections);
    await c.frameReport(7, 0, {
      type: 'wt:acted',
      token: seek.msg.token as string,
    });
    expect(h.lastRender(0)).toMatchObject({ current: 1 });
    await c.frameReport(7, 4, {
      type: 'wt:acted',
      token: seek.msg.token as string,
    });
    expect(h.sent.at(-1)).toMatchObject({
      frameId: 4,
      msg: { type: 'overlay/unmount' },
    });
  });

  it('loads the overlay into a frame a step targets as that frame loads, and only once', async () => {
    const h = fakeHost([
      { frameId: 0, parentFrameId: -1, url: 'https://a.example/home' },
      { frameId: 4, parentFrameId: 0, url: 'https://b.example/inner' },
      { frameId: 5, parentFrameId: 0, url: 'https://ads.example/x' },
    ]);
    const c = createPlaybackController(h.host);
    const p = parsed();
    p.tour.steps[0].frames = [
      { urlPattern: 'https://b.example/inner', index: 0 },
    ];
    await c.start(p);
    await c.committed(7, 4, 'https://b.example/inner');
    await c.committed(7, 5, 'https://ads.example/x');
    expect(h.injected).toContainEqual({ frameIds: [4], overlay: true });
    expect(h.injected).not.toContainEqual({ frameIds: [5], overlay: true });
    const before = h.injected.length;
    await c.committed(7, 0, 'https://a.example/home');
    expect(
      h.injected
        .slice(before)
        .filter((i) => i.overlay && i.frameIds.includes(4))
    ).toEqual([]);
  });

  it('posts done, then exit clears the overlay and the saved state', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start({ ...parsed(), stepIndex: 1 });
    await c.committed(7, 0, 'https://a.example/course/1');
    await c.overlayAction(7, 0, 'next');
    expect(h.posts).toContainEqual({ type: 'web-tour/done', setId: 'set1' });
    await c.overlayAction(7, 0, 'exit');
    expect(h.posts.some((p) => p.type === 'web-tour/exit')).toBe(false);
    expect(h.sent.at(-1)?.msg.type).toBe('overlay/unmount');
    expect(await c.isPlaying(7)).toBe(false);
    expect([...h.store.keys()].filter((k) => k.startsWith('wt:pic'))).toEqual(
      []
    );
  });

  it('ignores overlay commands from a subframe and reports a closed tab', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    await c.overlayAction(7, 3, 'next');
    expect(h.lastRender()).toMatchObject({ current: 1 });
    await c.tabClosed(7);
    expect(h.posts).toContainEqual({
      type: 'web-tour/closed',
      setId: 'set1',
      stepIndex: 0,
    });
    expect(await c.isPlaying(7)).toBe(false);
  });
});

describe('playback controller, review fixes', () => {
  it('saves the tour before the page loads, so its first commit finds it', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    expect(h.opened).toEqual(['about:blank']);
    expect(h.navigated).toEqual([
      { tabId: 7, url: 'https://a.example/home', saved: true },
    ]);
    await c.committed(7, 0, 'about:blank');
    expect(h.injected).toEqual([]);
  });

  it('plays one tour at a time', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    expect(await c.start(parsed())).toBe(8);
    expect(await c.isPlaying(7)).toBe(false);
    expect(h.posts).toContainEqual({
      type: 'web-tour/exit',
      setId: 'set1',
      stepIndex: 0,
    });
  });

  it('keeps one tour when two starts arrive together', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const [first, second] = await Promise.all([
      c.start(parsed()),
      c.start(parsed()),
    ]);
    expect(await c.isPlaying(first)).toBe(false);
    expect(await c.isPlaying(second)).toBe(true);
  });

  it('posts a revisited step again so the watcher sees the current step', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    const found = async (weak: boolean) =>
      c.frameReport(7, 0, {
        type: 'wt:found',
        token: h.lastSeek().msg.token as string,
        weak,
        url: '',
      });
    await found(false);
    await c.overlayAction(7, 0, 'next');
    await c.committed(7, 0, 'https://a.example/course/1');
    await found(true);
    await c.overlayAction(7, 0, 'back');
    await c.committed(7, 0, 'https://a.example/home');
    await found(false);
    expect(h.posts.at(-1)).toEqual({
      type: 'web-tour/step',
      setId: 'set1',
      stepIndex: 0,
      stepId: 'a',
      match: 'role',
    });
  });

  it('counts a step left on the wrong page as a miss', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    await c.overlayAction(7, 0, 'next');
    await c.committed(7, 0, 'https://a.example/login');
    await c.overlayAction(7, 0, 'back');
    expect(h.posts).toContainEqual({
      type: 'web-tour/step',
      setId: 'set1',
      stepIndex: 1,
      stepId: 'b',
      match: 'none',
    });
  });

  it('does not count a step left before its page was opened', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    await c.overlayAction(7, 0, 'next');
    expect(h.lastRender()).toMatchObject({ status: 'wrong-page' });
    await c.overlayAction(7, 0, 'exit');
    expect(h.posts.some((p) => p.type === 'web-tour/step')).toBe(false);
  });

  it('counts the wrong-page step as a miss when another tour starts', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    await c.overlayAction(7, 0, 'next');
    await c.committed(7, 0, 'https://a.example/login');
    await c.start(parsed());
    expect(h.posts.map((p) => p.type)).toEqual([
      'web-tour/step',
      'web-tour/exit',
    ]);
  });

  it('counts the wrong-page step as a miss when the tab closes', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    await c.overlayAction(7, 0, 'next');
    await c.committed(7, 0, 'https://a.example/login');
    await c.tabClosed(7);
    expect(h.posts.map((p) => p.type)).toEqual([
      'web-tour/step',
      'web-tour/closed',
    ]);
  });

  it('drops pictures that would overflow the session store', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const p = parsed();
    p.pictures.b = {
      mime: 'image/png',
      data: 'A'.repeat(SESSION_BUDGET),
      w: 1,
      h: 1,
    };
    await c.start(p);
    expect([...h.store.keys()].some((k) => k.startsWith('wt:pic'))).toBe(false);
  });

  it('hands a late frame the running seek without restarting it', async () => {
    const frames: HostFrame[] = [
      { frameId: 0, parentFrameId: -1, url: 'https://a.example/home' },
    ];
    const h = fakeHost(frames);
    const c = createPlaybackController(h.host);
    const p = parsed();
    p.tour.steps[0].frames = [{ urlPattern: 'https://b.example/*', index: 0 }];
    await c.start(p);
    await c.committed(7, 0, 'https://a.example/home');
    const token = h.lastSeek().msg.token;
    const timers = h.timers.length;
    frames.push({ frameId: 5, parentFrameId: 0, url: 'https://b.example/x' });
    await c.committed(7, 5, 'https://b.example/x');
    expect(h.lastSeek()).toMatchObject({ frameId: 5, msg: { token } });
    expect(h.timers.length).toBe(timers);
  });

  it('seeks again when the frame holding the target reloads', async () => {
    const frames: HostFrame[] = [
      { frameId: 0, parentFrameId: -1, url: 'https://a.example/home' },
      { frameId: 4, parentFrameId: 0, url: 'https://b.example/x' },
    ];
    const h = fakeHost(frames);
    const c = createPlaybackController(h.host);
    const p = parsed();
    p.tour.steps[0].frames = [{ urlPattern: 'https://b.example/*', index: 0 }];
    await c.start(p);
    await c.committed(7, 0, 'https://a.example/home');
    const seek = h.lastSeek();
    await c.frameReport(7, 4, {
      type: 'wt:found',
      token: seek.msg.token as string,
      weak: false,
      url: '',
    });
    await c.committed(7, 4, 'https://b.example/x');
    expect(h.lastRender()).toMatchObject({ status: 'seeking' });
    expect(h.lastSeek().msg.token).not.toBe(seek.msg.token);
  });

  it('times out a seek after a worker restart lost its timer', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    expect(h.backstops()).toBeGreaterThan(0);
    await c.sweep();
    expect(h.lastRender()).toMatchObject({ status: 'seeking' });
    h.clock.now += 5000;
    await c.sweep();
    expect(h.lastRender()).toMatchObject({ status: 'fallback' });
  });

  it('prunes a tab id whose record is already gone', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    h.store.set('wt:tabs', [7, 99]);
    await c.sweep();
    expect(h.store.get('wt:tabs')).toEqual([7]);
  });

  it('lets go of the tab once the learner leaves a finished tour', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start({ ...parsed(), stepIndex: 1 });
    await c.committed(7, 0, 'https://a.example/course/1');
    await c.overlayAction(7, 0, 'next');
    await c.historyChanged(7, 0, 'https://a.example/course/2');
    expect(await c.isPlaying(7)).toBe(true);
    const injections = h.injected.length;
    await c.committed(7, 0, 'https://other.example/');
    expect(await c.isPlaying(7)).toBe(false);
    expect(h.injected.length).toBe(injections);
  });

  it('cuts a long step title to what the overlay accepts', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const p = parsed();
    p.tour.steps[0].title = 'x'.repeat(500);
    await c.start(p);
    await c.committed(7, 0, 'https://a.example/home');
    expect((h.lastRender().title as string).length).toBe(200);
  });
});

describe('framesForStep', () => {
  const frames: HostFrame[] = [
    { frameId: 0, parentFrameId: -1, url: 'https://a.example/' },
    { frameId: 1, parentFrameId: 0, url: 'https://b.example/x' },
    { frameId: 2, parentFrameId: 0, url: 'https://b.example/x' },
    { frameId: 3, parentFrameId: 2, url: 'https://c.example/deep' },
  ];
  it('is the top frame when the step has no frames', () => {
    expect(framesForStep(frames, [])).toEqual([0]);
  });
  it('follows the recorded chain and prefers the recorded sibling', () => {
    expect(
      framesForStep(frames, [{ urlPattern: 'https://b.example/x', index: 1 }])
    ).toEqual([2, 1]);
    expect(
      framesForStep(frames, [
        { urlPattern: 'https://b.example/x', index: 0 },
        { urlPattern: 'https://c.example/deep', index: 0 },
      ])
    ).toEqual([3]);
    expect(
      framesForStep(frames, [{ urlPattern: 'https://z.example/', index: 0 }])
    ).toEqual([]);
  });
  it('reads the recorded index among the parent frame, not among the matches', () => {
    const withAd: HostFrame[] = [
      { frameId: 0, parentFrameId: -1, url: 'https://a.example/' },
      { frameId: 4, parentFrameId: 0, url: 'https://ads.example/' },
      { frameId: 5, parentFrameId: 0, url: 'https://b.example/x' },
      { frameId: 6, parentFrameId: 0, url: 'https://b.example/x' },
    ];
    expect(
      framesForStep(withAd, [{ urlPattern: 'https://b.example/x', index: 1 }])
    ).toEqual([5, 6]);
  });
});

describe('playback controller, check mode (C12)', () => {
  const checkStart = (): ParsedStart => ({
    ...parsed(),
    check: true,
    runId: 'r1',
  });
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const timeOut = async (
    h: ReturnType<typeof fakeHost>,
    c: { isPlaying: (t: number) => Promise<boolean> }
  ) => {
    h.timers.at(-1)?.();
    await flush();
    await c.isPlaying(7);
    await flush();
  };

  const autoStart = (): ParsedStart => {
    const start = checkStart();
    return {
      ...start,
      auto: true,
      editorTabId: 4,
      tour: {
        ...start.tour,
        steps: start.tour.steps.map((s) => ({ ...s, press: '' })),
      },
    };
  };

  it('tells the frame to do a step only in a check that runs itself, and moves on when it has', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(autoStart());
    await c.committed(7, 0, 'https://a.example/home');
    const seek = h.lastSeek();
    expect(seek.msg).toMatchObject({ press: '' });
    const token = seek.msg.token as string;
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token,
      weak: false,
      url: '',
    });
    expect(h.lastRender()).toMatchObject({ status: 'shown', check: 'found' });
    await c.frameReport(7, 0, { type: 'wt:auto', token });
    expect(h.lastRender()).toMatchObject({ current: 2 });
  });

  it('carries press and hurry to the step a frame seeks next by itself', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const start = autoStart();
    start.tour.steps[1] = {
      ...start.tour.steps[1],
      urlPattern: 'https://a.example/home',
      action: 'click',
    };
    await c.start({ ...start, fastTo: 2 });
    await c.committed(7, 0, 'https://a.example/home');
    const next = (h.lastSeek().msg as { next?: Record<string, unknown> }).next;
    expect(next).toMatchObject({ press: '', hurry: true });
  });

  it('says a check waits for the author when the frame could not do a press', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(autoStart());
    await c.committed(7, 0, 'https://a.example/home');
    const token = h.lastSeek().msg.token as string;
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token,
      weak: false,
      url: '',
    });
    expect(h.lastRender().checkWait).toBeUndefined();
    await c.frameReport(7, 0, { type: 'wt:stuck', token });
    expect(h.lastRender()).toMatchObject({ current: 1, checkWait: 'press' });
  });

  it('names a typed or chosen step the frame could not do as stuck', async () => {
    for (const action of ['type', 'select'] as const) {
      const h = fakeHost();
      const c = createPlaybackController(h.host);
      const start = autoStart();
      start.tour.steps[0] = { ...start.tour.steps[0], action };
      await c.start(start);
      await c.committed(7, 0, 'https://a.example/home');
      const token = h.lastSeek().msg.token as string;
      await c.frameReport(7, 0, {
        type: 'wt:found',
        token,
        weak: false,
        url: '',
      });
      await c.frameReport(7, 0, { type: 'wt:stuck', token });
      expect(h.lastRender()).toMatchObject({ checkWait: 'stuck' });
    }
  });

  it('never moves a learner tour, or a check the author drives, on wt:auto', async () => {
    for (const start of [parsed(), checkStart()]) {
      const h = fakeHost();
      const c = createPlaybackController(h.host);
      await c.start(start);
      await c.committed(7, 0, 'https://a.example/home');
      const seek = h.lastSeek();
      expect(seek.msg.press).toBeUndefined();
      const token = seek.msg.token as string;
      await c.frameReport(7, 0, {
        type: 'wt:found',
        token,
        weak: false,
        url: '',
      });
      await c.frameReport(7, 0, { type: 'wt:auto', token });
      expect(h.lastRender()).toMatchObject({ current: 1, status: 'shown' });
    }
  });

  it('leaves a step with nothing to press for the author', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const start = autoStart();
    delete start.tour.steps[0].press;
    await c.start(start);
    await c.committed(7, 0, 'https://a.example/home');
    expect(h.lastSeek().msg.press).toBeUndefined();
  });

  it('brings the asking Spartboard tab back when the check ends', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(autoStart());
    await c.committed(7, 0, 'https://a.example/home');
    await c.overlayAction(7, 0, 'exit');
    await flush();
    expect(h.focused).toContain(4);
  });

  it('does not bring the editor back when a new check replaces a running one', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(autoStart());
    await c.committed(7, 0, 'https://a.example/home');
    await c.start(autoStart());
    await flush();
    expect(h.focused).not.toContain(4);
  });

  it('says on the tip why a check that runs itself stopped on a found step', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const start = autoStart();
    delete start.tour.steps[0].press;
    await c.start(start);
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: false,
      url: '',
    });
    expect(h.lastRender()).toMatchObject({
      check: 'found',
      checkWait: 'press',
    });
  });

  it('offers Pick on a step the check could not find, hands it over and leaves the author on the site', async () => {
    const h = fakeHost();
    const picks: unknown[][] = [];
    const c = createPlaybackController({
      ...h.host,
      pickHere: (...args) => {
        picks.push(args);
        return Promise.resolve(true);
      },
    });
    await c.start(autoStart());
    await c.committed(7, 0, 'https://a.example/home');
    await timeOut(h, c);
    expect(h.lastRender()).toMatchObject({ check: 'none', canPick: true });
    await c.overlayAction(7, 0, 'pick');
    await flush();
    expect(picks).toEqual([[7, 'set1', 'a', 1, false]]);
    expect(await c.isPlaying(7)).toBe(false);
    expect(h.focused).not.toContain(4);
  });

  it('keeps the check going when nothing can take a pick', async () => {
    const h = fakeHost();
    const c = createPlaybackController({
      ...h.host,
      pickHere: () => Promise.resolve(false),
    });
    await c.start(autoStart());
    await c.committed(7, 0, 'https://a.example/home');
    await timeOut(h, c);
    await c.overlayAction(7, 0, 'pick');
    expect(await c.isPlaying(7)).toBe(true);
  });

  const pickOnTheWay = async () => {
    const h = fakeHost();
    const picks: unknown[][] = [];
    const arrived: unknown[][] = [];
    const c = createPlaybackController({
      ...h.host,
      pickHere: (...args) => {
        picks.push(args);
        return Promise.resolve(true);
      },
      arrived: (...args) => {
        arrived.push(args);
        return Promise.resolve();
      },
    });
    await c.start({ ...autoStart(), stopAt: 1 });
    await c.committed(7, 0, 'https://a.example/home');
    await timeOut(h, c);
    await c.overlayAction(7, 0, 'pick');
    await flush();
    return { h, c, picks, arrived };
  };

  it('pauses a play-up-to for a pick and goes on to the wanted step after it', async () => {
    const { h, c, picks, arrived } = await pickOnTheWay();
    expect(picks).toEqual([[7, 'set1', 'a', 1, true]]);
    expect(await c.isPlaying(7)).toBe(true);
    expect(h.sent.at(-1)?.msg.type).toBe('overlay/unmount');
    const sent = h.sent.length;
    await c.committed(7, 0, 'https://a.example/course/1');
    await c.sweep();
    expect(h.sent).toHaveLength(sent);
    expect(arrived).toEqual([]);
    await c.carryOn(7, true);
    expect(arrived).toEqual([[7, 'set1']]);
    expect(await c.isPlaying(7)).toBe(false);
  });

  it('carries on from the page the pick navigated to', async () => {
    const { h, c, arrived } = await pickOnTheWay();
    await c.historyChanged(7, 0, 'https://a.example/course/1');
    await c.carryOn(7, true);
    expect(arrived).toEqual([[7, 'set1']]);
    expect(h.posts.some((p) => p.type === 'web-tour/check-end')).toBe(false);
  });

  it('goes back to the same step when the pick on the way is cancelled', async () => {
    const { h, c, arrived } = await pickOnTheWay();
    await c.carryOn(7, false);
    expect(h.lastSeek().msg).toMatchObject({ stepId: 'a' });
    expect(await c.isPlaying(7)).toBe(true);
    expect(arrived).toEqual([]);
  });

  it('drops a paused run once its pick is abandoned', async () => {
    const { c } = await pickOnTheWay();
    await c.release(7);
    expect(await c.isPlaying(7)).toBe(false);
  });

  it('never offers Pick in a check the author drives, or on a learner tour', async () => {
    for (const start of [checkStart(), parsed()]) {
      const h = fakeHost();
      const picks: unknown[] = [];
      const c = createPlaybackController({
        ...h.host,
        pickHere: () => {
          picks.push(1);
          return Promise.resolve(true);
        },
      });
      await c.start(start);
      await c.committed(7, 0, 'https://a.example/home');
      await timeOut(h, c);
      expect(h.lastRender().canPick).toBeUndefined();
      await c.overlayAction(7, 0, 'pick');
      expect(picks).toEqual([]);
    }
  });

  it('hurries through the steps before the one a check was asked to start from', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start({ ...autoStart(), fastTo: 1 });
    await c.committed(7, 0, 'https://a.example/home');
    const first = h.lastSeek();
    expect(first.msg).toMatchObject({ hurry: true });
    const token = first.msg.token as string;
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token,
      weak: false,
      url: '',
    });
    await c.frameReport(7, 0, { type: 'wt:auto', token });
    await c.committed(7, 0, 'https://a.example/course/1');
    expect(h.lastSeek().msg.hurry).toBeUndefined();
  });

  it('ends on the page of the step it was playing up to and hands the tab over', async () => {
    const h = fakeHost();
    const arrived: unknown[][] = [];
    const c = createPlaybackController({
      ...h.host,
      arrived: (...args) => {
        arrived.push(args);
        return Promise.resolve();
      },
    });
    await c.start({ ...autoStart(), stopAt: 1 });
    await c.committed(7, 0, 'https://a.example/home');
    const token = h.lastSeek().msg.token as string;
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token,
      weak: false,
      url: '',
    });
    await c.frameReport(7, 0, { type: 'wt:auto', token });
    expect(arrived).toEqual([]);
    await c.committed(7, 0, 'https://a.example/course/1');
    expect(arrived).toEqual([[7, 'set1']]);
    expect(await c.isPlaying(7)).toBe(false);
    expect(h.posts.some((p) => p.type === 'web-tour/check-end')).toBe(false);
  });

  it('resumes at a later step in the tab as it stands, without opening anything', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.resume(
      { ...autoStart(), stepIndex: 1, stopAt: 2 },
      7,
      'https://a.example/course/1'
    );
    expect(h.navigated).toEqual([]);
    expect(h.lastSeek().msg).toMatchObject({ stepId: 'b', hurry: true });
    expect(await c.isPlaying(7)).toBe(true);
  });

  it('reports a clear find as Found, and Next moves on without a click', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(checkStart());
    await c.committed(7, 0, 'https://a.example/home');
    expect(h.lastRender()).toMatchObject({ check: 'pending' });
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: false,
      url: '',
    });
    expect(h.lastRender()).toMatchObject({ status: 'shown', check: 'found' });
    await c.overlayAction(7, 0, 'next');
    expect(h.lastRender()).toMatchObject({ current: 2, check: 'pending' });
    expect(h.posts).toEqual([
      {
        type: 'web-tour/check-step',
        setId: 'set1',
        runId: 'r1',
        stepIndex: 0,
        stepId: 'a',
        result: 'found',
      },
    ]);
  });

  it('reports weak and ambiguous targets', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(checkStart());
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: true,
      url: '',
    });
    await c.overlayAction(7, 0, 'next');
    await c.historyChanged(7, 0, 'https://a.example/course/2');
    const token = h.lastSeek().msg.token as string;
    await c.frameReport(7, 0, { type: 'wt:ambiguous', token });
    await timeOut(h, c);
    expect(h.lastRender()).toMatchObject({
      status: 'fallback',
      check: 'ambiguous',
    });
    const results = h.posts.flatMap((p) =>
      p.type === 'web-tour/check-step' ? [[p.stepId, p.result]] : []
    );
    expect(results).toEqual([
      ['a', 'weak'],
      ['b', 'ambiguous'],
    ]);
  });

  it('posts Not found on timeout, and re-reports it once candidates tie', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start({ ...checkStart(), stepIndex: 1 });
    await c.committed(7, 0, 'https://a.example/course/3');
    const token = h.lastSeek().msg.token as string;
    await timeOut(h, c);
    expect(h.posts.at(-1)).toMatchObject({ stepId: 'b', result: 'none' });
    await c.frameReport(7, 0, { type: 'wt:ambiguous', token });
    expect(h.posts.at(-1)).toMatchObject({ stepId: 'b', result: 'ambiguous' });
  });

  it('never posts run progress, so a hub watching the same tour logs nothing', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start({ ...checkStart(), stepIndex: 1 });
    await c.committed(7, 0, 'https://a.example/course/1');
    await c.overlayAction(7, 0, 'next');
    await c.start(checkStart());
    await c.tabClosed(8);
    expect(h.posts.every((p) => p.type.startsWith('web-tour/check-'))).toBe(
      true
    );
    expect(h.posts).toContainEqual({
      type: 'web-tour/check-end',
      setId: 'set1',
      runId: 'r1',
      stepIndex: 1,
      done: true,
    });
    expect(h.posts.at(-1)).toEqual({
      type: 'web-tour/check-end',
      setId: 'set1',
      runId: 'r1',
      stepIndex: 0,
      done: false,
    });
  });

  it('replays the current result to a page that reconnects', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(checkStart());
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: false,
      url: '',
    });
    expect(await c.replay('set1')).toEqual([
      {
        type: 'web-tour/check-step',
        setId: 'set1',
        runId: 'r1',
        stepIndex: 0,
        stepId: 'a',
        result: 'found',
      },
    ]);
  });

  it('reports Not found when a step found earlier loses its target and then times out', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(checkStart());
    await c.committed(7, 0, 'https://a.example/home');
    const token = h.lastSeek().msg.token as string;
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token,
      weak: false,
      url: '',
    });
    await c.frameReport(7, 0, { type: 'wt:lost', token });
    expect(h.lastRender()).toMatchObject({
      status: 'seeking',
      check: 'pending',
    });
    await timeOut(h, c);
    expect(h.lastRender()).toMatchObject({ status: 'fallback', check: 'none' });
    expect(h.posts.at(-1)).toMatchObject({ stepId: 'a', result: 'none' });
  });

  it('works a revisited step out from the new seek only', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(checkStart());
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: false,
      url: '',
    });
    await c.overlayAction(7, 0, 'next');
    await c.overlayAction(7, 0, 'back');
    expect(h.lastRender()).toMatchObject({ current: 1, check: 'pending' });
    await timeOut(h, c);
    expect(h.posts.at(-1)).toMatchObject({ stepId: 'a', result: 'none' });
  });

  it('replays every result of the run to a page that reconnects', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(checkStart());
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: false,
      url: '',
    });
    await c.overlayAction(7, 0, 'next');
    await c.historyChanged(7, 0, 'https://a.example/course/2');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: true,
      url: '',
    });
    const replayed = await c.replay('set1');
    expect(
      replayed.map((p) =>
        p.type === 'web-tour/check-step' ? p.result : p.type
      )
    ).toEqual(['found', 'weak']);
  });

  it('keeps an ended check run for a while, so a late editor still gets its end', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(checkStart());
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: false,
      url: '',
    });
    await c.overlayAction(7, 0, 'exit');
    expect(await c.isPlaying(7)).toBe(false);
    expect(await c.replay('set1')).toEqual([
      {
        type: 'web-tour/check-step',
        setId: 'set1',
        runId: 'r1',
        stepIndex: 0,
        stepId: 'a',
        result: 'found',
      },
      {
        type: 'web-tour/check-end',
        setId: 'set1',
        runId: 'r1',
        stepIndex: 0,
        done: false,
      },
    ]);
    expect(await c.replay('other')).toEqual([]);
    h.clock.now += CHECK_END_KEEP_MS;
    expect(await c.replay('set1')).toEqual([]);
  });

  it('replays the end of an exited check run whose record is still stored', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(checkStart());
    await c.committed(7, 0, 'https://a.example/home');
    const before = structuredClone(h.store.get('wt:tab:7')) as {
      state: { status: string };
    };
    await c.overlayAction(7, 0, 'exit');
    h.store.set('wt:tab:7', {
      ...before,
      state: { ...before.state, status: 'exited' },
    });
    h.store.set('wt:tabs', [7]);
    expect(await c.replay('set1')).toContainEqual({
      type: 'web-tour/check-end',
      setId: 'set1',
      runId: 'r1',
      stepIndex: 0,
      done: false,
    });
  });

  it('keeps only the last few ended check runs', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    for (let i = 0; i < CHECK_ENDS_KEPT + 2; i++) {
      const tab = await c.start({ ...checkStart(), runId: `r${i}` });
      await c.tabClosed(tab);
    }
    const ends = (await c.replay('set1')).flatMap((p) =>
      p.type === 'web-tour/check-end' ? [p.runId] : []
    );
    expect(ends).toEqual(['r2', 'r3', 'r4', 'r5', 'r6']);
  });

  it('ignores ambiguity reports outside check mode', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    const token = h.lastSeek().msg.token as string;
    await c.frameReport(7, 0, { type: 'wt:ambiguous', token });
    expect(h.posts).toEqual([]);
    expect('check' in h.lastRender()).toBe(false);
  });
});

describe('playback controller, suggested fixes (C14)', () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const fix = {
    role: 'button',
    name: 'Open course',
    css: '#open',
    box: { x: 0.1, y: 0.1, w: 0.1, h: 0.1 },
  };

  it("never posts a teacher's page words or page title, only the site's own clues (C15)", async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: true,
      url: '',
      fix: {
        role: 'link',
        name: 'Jane Smith',
        text: 'Jane Smith',
        heading: 'Smith, Jane',
        pageTitle: 'Smith, Jane - Grades',
        css: '#student-row',
        attrs: { ariaLabel: 'Open Jane Smith', testId: 'student-link' },
      },
    });
    const posted = h.posts.find((p) => p.type === 'web-tour/suggest');
    expect(posted).toMatchObject({
      locator: {
        role: 'link',
        name: 'Open',
        css: '#student-row',
        attrs: { testId: 'student-link' },
      },
    });
    expect(JSON.stringify(posted)).not.toMatch(/Jane|Smith|Grades/);
  });

  it('posts a fix again only when its clues change, not its position', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start({ ...parsed(), stepIndex: 1 });
    await c.committed(7, 0, 'https://a.example/course/3');
    const token = h.lastSeek().msg.token as string;
    h.timers.at(-1)!();
    await flush();
    await c.isPlaying(7);
    await flush();
    const moved = { ...fix, box: { x: 0.5, y: 0.5, w: 0.1, h: 0.1 } };
    await c.frameReport(7, 0, { type: 'wt:candidate', token, fix });
    await c.frameReport(7, 0, { type: 'wt:candidate', token, fix: moved });
    expect(h.posts.filter((p) => p.type === 'web-tour/suggest')).toHaveLength(
      1
    );
    await c.frameReport(7, 0, {
      type: 'wt:candidate',
      token,
      fix: { ...fix, css: '#other' },
    });
    expect(h.posts.filter((p) => p.type === 'web-tour/suggest')).toHaveLength(
      2
    );
  });

  it('replays the fix with the step to a page that reconnects, and with an ended check run', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: true,
      url: '',
      fix,
    });
    expect((await c.replay('set1')).map((p) => p.type)).toEqual([
      'web-tour/step',
      'web-tour/suggest',
    ]);

    const k = fakeHost();
    const check = createPlaybackController(k.host);
    await check.start({ ...parsed(), check: true, runId: 'r1' });
    await check.committed(7, 0, 'https://a.example/home');
    await check.frameReport(7, 0, {
      type: 'wt:found',
      token: k.lastSeek().msg.token as string,
      weak: true,
      url: '',
      fix,
    });
    expect((await check.replay('set1')).map((p) => p.type)).toEqual([
      'web-tour/check-step',
      'web-tour/suggest',
    ]);
    await check.overlayAction(7, 0, 'exit');
    await flush();
    const ended = (await check.replay('set1')).map((p) => p.type);
    expect(ended).toContain('web-tour/suggest');
    expect(ended.at(-1)).toBe('web-tour/check-end');
  });

  it('posts a weak match its own clues after the step', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: true,
      url: '',
      fix,
    });
    expect(h.posts.map((p) => p.type)).toEqual([
      'web-tour/step',
      'web-tour/suggest',
    ]);
    expect(h.posts[1]).toEqual({
      type: 'web-tour/suggest',
      setId: 'set1',
      stepIndex: 0,
      stepId: 'a',
      locator: { role: 'button', name: 'Open', css: '#open', box: fix.box },
    });
  });

  it('posts the closest candidate after a miss, once, and nothing for a clear find', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start({ ...parsed(), stepIndex: 1 });
    await c.committed(7, 0, 'https://a.example/course/3');
    const token = h.lastSeek().msg.token as string;
    await c.frameReport(7, 0, { type: 'wt:candidate', token, fix });
    expect(h.posts).toEqual([]);
    h.timers.at(-1)!();
    await flush();
    await c.isPlaying(7);
    await flush();
    expect(h.posts.map((p) => p.type)).toEqual([
      'web-tour/step',
      'web-tour/suggest',
    ]);
    await c.frameReport(7, 0, { type: 'wt:candidate', token, fix });
    expect(h.posts).toHaveLength(2);
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token,
      weak: false,
      url: '',
      fix,
    });
    expect(h.posts.at(-1)).toMatchObject({
      type: 'web-tour/step',
      match: 'role',
    });
  });

  it('marks a check run fix with its run id, and drops a fix from a frame off the step path', async () => {
    const frames: HostFrame[] = [
      { frameId: 0, parentFrameId: -1, url: 'https://a.example/home' },
      { frameId: 4, parentFrameId: 0, url: 'https://ads.example/x' },
    ];
    const h = fakeHost(frames);
    const c = createPlaybackController(h.host);
    await c.start({ ...parsed(), check: true, runId: 'r1' });
    await c.committed(7, 0, 'https://a.example/home');
    const token = h.lastSeek().msg.token as string;
    await c.frameReport(7, 4, { type: 'wt:candidate', token, fix });
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token,
      weak: true,
      url: '',
      fix,
    });
    const suggests = h.posts.filter((p) => p.type === 'web-tour/suggest');
    expect(suggests).toEqual([
      {
        type: 'web-tour/suggest',
        setId: 'set1',
        stepIndex: 0,
        stepId: 'a',
        locator: fix,
        runId: 'r1',
      },
    ]);
  });

  const shotPicture = {
    dataUrl: 'data:image/jpeg;base64,AAAA',
    w: 400,
    h: 200,
    target: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
  };

  it("posts a check run's fix with a fresh picture of the page, before the check ends (C15)", async () => {
    const h = fakeHost();
    const shots: unknown[] = [];
    let release: (() => void) | null = null;
    h.host.shootFix = (tabId, box) => {
      shots.push({ tabId, box });
      return new Promise((resolve) => {
        release = () => resolve(shotPicture);
      });
    };
    const c = createPlaybackController(h.host);
    await c.start({ ...parsed(), check: true, runId: 'r1' });
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: true,
      url: '',
      fix,
    });
    await flush();
    expect(shots).toEqual([{ tabId: 7, box: fix.box }]);
    await c.overlayAction(7, 0, 'exit');
    await flush();
    expect(h.posts.map((p) => p.type)).not.toContain('web-tour/check-end');
    release!();
    await flush();
    const types = h.posts.map((p) => p.type);
    expect(types.indexOf('web-tour/suggest')).toBeLessThan(
      types.indexOf('web-tour/check-end')
    );
    expect(h.posts.find((p) => p.type === 'web-tour/suggest')).toMatchObject({
      runId: 'r1',
      picture: shotPicture,
    });
  });

  it("never takes a picture on a teacher's run (C15)", async () => {
    const h = fakeHost();
    let shot = false;
    h.host.shootFix = () => {
      shot = true;
      return Promise.resolve(shotPicture);
    };
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: true,
      url: '',
      fix,
    });
    await flush();
    expect(shot).toBe(false);
    expect(
      h.posts.find((p) => p.type === 'web-tour/suggest')
    ).not.toHaveProperty('picture');
  });

  it("sends an admin's own run its clues at once, then the picture (AB-699)", async () => {
    const h = fakeHost();
    let reads = true;
    let shots = 0;
    h.host.readsFixPictures = () => reads;
    h.host.shootFix = () => {
      shots++;
      return Promise.resolve(shotPicture);
    };
    const c = createPlaybackController(h.host);
    const play = async () => {
      h.posts.length = 0;
      await c.start({ ...parsed(), adminRun: true });
      await c.committed(7, 0, 'https://a.example/home');
      await c.frameReport(7, 0, {
        type: 'wt:found',
        token: h.lastSeek().msg.token as string,
        weak: true,
        url: '',
        fix,
      });
      await flush();
      return h.posts.filter((p) => p.type === 'web-tour/suggest');
    };
    const [clues, shot, ...rest] = await play();
    expect(clues).not.toHaveProperty('picture');
    expect(shot).toEqual({ ...clues, picture: shotPicture });
    expect(shot).not.toHaveProperty('runId');
    expect(rest).toEqual([]);
    reads = false;
    expect(await play()).toEqual([clues]);
    expect(shots).toBe(1);
  });

  describe("a queued picture on an admin's own run (AB-699)", () => {
    const HOME = 'https://a.example/home';
    const setup = async () => {
      const h = fakeHost();
      const shoots: (() => void)[] = [];
      h.host.shootFix = () =>
        new Promise((resolve) => shoots.push(() => resolve(shotPicture)));
      const c = createPlaybackController(h.host);
      await c.start({ ...parsed(), adminRun: true });
      await c.committed(7, 0, HOME);
      const find = (css: string) =>
        c.frameReport(7, 0, {
          type: 'wt:found',
          token: h.lastSeek().msg.token as string,
          weak: true,
          url: '',
          fix: { ...fix, css },
        });
      const pictures = () =>
        h.posts.filter((p) => p.type === 'web-tour/suggest' && p.picture);
      return { h, c, shoots, find, pictures };
    };
    const leave = {
      'the run ended': (c: ReturnType<typeof createPlaybackController>) =>
        c.overlayAction(7, 0, 'exit'),
      'the step moved': (c: ReturnType<typeof createPlaybackController>) =>
        c.overlayAction(7, 0, 'next'),
      'the page changed': (c: ReturnType<typeof createPlaybackController>) =>
        c.historyChanged(7, 0, `${HOME}?tab=2`),
    };

    it('keeps the picture while the admin stays on the step', async () => {
      const { shoots, find, pictures } = await setup();
      await find('button.a');
      await flush();
      shoots[0]();
      await flush();
      expect(pictures()).toHaveLength(1);
    });

    it.each(Object.entries(leave))(
      'drops a picture taken before %s',
      async (_why, go) => {
        const { c, shoots, find, pictures } = await setup();
        await find('button.a');
        await flush();
        expect(shoots).toHaveLength(1);
        await go(c);
        shoots[0]();
        await flush();
        expect(pictures()).toEqual([]);
      }
    );

    it.each(Object.entries(leave))(
      'takes no waiting picture once %s',
      async (_why, go) => {
        const { c, shoots, find, pictures } = await setup();
        await find('button.a');
        await flush();
        await find('button.b');
        await flush();
        await go(c);
        shoots[0]();
        await flush();
        expect(shoots).toHaveLength(1);
        expect(pictures()).toEqual([]);
      }
    );
  });

  it("sends a check's clues alone when the page changed before its picture", async () => {
    const h = fakeHost();
    const shoots: (() => void)[] = [];
    h.host.shootFix = () =>
      new Promise((resolve) => shoots.push(() => resolve(shotPicture)));
    const c = createPlaybackController(h.host);
    await c.start({ ...parsed(), check: true, runId: 'r1' });
    await c.committed(7, 0, 'https://a.example/home');
    for (const css of ['button.a', 'button.b']) {
      await c.frameReport(7, 0, {
        type: 'wt:found',
        token: h.lastSeek().msg.token as string,
        weak: true,
        url: '',
        fix: { ...fix, css },
      });
      await flush();
    }
    await c.historyChanged(7, 0, 'https://a.example/home?tab=2');
    shoots[0]();
    await flush();
    expect(shoots).toHaveLength(1);
    const suggests = h.posts.filter((p) => p.type === 'web-tour/suggest');
    expect(suggests).toHaveLength(2);
    expect(suggests[0]).toHaveProperty('picture');
    expect(suggests[1]).not.toHaveProperty('picture');
  });

  it('posts the clues alone when the picture runs past its deadline, so the check still ends', async () => {
    const h = fakeHost();
    h.host.shootFix = () => new Promise(() => undefined);
    const c = createPlaybackController(h.host);
    await c.start({ ...parsed(), check: true, runId: 'r1' });
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: true,
      url: '',
      fix,
    });
    await flush();
    await c.overlayAction(7, 0, 'exit');
    await flush();
    expect(h.posts.map((p) => p.type)).not.toContain('web-tour/check-end');
    h.timers.forEach((fire) => fire());
    await flush();
    const posted = h.posts.find((p) => p.type === 'web-tour/suggest');
    expect(posted).toMatchObject({ runId: 'r1', locator: fix });
    expect(posted).not.toHaveProperty('picture');
    expect(h.posts.map((p) => p.type)).toContain('web-tour/check-end');
  });

  it('takes no picture when the open editor is too old to read one', async () => {
    const h = fakeHost();
    let shot = false;
    h.host.shootFix = () => {
      shot = true;
      return Promise.resolve(shotPicture);
    };
    h.host.readsFixPictures = () => false;
    const c = createPlaybackController(h.host);
    await c.start({ ...parsed(), check: true, runId: 'r1' });
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: true,
      url: '',
      fix,
    });
    expect(shot).toBe(false);
    expect(h.posts.find((p) => p.type === 'web-tour/suggest')).toMatchObject({
      runId: 'r1',
    });
  });

  it('still posts the fix when the picture fails', async () => {
    const h = fakeHost();
    h.host.shootFix = () => Promise.reject(new Error('tab hidden'));
    const c = createPlaybackController(h.host);
    await c.start({ ...parsed(), check: true, runId: 'r1' });
    await c.committed(7, 0, 'https://a.example/home');
    await c.frameReport(7, 0, {
      type: 'wt:found',
      token: h.lastSeek().msg.token as string,
      weak: true,
      url: '',
      fix,
    });
    await flush();
    const posted = h.posts.find((p) => p.type === 'web-tour/suggest');
    expect(posted).toMatchObject({ runId: 'r1', locator: fix });
    expect(posted).not.toHaveProperty('picture');
  });
});

describe('playback controller, waiting through sign-in (H1-H3)', () => {
  const navigationsTo = (h: ReturnType<typeof fakeHost>, url: string) =>
    h.navigated.filter((n) => n.url === url).length;

  it('arms in the given tab instead of opening one (H5)', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    expect(await c.start(parsed(), 42)).toBe(42);
    expect(h.opened).toEqual([]);
    expect(h.navigated).toEqual([
      { tabId: 42, url: 'https://a.example/home', saved: true },
    ]);
    await c.committed(42, 0, 'https://a.example/home');
    expect(h.lastRender()).toMatchObject({ status: 'seeking', current: 1 });
  });

  it('injects the overlay when the given tab only changes its fragment (H5)', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed(), 42);
    await c.historyChanged(42, 0, 'https://a.example/home');
    expect(h.injected).toContainEqual({ frameIds: [0], overlay: true });
    expect(h.lastRender()).toMatchObject({ status: 'seeking', current: 1 });
  });

  it('waits through a ClassLink redirect chain and starts on the start page', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    for (const url of [
      'https://launchpad.classlink.com/oauth2/v2/auth',
      'https://accounts.google.com/signin',
    ]) {
      await c.committed(7, 0, url);
      expect(h.lastRender()).toMatchObject({
        status: 'armed',
        goStart: false,
      });
    }
    expect(h.posts).toEqual([]);
    expect(h.sent.some((s) => s.msg.type === 'wt:seek')).toBe(false);
    await c.committed(7, 0, 'https://a.example/home');
    expect(h.lastRender()).toMatchObject({ status: 'seeking', current: 1 });
    expect(h.lastSeek().frameId).toBe(0);
    expect(navigationsTo(h, 'https://a.example/home')).toBe(1);
  });

  it('goes to the start page once when sign-in lands on the home page', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const p = parsed();
    p.tour.startUrl = 'https://a.example/course/9';
    await c.start({ ...p, stepIndex: 1 });
    await c.committed(7, 0, 'https://launchpad.classlink.com/sso');
    await c.committed(7, 0, 'https://a.example/home');
    expect(navigationsTo(h, 'https://a.example/course/9')).toBe(2);
    expect(h.lastRender()).toMatchObject({ status: 'armed', goStart: false });
    await c.committed(7, 0, 'https://a.example/course/9');
    expect(h.lastRender()).toMatchObject({ status: 'seeking', current: 2 });
  });

  it('leaves the wait when a wildcard start step loads the site root', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const p = parsed();
    p.tour.startUrl = 'https://a.example/';
    p.tour.steps[0].urlPattern = 'https://a.example/*';
    await c.start({ ...p });
    await c.committed(7, 0, 'https://a.example/');
    expect(h.lastRender()).toMatchObject({ status: 'seeking', current: 1 });
  });

  it('keeps waiting on a same-site sign-in page the start url redirected to', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/users/sign_in');
    expect(h.lastRender()).toMatchObject({ status: 'armed' });
  });

  it('moves pictures one at a time and keeps them on the old tab if a move fails', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const p = parsed();
    p.pictures = {
      a: { mime: 'image/png', data: 'AAAA', w: 1, h: 1 },
      b: { mime: 'image/png', data: 'BBBB', w: 1, h: 1 },
    };
    await c.start(p);
    const saves: number[] = [];
    const save = h.host.save.bind(h.host);
    h.host.save = (e) => {
      saves.push(Object.keys(e).length);
      if (Object.keys(e).some((k) => k.startsWith('wt:pic:9:b')))
        return Promise.reject(new Error('quota'));
      return save(e);
    };
    await c.committed(7, 0, 'https://launchpad.classlink.com/home');
    await expect(
      c.committed(9, 0, 'https://a.example/dashboard')
    ).resolves.toBeUndefined();
    expect(saves.every((n) => n === 1)).toBe(true);
    expect(await c.isPlaying(7)).toBe(true);
    expect(await c.isPlaying(9)).toBe(false);
    expect(h.store.has('wt:pic:7:a')).toBe(true);
    expect(h.store.has('wt:pic:7:b')).toBe(true);
    expect(h.store.has('wt:pic:9:a')).toBe(false);
  });

  it('shows "Go to the start" instead of looping when the site bounces again', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const p = parsed();
    p.tour.startUrl = 'https://a.example/course/9';
    await c.start({ ...p, stepIndex: 1 });
    await c.committed(7, 0, 'https://launchpad.classlink.com/sso');
    await c.committed(7, 0, 'https://a.example/home');
    await c.committed(7, 0, 'https://launchpad.classlink.com/sso');
    await c.committed(7, 0, 'https://a.example/home');
    expect(navigationsTo(h, 'https://a.example/course/9')).toBe(2);
    expect(h.lastRender()).toMatchObject({ status: 'armed', goStart: true });
    await c.overlayAction(7, 0, 'start');
    expect(navigationsTo(h, 'https://a.example/course/9')).toBe(3);
    expect(h.lastRender()).toMatchObject({ status: 'armed', goStart: false });
  });

  it('offers "Go to the start" on a sign-in page of the site itself', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/login');
    expect(h.lastRender()).toMatchObject({ status: 'armed', goStart: true });
    expect(navigationsTo(h, 'https://a.example/home')).toBe(1);
  });

  it('follows a tab LaunchPad opens on the site and tells the first tab', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const p = parsed();
    p.pictures = { b: { mime: 'image/png', data: 'AAAA', w: 10, h: 10 } };
    await c.start(p);
    await c.committed(7, 0, 'https://launchpad.classlink.com/home');
    await c.committed(9, 0, 'https://a.example/dashboard');
    expect(
      h.sent.some(
        (s) =>
          s.msg.type === 'overlay/render' &&
          (s.msg.state as { status: string }).status === 'moved'
      )
    ).toBe(true);
    expect(await c.isPlaying(7)).toBe(false);
    expect(await c.isPlaying(9)).toBe(true);
    expect(h.store.has('wt:pic:9:b')).toBe(true);
    expect(h.store.has('wt:pic:7:b')).toBe(false);
    expect(h.navigated.at(-1)).toMatchObject({
      tabId: 9,
      url: 'https://a.example/home',
    });
    await c.committed(9, 0, 'https://a.example/home');
    expect(h.lastRender()).toMatchObject({ status: 'seeking' });
  });

  it('ignores tabs on other sites and a tab that reaches the site after 10 minutes', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(9, 0, 'https://other.example/');
    expect(await c.isPlaying(9)).toBe(false);
    h.clock.now += ARM_MS;
    await c.committed(10, 0, 'https://a.example/home');
    expect(await c.isPlaying(10)).toBe(false);
  });

  it('stops after 10 minutes without the site, and the page can start it again', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://launchpad.classlink.com/home');
    await c.sweep();
    expect(await c.isPlaying(7)).toBe(true);
    const before = h.backstops();
    h.clock.now += ARM_MS;
    await c.sweep();
    expect(await c.isPlaying(7)).toBe(false);
    expect(h.lastRender()).toMatchObject({ status: 'stopped' });
    expect(h.posts).toContainEqual({
      type: 'web-tour/exit',
      setId: 'set1',
      stepIndex: 0,
    });
    expect(h.backstops()).toBe(before);
  });

  it('keeps waking up while a tour is armed', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    const before = h.backstops();
    await c.sweep();
    expect(h.backstops()).toBe(before + 1);
  });

  it('lets the learner stop an armed tour', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://launchpad.classlink.com/home');
    await c.overlayAction(7, 0, 'exit');
    expect(await c.isPlaying(7)).toBe(false);
    expect(h.posts.map((p) => p.type)).toEqual(['web-tour/exit']);
  });
});

const step = (
  id: string,
  urlPattern: string,
  extra: Partial<ParsedStart['tour']['steps'][number]> = {}
): ParsedStart['tour']['steps'][number] => ({
  id,
  title: id,
  text: `Do ${id}`,
  urlPattern,
  frames: [],
  clues: { role: 'button', name: id },
  action: 'click',
  hasPicture: false,
  ...extra,
});

const message = (id: string): ParsedStart['tour']['steps'][number] => ({
  id,
  title: `Say ${id}`,
  text: `Words for ${id}`,
  urlPattern: '',
  frames: [],
  clues: {},
  action: 'observe',
  hasPicture: false,
  message: true,
});

const flush = () => new Promise((r) => setTimeout(r, 0));

const GEMINI = 'https://gemini.google.com/app';
const CLAUDE = 'https://claude.ai/customize/skills';

const crossSite = (
  steps: ParsedStart['tour']['steps'],
  check = false
): ParsedStart => ({
  version: 1,
  stepIndex: 0,
  pictures: { c1: { mime: 'image/png', data: 'AAAA', w: 10, h: 10 } },
  tour: { id: 'set1', title: 'Make a skill', startUrl: GEMINI, steps },
  ...(check ? { check: true, runId: 'run1' } : {}),
});

const threeSites = () => [
  step('g1', GEMINI),
  step('c1', CLAUDE, { hasPicture: true }),
  step('g2', GEMINI),
];

async function found(
  h: ReturnType<typeof fakeHost>,
  c: ReturnType<typeof createPlaybackController>,
  tabId: number
) {
  const seek = [...h.sent]
    .reverse()
    .find((s) => s.tabId === tabId && s.msg.type === 'wt:seek')!;
  await c.frameReport(tabId, 0, {
    type: 'wt:found',
    token: seek.msg.token as string,
    weak: false,
    url: '',
  });
}

describe('playback across sites (WEB_TOURS_CROSS_SITE.md)', () => {
  it('plays Gemini > Claude > Gemini, opening Claude in a new tab and reusing the first tab on the way back', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(crossSite(threeSites()));
    await c.committed(7, 0, GEMINI);
    await found(h, c, 7);
    await c.frameReport(7, 0, {
      type: 'wt:acted',
      token: h.lastSeek().msg.token as string,
    });
    expect(h.lastRenderIn(7)).toMatchObject({
      status: 'switch',
      go: 'claude.ai',
      current: 2,
    });
    await c.overlayAction(7, 0, 'go');
    expect(h.opened.at(-1)).toBe('about:blank');
    expect(h.navigated.at(-1)).toMatchObject({ tabId: 8, url: CLAUDE });
    expect(h.lastRenderIn(7)).toMatchObject({ status: 'moved' });
    expect(await c.isPlaying(7)).toBe(false);
    expect(h.store.has('wt:pic:8:c1')).toBe(true);
    await c.committed(8, 0, CLAUDE);
    expect(h.lastRenderIn(8)).toMatchObject({ status: 'seeking', current: 2 });
    await found(h, c, 8);
    await c.frameReport(8, 0, {
      type: 'wt:acted',
      token: [...h.sent].reverse().find((s) => s.msg.type === 'wt:seek')!.msg
        .token as string,
    });
    expect(h.lastRenderIn(8)).toMatchObject({
      status: 'switch',
      go: 'gemini.google.com',
    });
    h.tabUrls.set(7, GEMINI);
    const opened = h.opened.length;
    await c.overlayAction(8, 0, 'go');
    await flush();
    expect(h.opened.length).toBe(opened);
    expect(h.focused).toEqual([7]);
    expect(h.navigated.at(-1)).toMatchObject({ tabId: 8, url: CLAUDE });
    expect(h.lastRenderIn(8)).toMatchObject({ status: 'moved' });
    expect(h.lastRenderIn(7)).toMatchObject({ status: 'seeking', current: 3 });
    expect(await c.isPlaying(7)).toBe(true);
  });

  it('navigates the reused tab when its page no longer matches', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(
      crossSite([
        step('g1', GEMINI),
        step('c1', CLAUDE),
        step('g2', 'https://gemini.google.com/gems/*'),
      ])
    );
    await c.committed(7, 0, GEMINI);
    await c.overlayAction(7, 0, 'next');
    await c.overlayAction(7, 0, 'go');
    await c.committed(8, 0, CLAUDE);
    await c.overlayAction(8, 0, 'next');
    h.tabUrls.set(7, GEMINI);
    await c.overlayAction(8, 0, 'go');
    expect(h.focused).toEqual([7]);
    expect(h.navigated.at(-1)).toMatchObject({
      tabId: 7,
      url: 'https://gemini.google.com/gems',
    });
  });

  it("opens a new tab when the run's old tab on that site was closed", async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(crossSite(threeSites()));
    await c.committed(7, 0, GEMINI);
    await c.overlayAction(7, 0, 'next');
    await c.overlayAction(7, 0, 'go');
    await c.committed(8, 0, CLAUDE);
    await c.overlayAction(8, 0, 'next');
    await c.overlayAction(8, 0, 'go');
    expect(h.navigated.at(-1)).toMatchObject({ tabId: 9, url: GEMINI });
  });

  it("follows a tab the learner opens on the next step's site", async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(crossSite(threeSites()));
    await c.committed(7, 0, GEMINI);
    await c.overlayAction(7, 0, 'next');
    expect(h.lastRenderIn(7)).toMatchObject({ status: 'switch' });
    await c.committed(9, 0, 'https://claude.ai/new');
    expect(await c.isPlaying(9)).toBe(true);
    expect(await c.isPlaying(7)).toBe(false);
    expect(h.lastRenderIn(7)).toMatchObject({ status: 'moved' });
    expect(h.store.has('wt:pic:9:c1')).toBe(true);
    expect(h.lastRenderIn(9)).toMatchObject({
      status: 'wrong-page',
      current: 2,
    });
  });

  it("ignores a tab opened on a site that is not the next step's", async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(crossSite(threeSites()));
    await c.committed(7, 0, GEMINI);
    await c.overlayAction(7, 0, 'next');
    await c.committed(9, 0, 'https://www.google.com/search?q=claude');
    expect(await c.isPlaying(9)).toBe(false);
    expect(await c.isPlaying(7)).toBe(true);
    const h2 = fakeHost();
    const c2 = createPlaybackController(h2.host);
    await c2.start(crossSite(threeSites()));
    await c2.committed(7, 0, GEMINI);
    await c2.committed(9, 0, CLAUDE);
    expect(await c2.isPlaying(9)).toBe(false);
  });

  it("shows a message at the start once the first targeted step's site loads", async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(crossSite([message('m0'), step('g1', GEMINI)]));
    expect(h.navigated.at(-1)).toMatchObject({ url: GEMINI });
    await c.committed(7, 0, 'https://accounts.google.com/signin');
    expect(h.lastRenderIn(7)).toMatchObject({ status: 'armed' });
    await c.committed(7, 0, GEMINI);
    expect(h.lastRenderIn(7)).toMatchObject({
      status: 'shown',
      message: true,
      title: 'Say m0',
      targetHere: false,
      current: 1,
    });
    expect(h.lastRenderIn(7)).not.toHaveProperty('go');
    expect(h.sent.filter((s) => s.msg.type === 'wt:seek')).toHaveLength(0);
    await c.overlayAction(7, 0, 'next');
    expect(h.lastRenderIn(7)).toMatchObject({ status: 'seeking', current: 2 });
  });

  it('shows a message in the middle on any page and at the end before done', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(
      crossSite([
        step('g1', GEMINI),
        message('m1'),
        step('g2', GEMINI),
        message('m2'),
      ])
    );
    await c.committed(7, 0, GEMINI);
    await c.overlayAction(7, 0, 'next');
    expect(h.lastRenderIn(7)).toMatchObject({
      status: 'shown',
      message: true,
      current: 2,
    });
    await c.historyChanged(7, 0, 'https://gemini.google.com/settings');
    expect(h.lastRenderIn(7)).toMatchObject({ status: 'shown', message: true });
    await c.overlayAction(7, 0, 'next');
    await c.historyChanged(7, 0, GEMINI);
    expect(h.lastRenderIn(7)).toMatchObject({ status: 'seeking', current: 3 });
    await c.overlayAction(7, 0, 'next');
    expect(h.lastRenderIn(7)).toMatchObject({
      status: 'shown',
      message: true,
      current: 4,
    });
    await c.overlayAction(7, 0, 'next');
    expect(h.lastRenderIn(7)).toMatchObject({ status: 'done' });
    expect(h.posts.map((p) => p.type)).toContain('web-tour/done');
    await c.historyChanged(7, 0, 'https://gemini.google.com/elsewhere');
    expect(await c.isPlaying(7)).toBe(false);
  });

  it('puts Go on a message right before a switch, and one click makes the switch', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(
      crossSite([
        step('g1', GEMINI),
        message('m1'),
        message('m2'),
        step('c1', CLAUDE),
      ])
    );
    await c.committed(7, 0, GEMINI);
    await c.overlayAction(7, 0, 'next');
    expect(h.lastRenderIn(7)).toMatchObject({ message: true, current: 2 });
    expect(h.lastRenderIn(7)).not.toHaveProperty('go');
    await c.overlayAction(7, 0, 'next');
    expect(h.lastRenderIn(7)).toMatchObject({
      message: true,
      current: 3,
      go: 'claude.ai',
    });
    await c.overlayAction(7, 0, 'go');
    expect(h.navigated.at(-1)).toMatchObject({ tabId: 8, url: CLAUDE });
    await c.committed(8, 0, CLAUDE);
    expect(h.lastRenderIn(8)).toMatchObject({ status: 'seeking', current: 4 });
  });

  it('crosses sites by itself in a check run and passes message steps as found', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(
      crossSite([step('g1', GEMINI), message('m1'), step('c1', CLAUDE)], true)
    );
    await c.committed(7, 0, GEMINI);
    await found(h, c, 7);
    await c.overlayAction(7, 0, 'next');
    expect(h.posts).toContainEqual(
      expect.objectContaining({
        type: 'web-tour/check-step',
        stepId: 'm1',
        result: 'found',
      })
    );
    await c.overlayAction(7, 0, 'next');
    expect(h.navigated.at(-1)).toMatchObject({ tabId: 8, url: CLAUDE });
    await c.committed(8, 0, CLAUDE);
    await found(h, c, 8);
    expect(h.posts).toContainEqual(
      expect.objectContaining({
        type: 'web-tour/check-step',
        stepId: 'c1',
        result: 'found',
      })
    );
    expect(h.posts.filter((p) => p.type.startsWith('web-tour/step'))).toEqual(
      []
    );
  });

  it('keeps a stray site a wrong page in a one-site tour', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(parsed());
    await c.committed(7, 0, 'https://a.example/home');
    await c.historyChanged(7, 0, 'https://elsewhere.example/x');
    expect(h.lastRenderIn(7)).toMatchObject({ status: 'wrong-page' });
    expect(h.lastRenderIn(7)).not.toHaveProperty('go');
  });

  it('crosses once when a check run presses Go on the message before a switch', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(
      crossSite([step('g1', GEMINI), message('m1'), step('c1', CLAUDE)], true)
    );
    await c.committed(7, 0, GEMINI);
    await c.overlayAction(7, 0, 'next');
    expect(h.lastRenderIn(7)).toMatchObject({ message: true, go: 'claude.ai' });
    const opened = h.opened.length;
    await c.overlayAction(7, 0, 'go');
    expect(h.opened.length).toBe(opened + 1);
    expect(await c.isPlaying(8)).toBe(true);
    expect(await c.isPlaying(9)).toBe(false);
  });

  it('shows a message that follows a step whose action loaded the next page', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(
      crossSite([
        step('g1', GEMINI),
        message('m1'),
        step('g2', 'https://gemini.google.com/gems/*'),
      ])
    );
    await c.committed(7, 0, GEMINI);
    await found(h, c, 7);
    await c.committed(7, 0, 'https://gemini.google.com/gems/123');
    expect(h.lastRenderIn(7)).toMatchObject({
      status: 'shown',
      message: true,
      current: 2,
    });
  });

  it('shows a message after a link that crossed to the next site in the same tab', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(
      crossSite([step('g1', GEMINI), message('m1'), step('c1', CLAUDE)])
    );
    await c.committed(7, 0, GEMINI);
    await found(h, c, 7);
    await c.committed(7, 0, CLAUDE);
    expect(h.lastRenderIn(7)).toMatchObject({ message: true, current: 2 });
    expect(h.lastRenderIn(7)).not.toHaveProperty('go');
    await c.overlayAction(7, 0, 'next');
    expect(h.lastRenderIn(7)).toMatchObject({ status: 'seeking', current: 3 });
  });

  it('keeps wandering onto a later site a wrong page before the switch', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(
      crossSite([
        step('g1', GEMINI),
        step('g2', 'https://gemini.google.com/gems'),
        step('c1', CLAUDE),
      ])
    );
    await c.committed(7, 0, GEMINI);
    await c.historyChanged(7, 0, 'https://claude.ai/new');
    expect(h.lastRenderIn(7)).toMatchObject({
      status: 'wrong-page',
      current: 1,
    });
  });

  it('offers Go back across a switch on Back', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(crossSite(threeSites()));
    await c.committed(7, 0, GEMINI);
    await c.overlayAction(7, 0, 'next');
    await c.overlayAction(7, 0, 'go');
    await c.committed(8, 0, CLAUDE);
    await c.overlayAction(8, 0, 'back');
    expect(h.lastRenderIn(8)).toMatchObject({
      status: 'switch',
      go: 'gemini.google.com',
      current: 1,
    });
  });

  it('keeps a wrong page when the next site has no address Go can open', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(
      crossSite([step('g1', GEMINI), step('w1', 'https://*.example.com/x')])
    );
    await c.committed(7, 0, GEMINI);
    await c.overlayAction(7, 0, 'next');
    expect(h.lastRenderIn(7)).toMatchObject({ status: 'wrong-page' });
    expect(h.lastRenderIn(7)).not.toHaveProperty('go');
  });

  it('offers Go to a site whose host has an underscore', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(
      crossSite([
        step('g1', GEMINI),
        step('u1', 'https://my_lms.example.org/home'),
      ])
    );
    await c.committed(7, 0, GEMINI);
    await c.overlayAction(7, 0, 'next');
    expect(h.lastRenderIn(7)).toMatchObject({
      status: 'switch',
      go: 'my_lms.example.org',
    });
  });

  it('never moves an armed run to a tab on a later site', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start({
      ...crossSite([step('g1', GEMINI), message('m1'), step('c1', CLAUDE)]),
      stepIndex: 1,
    });
    h.clock.now += ARM_MS + 1;
    await c.committed(9, 0, CLAUDE);
    expect(await c.isPlaying(9)).toBe(false);
  });
});

describe('start page and step page', () => {
  const VIDS = 'https://docs.google.com/videos/d/*/edit';
  const NEW_VIDEO = 'https://docs.google.com/videos/d/abc123/edit';

  it('opens a start page on another host and plays once it redirects to the first step', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const p = crossSite([step('v1', VIDS), step('v2', VIDS)]);
    await c.start({ ...p, tour: { ...p.tour, startUrl: 'https://vids.new/' } });
    expect(h.navigated.at(-1)?.url).toBe('https://vids.new/');
    await c.committed(7, 0, NEW_VIDEO);
    expect(h.lastRenderIn(7)).toMatchObject({ status: 'seeking', current: 1 });
  });

  it('offers Go to the start on the first step site after sign-in, without reopening the start page', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const p = crossSite([step('v1', VIDS)]);
    await c.start({ ...p, tour: { ...p.tour, startUrl: 'https://vids.new/' } });
    await c.committed(7, 0, 'https://docs.google.com/videos/u/0/');
    expect(h.lastRenderIn(7)).toMatchObject({
      status: 'armed',
      goStart: true,
    });
    expect(
      h.navigated.filter((n) => n.url === 'https://vids.new/').length
    ).toBe(1);
  });

  it('opens a step page with Go instead of the guessed address', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    await c.start(
      crossSite([
        step('g1', GEMINI),
        step('v1', VIDS, { openUrl: 'https://vids.new/' }),
      ])
    );
    await c.committed(7, 0, GEMINI);
    await found(h, c, 7);
    await c.frameReport(7, 0, {
      type: 'wt:acted',
      token: h.lastSeek().msg.token as string,
    });
    expect(h.lastRenderIn(7)).toMatchObject({
      status: 'switch',
      go: 'docs.google.com',
    });
    await c.overlayAction(7, 0, 'go');
    expect(h.navigated.at(-1)).toMatchObject({
      tabId: 8,
      url: 'https://vids.new/',
    });
    await c.committed(8, 0, NEW_VIDEO);
    expect(h.lastRenderIn(8)).toMatchObject({ status: 'seeking', current: 2 });
  });

  it('opens a later step page when a start begins on that step', async () => {
    const h = fakeHost();
    const c = createPlaybackController(h.host);
    const p = crossSite([
      step('g1', GEMINI),
      step('v1', VIDS, { openUrl: 'https://vids.new/' }),
    ]);
    await c.start({ ...p, stepIndex: 1 });
    expect(h.navigated.at(-1)?.url).toBe('https://vids.new/');
  });
});
