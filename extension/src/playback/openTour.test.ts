import { describe, expect, it } from 'vitest';
import { openedTour, resumedStart } from './openTour';
import { openingUrl } from './controller';

const reply = (over: Record<string, unknown> = {}) => ({
  setId: 'set1',
  version: 1700,
  title: 'Post a grade',
  steps: [
    {
      id: 'a',
      label: 'Open Gradebook',
      text: 'Click it.',
      web: {
        urlPattern: 'https://app.example.com/course/*/home',
        action: 'click',
        locator: { role: 'link', name: 'Gradebook', heading: 'Course' },
      },
    },
    {
      id: 'b',
      label: 'Read',
      text: '',
      web: {
        urlPattern: 'https://app.example.com/course/*/grades',
        action: 'observe',
        locator: { text: 'Grades' },
      },
    },
  ],
  pictures: { b: { mime: 'image/png', data: 'AAAA', w: 10, h: 10 } },
  ...over,
});

describe('openedTour', () => {
  it('opens the start page and carries step pages the server sent, dropping bad ones', () => {
    const opened = openedTour(
      'set1',
      reply({
        startPage: 'https://vids.new',
        openUrls: { b: 'https://vids.new', a: 'http://nope.example' },
      })
    );
    expect(opened?.start.tour.startUrl).toBe('https://vids.new/');
    expect(opened?.start.tour.steps.map((s) => s.openUrl)).toEqual([
      undefined,
      'https://vids.new/',
    ]);
    const plain = openedTour('set1', reply({ startPage: 'vids.new' }));
    expect(plain?.start.tour.startUrl).toBe('https://app.example.com/');
  });

  it('carries the markup the server sent with a picture, and drops malformed markup (E5)', () => {
    const box = { id: 'm1', kind: 'box', x: 0.1, y: 0.1, w: 0.2, h: 0.2 };
    const pic = { mime: 'image/png', data: 'AAAA', w: 10, h: 10 };
    const opened = openedTour(
      'set1',
      reply({ pictures: { b: { ...pic, markup: [box] } } })
    );
    expect(opened?.start.tour.steps.map((s) => s.markup)).toEqual([
      undefined,
      [box],
    ]);
    const aimed = openedTour(
      'set1',
      reply({
        pictures: { b: { ...pic, target: { x: 0.1, y: 0.1, w: 0.5, h: 0.2 } } },
      })
    );
    expect(aimed?.start.tour.steps[1].target).toEqual({
      x: 0.1,
      y: 0.1,
      w: 0.5,
      h: 0.2,
    });
    const bad = openedTour(
      'set1',
      reply({ pictures: { b: { ...pic, markup: [{ kind: 'x' }] } } })
    );
    expect(bad?.start.tour.steps[1].markup).toBeUndefined();
  });

  it('builds the tour to play from step 1, with pictures and scored clues', () => {
    const opened = openedTour('set1', reply());
    expect(opened?.start).toMatchObject({
      version: 1700,
      stepIndex: 0,
      tour: {
        id: 'set1',
        title: 'Post a grade',
        startUrl: 'https://app.example.com/',
      },
    });
    expect(opened?.start.tour.steps.map((s) => s.hasPicture)).toEqual([
      false,
      true,
    ]);
    expect(opened?.start.tour.steps[0].clues).toMatchObject({
      heading: 'Course',
    });
    expect(opened?.locators.a).toMatchObject({ role: 'link' });
  });

  it("opens a step's own address when it has no wildcard", () => {
    const r = reply();
    (r.steps[0].web as { urlPattern: string }).urlPattern =
      'https://app.example.com/home';
    expect(openedTour('set1', r)?.start.tour.startUrl).toBe(
      'https://app.example.com/home'
    );
  });

  it('refuses a reply it would refuse from a page', () => {
    expect(openedTour('set1', null)).toBeNull();
    expect(openedTour('set1', reply({ steps: [] }))).toBeNull();
    expect(openedTour('set1', reply({ version: 'x' }))).toBeNull();
    const bad = reply();
    (bad.steps[0].web as { urlPattern: string }).urlPattern =
      'http://app.example.com/';
    expect(openedTour('set1', bad)).toBeNull();
  });

  it('skips a malformed picture and keeps the tour', () => {
    const opened = openedTour(
      'set1',
      reply({ pictures: { b: { mime: 'image/gif', data: 'A', w: 1, h: 1 } } })
    );
    expect(opened?.start.pictures).toEqual({});
  });

  it('keeps Message steps in their place and opens on the first targeted step (X8, X9)', () => {
    const base = reply();
    const opened = openedTour(
      'set1',
      reply({
        steps: [
          { id: 'm0', label: 'Welcome', text: 'Here we go.', message: true },
          base.steps[0],
          { id: 'm1', label: 'Now Claude', message: true },
          base.steps[1],
        ],
      })
    );
    expect(opened?.start.tour.steps.map((s) => [s.id, !!s.message])).toEqual([
      ['m0', true],
      ['a', false],
      ['m1', true],
      ['b', false],
    ]);
    expect(opened?.start.tour.startUrl).toBe('https://app.example.com/');
    expect(opened?.start.tour.steps[0]).toMatchObject({
      title: 'Welcome',
      text: 'Here we go.',
      urlPattern: '',
      hasPicture: false,
    });
    expect(Object.keys(opened?.locators ?? {})).toEqual(['a', 'b']);
  });

  it('refuses a tour of Message steps only', () => {
    expect(
      openedTour('set1', reply({ steps: [{ id: 'm0', message: true }] }))
    ).toBeNull();
  });
});

