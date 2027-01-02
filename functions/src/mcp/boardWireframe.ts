import { deflateSync } from 'zlib';
import { LABEL_FONT_DATA, TITLE_FONT_DATA } from './wireframeFont';

export interface WireframeScreen {
  w: number;
  h: number;
}

export type WireframeRectKind = 'widget' | 'slot';

export interface WireframeNote {
  size: number;
  lines: readonly { text: string; scale: number }[];
  height: number;
  padding: number;
}

export interface WireframeRect {
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  kind?: WireframeRectKind;
  note?: WireframeNote | null;
}

export interface WireframeBand {
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WireframeInput {
  name: string;
  screen: WireframeScreen;
  rects: readonly WireframeRect[];
  bands?: readonly WireframeBand[];
}

export interface WireframeImage {
  png: Buffer;
  width: number;
  height: number;
  overlapCount: number;
  chromeCollisionCount: number;
  offBoardCount: number;
  omittedCount: number;
}

export const WIREFRAME_WIDTH = 1200;
export const WIREFRAME_MAX_RECTS = 100;
export const WIREFRAME_MAX_BANDS = 20;
const DEFAULT_SCREEN: WireframeScreen = { w: 1920, h: 1080 };
const MARGIN = 16;
const HEADER_H = 40;
const FOOTER_H = 36;
const MAX_ASPECT = 2.5;
const LABEL_PAD = 6;
const OUTSIDE_LABEL_WIDTH = 180;

export type Rgb = readonly [number, number, number];
const PAGE_BG: Rgb = [248, 250, 252];
const BOARD_BG: Rgb = [255, 255, 255];
const BOARD_BORDER: Rgb = [100, 116, 139];
const BAND_FILL: Rgb = [226, 232, 240];
const BAND_TEXT: Rgb = [71, 85, 105];
const WIDGET_FILL: Rgb = [219, 234, 254];
const WIDGET_BORDER: Rgb = [29, 78, 216];
const SLOT_FILL: Rgb = [241, 245, 249];
const SLOT_BORDER: Rgb = [100, 116, 139];
const TEXT: Rgb = [15, 23, 42];
const NOTE_TEXT: Rgb = [71, 85, 105];
const LABEL_BG: Rgb = [255, 255, 255];
const HATCH: Rgb = [220, 38, 38];

interface Glyph {
  advance: number;
  x: number;
  y: number;
  w: number;
  h: number;
  alpha: Uint8Array;
}

export interface Font {
  ascent: number;
  descent: number;
  glyphs: Map<string, Glyph>;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const parseFont = (data: string): Font => {
  const [ascent, descent, records] = data.split('|');
  const glyphs = new Map<string, Glyph>();
  for (const record of records.split(';')) {
    const [code, advance, x, y, w, h, hex] = record.split(',');
    const alpha = new Uint8Array(hex.length);
    for (let i = 0; i < hex.length; i++) {
      alpha[i] = parseInt(hex[i], 16) * 17;
    }
    glyphs.set(String.fromCodePoint(Number(code)), {
      advance: Number(advance),
      x: Number(x),
      y: Number(y),
      w: Number(w),
      h: Number(h),
      alpha,
    });
  }
  return { ascent: Number(ascent), descent: Number(descent), glyphs };
};

let fonts: { label: Font; title: Font } | null = null;
export const getFonts = () => {
  fonts ??= {
    label: parseFont(LABEL_FONT_DATA),
    title: parseFont(TITLE_FONT_DATA),
  };
  return fonts;
};

const PUNCTUATION: Record<string, string> = {
  '‘': "'",
  '’': "'",
  '“': '"',
  '”': '"',
  '–': '-',
  '—': '-',
  '×': 'x',
  '•': '·',
};

const MAX_TEXT = 300;
const ZERO_WIDTH = /[\u200b-\u200d\u2060\ufeff]|\p{Variation_Selector}/gu;

export const normalizeText = (text: unknown, font: Font): string => {
  const plain = (typeof text === 'string' ? text : '')
    .slice(0, MAX_TEXT)
    .normalize('NFC')
    .replace(ZERO_WIDTH, '')
    .replace(/\s+/g, ' ')
    .trim();
  let out = '';
  for (const ch of plain) {
    const mapped = PUNCTUATION[ch] ?? ch;
    if (font.glyphs.has(mapped)) {
      out += mapped;
      continue;
    }
    const base = mapped.normalize('NFD').replace(/\p{M}/gu, '');
    out +=
      base && Array.from(base).every((c) => font.glyphs.has(c)) ? base : '?';
  }
  return out;
};

export const measure = (text: string, font: Font): number => {
  let width = 0;
  for (const ch of text) width += font.glyphs.get(ch)?.advance ?? 0;
  return width;
};

export const fitText = (
  text: unknown,
  maxWidth: number,
  which: 'label' | 'title' = 'label'
): string => {
  const font = getFonts()[which];
  const clean = normalizeText(text, font);
  if (measure(clean, font) <= maxWidth) return clean;
  const ellipsisWidth = font.glyphs.get('…')?.advance ?? 0;
  if (ellipsisWidth > maxWidth) return '';
  const chars = Array.from(clean);
  let width = ellipsisWidth;
  let out = '';
  for (const ch of chars) {
    const advance = font.glyphs.get(ch)?.advance ?? 0;
    if (width + advance > maxWidth) break;
    width += advance;
    out += ch;
  }
  const kept = out.trimEnd();
  return kept ? kept + '…' : '';
};

const finite = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n);

const resolveScreen = (screen: WireframeScreen | undefined) => {
  if (!screen || !finite(screen.w) || !finite(screen.h)) return DEFAULT_SCREEN;
  const w = Math.min(Math.max(screen.w, 320), 10000);
  const h = Math.min(Math.max(screen.h, 200), 10000, w * MAX_ASPECT);
  return { w, h };
};

const intersect = (a: Box, b: Box): Box | null => {
  const x0 = Math.max(a.x0, b.x0);
  const y0 = Math.max(a.y0, b.y0);
  const x1 = Math.min(a.x1, b.x1);
  const y1 = Math.min(a.y1, b.y1);
  return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
};

const onCanvasFrom = (start: number): number =>
  start < 0 ? start + Math.ceil(-start) : start;

const allFinite = (points: readonly (readonly [number, number])[]): boolean =>
  points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y));

