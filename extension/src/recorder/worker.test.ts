import { beforeEach, describe, expect, it, vi } from 'vitest';

const TAB_URL = 'https://orono.schoology.com/course/123456/materials';

const profile = vi.hoisted(() => ({ value: 'staff' }));
const panel = vi.hoisted(() => ({ open: true }));
vi.mock('../profile', () => ({
  getChromeProfile: () => Promise.resolve(profile.value),
}));

const fixStep = vi.hoisted(() => ({ failNext: false }));
vi.mock('./fixStep', () => ({
  fixStepOf: (c: {
    id: string;
    urlPattern: string;
    action: string;
    locator: unknown;
  }) => {
    if (fixStep.failNext) {
      fixStep.failNext = false;
      return Promise.reject(new Error('no step'));
    }
    return Promise.resolve({
      id: c.id,
      urlPattern: c.urlPattern,
      action: c.action,
      locator: c.locator,
    });
  },
}));

type Listener = (...args: unknown[]) => unknown;

const ID = 'ext-id';
const PANEL_URL = `chrome-extension://${ID}/sidepanel/index.html`;

const setup = async () => {
  vi.resetModules();
  const store: Record<string, unknown> = {};
  const local: Record<string, unknown> = {};
  const onMessage: Listener[] = [];
  const panelMessages: unknown[] = [];
  const chromeFake = {
    runtime: {
      id: ID,
      getURL: (p: string) => `chrome-extension://${ID}/${p}`,
      onMessage: { addListener: (fn: Listener) => onMessage.push(fn) },
      onConnect: { addListener: vi.fn() },
      ContextType: { SIDE_PANEL: 'SIDE_PANEL' },
      getContexts: () => Promise.resolve(panel.open ? [{}] : []),
      sendMessage: vi.fn((msg: unknown) => {
        panelMessages.push(msg);
        return Promise.resolve();
      }),
    },
    storage: {
      session: {
        get: (key: string) => Promise.resolve({ [key]: store[key] }),
        set: (o: Record<string, unknown>) => {
          Object.assign(store, o);
          return Promise.resolve();
        },
        remove: (key: string | string[]) => {
          for (const k of [key].flat()) delete store[k];
          return Promise.resolve();
        },
      },
      local: {
        get: (key: string) => Promise.resolve({ [key]: local[key] }),
      },
    },
    sidePanel: { setPanelBehavior: () => Promise.resolve() },
    tabs: {
      get: vi.fn(() =>
        Promise.resolve({
          id: 7,
          windowId: 1,
          active: true,
          url: TAB_URL,
        })
      ),
      sendMessage: vi.fn((..._args: unknown[]) =>
        Promise.resolve<unknown>(true)
      ),
      captureVisibleTab: vi.fn(() =>
        Promise.resolve('data:image/png;base64,AAAA')
      ),
      create: vi.fn((o: { url: string }) =>
        Promise.resolve({ id: 21, windowId: 3, active: true, url: o.url })
      ),
      update: vi.fn((id: number, o: { url?: string }) =>
        Promise.resolve({
          id,
          windowId: id === 4 ? 1 : 3,
          active: true,
          url: o.url ?? TAB_URL,
        })
      ),
      onRemoved: { addListener: vi.fn() },
    },
    windows: { update: vi.fn(() => Promise.resolve({})) },
    scripting: { executeScript: vi.fn(() => Promise.resolve([])) },
    webNavigation: {
      getAllFrames: vi.fn(
        (): Promise<
          { frameId: number; parentFrameId: number; url: string }[]
        > => Promise.resolve([])
      ),
      onDOMContentLoaded: { addListener: vi.fn() },
    },
  };
  (globalThis as { chrome?: unknown }).chrome = chromeFake;
  const worker = await import('./worker');
  worker.installRecorder();
  const send = (msg: unknown, sender: Record<string, unknown>) =>
    new Promise((resolve) => {
      const handled = onMessage[0](msg, { id: ID, ...sender }, resolve);
      if (handled !== true) setTimeout(() => resolve('no reply'), 0);
    });
  return { worker, chromeFake, store, local, send, panelMessages };
};

const click = {
  type: 'rec/click',
  target: {
    action: 'click',
    locator: { role: 'link', name: 'Materials' },
    rect: { x: 10, y: 10, width: 50, height: 20 },
    viewport: { w: 1000, h: 800 },
  },
};

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  profile.value = 'staff';
  panel.open = true;
});