describe('resumedStart', () => {
  const A = 'https://app.example.com/a';
  const B = 'https://app.example.com/b/*';
  const target = (id: string, urlPattern: string) => ({
    id,
    web: { urlPattern, action: 'click', locator: { role: 'link', name: id } },
  });
  const startOf = (over: Record<string, unknown> = {}) => {
    const opened = openedTour(
      'set1',
      reply({
        pictures: {},
        steps: [
          target('s1', A),
          target('s2', B),
          { id: 'm', label: 'Next part', message: true },
          target('s3', B),
          target('s4', B),
          { id: 'end', label: 'All set', message: true },
        ],
        ...over,
      })
    );
    if (!opened) throw new Error('fixture');
    return opened.start;
  };

  it('starts at the exact step in place when the tab is on its page', () => {
    const url = 'https://app.example.com/b/42';
    const { start, inPlace } = resumedStart(startOf(), 4, url);
    expect(inPlace).toBe(true);
    expect(start.stepIndex).toBe(4);
    expect(openingUrl(start)).toBe(url);
  });

  it("backs up to the first step of that page's run anywhere else, from the start page", () => {
    for (const url of [undefined, 'https://app.example.com/a']) {
      const { start, inPlace } = resumedStart(startOf(), 4, url);
      expect(inPlace).toBe(false);
      expect(start.stepIndex).toBe(1);
      expect(openingUrl(start)).toBe(startOf().tour.startUrl);
    }
  });

  it("opens the first step's own page when it has one", () => {
    const openUrl = 'https://app.example.com/b/new';
    const start = startOf({ openUrls: { s2: openUrl } });
    expect(openingUrl(resumedStart(start, 4, undefined).start)).toBe(openUrl);
  });

  it('counts a last Message step as on the page before it', () => {
    const url = 'https://app.example.com/b/42';
    expect(resumedStart(startOf(), 5, url).start.stepIndex).toBe(5);
    expect(resumedStart(startOf(), 5, undefined).start.stepIndex).toBe(1);
  });

  it('never goes past the last step', () => {
    const url = 'https://app.example.com/b/42';
    expect(resumedStart(startOf(), 400, url).start.stepIndex).toBe(5);
  });
});