type Point = readonly [number, number];

export const clipSegment = (
  a: Point,
  b: Point,
  area: Box
): [Point, Point] | null => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let enter = 0;
  let leave = 1;
  const edges: [number, number][] = [
    [-dx, a[0] - area.x0],
    [dx, area.x1 - a[0]],
    [-dy, a[1] - area.y0],
    [dy, area.y1 - a[1]],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) enter = Math.max(enter, t);
    else leave = Math.min(leave, t);
    if (enter > leave) return null;
  }
  return [
    enter === 0 ? a : [a[0] + enter * dx, a[1] + enter * dy],
    leave === 1 ? b : [a[0] + leave * dx, a[1] + leave * dy],
  ];
};

export class Canvas {
  readonly pixels: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
    bg: Rgb
  ) {
    this.pixels = new Uint8Array(width * height * 3);
    for (let i = 0; i < this.pixels.length; i += 3) {
      this.pixels[i] = bg[0];
      this.pixels[i + 1] = bg[1];
      this.pixels[i + 2] = bg[2];
    }
  }

  private set(x: number, y: number, c: Rgb, alpha = 255) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 3;
    if (alpha >= 255) {
      this.pixels[i] = c[0];
      this.pixels[i + 1] = c[1];
      this.pixels[i + 2] = c[2];
      return;
    }
    const inv = 255 - alpha;
    this.pixels[i] = (c[0] * alpha + this.pixels[i] * inv + 127) / 255;
    this.pixels[i + 1] = (c[1] * alpha + this.pixels[i + 1] * inv + 127) / 255;
    this.pixels[i + 2] = (c[2] * alpha + this.pixels[i + 2] * inv + 127) / 255;
  }

  fill(b: Box, c: Rgb) {
    const x1 = Math.min(b.x1, this.width);
    const y1 = Math.min(b.y1, this.height);
    for (let y = onCanvasFrom(b.y0); y < y1; y++) {
      for (let x = onCanvasFrom(b.x0); x < x1; x++) this.set(x, y, c);
    }
  }

  stroke(b: Box, c: Rgb, thickness: number, dash = 0) {
    const on = (i: number) => dash === 0 || Math.floor(i / dash) % 2 === 0;
    const x1 = Math.min(b.x1, this.width);
    const y1 = Math.min(b.y1, this.height);
    const layers = Math.min(thickness, Math.max(this.width, this.height));
    for (let t = 0; t < layers; t++) {
      for (let x = onCanvasFrom(b.x0); x < x1; x++) {
        if (!on(x - b.x0)) continue;
        this.set(x, b.y0 + t, c);
        this.set(x, b.y1 - 1 - t, c);
      }
      for (let y = onCanvasFrom(b.y0); y < y1; y++) {
        if (!on(y - b.y0)) continue;
        this.set(b.x0 + t, y, c);
        this.set(b.x1 - 1 - t, y, c);
      }
    }
  }

  polygon(points: readonly (readonly [number, number])[], c: Rgb) {
    if (points.length < 3 || !allFinite(points)) return;
    const ys = points.map((p) => p[1]);
    const y0 = Math.max(0, Math.floor(Math.min(...ys)));
    const y1 = Math.min(this.height - 1, Math.ceil(Math.max(...ys)));
    for (let y = y0; y <= y1; y++) {
      const sy = y + 0.5;
      const xs: number[] = [];
      for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i];
        const [bx, by] = points[(i + 1) % points.length];
        if (ay <= sy !== by <= sy)
          xs.push(ax + ((sy - ay) / (by - ay)) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2)
        for (
          let x = Math.max(0, Math.ceil(xs[k] - 0.5)),
            end = Math.min(this.width, xs[k + 1] - 0.5);
          x < end;
          x++
        )
          this.set(x, y, c);
    }
  }

  outline(
    points: readonly (readonly [number, number])[],
    c: Rgb,
    thickness = 1
  ) {
    if (!allFinite(points)) return;
    const r = Math.min(thickness, 16) / 2;
    const reach = r + 1;
    for (let i = 0; i < points.length; i++) {
      const segment = clipSegment(points[i], points[(i + 1) % points.length], {
        x0: -reach,
        y0: -reach,
        x1: this.width + reach,
        y1: this.height + reach,
      });
      if (!segment) continue;
      const [[ax, ay], [bx, by]] = segment;
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
      for (let k = 0; k <= steps; k++) {
        const x = ax + ((bx - ax) * k) / steps;
        const y = ay + ((by - ay) * k) / steps;
        for (let dy = -r; dy < r; dy++)
          for (let dx = -r; dx < r; dx++)
            this.set(Math.round(x + dx), Math.round(y + dy), c);
      }
    }
  }

  hatch(b: Box, c: Rgb) {
    const x1 = Math.min(b.x1, this.width);
    const y1 = Math.min(b.y1, this.height);
    for (let y = onCanvasFrom(b.y0); y < y1; y++) {
      for (let x = onCanvasFrom(b.x0); x < x1; x++) {
        if ((x + y) % 10 < 3) this.set(x, y, c);
      }
    }
  }

  text(text: string, font: Font, x: number, baseline: number, c: Rgb) {
    let pen = x;
    for (const ch of text) {
      const g = font.glyphs.get(ch);
      if (!g) continue;
      for (let gy = 0; gy < g.h; gy++) {
        for (let gx = 0; gx < g.w; gx++) {
          const a = g.alpha[gy * g.w + gx];
          if (a) this.set(pen + g.x + gx, baseline + g.y + gy, c, a);
        }
      }
      pen += g.advance;
    }
  }

  noteText(note: WireframeNote, b: Box, scale: number, c: Rgb) {
    const font = getFonts().title;
    const em = (font.ascent + font.descent) / 1.21;
    const x = b.x0 + note.padding * scale;
    let top =
      b.y0 +
      Math.max(0, (b.y1 - b.y0 - note.height * scale) / 2) +
      note.padding * scale;
    for (const line of note.lines) {
      const px = note.size * line.scale * scale;
      const zoom = px / em;
      if (top + px > b.y1) return;
      this.zoomedText(line.text, font, [x, top + font.ascent * zoom], zoom, c);
      top += px * 1.35;
    }
  }

  private zoomedText(
    text: string,
    font: Font,
    [x, baseline]: Point,
    zoom: number,
    c: Rgb
  ) {
    let pen = x;
    for (const ch of normalizeText(text, font)) {
      const g = font.glyphs.get(ch);
      if (!g) continue;
      const w = Math.ceil(g.w * zoom);
      const h = Math.ceil(g.h * zoom);
      for (let dy = 0; dy < h; dy++)
        for (let dx = 0; dx < w; dx++) {
          const gx = Math.min(g.w - 1, Math.floor(dx / zoom));
          const gy = Math.min(g.h - 1, Math.floor(dy / zoom));
          const a = g.alpha[gy * g.w + gx];
          if (a)
            this.set(
              Math.round(pen + g.x * zoom) + dx,
              Math.round(baseline + g.y * zoom) + dy,
              c,
              a
            );
        }
      pen += g.advance * zoom;
    }
  }

  label(
    text: string,
    which: 'label' | 'title',
    b: Box,
    c: Rgb,
    chip: Rgb | null
  ) {
    const font = getFonts()[which];
    const maxWidth = b.x1 - b.x0 - LABEL_PAD * 2;
    const lineH = font.ascent + font.descent;
    if (maxWidth <= 0 || b.y1 - b.y0 < lineH + 4) return false;
    const fitted = fitText(text, maxWidth, which);
    if (!fitted) return false;
    const x = b.x0 + LABEL_PAD;
    const top =
      b.y0 + Math.min(LABEL_PAD, Math.floor((b.y1 - b.y0 - lineH) / 2));
    if (chip) {
      this.fill(
        {
          x0: x - 3,
          y0: top,
          x1: Math.min(x + measure(fitted, font) + 3, b.x1 - 2),
          y1: top + lineH,
        },
        chip
      );
    }
    this.text(fitted, font, x, top + font.ascent, c);
    return true;
  }

  outsideLabel(text: string, b: Box, bounds: Box, border: Rgb) {
    const font = getFonts().label;
    const lineH = font.ascent + font.descent;
    const fitted = fitText(text, OUTSIDE_LABEL_WIDTH);
    if (!fitted) return;
    const w = measure(fitted, font) + 8;
    const top =
      b.y1 + 2 + lineH + 2 <= bounds.y1
        ? b.y1 + 2
        : Math.max(bounds.y0, b.y0 - lineH - 4);
    const x0 = Math.max(bounds.x0, Math.min(b.x0, bounds.x1 - w));
    const chip = { x0, y0: top, x1: x0 + w, y1: top + lineH + 2 };
    this.fill(chip, LABEL_BG);
    this.stroke(chip, border, 1);
    this.text(fitted, font, x0 + 4, top + 1 + font.ascent, TEXT);
  }
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = (buf: Buffer): number => {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type: string, data: Buffer): Buffer => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
};

