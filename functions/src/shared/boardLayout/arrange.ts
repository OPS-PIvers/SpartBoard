import {
  BOARD_LAYOUT,
  contentArea,
  intersection,
  normalizeScreen,
  toPlacedRect,
  type PlacedRect,
  type Rect,
  type ScreenShape,
} from './geometry';
import { findGaps } from './analyze';
import { orderings, partitions, type Partition } from './partitions';
import { widgetSize, type WidgetSize } from './widgetSizes';

export type BoardEdge = 'top' | 'bottom' | 'left' | 'right';

export interface ArrangeItem {
  id: string;
  type?: string;
  main?: boolean;
  across?: BoardEdge;
  from?: Rect | null;
}

export interface ArrangeOptions {
  screen?: ScreenShape;
  taken?: readonly Rect[];
}

export interface ArrangedBoard {
  rects: Record<string, PlacedRect>;
  small: string[];
  noRoom: boolean;
}

const { GAP } = BOARD_LAYOUT;
const MAIN_SHARE = 2;
const MAIN_LEAD = 1.4;
const CLEAR_LEAD = 1.25;
const EDGE_DEPTH = { top: 0.24, bottom: 0.24, left: 0.28, right: 0.28 };
const COST = {
  unfilled: 2,
  offShare: 0.6,
  outgrown: 0.8,
  floating: 0.2,
  offShape: 0.12,
  tooSmall: 4,
  split: 0.03,
  shuffled: 0.008,
  turned: 0.6,
  moved: 0.5,
} as const;

interface Piece {
  item: ArrangeItem;
  size: WidgetSize;
  share: number;
  slack?: number;
}

interface Range {
  lo: number;
  hi: number;
  share: number;
}

const rangeOf = (part: Partition, pieces: readonly Piece[]): Range => {
  if (part.kind === 'leaf') {
    const { size, share, slack = 1 } = pieces[part.index];
    return { lo: size.narrowest / slack, hi: size.widest * slack, share };
  }
  const ranges = part.parts.map((p) => rangeOf(p, pieces));
  const total = (pick: (r: Range) => number) =>
    ranges.reduce((sum, r) => sum + pick(r), 0);
  const share = total((r) => r.share);
  return part.kind === 'row'
    ? { lo: total((r) => r.lo), hi: total((r) => r.hi), share }
    : {
        lo: 1 / total((r) => 1 / r.lo),
        hi: 1 / total((r) => 1 / r.hi),
        share,
      };
};

interface Want {
  min: number;
  max: number;
  share: number;
}

const portion = (length: number, wants: readonly Want[]): number[] => {
  const out = new Array<number>(wants.length).fill(0);
  let open = wants.map((_, i) => i);
  let left = length;
  while (open.length > 0) {
    const shares = open.reduce((sum, i) => sum + wants[i].share, 0);
    const ideal = (i: number) => (left * wants[i].share) / shares;
    const clamped = (i: number) =>
      Math.min(wants[i].max, Math.max(wants[i].min, ideal(i)));
    const drift = open.reduce((sum, i) => sum + clamped(i) - ideal(i), 0);
    const settled = open.filter((i) =>
      drift > 0
        ? ideal(i) < wants[i].min
        : drift < 0
          ? ideal(i) > wants[i].max
          : clamped(i) !== ideal(i)
    );
    const done = settled.length > 0 ? settled : open;
    for (const i of done) out[i] = clamped(i);
    left -= done.reduce((sum, i) => sum + out[i], 0);
    open = open.filter((i) => !done.includes(i));
  }
  const used = out.reduce((sum, v) => sum + v, 0);
  return out.map((v) => (v * length) / Math.max(used, 1e-9));
};

const centered = (area: Rect, { lo, hi }: Pick<Range, 'lo' | 'hi'>): Rect => {
  const shape = area.w / area.h;
  const w = shape > hi ? area.h * hi : area.w;
  const h = shape < lo ? area.w / lo : area.h;
  return {
    x: area.x + (area.w - w) / 2,
    y: area.y + (area.h - h) / 2,
    w,
    h,
  };
};

const place = (
  part: Partition,
  box: Rect,
  pieces: readonly Piece[],
  into: Rect[]
): void => {
  if (part.kind === 'leaf') {
    const { size } = pieces[part.index];
    into[part.index] = pieces[part.index].slack
      ? centered(box, { lo: size.narrowest, hi: size.widest })
      : box;
    return;
  }
  const row = part.kind === 'row';
  const length = (row ? box.w : box.h) - GAP * (part.parts.length - 1);
  const lengths = portion(
    length,
    part.parts.map((p) => {
      const { lo, hi, share } = rangeOf(p, pieces);
      return row
        ? { min: lo * box.h, max: hi * box.h, share }
        : { min: box.w / hi, max: box.w / lo, share };
    })
  );
  let at = row ? box.x : box.y;
  part.parts.forEach((p, i) => {
    place(
      p,
      row ? { ...box, x: at, w: lengths[i] } : { ...box, y: at, h: lengths[i] },
      pieces,
      into
    );
    at += lengths[i] + GAP;
  });
};

