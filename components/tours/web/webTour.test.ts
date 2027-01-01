import { describe, expect, it, vi } from 'vitest';
import type { GuidedLearningStep } from '@/types';
import {
  buildTourUrl,
  isTourUrl,
  parseTourPath,
  tourShortLinkCode,
} from './tourLinks';
import {
  canCheckWebTours,
  canPlayWebTours,
  parsePing,
  parseWebTourCheckEvent,
  parseWebTourPortEvent as parsePortEvent,
  openWebTour,
  savedWebTourStep,
  watchWebTour,
  watchWebTourCheck,
} from './extensionClient';
import {
  EXTENSION_PROTOCOL_VERSION,
  parseWebTourPortMessage,
  parseWebTourStartTour,
  progressForPage,
  type WebTourStartTargetStep,
} from './extensionProtocol';
import {
  buildHandoff,
  eventFitsTour,
  hubStepsOf,
  pageUrlOf,
  loadPictures,
  reducePlay,
  startUrlOf,
  toBase64,
  type HubStep,
  type LoadedPicture,
} from './webTourHub';
import { parseWeak, webFieldStatsOf, webStepState } from './webTourHealth';

vi.mock('@/config/firebase', () => ({
  storage: {},
  db: {},
  isConfigured: false,
}));

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const step = (id: string, urlPattern: string, picture?: string): HubStep =>
  ({
    id,
    label: `Step ${id}`,
    text: 'Click it',
    web: {
      urlPattern,
      locator: { role: 'button', name: 'Save' },
      action: 'click',
      ...(picture ? { picture: { path: picture, w: 10, h: 5 } } : {}),
    },
  }) as unknown as HubStep;

describe('tour links', () => {
  it('reads the set id from a tour path', () => {
    expect(parseTourPath('/tour/abc-123')).toBe('abc-123');
    expect(parseTourPath('/tour/abc/extra')).toBe('abc');
    expect(parseTourPath('/tour/')).toBeNull();
    expect(parseTourPath('/tour/a.b')).toBeNull();
    expect(parseTourPath('/help/abc')).toBeNull();
  });

  it('accepts only the address of a tour page on this site', () => {
    const url = buildTourUrl('set-1');
    expect(isTourUrl(url)).toBe(true);
    for (const other of [
      `${url}?next=https://evil.example.com`,
      `${url}#x`,
      `${url}/edit`,
      buildTourUrl('from-link'),
      `${window.location.origin}/admin`,
      'https://evil.example.com/tour/set-1',
      `${window.location.origin}.evil.example.com/tour/set-1`,
      '',
    ])
      expect(isTourUrl(other), other).toBe(false);
  });

  it('makes one short code per tour, within the slug limit', () => {
    const code = tourShortLinkCode('3F2504E0-4F89-11D3-9A0C-0305E82C3301');
    expect(code.startsWith('tour-3f2504e0-4f89')).toBe(true);
    expect(code.length).toBeLessThanOrEqual(32);
    expect(tourShortLinkCode('3F2504E0-4F89-11D3-9A0C-0305E82C3301')).toBe(
      code
    );
  });
});

