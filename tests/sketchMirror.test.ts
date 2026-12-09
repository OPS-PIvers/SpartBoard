import { describe, expect, it } from 'vitest';
import { parseSavedComponent, parseSketch } from '@/utils/sketch';
import {
  parseSavedComponent as parseComponentOnServer,
  parseSketch as parseOnServer,
} from '@/functions/src/mcp/sketchTypes';
import type { PieceStyle } from '@/types/sketch';

// The connector's copy (functions/src/mcp/sketchTypes.ts) must read every Sketch exactly as the app does.
const ALL_STYLE_KEYS: Required<PieceStyle> = {
  bg: 'bg-white',
  textColor: 'text-slate-700',
  border: 'border border-slate-200',
  radius: 'rounded-2xl',
  shadow: 'shadow-sm',
  padding: 'px-3 py-1.5',
  font: 'font-sans',
  textSize: 'text-sm',
  weight: 'font-semibold',
  align: 'text-center',
  case: 'uppercase',
  tracking: 'tracking-wide',
  leading: 'leading-tight',
  overflow: 'overflow-hidden',
  wrap: 'truncate',
  decoration: 'line-through',
  opacity: 'opacity-60',
  outline: 'outline-[4px] outline-[rgb(250,204,21)]',
  fill: 'fill-[rgb(255,255,255)]',
  stroke: 'stroke-[2.5px]',
  backdrop: 'backdrop-blur-[4px]',
  turn: 'rotate-[45deg] scale-[0.5_0.5]',
};

const SAMPLES: unknown[] = [
  null,
  'nonsense',
  {},
  {
    title: 'Everything',
    status: 'built',
    builtPrUrl: 'https://github.com/a/b/pull/1',
    createdBy: { uid: 'u', email: 'e', name: 'n' },
    updatedAt: 3,
    chosenFrameId: 'f2',
    picturePath: 'playground_sketches/s/picture.png',
    pictureUpdatedAt: 4,
    frames: [
      {
        id: 'f1',
        x: 1,
        y: 2,
        w: 0,
        h: -5,
        content: {
          kind: 'widget',
          widgetType: 'poll',
          fixture: 'stress',
          windowW: 320,
          windowH: 300,
          view: 'results',
          toolbar: true,
          unpack: {
            state: 'locked',
            fingerprint: 'abc',
            base: [
              {
                id: 'b1',
                frameId: 'f1',
                kind: 'box',
                picture: 'data:image/png;base64,AA',
                x: 1,
                y: 2,
                w: 3,
                h: 4,
              },
              {
                id: 'b2',
                frameId: 'f1',
                parentId: 'b1',
                kind: 'text',
                text: 'Hi',
                copy: { source: 'new' },
              },
              'junk',
            ],
          },
          clicks: [
            { x: 10.123, y: 20 },
            { x: -1, y: 4 },
            'x',
            { x: 9000, y: 1 },
          ],
        },
        showChrome: false,
        showSettings: true,
        sizesDesignedAt: [{ w: 10, h: 10 }, { w: 0, h: 3 }, 'x'],
        fill: 'bg-amber-100',
      },
      {
        id: 'f2',
        content: {
          kind: 'shell',
          shell: 'assignment',
          assignmentView: 'grader',
        },
      },
      {
        id: 'f5',
        content: { kind: 'shell', shell: 'blank' },
        fill: 'bg-[#1a2b3c]',
      },
      {
        id: 'f6',
        content: { kind: 'shell', shell: 'blank' },
        fill: 'bg-[red]',
      },
      { content: {} },
      { id: 'f4', fill: 'bg-white border' },
      { id: 'f3', content: { kind: 'unpacked', widgetType: 'quiz' } },
      {
        id: 'f4',
        content: {
          kind: 'widget',
          widgetType: 'clock',
          unpack: { state: 'locked', fingerprint: 'abc' },
        },
      },
      {
        id: 'f5',
        content: {
          kind: 'widget',
          widgetType: 'clock',
          unpack: { state: 'bogus', fingerprint: 'abc' },
        },
      },
    ],
    pieces: [
      {
        id: 'a',
        frameId: 'f1',
        kind: 'box',
        style: { ...ALL_STYLE_KEYS, extra: 'x', bg: '' },
        layout: {
          direction: 'row',
          gap: 'gap-4',
          align: 'center',
          justify: 'bogus',
        },
        pins: { left: true, right: 'yes' },
        origin: {
          widgetType: 'poll',
          file: 'components/widgets/Poll/Widget.tsx',
          at: { x: 40.5, y: 12 },
        },
        name: 'Header',
      },
      {
        id: 'b',
        frameId: 'f1',
        parentId: 'a',
        kind: 'text',
        text: 'Hi',
        copy: { source: 'locale', key: 'k' },
      },
      {
        id: 'c',
        frameId: 'f2',
        parentId: 'a',
        kind: 'text',
        text: 'Moved',
        copy: { source: 'locale' },
      },
      {
        id: 'r1',
        frameId: 'f1',
        kind: 'text',
        text: 'We value skill.',
        copy: { source: 'new' },
        runs: [
          { text: 'We value ' },
          { text: 'skill', style: { weight: 'font-black', bogus: 'x' } },
          { text: '.' },
        ],
      },
      {
        id: 'r2',
        frameId: 'f1',
        kind: 'text',
        text: 'Edited',
        copy: { source: 'new' },
        runs: [{ text: 'Old words' }],
      },
      { id: 'd', frameId: 'f1', kind: 'icon' },
      {
        id: 'pic',
        frameId: 'f1',
        kind: 'box',
        picture: 'data:image/png;base64,AAAA',
      },
      {
        id: 'web',
        frameId: 'f1',
        kind: 'box',
        picture: 'https://x.test/a.png',
      },
      { id: 'e', frameId: 'f1', kind: 'icon', icon: 'Trash2' },
      {
        id: 'f',
        frameId: 'f1',
        kind: 'component',
        component: 'Button',
        props: { a: 1, b: NaN, c: {}, d: null, e: 'x', f: true },
      },
      {
        id: 's1',
        frameId: 'f1',
        kind: 'shape',
        shape: 'arrow',
        direction: 'down-left',
        thickness: 99,
      },
      {
        id: 's2',
        frameId: 'f1',
        kind: 'shape',
        shape: 'ellipse',
        thickness: 2.4,
      },
      { id: 's3', frameId: 'f1', kind: 'shape', shape: 'star' },
      {
        id: 's4',
        frameId: 'f1',
        kind: 'shape',
        shape: 'line',
        direction: 'sideways',
      },
      { id: 'g', frameId: 'gone', kind: 'line' },
      { id: 'h', frameId: 'f1', kind: 'mystery' },
    ],
    instructions: [
      { id: 'n', kind: 'note', text: 'Do this', frameId: 'f1' },
      {
        id: 'r',
        kind: 'arrow',
        x: 1,
        y: 2,
        toX: 3,
        toY: 4,
        pieceId: 'a',
        text: '',
      },
      { id: 'q', kind: 'other' },
      { kind: 'note' },
    ],
  },
  {
    frames: [
      { id: 'p1', content: { kind: 'shell', shell: 'blank', packed: true } },
      { id: 'p2', content: { kind: 'shell', shell: 'blank', packed: 'yes' } },
    ],
    pieces: [
      { id: 'l1', frameId: 'p1', kind: 'box', link: { frameId: 'p2' } },
      {
        id: 'l2',
        frameId: 'p1',
        kind: 'box',
        link: { frameId: 'p2', open: 'dialog' },
      },
      { id: 'l3', frameId: 'p1', kind: 'box', link: { frameId: 'p1' } },
      { id: 'l4', frameId: 'p1', kind: 'box', link: { frameId: 'gone' } },
      { id: 'l5', frameId: 'p2', kind: 'box', link: 'p1' },
      {
        id: 'l6',
        frameId: 'p2',
        kind: 'box',
        link: { frameId: 'p1', open: 'popover' },
      },
    ],
  },
];