const splits = (part: Partition): number =>
  part.kind === 'leaf'
    ? 0
    : 1 + part.parts.reduce((sum, p) => sum + splits(p), 0);

const mid = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

const turnedPairs = (
  pieces: readonly Piece[],
  rects: readonly Rect[]
): number => {
  let turned = 0;
  for (let a = 0; a < pieces.length; a++)
    for (let b = a + 1; b < pieces.length; b++) {
      const from = [pieces[a].item.from, pieces[b].item.from];
      if (!from[0] || !from[1]) continue;
      const [fa, fb, ta, tb] = [from[0], from[1], rects[a], rects[b]].map(mid);
      const wide = (fb.x - fa.x) / ((from[0].w + from[1].w) / 2);
      const tall = (fb.y - fa.y) / ((from[0].h + from[1].h) / 2);
      const sideways = Math.abs(wide) >= Math.abs(tall);
      const before = sideways ? fb.x - fa.x : fb.y - fa.y;
      const after = sideways ? tb.x - ta.x : tb.y - ta.y;
      if (before * after <= 0) turned += 1;
    }
  return turned;
};

const shuffledPairs = (order: readonly number[]): number =>
  order.reduce(
    (sum, v, i) => sum + order.slice(i + 1).filter((later) => later < v).length,
    0
  );

const readingScale = ({ w, h }: ScreenShape): number =>
  Math.min(1.2, Math.max(0.6, Math.min(w / 1600, h / 900)));

const shortfall = (rect: Rect, { minW, minH }: WidgetSize): number =>
  Math.max(0, Math.log(minW / rect.w)) + Math.max(0, Math.log(minH / rect.h));

const outgrownBy = (
  pieces: readonly Piece[],
  rects: readonly Rect[]
): number => {
  let over = 0;
  pieces.forEach((a, i) =>
    pieces.forEach((b, j) => {
      if (a.share <= b.share) return;
      const bigger = (rects[j].w * rects[j].h) / (rects[i].w * rects[i].h);
      const ratio = a.share / b.share;
      const crowding = bigger * (a.item.main ? CLEAR_LEAD : 1);
      if (crowding > 1) over += Math.log(crowding) * Math.log(ratio);
    })
  );
  return over;
};

const costOf = (
  pieces: readonly Piece[],
  rects: readonly Rect[],
  area: Rect,
  extra: number,
  tooMuch: number
): number => {
  const whole = area.w * area.h;
  const shares = pieces.reduce((sum, p) => sum + p.share, 0);
  const filled = rects.reduce((sum, r) => sum + r.w * r.h, 0) / whole;
  let cost = extra + COST.unfilled * (1 - filled);
  pieces.forEach(({ item, size, share }, i) => {
    const rect = rects[i];
    const part = share / shares;
    const ideal = Math.sqrt(size.narrowest * size.widest);
    cost +=
      (COST.offShare * Math.abs(Math.log((rect.w * rect.h) / whole / part))) /
      pieces.length;
    cost += COST.offShape * part * Math.abs(Math.log(rect.w / rect.h / ideal));
    cost += COST.tooSmall * shortfall(rect, size);
    if (item.from) {
      const [a, b] = [mid(item.from), mid(rect)];
      cost +=
        (COST.moved *
          (Math.abs(a.x - b.x) / area.w + Math.abs(a.y - b.y) / area.h)) /
        pieces.length;
    }
  });
  if (cost >= tooMuch) return cost;
  return (
    cost +
    COST.outgrown * outgrownBy(pieces, rects) +
    COST.turned * turnedPairs(pieces, rects)
  );
};

const scaledSize = (type: string | undefined, scale: number): WidgetSize => {
  const size = widgetSize(type);
  return { ...size, minW: size.minW * scale, minH: size.minH * scale };
};

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

const piecesOf = (items: readonly ArrangeItem[], scale: number): Piece[] => {
  const sizes = items.map((item) => scaledSize(item.type, scale));
  const areas = items.map(({ from }) => (from ? from.w * from.h : 0));
  const area = sum(areas);
  const share = sum(sizes.map((s, i) => (areas[i] > 0 ? s.share : 0)));
  const kept = (i: number) =>
    areas[i] > 0
      ? Math.min(3, Math.max(0.5, areas[i] / area / (sizes[i].share / share)))
      : 1;
  const shares = sizes.map((s, i) => s.share * kept(i));
  const biggest = Math.max(...shares.filter((_, i) => !items[i].main), 0);
  return items.map((item, i) => ({
    item,
    size: sizes[i],
    share: item.main
      ? Math.max(sizes[i].share * MAIN_SHARE, biggest * MAIN_LEAD)
      : shares[i],
  }));
};