describe('extension client', () => {
  it('treats malformed ping replies as no extension', () => {
    expect(parsePing(null)).toEqual({ kind: 'none' });
    expect(parsePing({ ok: false, error: 'refused' })).toEqual({
      kind: 'none',
    });
    expect(parsePing({ ok: true, protocol: '2', version: '1' })).toEqual({
      kind: 'none',
    });
    expect(
      parsePing({ ok: true, protocol: 2, version: '0.2.0', profile: 'weird' })
    ).toEqual({
      kind: 'ready',
      protocol: 2,
      version: '0.2.0',
      profile: 'none',
    });
  });

  it('plays only on protocol 2 or later in a staff profile', () => {
    const ready = (protocol: number, profile: 'staff' | 'other' | 'none') =>
      ({ kind: 'ready', protocol, version: 'x', profile }) as const;
    expect(canPlayWebTours(ready(2, 'staff'))).toBe(true);
    expect(canPlayWebTours(ready(1, 'staff'))).toBe(false);
    expect(canPlayWebTours(ready(2, 'other'))).toBe(false);
    expect(canPlayWebTours(ready(2, 'none'))).toBe(false);
    expect(canPlayWebTours({ kind: 'none' })).toBe(false);
  });

  it('accepts only well-formed port events for this tour', () => {
    expect(
      parsePortEvent(
        {
          type: 'web-tour/step',
          setId: 's',
          stepIndex: 1,
          stepId: 'a',
          match: 'text',
        },
        's'
      )
    ).toEqual({
      type: 'web-tour/step',
      setId: 's',
      stepIndex: 1,
      stepId: 'a',
      match: 'text',
    });
    expect(
      parsePortEvent(
        {
          type: 'web-tour/step',
          setId: 's',
          stepIndex: 1,
          stepId: 'a',
          match: 'score',
        },
        's'
      )
    ).toMatchObject({ match: 'score' });
    expect(
      parsePortEvent(
        {
          type: 'web-tour/step',
          setId: 'other',
          stepIndex: 1,
          stepId: 'a',
          match: 'text',
        },
        's'
      )
    ).toBeNull();
    expect(
      parsePortEvent(
        {
          type: 'web-tour/step',
          setId: 's',
          stepIndex: -1,
          stepId: 'a',
          match: 'text',
        },
        's'
      )
    ).toBeNull();
    expect(
      parsePortEvent(
        {
          type: 'web-tour/step',
          setId: 's',
          stepIndex: 0,
          stepId: 'a',
          match: 'xpath',
        },
        's'
      )
    ).toBeNull();
    expect(
      parsePortEvent({ type: 'web-tour/closed', setId: 's', stepIndex: 2 }, 's')
    ).toEqual({
      type: 'web-tour/closed',
      setId: 's',
      stepIndex: 2,
    });
    expect(
      parsePortEvent({ type: 'web-tour/exit', setId: 's' }, 's')
    ).toBeNull();
    expect(
      parsePortEvent({ type: 'web-tour/click', setId: 's' }, 's')
    ).toBeNull();
  });
});