describe('recorder worker', () => {
  it('starts recording only from the side panel', async () => {
    const { send, chromeFake } = await setup();
    expect(
      await send(
        { type: 'rec/start', tabId: 7 },
        { tab: { id: 7, url: TAB_URL }, frameId: 0 }
      )
    ).toBe('no reply');
    expect(
      await send(
        { type: 'rec/start', tabId: 7 },
        { url: `chrome-extension://${ID}/other.html` }
      )
    ).toBe('no reply');
    expect(chromeFake.scripting.executeScript).not.toHaveBeenCalled();
    expect(
      await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL })
    ).toBe(true);
    expect(chromeFake.scripting.executeScript).toHaveBeenCalledTimes(2);
  });

  it('refuses to record on a profile that is not staff', async () => {
    profile.value = 'other';
    const { send, chromeFake } = await setup();
    expect(
      await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL })
    ).toBe(false);
    expect(chromeFake.scripting.executeScript).not.toHaveBeenCalled();
  });

  it('captures clicks only from the tab being recorded', async () => {
    const { send, chromeFake, panelMessages } = await setup();
    await send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 });
    await flush();
    expect(chromeFake.tabs.captureVisibleTab).not.toHaveBeenCalled();
    await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL });
    await send(click, { tab: { id: 8, url: TAB_URL }, frameId: 0 });
    await flush();
    expect(chromeFake.tabs.captureVisibleTab).not.toHaveBeenCalled();
    await send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 });
    await vi.waitFor(() =>
      expect(
        panelMessages.some(
          (m) => (m as { type: string }).type === 'rec/captured'
        )
      ).toBe(true)
    );
    const captured = panelMessages.find(
      (m) => (m as { type: string }).type === 'rec/captured'
    ) as { capture: { urlPattern: string } };
    expect(captured.capture.urlPattern).toBe(
      'https://orono.schoology.com/course/*/materials'
    );
  });

  it('answers a click once its picture is taken, so the page gets the press after it', async () => {
    const { send, chromeFake } = await setup();
    expect(
      await send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 })
    ).toBe(true);
    await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL });
    let shotTaken = false;
    chromeFake.tabs.captureVisibleTab.mockImplementation(() => {
      shotTaken = true;
      return Promise.resolve('data:image/png;base64,AAAA');
    });
    const answered = send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 });
    expect(await answered).toBe(true);
    expect(shotTaken).toBe(true);
  });

  it('stops recording when no side panel is open', async () => {
    const { send, chromeFake, store } = await setup();
    await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL });
    panel.open = false;
    await send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 });
    await vi.waitFor(() => expect(store['recorder.tabId']).toBeUndefined());
    expect(chromeFake.tabs.captureVisibleTab).not.toHaveBeenCalled();
  });

  it('keeps the clicked page and takes no picture once the tab has moved on', async () => {
    const { send, chromeFake, panelMessages } = await setup();
    await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL });
    chromeFake.tabs.get.mockResolvedValue({
      id: 7,
      windowId: 1,
      active: true,
      url: 'https://orono.schoology.com/home',
    });
    await send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 });
    await vi.waitFor(() => expect(panelMessages.length).toBeGreaterThan(1));
    expect(chromeFake.tabs.captureVisibleTab).not.toHaveBeenCalled();
    const captured = panelMessages.find(
      (m) => (m as { type: string }).type === 'rec/captured'
    ) as { capture: { screenshot: unknown; urlPattern: string } };
    expect(captured.capture.screenshot).toBeNull();
    expect(captured.capture.urlPattern).toBe(
      'https://orono.schoology.com/course/*/materials'
    );
  });

  it('takes no picture of a tab that is not showing', async () => {
    const { send, chromeFake, panelMessages } = await setup();
    await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL });
    chromeFake.tabs.get.mockResolvedValue({
      id: 7,
      windowId: 1,
      active: false,
      url: 'https://orono.schoology.com/home',
    });
    await send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 });
    await vi.waitFor(() => expect(panelMessages.length).toBeGreaterThan(1));
    expect(chromeFake.tabs.captureVisibleTab).not.toHaveBeenCalled();
    const captured = panelMessages.find(
      (m) => (m as { type: string }).type === 'rec/captured'
    ) as { capture: { screenshot: unknown } };
    expect(captured.capture.screenshot).toBeNull();
  });

  it('drops malformed clicks', async () => {
    const { send, chromeFake } = await setup();
    await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL });
    await send(
      {
        ...click,
        target: { ...click.target, locator: { name: 'x'.repeat(500) } },
      },
      { tab: { id: 7, url: TAB_URL }, frameId: 0 }
    );
    await flush();
    expect(chromeFake.tabs.captureVisibleTab).not.toHaveBeenCalled();
  });

  it('sends steps only to an attached tour and keeps them until acknowledged', async () => {
    const { worker, send, store } = await setup();
    const step = {
      id: 'step-1',
      urlPattern: 'https://orono.schoology.com/home',
      action: 'click',
      locator: { name: 'Courses' },
    };
    expect(
      await send(
        { type: 'rec/send', setId: 't1', steps: [step] },
        { url: PANEL_URL }
      )
    ).toBe(false);

    const handlers: Listener[] = [];
    const posted: unknown[] = [];
    const port = {
      postMessage: (m: unknown) => posted.push(m),
      disconnect: vi.fn(),
      onMessage: { addListener: (fn: Listener) => handlers.push(fn) },
      onDisconnect: { addListener: vi.fn() },
    };
    worker.handleRecorderPort(port as unknown as chrome.runtime.Port);
    handlers[0]({
      type: 'recorder/attach',
      setId: 't1',
      title: 'Tour',
      extra: 1,
    });
    await flush();
    expect(posted).toEqual([]);
    handlers[0]({ type: 'recorder/attach', setId: 't1', title: 'Tour' });
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(
      await send(
        { type: 'rec/send', setId: 't1', steps: [step] },
        { url: PANEL_URL }
      )
    ).toBe(true);
    expect(posted[1]).toEqual({ type: 'recorder/step', setId: 't1', step });
    expect(
      (store['recorder.outbox'] as Record<string, unknown[]>).t1
    ).toHaveLength(1);
    handlers[0]({ type: 'recorder/ack', setId: 't1', stepId: 'step-1' });
    await vi.waitFor(() => expect(store['recorder.outbox']).toEqual({}));
  });

  it('sends the newer clues only to an editor that said it reviews them', async () => {
    const { worker, send } = await setup();
    const step = {
      id: 'step-1',
      urlPattern: 'https://orono.schoology.com/home',
      action: 'click',
      locator: {
        name: 'Courses',
        heading: 'Home',
        pageTitle: 'Home | Schoology',
        attrs: { href: '/courses' },
      },
    };
    const open = (hello: boolean) => {
      const handlers: Listener[] = [];
      const posted: unknown[] = [];
      const port = {
        postMessage: (m: unknown) => posted.push(m),
        disconnect: vi.fn(),
        onMessage: { addListener: (fn: Listener) => handlers.push(fn) },
        onDisconnect: { addListener: vi.fn() },
      };
      worker.handleRecorderPort(port as unknown as chrome.runtime.Port);
      if (hello)
        handlers[0]({ type: 'recorder/hello', setId: 't1', protocol: 4 });
      handlers[0]({ type: 'recorder/attach', setId: 't1', title: 'Tour' });
      return posted;
    };
    const current = open(true);
    const old = open(false);
    await vi.waitFor(() => expect(old).toHaveLength(1));
    await send(
      { type: 'rec/send', setId: 't1', steps: [step] },
      { url: PANEL_URL }
    );
    expect(current[1]).toEqual({ type: 'recorder/step', setId: 't1', step });
    expect(old[1]).toEqual({
      type: 'recorder/step',
      setId: 't1',
      step: { ...step, locator: { name: 'Courses' } },
    });
  });

  it('fixes a step SpartBoard asked about with one click, under the step id', async () => {
    const { worker, send, store } = await setup();
    const handlers: Listener[] = [];
    const posted: unknown[] = [];
    const port = {
      postMessage: (m: unknown) => posted.push(m),
      disconnect: vi.fn(),
      onMessage: { addListener: (fn: Listener) => handlers.push(fn) },
      onDisconnect: { addListener: vi.fn() },
    };
    worker.handleRecorderPort(port as unknown as chrome.runtime.Port);
    handlers[0]({ type: 'recorder/attach', setId: 't1', title: 'Tour' });
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    handlers[0]({ type: 'recorder/repick', setId: 't1', stepId: 's2' });
    await vi.waitFor(() =>
      expect(store['recorder.pick']).toEqual({ setId: 't1', stepId: 's2' })
    );
    expect(
      (
        (await send({ type: 'rec/status' }, { url: PANEL_URL })) as {
          pick: unknown;
        }
      ).pick
    ).toEqual({ setId: 't1', stepId: 's2', title: 'Tour' });

    await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL });
    await send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 });
    await vi.waitFor(() => expect(store['recorder.tabId']).toBeUndefined());

    const step = {
      id: 'new-capture',
      urlPattern: 'https://orono.schoology.com/home',
      action: 'click',
      locator: { role: 'link', name: 'Courses' },
      tip: 'dropped',
    };
    expect(
      await send(
        { type: 'rec/sendFix', setId: 't1', stepId: 's9', step },
        { url: PANEL_URL }
      )
    ).toBe(false);
    expect(
      await send(
        { type: 'rec/sendFix', setId: 't1', stepId: 's2', step },
        { url: PANEL_URL }
      )
    ).toBe(true);
    const { tip: _tip, ...fixed } = { ...step, id: 's2' };
    expect(posted.at(-1)).toEqual({
      type: 'recorder/repicked',
      setId: 't1',
      step: fixed,
    });
    expect(store['recorder.pick']).toBeUndefined();
    handlers[0]({ type: 'recorder/ack', setId: 't1', stepId: 's2' });
    await vi.waitFor(() => expect(store['recorder.fixes']).toEqual({}));
  });

  it('drops a fix request when its tour closes, so later recording keeps going', async () => {
    const { worker, send, store, chromeFake } = await setup();
    const handlers: Listener[] = [];
    const closers: Listener[] = [];
    const port = {
      postMessage: vi.fn(),
      disconnect: vi.fn(),
      onMessage: { addListener: (fn: Listener) => handlers.push(fn) },
      onDisconnect: { addListener: (fn: Listener) => closers.push(fn) },
    };
    worker.handleRecorderPort(port as unknown as chrome.runtime.Port);
    handlers[0]({ type: 'recorder/attach', setId: 't1', title: 'Tour' });
    await vi.waitFor(() => expect(port.postMessage).toHaveBeenCalled());
    handlers[0]({ type: 'recorder/repick', setId: 't1', stepId: 's2' });
    await vi.waitFor(() => expect(store['recorder.pick']).toBeDefined());
    closers[0]();
    await vi.waitFor(() => expect(store['recorder.pick']).toBeUndefined());
    await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL });
    await send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 });
    await send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 });
    await vi.waitFor(() =>
      expect(chromeFake.tabs.captureVisibleTab).toHaveBeenCalledTimes(2)
    );
    await flush();
    expect(store['recorder.tabId']).toBe(7);
  });

  it('blurs the page with the saved settings before the picture and lifts it after', async () => {
    const { send, chromeFake, local } = await setup();
    local['recorder.blur'] = { emails: false, tableRows: true };
    const order: string[] = [];
    const shoots: unknown[] = [];
    chromeFake.tabs.sendMessage.mockImplementation(
      (_tab: unknown, m: unknown) => {
        const msg = m as { type: string };
        order.push(msg.type);
        if (msg.type === 'rec/shoot') shoots.push(m);
        return Promise.resolve(true);
      }
    );
    chromeFake.tabs.captureVisibleTab.mockImplementation(() => {
      order.push('capture');
      return Promise.resolve('data:image/png;base64,AAAA');
    });
    await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL });
    await send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 });
    await vi.waitFor(() => expect(order).toContain('rec/shot'));
    expect(order).toEqual(['rec/shoot', 'capture', 'rec/shot']);
    expect(shoots[0]).toEqual({
      type: 'rec/shoot',
      blur: {
        emails: false,
        ids: true,
        lastFirst: true,
        fields: true,
        tableRows: true,
        images: false,
      },
      picks: [],
    });
  });

  it('takes no picture when the page could not be blurred', async () => {
    const { send, chromeFake, panelMessages } = await setup();
    chromeFake.tabs.sendMessage.mockImplementation(() =>
      Promise.reject(new Error('no receiver'))
    );
    await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL });
    await send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 });
    await vi.waitFor(() =>
      expect(
        panelMessages.some(
          (m) => (m as { type: string }).type === 'rec/captured'
        )
      ).toBe(true)
    );
    expect(chromeFake.tabs.captureVisibleTab).not.toHaveBeenCalled();
    const captured = panelMessages.find(
      (m) => (m as { type: string }).type === 'rec/captured'
    ) as { capture: { screenshot: unknown } };
    expect(captured.capture.screenshot).toBeNull();
  });

  it('remembers Click to blur picks for the page during one recording only', async () => {
    const { send, chromeFake, store } = await setup();
    const frameSender = {
      tab: { id: 7, url: TAB_URL },
      frameId: 0,
      url: TAB_URL,
    };
    const pick = { type: 'rec/blurPick', selector: '#grades', on: true };
    expect(
      await send({ type: 'rec/setBlurPicking', on: true }, { url: PANEL_URL })
    ).toBe(false);
    await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL });
    await send(pick, frameSender);
    await flush();
    expect(store['recorder.blurPicks']).toBeUndefined();
    expect(
      await send({ type: 'rec/setBlurPicking', on: true }, { url: PANEL_URL })
    ).toBe(true);
    expect(
      (
        (await send({ type: 'rec/status' }, { url: PANEL_URL })) as {
          blurPicking: boolean;
        }
      ).blurPicking
    ).toBe(true);
    await send(pick, frameSender);
    await vi.waitFor(() =>
      expect(store['recorder.blurPicks']).toEqual({
        'https://orono.schoology.com/course/*/materials': ['#grades'],
      })
    );
    const shoots: unknown[] = [];
    chromeFake.tabs.sendMessage.mockImplementation(
      (_tab: unknown, m: unknown) => {
        if ((m as { type: string }).type === 'rec/shoot') shoots.push(m);
        return Promise.resolve(true);
      }
    );
    await send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 });
    await vi.waitFor(() => expect(shoots).toHaveLength(1));
    expect((shoots[0] as { picks: string[] }).picks).toEqual(['#grades']);
    await send({ type: 'rec/stop' }, { url: PANEL_URL });
    expect(store['recorder.blurPicks']).toBeUndefined();
    expect(store['recorder.blurPicking']).toBeUndefined();
  });

  describe('frames that could not blur themselves', () => {
    const FRAMES = [
      { frameId: 0, parentFrameId: -1, url: TAB_URL },
      { frameId: 3, parentFrameId: 0, url: 'https://ads.example/a' },
      { frameId: 5, parentFrameId: 0, url: 'https://roster.example/r' },
      { frameId: 9, parentFrameId: 5, url: 'https://inner.example/i' },
    ];
    const run = async (coverReply: unknown) => {
      const ctx = await setup();
      ctx.chromeFake.webNavigation.getAllFrames.mockResolvedValue(FRAMES);
      const covers: unknown[] = [];
      ctx.chromeFake.tabs.sendMessage.mockImplementation(
        (_tab: unknown, m: unknown, opts: unknown) => {
          const msg = m as { type: string };
          const { frameId } = opts as { frameId: number };
          if (msg.type === 'rec/cover') {
            covers.push(m);
            return Promise.resolve(coverReply);
          }
          if (frameId === 3 || frameId === 9)
            return Promise.reject(new Error('no receiver'));
          return Promise.resolve(true);
        }
      );
      await ctx.send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL });
      await ctx.send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 });
      await vi.waitFor(() =>
        expect(
          ctx.panelMessages.some(
            (m) => (m as { type: string }).type === 'rec/captured'
          )
        ).toBe(true)
      );
      return { ...ctx, covers };
    };

    it('blurs each one from the top frame, by its top-level frame, before the picture', async () => {
      const { chromeFake, covers } = await run(true);
      expect(covers).toEqual([
        {
          type: 'rec/cover',
          frames: [
            { url: 'https://ads.example/a', index: 0 },
            { url: 'https://roster.example/r', index: 1 },
          ],
        },
      ]);
      expect(chromeFake.tabs.captureVisibleTab).toHaveBeenCalledOnce();
    });

    it('takes no picture when the top frame cannot cover them', async () => {
      const { chromeFake, panelMessages } = await run(false);
      expect(chromeFake.tabs.captureVisibleTab).not.toHaveBeenCalled();
      const captured = panelMessages.find(
        (m) => (m as { type: string }).type === 'rec/captured'
      ) as { capture: { screenshot: unknown } };
      expect(captured.capture.screenshot).toBeNull();
    });
  });

  it('drops the picture when another tab shows up before or during capture', async () => {
    const { send, chromeFake, panelMessages } = await setup();
    await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL });
    const shown = { id: 7, windowId: 1, active: true, url: TAB_URL };
    chromeFake.tabs.get
      .mockResolvedValueOnce(shown)
      .mockResolvedValueOnce(shown)
      .mockResolvedValue({ ...shown, active: false });
    await send(click, { tab: { id: 7, url: TAB_URL }, frameId: 0 });
    await vi.waitFor(() =>
      expect(
        panelMessages.some(
          (m) => (m as { type: string }).type === 'rec/captured'
        )
      ).toBe(true)
    );
    expect(chromeFake.tabs.captureVisibleTab).toHaveBeenCalledOnce();
    const captured = panelMessages.find(
      (m) => (m as { type: string }).type === 'rec/captured'
    ) as { capture: { screenshot: unknown } };
    expect(captured.capture.screenshot).toBeNull();
  });

  it('turns Click to blur off when SpartBoard asks to fix a step', async () => {
    const { worker, send, store } = await setup();
    const handlers: Listener[] = [];
    const port = {
      postMessage: vi.fn(),
      disconnect: vi.fn(),
      onMessage: { addListener: (fn: Listener) => handlers.push(fn) },
      onDisconnect: { addListener: vi.fn() },
    };
    worker.handleRecorderPort(port as unknown as chrome.runtime.Port);
    handlers[0]({ type: 'recorder/attach', setId: 't1', title: 'Tour' });
    await vi.waitFor(() => expect(port.postMessage).toHaveBeenCalled());
    await send({ type: 'rec/start', tabId: 7 }, { url: PANEL_URL });
    await send({ type: 'rec/setBlurPicking', on: true }, { url: PANEL_URL });
    expect(store['recorder.blurPicking']).toBe(true);
    handlers[0]({ type: 'recorder/repick', setId: 't1', stepId: 's2' });
    await vi.waitFor(() => expect(store['recorder.blurPicking']).toBe(false));
  });

  it('closes a recorder port when the profile is not staff', async () => {
    profile.value = 'other';
    const { worker } = await setup();
    const handlers: Listener[] = [];
    const port = {
      postMessage: vi.fn(),
      disconnect: vi.fn(),
      onMessage: { addListener: (fn: Listener) => handlers.push(fn) },
      onDisconnect: { addListener: vi.fn() },
    };
    worker.handleRecorderPort(port as unknown as chrome.runtime.Port);
    handlers[0]({ type: 'recorder/attach', setId: 't1', title: 'Tour' });
    await vi.waitFor(() => expect(port.disconnect).toHaveBeenCalled());
    expect(port.postMessage).not.toHaveBeenCalled();
  });
});