const startOrders = (pieces: readonly Piece[]): number[][] => {
  const given = pieces.map((_, i) => i);
  const by = (key: (p: Piece) => number) =>
    [...given].sort((a, b) => key(pieces[a]) - key(pieces[b]) || a - b);
  return [
    given,
    by((p) => -p.share),
    by((p) => p.size.widest),
    ...(pieces.some((p) => p.item.from)
      ? [
          by((p) => (p.item.from ? mid(p.item.from).x : Infinity)),
          by((p) => (p.item.from ? mid(p.item.from).y : Infinity)),
        ]
      : []),
  ];
};

const isReal = (rect: Rect | undefined): boolean =>
  !!rect && rect.w >= 1 && rect.h >= 1;

const MOST_FLOATING = 4;
const FLOAT_SLACK = 3;

const floating = (pieces: readonly Piece[]): Piece[] => {
  const most = Math.max(...pieces.map((p) => p.share));
  return pieces.map((p) => (p.share < most ? { ...p, slack: FLOAT_SLACK } : p));
};

const fillArea = (
  items: readonly ArrangeItem[],
  area: Rect,
  scale: number
): Rect[] => {
  const pieces = piecesOf(items, scale);
  const fits =
    pieces.length <= MOST_FLOATING ? [pieces, floating(pieces)] : [pieces];
  const plans = partitions(pieces.length).map((part) => ({
    part,
    splits: splits(part),
  }));
  let best: Rect[] = [];
  let bestCost = Infinity;
  for (const order of orderings(pieces.length, startOrders(pieces))) {
    const shuffled = COST.shuffled * shuffledPairs(order);
    for (const fit of fits) {
      const extra = shuffled + (fit === pieces ? 0 : COST.floating);
      const ordered = order.map((i) => fit[i]);
      for (const plan of plans) {
        const rects: Rect[] = [];
        const box = centered(area, rangeOf(plan.part, ordered));
        place(plan.part, box, ordered, rects);
        if (!rects.every(isReal)) continue;
        const cost = costOf(
          ordered,
          rects,
          area,
          extra + COST.split * plan.splits,
          bestCost
        );
        if (cost >= bestCost - 1e-9) continue;
        bestCost = cost;
        best = [];
        order.forEach((i, at) => (best[i] = rects[at]));
      }
    }
  }
  return best;
};

const cutEdge = (area: Rect, edge: BoardEdge): { strip: Rect; rest: Rect } => {
  const flat = edge === 'top' || edge === 'bottom';
  const depth = (flat ? area.h : area.w) * EDGE_DEPTH[edge];
  const after = edge === 'top' || edge === 'left';
  const cut = (x: number, size: number) =>
    after
      ? { strip: x, rest: x + depth + GAP }
      : { strip: x + size - depth, rest: x };
  if (flat) {
    const y = cut(area.y, area.h);
    return {
      strip: { ...area, y: y.strip, h: depth },
      rest: { ...area, y: y.rest, h: area.h - depth - GAP },
    };
  }
  const x = cut(area.x, area.w);
  return {
    strip: { ...area, x: x.strip, w: depth },
    rest: { ...area, x: x.rest, w: area.w - depth - GAP },
  };
};

const inset = (gap: Rect, area: Rect): Rect => {
  const left = gap.x > area.x + 1 ? GAP : 0;
  const top = gap.y > area.y + 1 ? GAP : 0;
  const right = gap.x + gap.w < area.x + area.w - 1 ? GAP : 0;
  const bottom = gap.y + gap.h < area.y + area.h - 1 ? GAP : 0;
  return {
    x: gap.x + left,
    y: gap.y + top,
    w: Math.max(1, gap.w - left - right),
    h: Math.max(1, gap.h - top - bottom),
  };
};

const touches = (area: Rect, taken: readonly Rect[]) =>
  taken.some((r) => intersection(area, r) !== null);

export const openSpaces = (taken: readonly Rect[], area: Rect): Rect[] =>
  touches(area, taken)
    ? findGaps([...taken], area).map((gap) => inset(gap, area))
    : [area];

export const isTooSmall = (
  rect: Rect,
  type: string | undefined,
  screen: ScreenShape
): boolean => {
  const { minW, minH } = scaledSize(type, readingScale(screen));
  return rect.w < minW * 0.95 || rect.h < minH * 0.95;
};

const areaOf = (r: Rect) => r.w * r.h;