describe('hub', () => {
  it('keeps only web steps', () => {
    const steps = [
      step('a', 'https://x.test/'),
      { id: 'b' } as GuidedLearningStep,
    ];
    expect(hubStepsOf(steps).map((s) => s.id)).toEqual(['a']);
  });

  it('opens the first step page, or its site when the address has wildcards', () => {
    expect(startUrlOf([step('a', 'https://app.schoology.com/home')])).toBe(
      'https://app.schoology.com/home'
    );
    expect(
      startUrlOf([step('a', 'https://app.schoology.com/course/*/materials')])
    ).toBe('https://app.schoology.com/');
    expect(startUrlOf([step('a', 'http://insecure.test/')])).toBeNull();
    expect(startUrlOf([step('a', 'javascript:alert(1)')])).toBeNull();
    expect(startUrlOf([])).toBeNull();
    expect(startUrlOf([step('a', 'https://app*.example.com/x')])).toBeNull();
    expect(startUrlOf([step('a', 'https://user:pw@example.com/x')])).toBeNull();
    expect(
      pageUrlOf(
        [step('a', 'https://x.test/a'), step('b', 'https://y.test/b')],
        1
      )
    ).toBe('https://y.test/b');
  });

  it('drops events naming a step the tour does not have', () => {
    const steps = [step('a', 'https://x.test/'), step('b', 'https://x.test/')];
    const ev = (stepIndex: number, stepId: string) =>
      ({
        type: 'web-tour/step',
        setId: 's',
        stepIndex,
        stepId,
        match: 'role',
      }) as const;
    expect(eventFitsTour(ev(1, 'b'), steps)).toBe(true);
    expect(eventFitsTour(ev(1, 'a'), steps)).toBe(false);
    expect(eventFitsTour(ev(2, 'b'), steps)).toBe(false);
    expect(
      eventFitsTour(
        { type: 'web-tour/closed', setId: 's', stepIndex: 5 },
        steps
      )
    ).toBe(false);
    expect(eventFitsTour({ type: 'web-tour/done', setId: 's' }, steps)).toBe(
      true
    );
  });

  it("reads pictures only from the tour's own folder, and only images", async () => {
    const read = vi.fn((path: string) =>
      Promise.resolve(
        new Uint8Array(path.endsWith('bad.png') ? [1, 2, 3] : PNG).buffer
      )
    );
    const pictures = await loadPictures(
      's1',
      [
        step('a', 'https://x.test/', 'web_tour_pictures/s1/a.png'),
        step('b', 'https://x.test/', 'web_tour_pictures/s2/b.png'),
        step('c', 'https://x.test/', 'web_tour_pictures/s1/../s2/c.png'),
        step('d', 'https://x.test/', 'web_tour_pictures/s1/bad.png'),
        step('e', 'https://x.test/'),
      ],
      read
    );
    expect([...pictures.keys()]).toEqual(['a']);
    expect(pictures.get('a')?.mime).toBe('image/png');
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reports each picture as it arrives, and never one that failed', async () => {
    const read = vi.fn((path: string) =>
      path.endsWith('gone.png')
        ? Promise.reject(new Error('missing'))
        : Promise.resolve(new Uint8Array(PNG).buffer)
    );
    const onPicture = vi.fn();
    const pictures = await loadPictures(
      's1',
      [
        step('a', 'https://x.test/', 'web_tour_pictures/s1/a.png'),
        step('b', 'https://x.test/', 'web_tour_pictures/s1/gone.png'),
      ],
      read,
      onPicture
    );
    expect(onPicture).toHaveBeenCalledTimes(1);
    expect(onPicture).toHaveBeenCalledWith('a', pictures.get('a'));
  });

  it('leaves pictures out of the hand-off past the caps, and passes the extension check', () => {
    const big = (n: number): LoadedPicture => ({
      mime: 'image/png',
      bytes: new Uint8Array(n),
      w: 1,
      h: 1,
    });
    const steps = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) =>
      step(id, 'https://x.test/')
    );
    const mb = 1024 * 1024;
    const handoff = buildHandoff(
      's',
      5,
      'T',
      steps,
      new Map([
        ['a', big(1.6 * mb)],
        ['b', big(6 * mb)],
        ['c', big(1.6 * mb)],
        ['d', big(1.6 * mb)],
        ['e', big(1.6 * mb)],
        ['f', big(10)],
      ])
    );
    expect(handoff.steps.map((s) => !!s.picture)).toEqual([
      true,
      false,
      true,
      true,
      false,
      true,
    ]);
    expect(parseWebTourStartTour(handoff)).not.toBeNull();
    expect(handoff.steps[0].web).not.toHaveProperty('picture');
    expect(handoff).toMatchObject({ setId: 's', version: 5, title: 'T' });
  });

  it('clips locator clues and drops unsized pictures so the extension takes the tour', () => {
    const long = step('a', 'https://x.test/');
    long.web.locator = {
      role: 'button',
      name: 'n'.repeat(900),
      css: 'c'.repeat(900),
      frames: Array.from({ length: 12 }, (_, index) => ({
        urlPattern: 'https://x.test/frame',
        index,
      })),
      box: { x: 0, y: 0, w: 5, h: 1 },
    };
    const handoff = buildHandoff(
      's',
      1,
      'T',
      [long],
      new Map([
        ['a', { mime: 'image/png', bytes: new Uint8Array(PNG), w: 0, h: 5 }],
      ])
    );
    const { locator } = (handoff.steps[0] as WebTourStartTargetStep).web;
    expect(locator.name).toHaveLength(500);
    expect(locator.css).toHaveLength(500);
    expect(locator.frames).toHaveLength(10);
    expect(locator).not.toHaveProperty('box');
    expect(handoff.steps[0]).not.toHaveProperty('picture');
    expect(parseWebTourStartTour(handoff)).not.toBeNull();
  });

  it("never hands the extension a step's note or Claude's question", () => {
    const noted = step('a', 'https://x.test/');
    noted.web = { ...noted.web, note: 'private', claudeQuestion: 'Why?' };
    const handoff = buildHandoff('s', 1, 'T', [noted], new Map(), true);
    expect(JSON.stringify(handoff)).not.toMatch(/private|Why\?/);
  });

  it('sends the newer clues only to an extension that scores them', () => {
    const rich = step('a', 'https://x.test/');
    rich.web.locator = {
      role: 'link',
      name: 'Materials',
      heading: 'Biology',
      pageTitle: 'Materials | Schoology',
      attrs: { href: '/course/*/materials', testId: 'nav' },
    };
    const before = buildHandoff('s', 1, 'T', [rich], new Map());
    expect((before.steps[0] as WebTourStartTargetStep).web.locator).toEqual({
      role: 'link',
      name: 'Materials',
    });
    const scored = buildHandoff('s', 1, 'T', [rich], new Map(), true);
    expect((scored.steps[0] as WebTourStartTargetStep).web.locator).toEqual(
      rich.web.locator
    );
    expect(parseWebTourStartTour(before)).not.toBeNull();
    expect(parseWebTourStartTour(scored)).not.toBeNull();
    expect(
      parseWebTourStartTour({
        ...scored,
        steps: [
          {
            ...scored.steps[0],
            web: {
              ...scored.steps[0].web,
              locator: { attrs: { onclick: 'x' } },
            },
          },
        ],
      })
    ).toBeNull();
  });

  it('tells weak matches to an older hub page as text, which it counts as weak', () => {
    const weak = {
      type: 'web-tour/step' as const,
      setId: 's',
      stepIndex: 0,
      stepId: 'a',
      match: 'score' as const,
    };
    expect(progressForPage(weak, 0)).toEqual({ ...weak, match: 'text' });
    expect(progressForPage(weak, 3)).toEqual({ ...weak, match: 'text' });
    expect(progressForPage(weak, 4)).toEqual(weak);
    const clear = { ...weak, match: 'role' as const };
    expect(progressForPage(clear, 0)).toEqual(clear);
    expect(
      parseWebTourPortMessage({ type: 'web-tour/watch', setId: 's' })
    ).toEqual({
      type: 'web-tour/watch',
      setId: 's',
    });
    expect(
      parseWebTourPortMessage({
        type: 'web-tour/watch',
        setId: 's',
        protocol: 4,
      })
    ).toEqual({ type: 'web-tour/watch', setId: 's', protocol: 4 });
    expect(
      parseWebTourPortMessage({
        type: 'web-tour/watch',
        setId: 's',
        protocol: 'x',
      })
    ).toBeNull();
  });

  it('declares its protocol on watch only to an extension that accepts it', () => {
    vi.stubEnv('VITE_SPART_EXTENSION_ID', 'a'.repeat(32));
    const posted: unknown[] = [];
    const port = {
      postMessage: (m: unknown) => posted.push(m),
      disconnect: vi.fn(),
      onMessage: { addListener: vi.fn() },
      onDisconnect: { addListener: vi.fn() },
    };
    (globalThis as { chrome?: unknown }).chrome = {
      runtime: { sendMessage: vi.fn(), connect: () => port },
    };
    try {
      watchWebTour('s', vi.fn(), vi.fn(), 3)();
      watchWebTour('s', vi.fn(), vi.fn(), 4)();
      watchWebTourCheck('s', vi.fn(), vi.fn())();
      expect(posted).toEqual([
        { type: 'web-tour/watch', setId: 's' },
        {
          type: 'web-tour/watch',
          setId: 's',
          protocol: EXTENSION_PROTOCOL_VERSION,
        },
        {
          type: 'web-tour/watch',
          setId: 's',
          protocol: EXTENSION_PROTOCOL_VERSION,
        },
      ]);
    } finally {
      delete (globalThis as { chrome?: unknown }).chrome;
      vi.unstubAllEnvs();
    }
  });

  it('opens a tour with the message every extension reads, and reads an old or a new answer', async () => {
    vi.stubEnv('VITE_SPART_EXTENSION_ID', 'a'.repeat(32));
    const sent: unknown[] = [];
    let answer: unknown;
    (globalThis as { chrome?: unknown }).chrome = {
      runtime: {
        sendMessage: (
          _id: string,
          message: unknown,
          reply: (r: unknown) => void
        ) => {
          sent.push(message);
          reply(answer);
        },
      },
    };
    try {
      for (const known of [
        { ok: true, tabId: 12 },
        { ok: true, tabId: 12, title: 'Grades', steps: 14 },
        { ok: false, error: 'unavailable' },
        { ok: false, error: 'unavailable', why: 'no-access' },
      ]) {
        answer = known;
        expect(await openWebTour('s')).toEqual(known);
      }
      answer = { ok: true, tabId: 12, title: ' ', steps: 'many' };
      expect(await openWebTour('s')).toEqual({ ok: true, tabId: 12 });
      answer = { ok: false, error: 'unavailable', why: 'new-reason' };
      expect(await openWebTour('s')).toEqual({
        ok: false,
        error: 'unavailable',
      });
      expect(new Set(sent.map((m) => JSON.stringify(m)))).toEqual(
        new Set(['{"type":"web-tour/open","setId":"s"}'])
      );
      sent.length = 0;
      await openWebTour('s', 8);
      expect(sent).toEqual([
        { type: 'web-tour/open', setId: 's', stepIndex: 8 },
      ]);

      sent.length = 0;
      const saved = { stepIndex: 8, steps: 14, resumeAt: 6 };
      answer = { ok: true, saved };
      expect(await savedWebTourStep('s', 24)).toBeNull();
      expect(sent).toEqual([]);
      expect(await savedWebTourStep('s', 25)).toEqual(saved);
      expect(sent).toEqual([{ type: 'web-tour/saved', setId: 's' }]);
      for (const none of [
        { ok: true, saved: null },
        { ok: false, error: 'refused' },
        { ok: true, saved: { ...saved, resumeAt: 9 } },
        { ok: true, saved: { ...saved, steps: 8 } },
        null,
      ]) {
        answer = none;
        expect(await savedWebTourStep('s', 25)).toBeNull();
      }
    } finally {
      delete (globalThis as { chrome?: unknown }).chrome;
      vi.unstubAllEnvs();
    }
  });

  it('sends check results only to a page that reads protocol 6', () => {
    const step = {
      type: 'web-tour/check-step' as const,
      setId: 's',
      runId: 'r1',
      stepIndex: 0,
      stepId: 'a',
      result: 'found' as const,
    };
    const end = {
      type: 'web-tour/check-end' as const,
      setId: 's',
      runId: 'r1',
      stepIndex: 2,
      done: true,
    };
    for (const msg of [step, end]) {
      expect(progressForPage(msg, 0)).toBeNull();
      expect(progressForPage(msg, 4)).toBeNull();
      expect(progressForPage(msg, 5)).toBeNull();
      expect(progressForPage(msg, 6)).toEqual(msg);
    }
    expect(parsePortEvent(step, 's')).toBeNull();
    expect(parseWebTourCheckEvent(step, 's')).toEqual(step);
    expect(parseWebTourCheckEvent(end, 's')).toEqual(end);
    expect(parseWebTourCheckEvent(step, 'other')).toBeNull();
    expect(parseWebTourCheckEvent({ ...step, result: 'role' }, 's')).toBeNull();
    expect(parseWebTourCheckEvent({ ...end, done: 'yes' }, 's')).toBeNull();
    expect(
      parseWebTourCheckEvent({ ...end, runId: undefined }, 's')
    ).toBeNull();
    expect(
      parseWebTourCheckEvent(
        {
          type: 'web-tour/step',
          setId: 's',
          stepIndex: 0,
          stepId: 'a',
          match: 'role',
        },
        's'
      )
    ).toBeNull();
  });

  it('sends suggested fixes only to a page that reads protocol 7, each to its own run (C14)', () => {
    const suggest = {
      type: 'web-tour/suggest' as const,
      setId: 's',
      stepIndex: 1,
      stepId: 'b',
      locator: { role: 'button', name: 'Save' },
    };
    const checked = { ...suggest, runId: 'r1' };
    for (const msg of [suggest, checked]) {
      expect(progressForPage(msg, 4)).toBeNull();
      expect(progressForPage(msg, 6)).toBeNull();
      expect(progressForPage(msg, 7)).toEqual(msg);
    }
    expect(parsePortEvent(suggest, 's')).toEqual(suggest);
    expect(parsePortEvent(checked, 's')).toBeNull();
    expect(parseWebTourCheckEvent(checked, 's')).toEqual(checked);
    expect(parseWebTourCheckEvent(suggest, 's')).toBeNull();
    for (const bad of [
      { ...suggest, locator: { role: 'button', evil: 'x' } },
      { ...suggest, locator: { role: 'button', frames: [] } },
      { ...suggest, locator: 'button' },
      { ...suggest, stepId: '' },
      { ...suggest, stepIndex: -1 },
      { ...suggest, setId: 'other' },
    ])
      expect(parsePortEvent(bad, 's')).toBeNull();
  });

  it('carries a fresh picture only to a page that reads it (C15)', () => {
    const picture = {
      dataUrl: 'data:image/jpeg;base64,AAAA',
      w: 400,
      h: 200,
      target: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
      cssW: 400,
    };
    const checked = {
      type: 'web-tour/suggest' as const,
      setId: 's',
      stepIndex: 1,
      stepId: 'b',
      locator: { role: 'button', name: 'Save' },
      runId: 'r1',
      picture,
    };
    expect(parseWebTourCheckEvent(checked, 's')).toEqual(checked);
    const { runId: _runId, ...adminRun } = checked;
    expect(parsePortEvent(adminRun, 's')).toEqual(adminRun);
    expect(progressForPage(adminRun, 24)).toEqual(adminRun);
    expect(progressForPage(adminRun, 23)).not.toHaveProperty('picture');
    for (const bad of [
      { ...picture, dataUrl: 'data:image/png;base64,AAAA' },
      { ...picture, target: { x: 0.9, y: 0, w: 0.5, h: 1 } },
      'picture',
    ])
      expect(
        parseWebTourCheckEvent({ ...checked, picture: bad }, 's')
      ).not.toHaveProperty('picture');
    expect(progressForPage(checked, 23)).toEqual(checked);
    expect(progressForPage(checked, 22)).not.toHaveProperty('picture');
    expect(progressForPage(checked, 22)).toMatchObject({ stepId: 'b' });
  });

  it('offers Check tour only on a protocol 6 extension in a staff profile', () => {
    const ready = (protocol: number, profile: 'staff' | 'other') =>
      ({ kind: 'ready', protocol, version: '1', profile }) as const;
    expect(canCheckWebTours(ready(5, 'staff'))).toBe(false);
    expect(canCheckWebTours(ready(6, 'other'))).toBe(false);
    expect(canCheckWebTours(ready(6, 'staff'))).toBe(true);
    expect(canCheckWebTours({ kind: 'none' })).toBe(false);
  });

  it('encodes bytes as base64', () => {
    expect(toBase64(new Uint8Array([104, 105]))).toBe('aGk=');
  });

  it('tracks progress and keeps the latest match per step', () => {
    let play = reducePlay(
      { kind: 'idle' },
      {
        type: 'web-tour/step',
        setId: 's',
        stepIndex: 0,
        stepId: 'a',
        match: 'none',
      }
    );
    play = reducePlay(play, {
      type: 'web-tour/step',
      setId: 's',
      stepIndex: 0,
      stepId: 'a',
      match: 'role',
    });
    play = reducePlay(play, {
      type: 'web-tour/step',
      setId: 's',
      stepIndex: 1,
      stepId: 'b',
      match: 'css',
    });
    expect(play).toEqual({
      kind: 'playing',
      index: 1,
      furthest: 1,
      matches: { a: 'role', b: 'css' },
    });
    play = reducePlay(play, {
      type: 'web-tour/closed',
      setId: 's',
      stepIndex: 1,
    });
    expect(play).toMatchObject({ kind: 'closed', index: 1, furthest: 1 });
    play = reducePlay(play, { type: 'web-tour/done', setId: 's' });
    expect(play).toMatchObject({ kind: 'done', furthest: 1 });
  });
});

