// Draws a copied Frame or Piece with its changes from the live widget: a list under it, or numbered callouts beside it.
import type { ChangeRect, PieceChange } from '@/utils/sketchChanges';
import {
  drawnBounds,
  renderElementImage,
  type CopyImageOptions,
} from '@/utils/copyElementImage';

export type ChangeImageStyle = 'list' | 'callouts';

/** A change and where its Piece sits in the copied element, in the element's own pixels. */
export interface PlacedChange {
  n: number;
  change: PieceChange;
  rect: ChangeRect | null;
}

const RED = '#ad2122';
const INK = '#0f172a';
const MUTED = '#475569';
const FONT = 'Lexend, ui-sans-serif, system-ui, sans-serif';
const LIST_MIN_W = 640;
const MAX_SIDE = 16000;
const CALLOUT_W = 340;
const PAD = 24;
const GAP = 12;
const LINE = 18;
const TITLE = 20;

/** The change's headline, e.g. `Changed Text "Hot lunch"`. */
export const changeTitle = (c: PieceChange): string =>
  `${c.type === 'added' ? 'Added' : c.type === 'removed' ? 'Removed' : 'Changed'} ${c.what}`;

/** Lines under the headline: every detail, plus where an added or removed Piece is. */
export const changeBody = (c: PieceChange): string[] => [
  ...c.details,
  ...(c.type === 'changed'
    ? []
    : [
        `${c.type === 'added' ? 'at' : 'was at'} x ${c.at.x}, y ${c.at.y}, ${c.at.w}×${c.at.h}`,
      ]),
  `id ${c.id}`,
];

/** Splits text into lines no wider than `width`, breaking long words too. */
export function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  width: number
): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width) {
      line = next;
      continue;
    }
    if (line) out.push(line);
    let rest = word;
    while (ctx.measureText(rest).width > width && rest.length > 1) {
      let cut = rest.length - 1;
      while (cut > 1 && ctx.measureText(rest.slice(0, cut)).width > width)
        cut--;
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    line = rest;
  }
  if (line) out.push(line);
  return out;
}

interface Block {
  item: PlacedChange;
  title: string[];
  body: string[];
  h: number;
}

const titleFont = (s: number) => `600 ${14 * s}px ${FONT}`;
const bodyFont = (s: number) => `400 ${13 * s}px ${FONT}`;

/** Lays out one change's text in a box `width` wide (scaled pixels). */
function block(
  ctx: CanvasRenderingContext2D,
  item: PlacedChange,
  width: number,
  s: number
): Block {
  const inner = width - 2 * 12 * s - 28 * s;
  ctx.font = titleFont(s);
  const title = wrapText(ctx, changeTitle(item.change), inner);
  ctx.font = bodyFont(s);
  const body = changeBody(item.change).flatMap((l) => wrapText(ctx, l, inner));
  return {
    item,
    title,
    body,
    h: (2 * 10 + title.length * TITLE + body.length * LINE) * s,
  };
}

const badge = (
  ctx: CanvasRenderingContext2D,
  n: number,
  x: number,
  y: number,
  s: number
) => {
  ctx.fillStyle = RED;
  ctx.beginPath();
  ctx.arc(x, y, 10 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${11 * s}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(n), x, y + 0.5 * s);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
};

/** Draws a change's text box at x, y; `bordered` outlines it in red for a callout. */
function drawBlock(
  ctx: CanvasRenderingContext2D,
  b: Block,
  x: number,
  y: number,
  w: number,
  s: number,
  bordered: boolean
) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, w, b.h);
  if (bordered) {
    ctx.strokeStyle = RED;
    ctx.lineWidth = 2 * s;
    ctx.strokeRect(x, y, w, b.h);
  }
  badge(ctx, b.item.n, x + 22 * s, y + 20 * s, s);
  let ty = y + 10 * s;
  const tx = x + 40 * s;
  ctx.fillStyle = INK;
  ctx.font = titleFont(s);
  for (const l of b.title) {
    ctx.fillText(l, tx, ty + 15 * s);
    ty += TITLE * s;
  }
  ctx.fillStyle = MUTED;
  ctx.font = bodyFont(s);
  for (const l of b.body) {
    ctx.fillText(l, tx, ty + 13 * s);
    ty += LINE * s;
  }
}