const MOST_SPACES = 3;
const UNPLACED = 1000;

const shareOut = (
  items: readonly ArrangeItem[],
  spaces: readonly Rect[],
  scale: number
): ArrangeItem[][] => {
  const pieces = piecesOf(items, scale);
  const groups: ArrangeItem[][] = spaces.map(() => []);
  const load = spaces.map(() => 0);
  const byWeight = pieces
    .map((_, i) => i)
    .sort((a, b) => pieces[b].share - pieces[a].share || a - b);
  for (const i of byWeight) {
    const { item, share } = pieces[i];
    const from = item.from ? mid(item.from) : null;
    const reach = (r: Rect) => {
      const fill = (share + load[spaces.indexOf(r)]) / areaOf(r);
      const overfull = Math.max(
        1,
        (fill * sum(spaces.map(areaOf))) / sum(pieces.map((p) => p.share))
      );
      const away = from ? Math.hypot(from.x - mid(r).x, from.y - mid(r).y) : 1;
      return away * overfull * overfull;
    };
    const at = spaces.reduce(
      (best, r, k) => (reach(r) < reach(spaces[best]) ? k : best),
      0
    );
    groups[at].push(item);
    load[at] += share;
  }
  return groups;
};

const fillSpaces = (
  items: readonly ArrangeItem[],
  spaces: readonly Rect[],
  scale: number
): Map<string, Rect> => {
  const attempt = (count: number) => {
    const used = spaces.slice(0, count);
    const rects = new Map<string, Rect>();
    shareOut(items, used, scale).forEach((group, k) => {
      if (group.length === 0) return;
      const filled = fillArea(group, used[k], scale);
      filled.forEach((rect, i) => rects.set(group[i].id, rect));
    });
    const worth = sum(
      piecesOf(items, scale).map(({ item, size, share }) => {
        const rect = rects.get(item.id);
        if (!rect) return -UNPLACED;
        return (
          share * Math.log(areaOf(rect)) -
          COST.tooSmall * 2 * shortfall(rect, size)
        );
      })
    );
    return { rects, worth };
  };
  return Array.from(
    { length: Math.min(MOST_SPACES, spaces.length, items.length) },
    (_, i) => attempt(i + 1)
  ).reduce((best, next) => (next.worth > best.worth ? next : best)).rects;
};

export const arrange = (
  items: readonly ArrangeItem[],
  { screen, taken = [] }: ArrangeOptions = {}
): ArrangedBoard => {
  const shape = normalizeScreen(screen);
  const whole = contentArea(shape);
  const spaces = openSpaces(taken, whole);
  let area = spaces[0] ?? whole;
  const placed = new Map<string, Rect>();
  for (const edge of ['top', 'bottom', 'left', 'right'] as const) {
    const along = items.filter((item) => item.across === edge);
    if (along.length === 0) continue;
    const { strip, rest } = cutEdge(area, edge);
    const line = edge === 'top' || edge === 'bottom' ? 'row' : 'column';
    const rects: Rect[] = [];
    if (along.length === 1) rects.push(strip);
    else
      place(
        {
          kind: line,
          parts: along.map((_, index) => ({ kind: 'leaf', index })),
        },
        strip,
        piecesOf(along, 1),
        rects
      );
    along.forEach((item, i) => placed.set(item.id, rects[i]));
    area = rest;
  }
  const free = items.filter((item) => !item.across);
  if (free.length > 0) {
    for (const [id, rect] of fillSpaces(
      free,
      [area, ...spaces.slice(1)],
      readingScale(shape)
    ))
      placed.set(id, rect);
  }
  const noRoom =
    spaces.length === 0 || !items.every((item) => isReal(placed.get(item.id)));
  return {
    noRoom,
    rects: Object.fromEntries(
      [...placed].map(([id, rect]) => [id, toPlacedRect(rect, shape)])
    ),
    small: items
      .filter(
        (item) =>
          noRoom || isTooSmall(placed.get(item.id) ?? whole, item.type, shape)
      )
      .map((item) => item.id),
  };
};

const ROOMY = 1.25;

export const fitInOpenSpace = (
  item: ArrangeItem,
  taken: readonly Rect[],
  screen?: ScreenShape
): PlacedRect | null => {
  const shape = normalizeScreen(screen);
  const size = scaledSize(item.type, readingScale(shape));
  const range = { lo: size.narrowest, hi: size.widest, share: size.share };
  const spots = openSpaces(taken, contentArea(shape))
    .map((space) => centered(space, range))
    .filter((r) => r.w >= size.minW * ROOMY && r.h >= size.minH * ROOMY)
    .sort((a, b) => b.w * b.h - a.w * a.h);
  return spots.length > 0 ? toPlacedRect(spots[0], shape) : null;
};