export const encodePng = (canvas: Canvas): Buffer => {
  const { width, height, pixels } = canvas;
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(
      pixels.subarray(y * stride, (y + 1) * stride),
      y * (stride + 1) + 1
    );
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

interface ScreenItem {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  kind: WireframeRectKind;
  note: WireframeNote | null;
}

const hatchOverlaps = (canvas: Canvas, rects: Box[], bands: Box[]) => {
  const all = [...rects, ...bands];
  const xs = [...new Set(all.flatMap((b) => [b.x0, b.x1]))].sort(
    (a, b) => a - b
  );
  const ys = [...new Set(all.flatMap((b) => [b.y0, b.y1]))].sort(
    (a, b) => a - b
  );
  const xi = new Map(xs.map((v, i) => [v, i]));
  const yi = new Map(ys.map((v, i) => [v, i]));
  const cols = Math.max(0, xs.length - 1);
  const rectCover = new Uint16Array(cols * Math.max(0, ys.length - 1));
  const bandCover = new Uint8Array(rectCover.length);
  const mark = (b: Box, cover: Uint16Array | Uint8Array) => {
    const cx1 = xi.get(b.x1) ?? 0;
    const cy1 = yi.get(b.y1) ?? 0;
    for (let cy = yi.get(b.y0) ?? 0; cy < cy1; cy++) {
      for (let cx = xi.get(b.x0) ?? 0; cx < cx1; cx++) {
        cover[cy * cols + cx] = Math.min(cover[cy * cols + cx] + 1, 255);
      }
    }
  };
  for (const b of rects) mark(b, rectCover);
  for (const b of bands) mark(b, bandCover);
  for (let i = 0; i < rectCover.length; i++) {
    if (rectCover[i] >= 2 || (rectCover[i] >= 1 && bandCover[i] >= 1)) {
      const cx = i % cols;
      const cy = Math.floor(i / cols);
      canvas.hatch(
        { x0: xs[cx], y0: ys[cy], x1: xs[cx + 1], y1: ys[cy + 1] },
        HATCH
      );
    }
  }
};

export const renderBoardWireframe = (input: WireframeInput): WireframeImage => {
  const labelFont = getFonts().label;
  const screen = resolveScreen(input.screen);
  const boardW = WIREFRAME_WIDTH - MARGIN * 2;
  const scale = boardW / screen.w;
  const boardH = Math.round(screen.h * scale);
  const height = HEADER_H + boardH + FOOTER_H;
  const canvas = new Canvas(WIREFRAME_WIDTH, height, PAGE_BG);
  const board: Box = {
    x0: MARGIN,
    y0: HEADER_H,
    x1: MARGIN + boardW,
    y1: HEADER_H + boardH,
  };

  const parse = (value: unknown, max: number) => {
    const valid: ScreenItem[] = [];
    for (const item of Array.isArray(value) ? (value as unknown[]) : []) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Partial<WireframeRect>;
      const { x, y, w, h } = r;
      if (!finite(x) || !finite(y) || !finite(w) || !finite(h)) continue;
      if (w <= 0 || h <= 0) continue;
      valid.push({
        x,
        y,
        w,
        h,
        label: typeof r.label === 'string' ? r.label : '',
        kind: r.kind === 'slot' ? 'slot' : 'widget',
        note: r.note ?? null,
      });
    }
    return {
      items: valid.slice(0, max),
      omitted: Math.max(0, valid.length - max),
    };
  };

  const toBox = (r: ScreenItem): Box | null => {
    const x0 = board.x0 + Math.round(r.x * scale);
    const y0 = board.y0 + Math.round(r.y * scale);
    return intersect(board, {
      x0,
      y0,
      x1: Math.max(x0 + 1, board.x0 + Math.round((r.x + r.w) * scale)),
      y1: Math.max(y0 + 1, board.y0 + Math.round((r.y + r.h) * scale)),
    });
  };

  const rawW = input.screen?.w;
  const rawH = input.screen?.h;
  const shown =
    finite(rawW) && finite(rawH) && rawW > 0 && rawH > 0
      ? { w: rawW, h: rawH }
      : screen;
  const name =
    typeof input.name === 'string' ? input.name.slice(0, MAX_TEXT).trim() : '';
  const title = `${name || 'Untitled board'} (${Math.round(shown.w)} x ${Math.round(shown.h)})`;
  canvas.label(
    title,
    'title',
    {
      x0: MARGIN - LABEL_PAD,
      y0: 6,
      x1: WIREFRAME_WIDTH - MARGIN,
      y1: HEADER_H,
    },
    TEXT,
    null
  );

  canvas.fill(board, BOARD_BG);

  const bandInput = parse(input.bands, WIREFRAME_MAX_BANDS);
  const rectInput = parse(input.rects, WIREFRAME_MAX_RECTS);
  const bands = bandInput.items.flatMap((b) => {
    const box = toBox(b);
    return box ? [{ ...b, box }] : [];
  });
  for (const band of bands) canvas.fill(band.box, BAND_FILL);
  for (const band of bands)
    canvas.label(band.label, 'label', band.box, BAND_TEXT, null);

  const rects = rectInput.items.flatMap((r) => {
    const box = toBox(r);
    return box ? [{ ...r, box }] : [];
  });
  for (const r of rects) {
    const slot = r.kind === 'slot';
    canvas.fill(r.box, slot ? SLOT_FILL : WIDGET_FILL);
    canvas.stroke(r.box, slot ? SLOT_BORDER : WIDGET_BORDER, 2, slot ? 8 : 0);
    if (r.note) canvas.noteText(r.note, r.box, scale, NOTE_TEXT);
  }

  const screenBox = (r: ScreenItem): Box => ({
    x0: r.x,
    y0: r.y,
    x1: r.x + r.w,
    y1: r.y + r.h,
  });
  let overlapCount = 0;
  let chromeCollisionCount = 0;
  let offBoardCount = 0;
  const items = rectInput.items;
  for (let i = 0; i < items.length; i++) {
    const a = screenBox(items[i]);
    if (a.x0 < 0 || a.y0 < 0 || a.x1 > shown.w || a.y1 > shown.h) {
      offBoardCount++;
    }
    for (let j = i + 1; j < items.length; j++) {
      if (intersect(a, screenBox(items[j]))) overlapCount++;
    }
    for (const band of bandInput.items) {
      if (intersect(a, screenBox(band))) chromeCollisionCount++;
    }
  }
  hatchOverlaps(
    canvas,
    rects.map((r) => r.box),
    bands.map((b) => b.box)
  );

  for (const r of rects) {
    if (!canvas.label(r.label, 'label', r.box, TEXT, LABEL_BG)) {
      canvas.outsideLabel(
        r.label,
        r.box,
        board,
        r.kind === 'slot' ? SLOT_BORDER : WIDGET_BORDER
      );
    }
  }
  canvas.stroke(board, BOARD_BORDER, 1);

  const legendY = board.y1 + 10;
  const swatch = 16;
  let x = MARGIN;
  const legendItem = (draw: (b: Box) => void, text: string) => {
    const b = { x0: x, y0: legendY, x1: x + swatch, y1: legendY + swatch };
    draw(b);
    x = b.x1 + 6;
    canvas.text(
      normalizeText(text, labelFont),
      labelFont,
      x,
      legendY + 13,
      BAND_TEXT
    );
    x += measure(normalizeText(text, labelFont), labelFont) + 20;
  };
  legendItem((b) => {
    canvas.fill(b, WIDGET_FILL);
    canvas.stroke(b, WIDGET_BORDER, 2);
  }, 'Widget');
  legendItem((b) => {
    canvas.fill(b, SLOT_FILL);
    canvas.stroke(b, SLOT_BORDER, 2, 4);
  }, 'Empty slot');
  legendItem((b) => canvas.fill(b, BAND_FILL), 'App controls (keep clear)');
  legendItem((b) => {
    canvas.fill(b, BOARD_BG);
    canvas.hatch(b, HATCH);
  }, 'Overlap');
  if (rectInput.omitted > 0) {
    const note = `+${rectInput.omitted} more not shown`;
    canvas.text(note, labelFont, x, legendY + 13, TEXT);
  }

  return {
    png: encodePng(canvas),
    width: WIREFRAME_WIDTH,
    height,
    overlapCount,
    chromeCollisionCount,
    offBoardCount,
    omittedCount: rectInput.omitted,
  };
};