/** Outlines a changed Piece on the image; a removed one is dashed. */
function markTarget(
  ctx: CanvasRenderingContext2D,
  r: ChangeRect,
  removed: boolean,
  s: number
) {
  ctx.strokeStyle = RED;
  ctx.lineWidth = 2 * s;
  ctx.setLineDash(removed ? [6 * s, 4 * s] : []);
  ctx.strokeRect(r.x, r.y, Math.max(r.w, 2 * s), Math.max(r.h, 2 * s));
  ctx.setLineDash([]);
}

function arrow(
  ctx: CanvasRenderingContext2D,
  from: { x: number; y: number },
  to: { x: number; y: number },
  s: number
) {
  const a = Math.atan2(to.y - from.y, to.x - from.x);
  const head = 10 * s;
  ctx.strokeStyle = RED;
  ctx.fillStyle = RED;
  ctx.lineWidth = 2 * s;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x - Math.cos(a) * head * 0.8, to.y - Math.sin(a) * head * 0.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - head * Math.cos(a - Math.PI / 7),
    to.y - head * Math.sin(a - Math.PI / 7)
  );
  ctx.lineTo(
    to.x - head * Math.cos(a + Math.PI / 7),
    to.y - head * Math.sin(a + Math.PI / 7)
  );
  ctx.closePath();
  ctx.fill();
}

/** The point on a rect's edge nearest to p. */
const nearestEdge = (r: ChangeRect, p: { x: number; y: number }) => ({
  x: Math.min(Math.max(p.x, r.x), r.x + r.w),
  y: Math.min(Math.max(p.y, r.y), r.y + r.h),
});

/** Stacks boxes down one side, each as near its target's height as it can sit without overlap. */
export function stackBoxes(
  wanted: readonly { y: number; h: number }[],
  top: number,
  gap: number
): number[] {
  const order = wanted
    .map((_, i) => i)
    .sort((a, b) => wanted[a].y - wanted[b].y);
  const out = new Array<number>(wanted.length);
  let floor = top;
  for (const i of order) {
    const y = Math.max(wanted[i].y - wanted[i].h / 2, floor);
    out[i] = y;
    floor = y + wanted[i].h + gap;
  }
  return out;
}

