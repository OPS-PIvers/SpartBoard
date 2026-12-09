import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseSketch } from '@/utils/sketch';
import { pieceMarker } from '@/utils/pieceMarker';
import { dateFieldText, styleFromClasses, unpackWidget } from './unpackWidget';

const rectOf = (el: Element | null): DOMRect => {
  const raw = el?.getAttribute?.('data-r');
  const [x, y, w, h] = raw ? raw.split(',').map(Number) : [0, 0, 0, 0];
  return {
    x,
    y,
    left: x,
    top: y,
    width: w,
    height: h,
    right: x + w,
    bottom: y + h,
    toJSON: () => ({}),
  };
};

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      return rectOf(this);
    }
  );
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: Range) {
      return rectOf(this.startContainer.parentElement);
    },
  });
});
afterEach(() => vi.restoreAllMocks());

const mount = (html: string): HTMLElement => {
  document.body.innerHTML = html;
  return document.querySelector('[data-root]') as HTMLElement;
};

const hasUndefined = (v: unknown): boolean =>
  v === undefined ||
  (typeof v === 'object' && v !== null && Object.values(v).some(hasUndefined));

let n = 0;
const ids = () => `p${++n}`;

describe('styleFromClasses', () => {
  it('buckets classes and ignores state variants', () => {
    expect(
      styleFromClasses(
        'bg-white hover:bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs text-slate-500 font-black uppercase tracking-widest text-center bg-cover'.split(
          ' '
        )
      )
    ).toEqual({
      bg: 'bg-white',
      border: 'border border-slate-200',
      radius: 'rounded-xl',
      padding: 'px-3 py-1.5',
      textSize: 'text-xs',
      textColor: 'text-slate-500',
      weight: 'font-black',
      case: 'uppercase',
      tracking: 'tracking-widest',
      align: 'text-center',
    });
  });

  it('keeps arbitrary values that contain a colon', () => {
    expect(
      styleFromClasses(['text-[color:var(--accent)]', 'hover:bg-red-50'])
        .textColor
    ).toBe('text-[color:var(--accent)]');
  });

  it('tells arbitrary text sizes from colours', () => {
    const s = styleFromClasses([
      'text-[length:calc(1rem*var(--x))]',
      'text-[#123456]',
    ]);
    expect(s.textSize).toBe('text-[length:calc(1rem*var(--x))]');
    expect(s.textColor).toBe('text-[#123456]');
  });
});