describe('web tour health', () => {
  const run = (over: object) => ({
    v: 2,
    startedAt: 0,
    furthest: 1,
    done: false,
    misses: [],
    surface: 'web' as const,
    weak: [],
    ...over,
  });

  it('splits weak entries', () => {
    expect(parseWeak('a:b:text')).toEqual({ stepId: 'a:b', clue: 'text' });
    expect(parseWeak('a:role')).toBeNull();
    expect(parseWeak(':css')).toBeNull();
    expect(parseWeak('a:score')).toEqual({ stepId: 'a', clue: 'score' });
  });

  it('counts only web runs of the current version', () => {
    const stats = webFieldStatsOf(
      [
        run({ misses: ['a'], done: true }),
        run({ weak: ['b:text', 'b:text'] }),
        run({ weak: ['c:score'] }),
        run({ v: 1, misses: ['b'] }),
        { ...run({ misses: ['b'] }), surface: undefined },
      ],
      2
    );
    expect(stats.runs).toBe(3);
    expect(stats.done).toBe(1);
    expect(stats.misses.get('a')).toBe(1);
    expect(stats.misses.has('b')).toBe(false);
    expect(stats.weak.get('b')).toEqual({ text: 1, css: 0, score: 0 });
    expect(stats.weak.get('c')).toEqual({ text: 0, css: 0, score: 1 });
    expect(webStepState('a', stats)).toBe('ok');
    expect(webStepState('b', stats)).toBe('ok');
    expect(webStepState('c', stats)).toBe('ok');
    expect(webStepState('d', stats)).toBe('ok');
    expect(webStepState('a', null)).toBe('ok');
  });

  it('flags a step only when it struggles in more than one run (C16)', () => {
    const stats = webFieldStatsOf(
      [
        run({ misses: ['a'] }),
        run({ misses: ['a'] }),
        run({ weak: ['b:score'] }),
        run({ weak: ['b:text'] }),
        run({ misses: ['c'] }),
        run({ weak: ['c:score'] }),
        run({ misses: ['d'] }),
      ],
      2
    );
    expect(webStepState('a', stats)).toBe('missed');
    expect(webStepState('b', stats)).toBe('weak');
    expect(webStepState('c', stats)).toBe('missed');
    expect(webStepState('d', stats)).toBe('ok');
  });
});