describe('connector Sketch mirror', () => {
  it.each(SAMPLES.map((s, i) => [i, s]))(
    'parses sample %i the same as the app',
    (_i, sample) => {
      expect(parseOnServer('s', sample)).toEqual(parseSketch('s', sample));
    }
  );

  it('keeps every style key the app keeps', () => {
    const style = (
      parseOnServer('s', SAMPLES[3]).pieces[0] as { style?: unknown }
    ).style;
    expect(Object.keys(style ?? {}).sort()).toEqual(
      Object.keys(ALL_STYLE_KEYS)
        .filter((k) => k !== 'bg')
        .sort()
    );
  });
});

const COMPONENT_SAMPLES: unknown[] = [
  null,
  {},
  {
    name: '  Results header  ',
    w: 400,
    h: 40,
    createdBy: { uid: 'u', email: 'e', name: 'n' },
    createdAt: 1,
    updatedAt: 2,
    pieces: [
      { id: 'a', frameId: 'elsewhere', kind: 'box', parentId: null },
      { id: 'b', kind: 'text', text: 'Hi', parentId: 'a' },
      {
        id: 'c',
        kind: 'box',
        parentId: 'gone',
        link: { frameId: 'x', open: 'view' },
      },
      'junk',
    ],
  },
  { name: 'x'.repeat(200), w: -5, pieces: 'nope' },
];

describe('connector saved component mirror', () => {
  it.each(COMPONENT_SAMPLES.map((s, i) => [i, s]))(
    'parses component sample %i the same as the app',
    (_i, sample) => {
      expect(parseComponentOnServer('c', sample)).toEqual(
        parseSavedComponent('c', sample)
      );
    }
  );

  it('keeps Pieces in the component frame and drops links', () => {
    const c = parseSavedComponent('c', COMPONENT_SAMPLES[2]);
    expect(c.name).toBe('Results header');
    expect(c.pieces.map((p) => [p.id, p.frameId, p.parentId])).toEqual([
      ['a', 'component', null],
      ['b', 'component', 'a'],
      ['c', 'component', null],
    ]);
    expect(c.pieces.some((p) => p.link)).toBe(false);
  });
});