/** The copied element as a PNG with its changes drawn in. */
export async function renderChangeImage(
  element: HTMLElement,
  items: readonly PlacedChange[],
  style: ChangeImageStyle,
  options: CopyImageOptions = {}
): Promise<Blob> {
  const b = drawnBounds(element, options);
  const blob = await renderElementImage(element, options);
  const img = await createImageBitmap(blob);
  // The picture's pixels per element pixel.
  const s = img.width / Math.max(1, b.right - b.left);
  const toImg = (r: ChangeRect): ChangeRect => ({
    x: (r.x - b.left) * s,
    y: (r.y - b.top) * s,
    w: r.w * s,
    h: r.h * s,
  });
  const probe = document.createElement('canvas').getContext('2d');
  if (!probe) throw new Error('No canvas');
  const pad = PAD * s;
  let width: number;
  let height: number;
  let imgX: number;
  let paint: (ctx: CanvasRenderingContext2D) => void;
  if (style === 'list') {
    width = Math.max(img.width + 2 * pad, LIST_MIN_W * s);
    imgX = (width - img.width) / 2;
    const blocks = items.map((it) => block(probe, it, width - 2 * pad, s));
    height =
      img.height +
      2 * pad +
      blocks.reduce((sum, bl) => sum + bl.h + GAP * s, 0) +
      pad;
    paint = (ctx) => {
      let y = pad + img.height + pad;
      for (const bl of blocks) {
        drawBlock(ctx, bl, pad, y, width - 2 * pad, s, false);
        y += bl.h + GAP * s;
      }
    };
  } else {
    const boxW = CALLOUT_W * s;
    imgX = pad + boxW + pad * 2;
    width = imgX + img.width + pad * 2 + boxW + pad;
    const mid = img.width / 2;
    const placed = items.map((it) => ({
      it,
      r: it.rect ? toImg(it.rect) : null,
      bl: block(probe, it, boxW, s),
    }));
    const sides = placed.map((p) =>
      p.r && p.r.x + p.r.w / 2 > mid ? 'right' : 'left'
    );
    const stack = (side: 'left' | 'right') => {
      const idx = placed.map((_, i) => i).filter((i) => sides[i] === side);
      const ys = stackBoxes(
        idx.map((i) => {
          const r = placed[i].r;
          return { y: pad + (r ? r.y + r.h / 2 : 0), h: placed[i].bl.h };
        }),
        pad,
        GAP * s
      );
      return new Map(idx.map((i, k) => [i, ys[k]]));
    };
    const ys = new Map([...stack('left'), ...stack('right')]);
    const bottom = Math.max(
      img.height + 2 * pad,
      ...placed.map((p, i) => (ys.get(i) ?? 0) + p.bl.h + pad)
    );
    height = bottom;
    paint = (ctx) => {
      placed.forEach((p, i) => {
        const y = ys.get(i) ?? pad;
        const left = sides[i] === 'left';
        const x = left ? pad : width - pad - boxW;
        drawBlock(ctx, p.bl, x, y, boxW, s, true);
        if (!p.r) return;
        const target = { ...p.r, x: p.r.x + imgX, y: p.r.y + pad };
        markTarget(ctx, target, p.it.change.type === 'removed', s);
        const from = { x: left ? x + boxW : x, y: y + 20 * s };
        arrow(ctx, from, nearestEdge(target, from), s);
        badge(ctx, p.it.n, target.x, target.y, s);
      });
    };
  }
  // Browsers refuse canvases much past this on a side, so a long list draws smaller.
  const k = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * k);
  canvas.height = Math.ceil(height * k);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  ctx.scale(k, k);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, imgX, pad);
  paint(ctx);
  img.close();
  const out = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png')
  );
  if (!out) throw new Error('Could not draw the image');
  return out;
}

/** Where each change's Piece sits in `element`, read from the page, else from its Frame position less `origin`. */
export function placeChanges(
  element: HTMLElement,
  changes: readonly PieceChange[],
  origin: { x: number; y: number },
  baseOrigin: { x: number; y: number } = origin
): PlacedChange[] {
  const box = element.getBoundingClientRect();
  const sx = element.offsetWidth ? box.width / element.offsetWidth : 1;
  const sy = element.offsetHeight ? box.height / element.offsetHeight : 1;
  return changes.map((change, i) => {
    const el =
      change.type === 'removed'
        ? null
        : element.matches(`[data-piece-id="${CSS.escape(change.id)}"]`)
          ? element
          : element.querySelector<HTMLElement>(
              `[data-piece-id="${CSS.escape(change.id)}"]`
            );
    if (el) {
      const r = el.getBoundingClientRect();
      return {
        n: i + 1,
        change,
        rect: {
          x: (r.left - box.left) / (sx || 1),
          y: (r.top - box.top) / (sy || 1),
          w: r.width / (sx || 1),
          h: r.height / (sy || 1),
        },
      };
    }
    // A removed Piece is placed where it was inside the copied layer back then.
    const o = change.type === 'removed' ? baseOrigin : origin;
    return {
      n: i + 1,
      change,
      rect: {
        x: change.at.x - o.x,
        y: change.at.y - o.y,
        w: change.at.w,
        h: change.at.h,
      },
    };
  });
}