describe('unpackWidget', () => {
  it('turns markers into components and the rest into boxes and text', () => {
    const marker = pieceMarker('Button', { variant: 'primary', size: 'sm' });
    const root = mount(`
      <div data-root data-r="100,50,400,300" class="bg-white rounded-2xl">
        <div data-r="100,50,400,300">
          <header data-r="110,60,380,40" class="flex items-center gap-2 border-b border-slate-200">
            <svg class="lucide lucide-trash lucide-trash-2 w-4 h-4 text-red-500" data-r="110,70,16,16"></svg>
            <h3 data-r="134,60,196,40" class="text-sm font-bold text-slate-700">Saved</h3>
          </header>
        </div>
        <button data-piece="${marker['data-piece']}" data-piece-props='${marker['data-piece-props']}' data-piece-text="children" data-r="120,250,80,30">
          <svg class="lucide lucide-plus" data-r="122,255,10,10"></svg>Add
        </button>
        <p data-r="120,150,200,20" style="display:none">Hidden</p>
        <div data-r="0,0,0,0"><span data-r="120,200,100,20">3 of 6 submitted</span></div>
      </div>`);
    const pieces = unpackWidget(root, 'f1', 'checklist', {
      newId: ids,
      measure: false,
      sourceFile: 'components/widgets/Checklist',
      matchCopy: (t) =>
        t === 'Saved'
          ? { source: 'locale', key: 'common.saved' }
          : { source: 'new' },
    });

    const [rootPiece] = pieces;
    expect(rootPiece).toMatchObject({
      kind: 'box',
      parentId: null,
      x: 0,
      y: 0,
      w: 400,
      h: 300,
      style: { bg: 'bg-white', radius: 'rounded-2xl' },
    });

    const header = pieces.find((p) => p.kind === 'box' && p.layout);
    expect(header).toMatchObject({
      parentId: rootPiece.id,
      x: 10,
      y: 10,
      layout: { direction: 'row', gap: 'gap-2', align: 'center' },
    });

    const icon = pieces.find((p) => p.kind === 'icon');
    expect(icon).toMatchObject({
      icon: 'Trash2',
      parentId: header?.id,
      style: { textColor: 'text-red-500' },
    });

    const title = pieces.find((p) => p.kind === 'text' && p.text === 'Saved');
    expect(title).toMatchObject({
      copy: { source: 'locale', key: 'common.saved' },
      origin: { widgetType: 'checklist', file: 'components/widgets/Checklist' },
      style: { textSize: 'text-sm', weight: 'font-bold' },
    });

    const button = pieces.find((p) => p.kind === 'component');
    expect(button).toMatchObject({
      component: 'Button',
      props: {
        variant: 'primary',
        size: 'sm',
        children: 'Add',
        icon: 'Plus',
      },
      origin: { file: 'components/common/Button.tsx' },
    });
    expect(pieces.some((p) => p.parentId === button?.id)).toBe(false);

    expect(pieces.some((p) => p.kind === 'text' && p.text === 'Hidden')).toBe(
      false
    );
    const nested = pieces.find(
      (p) => p.kind === 'text' && p.text === '3 of 6 submitted'
    );
    expect(nested).toMatchObject({
      parentId: rootPiece.id,
      x: 20,
      y: 150,
      copy: { source: 'new' },
    });

    expect(hasUndefined(pieces)).toBe(false);
    // The single-child wrapper with no look of its own is folded away.
    expect(pieces.filter((p) => p.kind === 'box')).toHaveLength(2);
    // Orders are unique among siblings.
    const siblings = pieces
      .filter((p) => p.parentId === rootPiece.id)
      .map((p) => p.order);
    expect(new Set(siblings).size).toBe(siblings.length);
  });

  it('leaves out the window resize corners and grab strips', () => {
    const root = mount(
      `<div data-root data-r="0,0,200,100" class="bg-white"><span data-r="10,10,50,20" class="bg-blue-800">Save</span><div class="resize-handle bg-white" data-r="180,80,36,36"><svg data-r="180,80,36,36"></svg></div><div data-inner-edge-strip="top" class="bg-white" data-r="0,0,200,8"></div></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'text', {
      newId: ids,
      measure: false,
    });
    expect(pieces.some((p) => p.w === 36 || p.h === 8)).toBe(false);
    expect(pieces.some((p) => p.kind === 'text' && p.text === 'Save')).toBe(
      true
    );
  });

  it('drops an empty layer of its own that ignores the pointer and paints nothing it keeps', () => {
    const root = mount(
      `<div data-root data-r="0,0,200,100" class="bg-white"><div style="pointer-events:none;background-image:linear-gradient(red, blue)" data-r="10,10,50,50"></div><div class="bg-slate-800/70 pointer-events-none" data-r="0,0,200,100"></div><div class="pointer-events-none" data-r="0,80,200,10"><div class="bg-red-500 rounded" data-r="0,80,200,10"></div></div><div class="h-2" style="background-image:linear-gradient(red, blue)" data-r="0,50,200,8"></div></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'text', {
      newId: ids,
      measure: false,
    });
    expect(pieces.filter((p) => p.parentId !== null).map((p) => p.h)).toEqual([
      100, 10, 8,
    ]);
  });

  it('keeps mixed text runs as their own Pieces', () => {
    const root = mount(
      `<div data-root data-r="0,0,200,100" class="flex gap-1">Hello <b data-r="40,0,30,20" class="font-bold">there</b></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'text', {
      newId: ids,
      measure: false,
    });
    expect(
      pieces
        .filter((p) => p.kind === 'text')
        .map((p) => (p.kind === 'text' ? p.text : ''))
    ).toEqual(['Hello', 'there']);
  });

  it('keeps wrapped text that mixes bold and plain words as one Piece', () => {
    const root = mount(
      `<div data-root data-r="0,0,300,200" class="bg-white"><p data-r="10,10,200,60" class="leading-snug">We value <strong data-r="70,10,90,20" class="font-black">authentic skill</strong> development and <em data-r="0,30,40,20">meaningful</em> work.</p></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'ai-responsible-use', {
      newId: ids,
      measure: false,
    });
    const texts = pieces.filter((p) => p.kind === 'text');
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatchObject({
      text: 'We value authentic skill development and meaningful work.',
      x: 10,
      y: 10,
      w: 200,
      h: 60,
      runs: [
        { text: 'We value ' },
        { text: 'authentic skill', style: { weight: 'font-black' } },
        { text: ' development and ' },
        { text: 'meaningful', style: { decoration: 'italic' } },
        { text: ' work.' },
      ],
    });
  });

  it('turns a line break inside text into a new line', () => {
    const root = mount(
      `<div data-root data-r="0,0,300,200" class="bg-white"><p data-r="10,10,200,40">First line<br>Second line</p></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'text', {
      newId: ids,
      measure: false,
    });
    expect(
      pieces
        .filter((p) => p.kind === 'text')
        .map((p) => p.kind === 'text' && p.text)
    ).toEqual(['First line\nSecond line']);
  });

  it('keeps one styled span on its own when nothing else shares its line', () => {
    const root = mount(
      `<div data-root data-r="0,0,300,200" class="bg-white"><p data-r="10,10,200,20"><span data-r="10,10,40,20" class="text-xs">Hi</span></p></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'text', {
      newId: ids,
      measure: false,
    });
    const text = pieces.find((p) => p.kind === 'text');
    expect(text).toMatchObject({ text: 'Hi', style: { textSize: 'text-xs' } });
    expect(text && 'runs' in text).toBe(false);
  });

  it('keeps subpixel positions instead of rounding each Piece', () => {
    const root = mount(
      `<div data-root data-r="0,0,300,200" class="bg-white"><div data-r="10.5,20.25,100.75,30.5" class="bg-slate-50"></div></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'text', {
      newId: ids,
      measure: false,
    });
    expect(pieces[1]).toMatchObject({ x: 10.5, y: 20.25, w: 100.75, h: 30.5 });
  });

  it('survives a round trip through parseSketch', () => {
    const root = mount(
      `<div data-root data-r="0,0,200,100" class="bg-slate-50"><span data-r="10,10,50,20" class="text-xs">Hi</span></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'text', {
      newId: ids,
      measure: false,
    });
    const sketch = parseSketch('s1', {
      frames: [
        {
          id: 'f1',
          x: 0,
          y: 0,
          w: 200,
          h: 100,
          content: { kind: 'unpacked', widgetType: 'text', fixture: 'typical' },
        },
      ],
      pieces,
    });
    expect(sketch.pieces).toEqual(pieces);
  });

  it('records where a button was drawn on it and everything inside it', () => {
    const root = mount(
      `<div data-root data-r="0,0,200,100"><span data-r="0,0,40,20">Title</span><button data-r="100,40,60,20" class="bg-blue-600 rounded"><span data-r="110,44,40,12" class="text-white">Start</span></button></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'time-tool', {
      newId: ids,
      measure: false,
    });
    const title = pieces.find((p) => p.kind === 'text' && p.text === 'Title');
    const start = pieces.find((p) => p.kind === 'text' && p.text === 'Start');
    const button = pieces.find((p) => p.id === start?.parentId);
    expect(title?.origin?.at).toBeUndefined();
    expect(button?.origin?.at).toEqual({ x: 130, y: 50 });
    // Moved out of the button on its own, the label still clicks the button.
    expect(start?.origin?.at).toEqual({ x: 130, y: 50 });
  });

  it('skips a disabled button', () => {
    const root = mount(
      `<div data-root data-r="0,0,200,100"><button disabled data-r="100,40,60,20" class="bg-blue-600"><span data-r="110,44,40,12">Go</span></button></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'time-tool', {
      newId: ids,
      measure: false,
    });
    expect(pieces.some((p) => p.origin?.at)).toBe(false);
  });

  it('records inline accent colours as arbitrary classes', () => {
    const root = mount(
      `<div data-root data-r="0,0,200,100" style="background-color: rgb(4, 120, 87)"><span data-r="0,0,50,20" style="color: rgb(255, 255, 255)">Hi</span><span data-r="60,0,50,20" class="text-white">Yo</span></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'quiz', {
      newId: ids,
      measure: false,
    });
    expect(pieces[0].style?.bg).toBe('bg-[rgb(4,120,87)]');
    expect(pieces[1].style?.textColor).toBe('text-[rgb(255,255,255)]');
    expect(pieces[2].style?.textColor).toBe('text-white');
  });

  it('splits a text-only element with its own look into a box and its text', () => {
    const root = mount(
      `<div data-root data-r="0,0,200,100"><span data-r="10,10,30,30" class="bg-red-600 rounded-full flex items-center justify-center text-white">1</span></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'lunchCount', {
      newId: ids,
      measure: false,
    });
    const circle = pieces.find((p) => p.kind === 'box' && p.style?.bg);
    expect(circle).toMatchObject({
      style: { bg: 'bg-red-600', radius: 'rounded-full' },
    });
    expect(pieces.find((p) => p.kind === 'text')).toMatchObject({
      parentId: circle?.id,
      text: '1',
      style: { textColor: 'text-white' },
    });
    expect(hasUndefined(pieces)).toBe(false);
  });

  it('leaves out screen-reader-only text', () => {
    const marker = pieceMarker('Button', {}, 'children');
    const root = mount(
      `<div data-root data-r="0,0,200,100" class="bg-white"><button data-piece="${marker['data-piece']}" data-piece-text="children" data-r="0,0,40,40"><svg class="lucide lucide-save" data-r="0,0,10,10"></svg><span class="sr-only" data-r="0,0,1,1">Save</span></button><span class="sr-only" data-r="0,0,1,1">Hidden</span></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'quiz', {
      newId: ids,
      measure: false,
    });
    expect(pieces.find((p) => p.kind === 'component')).toMatchObject({
      props: { icon: 'Save' },
    });
    expect(pieces.find((p) => p.kind === 'component')).toMatchObject({
      props: { children: '' },
    });
    expect(pieces.some((p) => p.kind === 'text')).toBe(false);
  });

  it('records inline clamp, decoration and overflow as classes', () => {
    const root = mount(
      `<div data-root data-r="0,0,200,100" class="bg-white" style="overflow: hidden"><span data-r="0,0,50,20" style="-webkit-line-clamp: 3; text-decoration: line-through">Done</span><span data-r="60,0,50,20">Yo</span></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'checklist', {
      newId: ids,
      measure: false,
    });
    expect(pieces[0].style?.overflow).toBe('overflow-hidden');
    expect(pieces[1].style).toMatchObject({
      wrap: 'line-clamp-3',
      decoration: 'line-through',
    });
  });

  it('picks the icon name that exists', () => {
    const root = mount(
      `<div data-root data-r="0,0,200,100" class="bg-white"><svg class="lucide lucide-circle-check lucide-check-circle-2" data-r="0,0,10,10"></svg><svg class="lucide lucide-x" data-r="20,0,10,10"></svg></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'checklist', {
      newId: ids,
      measure: false,
      iconExists: (n) => n === 'CircleCheck' || n === 'X',
    });
    expect(
      pieces
        .filter((p) => p.kind === 'icon')
        .map((p) => (p.kind === 'icon' ? p.icon : ''))
    ).toEqual(['CircleCheck', 'X']);
  });

  it('drops a flex layout whose children overlap, like an inset layer', () => {
    const root = mount(`
      <div data-root data-r="0,0,320,320" class="flex flex-col bg-white">
        <div data-r="1,1,318,318" class="bg-slate-50 rounded-2xl"></div>
        <div data-r="1,1,318,318" class="bg-white"><span data-r="10,10,100,20">Poll</span><span data-r="10,40,100,20">Vote</span></div>
      </div>`);
    const [top] = unpackWidget(root, 'f1', 'poll', {
      newId: ids,
      measure: false,
    });
    expect(top.kind === 'box' && top.layout).toBeFalsy();
  });

  it('keeps pure red inline backgrounds', () => {
    const root = mount(
      `<div data-root data-r="0,0,200,100" class="bg-white"><span data-r="0,0,50,20" style="background-color: rgb(255, 0, 0)">Late</span><span data-r="60,0,50,20">Yo</span></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'quiz', {
      newId: ids,
      measure: false,
    });
    expect(pieces.some((p) => p.style?.bg === 'bg-[rgb(255,0,0)]')).toBe(true);
  });

  it('skips KaTeX MathML, clipped rows and reports a cut-short result', () => {
    const root = mount(
      `<div data-root data-r="0,0,200,100" class="bg-white"><span class="katex-mathml" data-r="0,0,1,1"><span data-r="0,0,1,1">x</span></span><div data-r="0,0,200,50" style="overflow: auto" class="bg-slate-50"><p data-r="0,0,200,20">Seen</p><p data-r="0,300,200,20">Hidden</p></div></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'quiz', {
      newId: ids,
      measure: false,
    });
    const texts = pieces.flatMap((p) => (p.kind === 'text' ? [p.text] : []));
    expect(texts).toEqual(['Seen']);
    const stats = { truncated: false };
    unpackWidget(root, 'f1', 'quiz', {
      newId: ids,
      measure: false,
      maxPieces: 1,
      stats,
    });
    expect(stats.truncated).toBe(true);
  });

  it('drops icons a component has no prop for and loading spinners', () => {
    const root = mount(
      `<div data-root data-r="0,0,200,100" class="bg-white"><div data-piece="SearchField" data-r="0,0,100,30"><svg class="lucide lucide-search" data-r="0,0,10,10"></svg></div><button data-piece="Button" data-piece-text="children" data-r="0,40,100,30"><svg class="lucide lucide-loader animate-spin" data-r="0,40,10,10"></svg></button></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'quiz', {
      newId: ids,
      measure: false,
      hasIconProp: (c) => c === 'Button',
    });
    const comps = pieces.filter((p) => p.kind === 'component');
    expect(comps.every((p) => !('icon' in p.props))).toBe(true);
  });

  it('stops at the Piece limit', () => {
    const items = Array.from(
      { length: 50 },
      (_, i) => `<li data-r="0,${i * 10},100,10">Item ${i}</li>`
    ).join('');
    const root = mount(
      `<ul data-root data-r="0,0,100,500" class="bg-white">${items}</ul>`
    );
    expect(
      unpackWidget(root, 'f1', 'checklist', {
        newId: ids,
        measure: false,
        maxPieces: 10,
      }).length
    ).toBeLessThanOrEqual(10);
  });

  it('divides by the scale', () => {
    const root = mount(
      `<div data-root data-r="0,0,400,200" class="bg-white"><span data-r="20,40,100,20">Hi</span><span data-r="200,40,100,20">There</span></div>`
    );
    const pieces = unpackWidget(root, 'f1', 'text', {
      newId: ids,
      measure: false,
      scale: 2,
    });
    expect(pieces[0]).toMatchObject({ w: 200, h: 100 });
    expect(pieces[1]).toMatchObject({ x: 10, y: 20, w: 50, h: 10 });
  });
});

describe('dateFieldText', () => {
  it('shows date and time fields as the browser does', () => {
    expect(dateFieldText('date', '2026-12-06')).toBe('12/06/2026');
    expect(dateFieldText('time', '17:32')).toBe('05:32 PM');
    expect(dateFieldText('time', '00:05')).toBe('12:05 AM');
    expect(dateFieldText('datetime-local', '2026-12-09T09:15')).toBe(
      '12/09/2026, 09:15 AM'
    );
    expect(dateFieldText('date', '')).toBe('');
  });
});