describe('recorder worker Page bar', () => {
  const SITE = { id: 21, url: TAB_URL };
  const fix = {
    type: 'recorder/fix',
    setId: 't1',
    stepId: 's2',
    url: TAB_URL,
    n: 12,
    retake: false,
  };

  const attach = async (worker: typeof import('./worker')) => {
    const handlers: Listener[] = [];
    const closers: Listener[] = [];
    const posted: { type: string }[] = [];
    const port = {
      sender: { tab: { id: 4 } },
      postMessage: (m: { type: string }) => posted.push(m),
      disconnect: vi.fn(),
      onMessage: { addListener: (fn: Listener) => handlers.push(fn) },
      onDisconnect: { addListener: (fn: Listener) => closers.push(fn) },
    };
    worker.handleRecorderPort(port as unknown as chrome.runtime.Port);
    handlers[0]({ type: 'recorder/attach', setId: 't1', title: 'Tour' });
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    return { post: handlers[0], close: () => closers[0](), posted };
  };

  it('opens the step page in a new tab in front, and reuses that tab for the next fix', async () => {
    const { worker, chromeFake, store } = await setup();
    const { post } = await attach(worker);
    post(fix);
    await vi.waitFor(() => expect(store['recorder.bar']).toBeDefined());
    expect(chromeFake.tabs.create).toHaveBeenCalledWith({
      url: TAB_URL,
      active: true,
    });
    expect(chromeFake.windows.update).toHaveBeenCalledWith(3, {
      focused: true,
    });
    expect(store['recorder.bar']).toMatchObject({
      tabId: 21,
      editorTabId: 4,
      n: 12,
      armed: false,
    });
    expect(store['recorder.pick']).toEqual({ setId: 't1', stepId: 's2' });
    expect(store['recorder.tabId']).toBeUndefined();

    chromeFake.tabs.get.mockResolvedValue({
      id: 21,
      windowId: 3,
      active: true,
      url: TAB_URL,
    });
    post({ ...fix, stepId: 's3', n: 13 });
    await vi.waitFor(() =>
      expect(store['recorder.bar']).toMatchObject({ stepId: 's3' })
    );
    expect(chromeFake.tabs.create).toHaveBeenCalledTimes(1);
    expect(chromeFake.tabs.update).toHaveBeenLastCalledWith(21, {
      active: true,
    });
  });

  it('records only after Pick the control, then sends the fix and goes back to SpartBoard', async () => {
    panel.open = false;
    const { worker, chromeFake, store, send, panelMessages } = await setup();
    const { post, posted } = await attach(worker);
    post(fix);
    await vi.waitFor(() => expect(store['recorder.bar']).toBeDefined());
    const site = { tab: SITE, frameId: 0 };
    await send(click, site);
    await flush();
    expect(chromeFake.tabs.captureVisibleTab).not.toHaveBeenCalled();

    await send({ type: 'rec/barPick' }, { tab: { id: 9, url: TAB_URL } });
    await send({ type: 'rec/barPick' }, { tab: SITE, frameId: 2 });
    await flush();
    expect(store['recorder.tabId']).toBeUndefined();

    await send({ type: 'rec/barPick' }, site);
    await vi.waitFor(() => expect(store['recorder.tabId']).toBe(21));
    expect(chromeFake.tabs.sendMessage).toHaveBeenCalledWith(21, {
      type: 'rec/arm',
    });

    chromeFake.tabs.get.mockResolvedValue({
      id: 21,
      windowId: 3,
      active: true,
      url: TAB_URL,
    });
    await send(click, site);
    await vi.waitFor(() =>
      expect(posted.at(-1)).toMatchObject({
        type: 'recorder/repicked',
        setId: 't1',
        step: { id: 's2', locator: { name: 'Materials' } },
      })
    );
    expect(
      panelMessages.some((m) => (m as { type: string }).type === 'rec/captured')
    ).toBe(false);
    await vi.waitFor(() => expect(store['recorder.bar']).toBeUndefined());
    expect(store['recorder.tabId']).toBeUndefined();
    expect(store['recorder.pick']).toBeUndefined();
    await vi.waitFor(() =>
      expect(chromeFake.tabs.update).toHaveBeenLastCalledWith(4, {
        active: true,
      })
    );
  });

  it('ends the fix on Cancel, tells SpartBoard and goes back to it', async () => {
    const { worker, chromeFake, store, send } = await setup();
    const { post, posted } = await attach(worker);
    post(fix);
    await vi.waitFor(() => expect(store['recorder.bar']).toBeDefined());
    await send({ type: 'rec/barCancel' }, { tab: { id: 9 }, frameId: 0 });
    await flush();
    expect(store['recorder.bar']).toBeDefined();
    await send({ type: 'rec/barCancel' }, { tab: SITE, frameId: 0 });
    await vi.waitFor(() => expect(store['recorder.bar']).toBeUndefined());
    expect(store['recorder.pick']).toBeUndefined();
    expect(chromeFake.tabs.sendMessage).toHaveBeenCalledWith(21, {
      type: 'rec/stopFrame',
    });
    await vi.waitFor(() =>
      expect(posted.at(-1)).toEqual({
        type: 'recorder/fix-ended',
        setId: 't1',
        stepId: 's2',
        why: 'cancelled',
      })
    );
    expect(chromeFake.tabs.update).toHaveBeenLastCalledWith(4, {
      active: true,
    });
  });

  it('tells SpartBoard when the page is not one it can open', async () => {
    const { worker, chromeFake, store } = await setup();
    const { post, posted } = await attach(worker);
    chromeFake.tabs.create.mockRejectedValueOnce(new Error('no'));
    post(fix);
    await vi.waitFor(() =>
      expect(posted.at(-1)).toMatchObject({
        type: 'recorder/fix-ended',
        why: 'failed',
      })
    );
    expect(store['recorder.bar']).toBeUndefined();
    expect(store['recorder.pick']).toBeUndefined();
  });

  it('refuses a fix on a profile that is not staff', async () => {
    const { worker, chromeFake } = await setup();
    const { post } = await attach(worker);
    profile.value = 'other';
    post(fix);
    await flush();
    expect(chromeFake.tabs.create).not.toHaveBeenCalled();
  });

  it('records clicks into the tour as they are made, then Done goes back to SpartBoard with the count', async () => {
    panel.open = false;
    const { worker, chromeFake, store, send } = await setup();
    const { post, posted } = await attach(worker);
    post({ type: 'recorder/record', setId: 't1', url: TAB_URL, n: 2 });
    await vi.waitFor(() =>
      expect(store['recorder.bar']).toMatchObject({ record: true, n: 2 })
    );
    expect(store['recorder.pick']).toBeUndefined();
    const site = { tab: SITE, frameId: 0 };
    await send({ type: 'rec/barDone' }, { tab: { id: 9 }, frameId: 0 });
    await send({ type: 'rec/barPick' }, site);
    await vi.waitFor(() => expect(store['recorder.tabId']).toBe(21));
    chromeFake.tabs.get.mockResolvedValue({
      id: 21,
      windowId: 3,
      active: true,
      url: TAB_URL,
    });
    await send(click, site);
    await send(click, site);
    await vi.waitFor(() =>
      expect(posted.filter((m) => m.type === 'recorder/step')).toHaveLength(2)
    );
    expect(store['recorder.tabId']).toBe(21);
    await vi.waitFor(() =>
      expect(chromeFake.tabs.sendMessage).toHaveBeenCalledWith(
        21,
        { type: 'rec/barCount', count: 2 },
        { frameId: 0 }
      )
    );
    await send({ type: 'rec/barDone' }, site);
    await vi.waitFor(() =>
      expect(posted.at(-1)).toEqual({
        type: 'recorder/record-ended',
        setId: 't1',
        added: 2,
        failed: false,
      })
    );
    expect(store['recorder.bar']).toBeUndefined();
    expect(store['recorder.tabId']).toBeUndefined();
    await vi.waitFor(() =>
      expect(chromeFake.tabs.update).toHaveBeenLastCalledWith(4, {
        active: true,
      })
    );
  });

  it('keeps recording, and still ends, after a click that could not be made into a step', async () => {
    panel.open = false;
    const { worker, chromeFake, store, send } = await setup();
    const { post, posted } = await attach(worker);
    post({ type: 'recorder/record', setId: 't1', url: TAB_URL, n: 0 });
    await vi.waitFor(() => expect(store['recorder.bar']).toBeDefined());
    const site = { tab: SITE, frameId: 0 };
    await send({ type: 'rec/barPick' }, site);
    await vi.waitFor(() => expect(store['recorder.tabId']).toBe(21));
    chromeFake.tabs.get.mockResolvedValue({
      id: 21,
      windowId: 3,
      active: true,
      url: TAB_URL,
    });
    fixStep.failNext = true;
    await send(click, site);
    await send(click, site);
    await vi.waitFor(() =>
      expect(posted.filter((m) => m.type === 'recorder/step')).toHaveLength(1)
    );
    await send({ type: 'rec/barDone' }, site);
    await vi.waitFor(() =>
      expect(posted.at(-1)).toMatchObject({
        type: 'recorder/record-ended',
        added: 1,
        failed: false,
      })
    );
  });

  it('says so when the page to record on cannot be opened', async () => {
    const { worker, chromeFake } = await setup();
    const { post, posted } = await attach(worker);
    chromeFake.tabs.create.mockRejectedValueOnce(new Error('no'));
    post({ type: 'recorder/record', setId: 't1', url: TAB_URL, n: 0 });
    await vi.waitFor(() =>
      expect(posted.at(-1)).toEqual({
        type: 'recorder/record-ended',
        setId: 't1',
        added: 0,
        failed: true,
      })
    );
  });

  it('takes a pick from a check in its own tab, then asks the editor to check again', async () => {
    panel.open = false;
    const { worker, chromeFake, store, send } = await setup();
    const { posted } = await attach(worker);
    chromeFake.tabs.get.mockResolvedValue({
      id: 21,
      windowId: 3,
      active: true,
      url: TAB_URL,
    });
    expect(await worker.fixHere(21, 't1', 's2', 7)).toBe(true);
    expect(store['recorder.bar']).toMatchObject({
      tabId: 21,
      stepId: 's2',
      n: 7,
      armed: true,
      recheck: true,
    });
    expect(store['recorder.tabId']).toBe(21);
    expect(await worker.siteTabOf('t1')).toBe(21);
    await send(click, { tab: SITE, frameId: 0 });
    await vi.waitFor(() =>
      expect(posted.at(-1)).toEqual({ type: 'recorder/recheck', setId: 't1' })
    );
    expect(posted.at(-2)).toMatchObject({
      type: 'recorder/repicked',
      step: { id: 's2' },
    });
    expect(store['recorder.bar']).toBeUndefined();
    expect(chromeFake.tabs.update).not.toHaveBeenCalled();
  });

  const onTheWay = async () => {
    panel.open = false;
    const made = await setup();
    const calls: unknown[][] = [];
    made.worker.setRunHooks({
      carryOn: (...args) => calls.push(['carryOn', ...args]),
      release: (...args) => calls.push(['release', ...args]),
    });
    const editor = await attach(made.worker);
    made.chromeFake.tabs.get.mockResolvedValue({
      id: 21,
      windowId: 3,
      active: true,
      url: TAB_URL,
    });
    editor.post({ ...fix, play: true });
    await vi.waitFor(() =>
      expect(made.store['recorder.waiting']).toBeDefined()
    );
    expect(await made.worker.fixHere(21, 't1', 's1', 7, true)).toBe(true);
    return { ...made, ...editor, calls, site: { tab: SITE, frameId: 0 } };
  };

  it('keeps the waiting fix through a pick on the way and carries the run on', async () => {
    const { worker, store, posted, send, site, calls } = await onTheWay();
    await send(click, site);
    await vi.waitFor(() => expect(calls).toEqual([['carryOn', 21, true]]));
    expect(posted.at(-1)).toMatchObject({
      type: 'recorder/repicked',
      step: { id: 's1' },
    });
    expect(posted.map((m) => m.type)).not.toContain('recorder/recheck');
    await worker.arrive(21, 't1');
    expect(store['recorder.bar']).toMatchObject({ stepId: 's2', armed: false });
    expect(store['recorder.pick']).toEqual({ setId: 't1', stepId: 's2' });
  });

  it('takes only one of two clicks on the pick', async () => {
    const { posted, send, site, calls } = await onTheWay();
    await Promise.all([send(click, site), send(click, site)]);
    await vi.waitFor(() => expect(calls).toEqual([['carryOn', 21, true]]));
    await flush();
    expect(calls).toHaveLength(1);
    expect(posted.filter((m) => m.type === 'recorder/repicked')).toHaveLength(
      1
    );
    expect(posted.map((m) => m.type)).not.toContain('recorder/fix-ended');
  });

  it('shows no bar on arrival once the waiting pick is cancelled', async () => {
    const { worker, store, send } = await setup();
    const { post } = await attach(worker);
    post({ ...fix, play: true });
    await vi.waitFor(() => expect(store['recorder.waiting']).toBeDefined());
    await send({ type: 'rec/cancelPick' }, { url: PANEL_URL });
    await worker.arrive(33, 't1');
    expect(store['recorder.bar']).toBeUndefined();
    expect(store['recorder.pick']).toBeUndefined();
  });

  it('goes back to the run when the pick on the way is cancelled', async () => {
    const { store, posted, send, site, calls } = await onTheWay();
    await send({ type: 'rec/barCancel' }, site);
    await vi.waitFor(() => expect(calls).toEqual([['carryOn', 21, false]]));
    expect(store['recorder.bar']).toBeUndefined();
    expect(store['recorder.waiting']).toBeDefined();
    expect(posted.map((m) => m.type)).not.toContain('recorder/fix-ended');
  });

  it('lets the paused run go when the tour closes', async () => {
    const { close, calls } = await onTheWay();
    close();
    await vi.waitFor(() => expect(calls).toEqual([['release', 21]]));
  });

  it('leaves a site tab alone once it is on a site the tour never visits', async () => {
    panel.open = false;
    const { worker, chromeFake } = await setup();
    await attach(worker);
    chromeFake.tabs.get.mockResolvedValue({
      id: 21,
      windowId: 3,
      active: true,
      url: TAB_URL,
    });
    await worker.setSiteTab('t1', 21);
    expect(await worker.siteTabOf('t1', ['orono.schoology.com'])).toBe(21);
    expect(await worker.siteTabOf('t1', ['other.example'])).toBeNull();
  });

  it('takes no pick from a check for a tour no editor has open', async () => {
    const { worker, store } = await setup();
    expect(await worker.fixHere(21, 't1', 's2', 7)).toBe(false);
    expect(store['recorder.bar']).toBeUndefined();
  });

  it('holds a fix until the run playing up to its step arrives, then shows the bar on that tab as it stands', async () => {
    const { worker, chromeFake, store } = await setup();
    const { post } = await attach(worker);
    post({ ...fix, play: true });
    await vi.waitFor(() => expect(store['recorder.waiting']).toBeDefined());
    expect(chromeFake.tabs.create).not.toHaveBeenCalled();
    expect(store['recorder.bar']).toBeUndefined();
    expect(store['recorder.pick']).toEqual({ setId: 't1', stepId: 's2' });
    await worker.arrive(33, 'other');
    expect(store['recorder.bar']).toBeUndefined();
    await worker.arrive(33, 't1');
    expect(store['recorder.bar']).toMatchObject({
      tabId: 33,
      stepId: 's2',
      n: 12,
      armed: false,
      editorTabId: 4,
    });
    expect(store['recorder.waiting']).toBeUndefined();
    expect(chromeFake.tabs.update).not.toHaveBeenCalled();
    expect(await worker.siteTabOf('t1')).not.toBeNull();
  });

  it('holds a recording the same way', async () => {
    const { worker, store } = await setup();
    const { post } = await attach(worker);
    post({
      type: 'recorder/record',
      setId: 't1',
      url: TAB_URL,
      n: 3,
      play: true,
    });
    await vi.waitFor(() => expect(store['recorder.waiting']).toBeDefined());
    await worker.arrive(33, 't1');
    expect(store['recorder.bar']).toMatchObject({
      tabId: 33,
      record: true,
      n: 3,
      armed: false,
    });
  });

  it('uses the site tab as it stands when the editor says it is already at the step', async () => {
    const { worker, chromeFake, store } = await setup();
    const { post } = await attach(worker);
    post(fix);
    await vi.waitFor(() => expect(store['recorder.bar']).toBeDefined());
    chromeFake.tabs.get.mockResolvedValue({
      id: 21,
      windowId: 3,
      active: true,
      url: 'https://orono.schoology.com/course/123456/gradebook',
    });
    post({ ...fix, stepId: 's3', n: 13, keep: true });
    await vi.waitFor(() =>
      expect(store['recorder.bar']).toMatchObject({
        stepId: 's3',
        played: true,
      })
    );
    expect(chromeFake.tabs.update).toHaveBeenLastCalledWith(21, {
      active: true,
    });
  });

  it('asks the editor to play again when Start over is pressed, before a pick has started', async () => {
    const { worker, store, send } = await setup();
    const { post, posted } = await attach(worker);
    post({ ...fix, play: true });
    await vi.waitFor(() => expect(store['recorder.waiting']).toBeDefined());
    await worker.arrive(33, 't1');
    const site = { tab: { id: 33, url: TAB_URL }, frameId: 0 };
    await send({ type: 'rec/barRestart' }, { tab: { id: 9 }, frameId: 0 });
    await flush();
    expect(store['recorder.bar']).toBeDefined();
    await send({ type: 'rec/barRestart' }, site);
    await vi.waitFor(() =>
      expect(posted.at(-1)).toEqual({ type: 'recorder/restart', setId: 't1' })
    );
    expect(store['recorder.bar']).toBeUndefined();
  });

  it('takes the bar away when its tour closes', async () => {
    const { worker, chromeFake, store } = await setup();
    const { post, close } = await attach(worker);
    post(fix);
    await vi.waitFor(() => expect(store['recorder.bar']).toBeDefined());
    close();
    await vi.waitFor(() => expect(store['recorder.bar']).toBeUndefined());
    expect(chromeFake.tabs.sendMessage).toHaveBeenCalledWith(21, {
      type: 'rec/stopFrame',
    });
  });

  it('keeps a step queued while an acknowledgement for another lands', async () => {
    const { worker, send, store, chromeFake } = await setup();
    const step = (id: string) => ({
      id,
      urlPattern: 'https://orono.schoology.com/home',
      action: 'click',
      locator: { name: id },
    });
    const handlers: Listener[] = [];
    const port = {
      postMessage: vi.fn(),
      disconnect: vi.fn(),
      onMessage: { addListener: (fn: Listener) => handlers.push(fn) },
      onDisconnect: { addListener: vi.fn() },
    };
    worker.handleRecorderPort(port as unknown as chrome.runtime.Port);
    handlers[0]({ type: 'recorder/attach', setId: 't1', title: 'Tour' });
    await flush();
    await send(
      { type: 'rec/send', setId: 't1', steps: [step('a')] },
      { url: PANEL_URL }
    );
    const get = chromeFake.storage.session.get;
    chromeFake.storage.session.get = async (key: string) => {
      const got = structuredClone(await get(key));
      await flush();
      return got;
    };
    handlers[0]({ type: 'recorder/ack', setId: 't1', stepId: 'a' });
    await send(
      { type: 'rec/send', setId: 't1', steps: [step('b')] },
      { url: PANEL_URL }
    );
    await new Promise((r) => setTimeout(r, 30));
    const box = store['recorder.outbox'] as Record<string, { id: string }[]>;
    expect(box.t1?.map((s) => s.id)).toEqual(['b']);
  });
});