describe('step conditions in the handoff (E6)', () => {
  const steps: HubStep[] = [
    {
      id: 'a',
      xPct: 0,
      yPct: 0,
      imageIndex: 0,
      interactionType: 'tooltip',
      web: {
        urlPattern: 'https://lms.example/home',
        action: 'click',
        locator: { role: 'button', name: 'Go' },
        showWhen: { kind: 'target' },
        doneWhen: { kind: 'url', pattern: 'https://lms.example/done' },
      },
    },
  ];

  it('sends conditions only to an extension that plays them', () => {
    const old = buildHandoff('s', 1, 'T', steps, new Map(), true);
    expect(old.conditions).toBeUndefined();
    expect(parseWebTourStartTour(old)).not.toBeNull();
    const now = buildHandoff('s', 1, 'T', steps, new Map(), true, true);
    expect(now.conditions).toEqual({
      a: {
        showWhen: { kind: 'target' },
        doneWhen: { kind: 'url', pattern: 'https://lms.example/done' },
      },
    });
    expect(parseWebTourStartTour(now)?.conditions).toEqual(now.conditions);
  });

  it('refuses conditions for a step the tour does not have, or of an unknown kind', () => {
    const now = buildHandoff('s', 1, 'T', steps, new Map(), true, true);
    expect(
      parseWebTourStartTour({
        ...now,
        conditions: { z: { showWhen: { kind: 'target' } } },
      })
    ).toBeNull();
    expect(
      parseWebTourStartTour({
        ...now,
        conditions: { a: { showWhen: { kind: 'cookie' } } },
      })
    ).toBeNull();
  });
});
