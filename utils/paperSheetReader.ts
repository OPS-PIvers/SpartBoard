import type {
  PaperPageItem,
  PaperPageMap,
  PaperRubricCriterionItem,
  PaperScoreRow,
} from '@/types';
import {
  itemBubbleRectMm,
  itemChoiceCount,
  itemRowRectMm,
  mcItemsOf,
  writtenBoxBandsMm,
  writtenItemsOf,
} from './paperPageMap';
import {
  DEFAULT_COLUMNS_PER_PAGE,
  MARKER_CELL_COUNT,
  PAGE_HEIGHT_MM,
  PAGE_WIDTH_MM,
  REGISTRATION_MARK_CENTERS_MM,
  REGISTRATION_MARK_SIZE_MM,
  STIMULUS_RECT_MM,
  bubbleRectMm,
  markerCellRectMm,
  questionRowRectMm,
  questionsPerPage,
  type PaperGrid,
  type PointMm,
  type RectMm,
} from './paperSheetLayout';
import {
  decodePaperMarker,
  RESOURCE_PAGE,
  type PaperMarkerPayload,
} from './paperSheetMarker';
import { PAPER_KEPT_PAGE_DPI } from './paperWritten';
import {
  LANDSCAPE_HEIGHT_MM,
  LANDSCAPE_WIDTH_MM,
  landscapeMarkerCellRectMm,
  readRubricCriterion,
  rubricBubbleRectMm,
  rubricItemsOf,
} from './paperRubricPage';
import {
  SCORE_BUBBLE_MM,
  readScoreRow,
  scoreBubbles,
  type ScoreDoubt,
} from './paperScoreRow';

export interface RasterPage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface PointPx {
  x: number;
  y: number;
}

export interface RectPx {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const READER_THRESHOLDS = {
  mark: 0.1,
  faint: 0.06,
  dominance: 0.6,
  bubbleSampleRadius: 0.65,
  markerSampleInset: 0.25,
  markerInked: 0.5,
  registrationSearchFraction: 0.16,
  registrationAreaTolerance: [0.3, 3] as const,
  maxRegistrationResidualMm: 1.5,
  sampleStepMm: 0.3,
  stimulusOtsuMarginMm: 6,
  writtenInkContrast: 60,
  writtenFitMarginMm: 0.75,
  writtenBoxInsetMm: 1.2,
  writtenMinInkMm2: 1.5,
  writtenCropMarginMm: 2,
  writtenCropDpi: 150,
};

export interface AffineMmToPx {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export function applyAffine(t: AffineMmToPx, p: PointMm): PointPx {
  return { x: t.a * p.x + t.b * p.y + t.c, y: t.d * p.x + t.e * p.y + t.f };
}

function solve3(m: number[][], v: number[]): number[] | null {
  const a = m.map((row, i) => [...row, v[i]]);
  for (let col = 0; col < 3; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < 3; r += 1) {
      if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    }
    if (Math.abs(a[pivot][col]) < 1e-9) return null;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    for (let r = 0; r < 3; r += 1) {
      if (r === col) continue;
      const k = a[r][col] / a[col][col];
      for (let c = col; c < 4; c += 1) a[r][c] -= k * a[col][c];
    }
  }
  return a.map((row, i) => row[3] / row[i]);
}

export function fitAffine(
  pairs: readonly { mm: PointMm; px: PointPx }[]
): { transform: AffineMmToPx; residualPx: number } | null {
  if (pairs.length < 3) return null;
  const ata = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const atx = [0, 0, 0];
  const aty = [0, 0, 0];
  for (const { mm, px } of pairs) {
    const row = [mm.x, mm.y, 1];
    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) ata[i][j] += row[i] * row[j];
      atx[i] += row[i] * px.x;
      aty[i] += row[i] * px.y;
    }
  }
  const xs = solve3(ata, atx);
  const ys = solve3(ata, aty);
  if (!xs || !ys) return null;
  const transform = {
    a: xs[0],
    b: xs[1],
    c: xs[2],
    d: ys[0],
    e: ys[1],
    f: ys[2],
  };
  let err = 0;
  for (const { mm, px } of pairs) {
    const p = applyAffine(transform, mm);
    err += Math.hypot(p.x - px.x, p.y - px.y);
  }
  return { transform, residualPx: err / pairs.length };
}

export function affineScalePxPerMm(t: AffineMmToPx): number {
  return Math.sqrt(Math.abs(t.a * t.e - t.b * t.d));
}

export function toGrayscale(page: RasterPage): Uint8Array {
  const n = page.width * page.height;
  const gray = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    gray[i] =
      ((page.data[o] * 299 + page.data[o + 1] * 587 + page.data[o + 2] * 114) /
        1000) |
      0;
  }
  return gray;
}

export function otsuThreshold(
  gray: Uint8Array,
  width: number,
  height: number,
  ignore?: RectPx | readonly RectPx[]
): number {
  const rects = (
    Array.isArray(ignore) ? ignore : ignore ? [ignore] : []
  ) as readonly RectPx[];
  const histogram = new Uint32Array(256);
  let n = 0;
  for (let y = 0; y < height; y += 1) {
    const inBand = rects.filter(
      (r) => r.h > 0 && r.w > 0 && y >= r.y && y < r.y + r.h
    );
    const rowStart = y * width;
    for (let x = 0; x < width; x += 1) {
      if (inBand.length && inBand.some((r) => x >= r.x && x < r.x + r.w)) {
        continue;
      }
      histogram[gray[rowStart + x]] += 1;
      n += 1;
    }
  }
  if (n === 0) return 127;
  let sum = 0;
  for (let v = 0; v < 256; v += 1) sum += v * histogram[v];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 127;
  for (let v = 0; v < 256; v += 1) {
    wB += histogram[v];
    if (wB === 0) continue;
    const wF = n - wB;
    if (wF === 0) break;
    sumB += v * histogram[v];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      threshold = v;
    }
  }
  return threshold;
}

const thresholdGray = (gray: Uint8Array, threshold: number): Uint8Array => {
  const dark = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i += 1)
    dark[i] = gray[i] <= threshold ? 1 : 0;
  return dark;
};

export function binarize(page: RasterPage): Uint8Array {
  const gray = toGrayscale(page);
  return thresholdGray(gray, otsuThreshold(gray, page.width, page.height));
}

interface DarkBlob {
  area: number;
  cx: number;
  cy: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function blobsInWindow(
  dark: Uint8Array,
  width: number,
  win: RectPx
): DarkBlob[] {
  const seen = new Uint8Array(win.w * win.h);
  const blobs: DarkBlob[] = [];
  const stack: number[] = [];
  for (let wy = 0; wy < win.h; wy += 1) {
    for (let wx = 0; wx < win.w; wx += 1) {
      const local = wy * win.w + wx;
      if (seen[local] || !dark[(win.y + wy) * width + (win.x + wx)]) continue;
      const blob: DarkBlob = {
        area: 0,
        cx: 0,
        cy: 0,
        minX: wx,
        minY: wy,
        maxX: wx,
        maxY: wy,
      };
      seen[local] = 1;
      stack.push(local);
      while (stack.length) {
        const cur = stack.pop() as number;
        const cx = cur % win.w;
        const cy = (cur - cx) / win.w;
        blob.area += 1;
        blob.cx += cx;
        blob.cy += cy;
        if (cx < blob.minX) blob.minX = cx;
        if (cx > blob.maxX) blob.maxX = cx;
        if (cy < blob.minY) blob.minY = cy;
        if (cy > blob.maxY) blob.maxY = cy;
        const neighbours = [
          cx > 0 ? cur - 1 : -1,
          cx < win.w - 1 ? cur + 1 : -1,
          cy > 0 ? cur - win.w : -1,
          cy < win.h - 1 ? cur + win.w : -1,
        ];
        for (const nb of neighbours) {
          if (nb < 0 || seen[nb]) continue;
          const nx = nb % win.w;
          const ny = (nb - nx) / win.w;
          if (!dark[(win.y + ny) * width + (win.x + nx)]) continue;
          seen[nb] = 1;
          stack.push(nb);
        }
      }
      blob.cx = blob.cx / blob.area + win.x;
      blob.cy = blob.cy / blob.area + win.y;
      blob.minX += win.x;
      blob.maxX += win.x;
      blob.minY += win.y;
      blob.maxY += win.y;
      blobs.push(blob);
    }
  }
  return blobs;
}

export function findRegistrationMarks(
  dark: Uint8Array,
  width: number,
  height: number
): PointPx[] | null {
  const nominalScale = Math.min(width / PAGE_WIDTH_MM, height / PAGE_HEIGHT_MM);
  const expectedArea = (REGISTRATION_MARK_SIZE_MM * nominalScale) ** 2;
  const [lo, hi] = READER_THRESHOLDS.registrationAreaTolerance;
  const winW = Math.round(width * READER_THRESHOLDS.registrationSearchFraction);
  const winH = Math.round(
    height * READER_THRESHOLDS.registrationSearchFraction
  );
  const found: PointPx[] = [];
  for (const centre of REGISTRATION_MARK_CENTERS_MM) {
    const left = centre.x < PAGE_WIDTH_MM / 2;
    const top = centre.y < PAGE_HEIGHT_MM / 2;
    const win: RectPx = {
      x: left ? 0 : width - winW,
      y: top ? 0 : height - winH,
      w: winW,
      h: winH,
    };
    const expected: PointPx = {
      x: left
        ? centre.x * nominalScale
        : width - (PAGE_WIDTH_MM - centre.x) * nominalScale,
      y: top
        ? centre.y * nominalScale
        : height - (PAGE_HEIGHT_MM - centre.y) * nominalScale,
    };
    let best: { blob: DarkBlob; distance: number } | null = null;
    for (const blob of blobsInWindow(dark, width, win)) {
      if (blob.area < expectedArea * lo || blob.area > expectedArea * hi)
        continue;
      const bw = blob.maxX - blob.minX + 1;
      const bh = blob.maxY - blob.minY + 1;
      const aspect = bw / bh;
      if (aspect < 0.6 || aspect > 1.7) continue;
      if (blob.area / (bw * bh) < 0.6) continue;
      const distance = Math.hypot(blob.cx - expected.x, blob.cy - expected.y);
      if (!best || distance < best.distance) best = { blob, distance };
    }
    if (!best) return null;
    found.push({ x: best.blob.cx, y: best.blob.cy });
  }
  return found;
}

type MapMm = (p: PointMm) => PointPx;

function fillRatio(
  dark: Uint8Array,
  width: number,
  height: number,
  map: MapMm,
  rect: RectMm,
  disc: boolean
): number {
  const step = READER_THRESHOLDS.sampleStepMm;
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const r = rect.w / 2;
  let sampled = 0;
  let inked = 0;
  for (let y = rect.y + step / 2; y < rect.y + rect.h; y += step) {
    for (let x = rect.x + step / 2; x < rect.x + rect.w; x += step) {
      if (disc && Math.hypot(x - cx, y - cy) > r) continue;
      const p = map({ x, y });
      const px = Math.round(p.x);
      const py = Math.round(p.y);
      sampled += 1;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      if (dark[py * width + px]) inked += 1;
    }
  }
  return sampled ? inked / sampled : 0;
}

const stimulusOtsuBand = (): RectMm => {
  const m = READER_THRESHOLDS.stimulusOtsuMarginMm;
  return {
    x: STIMULUS_RECT_MM.x - m,
    y: STIMULUS_RECT_MM.y - m,
    w: STIMULUS_RECT_MM.w + m * 2,
    h: STIMULUS_RECT_MM.h + m * 2,
  };
};

const shrink = (rect: RectMm, fraction: number): RectMm => ({
  x: rect.x + (rect.w * (1 - fraction)) / 2,
  y: rect.y + (rect.h * (1 - fraction)) / 2,
  w: rect.w * fraction,
  h: rect.h * fraction,
});

function pixelBounds(
  map: MapMm,
  rect: RectMm,
  width: number,
  height: number
): RectPx {
  const corners = [
    map({ x: rect.x, y: rect.y }),
    map({ x: rect.x + rect.w, y: rect.y }),
    map({ x: rect.x, y: rect.y + rect.h }),
    map({ x: rect.x + rect.w, y: rect.y + rect.h }),
  ];
  const x0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.x))));
  const y0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.y))));
  const x1 = Math.min(width, Math.ceil(Math.max(...corners.map((c) => c.x))));
  const y1 = Math.min(height, Math.ceil(Math.max(...corners.map((c) => c.y))));
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

export type RowDoubt = 'multiple' | 'unclear';

export interface RowRead {
  indexOnPage: number;
  sheetRow?: number;
  choice: number | null;
  marked?: number[];
  doubt?: RowDoubt;
  fills: number[];
  crop: RectPx;
}

export interface WrittenBoxRead {
  questionId: string;
  label: string;
  page: number;
  boxMm: RectMm;
  state: 'ink' | 'blank';
  inkMm2: number;
  crop: RectPx;
  score?: ScoreRead;
}

export interface ScoreRead {
  value: number | null;
  doubt?: ScoreDoubt;
  fills: number[];
  crop: RectPx;
}

export interface RubricCriterionRead {
  criterionId: string;
  levelId: string | null;
  doubt?: RowDoubt;
  fills: number[];
  rowMm: RectMm;
}

export interface RubricPageRead {
  questionId: string;
  label: string;
  page: number;
  criteria: RubricCriterionRead[];
}

export interface PageRead {
  status: 'ok';
  orientation?: 'landscape';
  marker: PaperMarkerPayload;
  rotated: boolean;
  rows: RowRead[];
  written: WrittenBoxRead[];
  rubrics?: RubricPageRead[];
  mmToPx: AffineMmToPx;
  registrationResidualMm: number;
  pxPerMm: number;
}

export interface PageReadFailure {
  status: 'no-registration' | 'no-marker' | 'needs-map' | 'resource-page';
}

export type PageReadResult = PageRead | PageReadFailure;

export interface ReadPageOptions {
  questionCount: number;
  choiceCount: number;
  columnsPerPage?: PaperGrid;
  pageMaps?: readonly PaperPageMap[];
}

export function classifyRow(fills: readonly number[]): {
  choice: number | null;
  doubt?: RowDoubt;
} {
  const { mark, faint, dominance } = READER_THRESHOLDS;
  const sorted = [...fills].sort((a, b) => b - a);
  const top = sorted[0] ?? 0;
  const runnerUp = sorted[1] ?? 0;
  if (top < faint) return { choice: null };
  if (runnerUp >= faint && runnerUp >= top * dominance) {
    return { choice: null, doubt: 'multiple' };
  }
  if (top < mark) return { choice: null, doubt: 'unclear' };
  return { choice: fills.indexOf(top) };
}

export function classifyMultiRow(fills: readonly number[]): {
  choice: null;
  marked: number[];
  doubt?: RowDoubt;
} {
  const { mark, faint } = READER_THRESHOLDS;
  const top = Math.max(0, ...fills);
  if (top < faint) return { choice: null, marked: [] };
  const marked = fills.flatMap((f, i) =>
    f >= mark && f >= top * 0.5 ? [i] : []
  );
  const unsure = fills.some((f, i) => f >= faint && !marked.includes(i));
  return unsure || marked.length === 0
    ? { choice: null, marked, doubt: 'unclear' }
    : { choice: null, marked };
}

export function rowsOnPage(
  page: number,
  questionCount: number,
  columns: PaperGrid = DEFAULT_COLUMNS_PER_PAGE
): number {
  const perPage = questionsPerPage(columns);
  const first = (page - 1) * perPage;
  return Math.max(0, Math.min(perPage, questionCount - first));
}

function turnedAffine(t: AffineMmToPx): AffineMmToPx {
  return {
    a: -t.a,
    b: -t.b,
    c: t.a * PAGE_WIDTH_MM + t.b * PAGE_HEIGHT_MM + t.c,
    d: -t.d,
    e: -t.e,
    f: t.d * PAGE_WIDTH_MM + t.e * PAGE_HEIGHT_MM + t.f,
  };
}

function landscapeAffine(t: AffineMmToPx, turn: 'cw' | 'ccw'): AffineMmToPx {
  return turn === 'cw'
    ? {
        a: t.b,
        b: -t.a,
        c: t.a * PAGE_WIDTH_MM + t.c,
        d: t.e,
        e: -t.d,
        f: t.d * PAGE_WIDTH_MM + t.f,
      }
    : {
        a: -t.b,
        b: t.a,
        c: t.b * PAGE_HEIGHT_MM + t.c,
        d: -t.e,
        e: t.d,
        f: t.e * PAGE_HEIGHT_MM + t.f,
      };
}

export function turnRasterClockwise(page: RasterPage): RasterPage {
  const { width: w, height: h, data } = page;
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const o = (y * w + x) * 4;
      const t = (x * h + (h - 1 - y)) * 4;
      out[t] = data[o];
      out[t + 1] = data[o + 1];
      out[t + 2] = data[o + 2];
      out[t + 3] = data[o + 3];
    }
  }
  return { width: h, height: w, data: out };
}

function unturnRead(read: PageRead, h: number): PageRead {
  const t = read.mmToPx;
  const back = (r: RectPx): RectPx => ({
    x: r.y,
    y: h - r.x - r.w,
    w: r.h,
    h: r.w,
  });
  return {
    ...read,
    mmToPx: { a: t.d, b: t.e, c: t.f, d: -t.a, e: -t.b, f: h - t.c },
    rows: read.rows.map((r) => ({ ...r, crop: back(r.crop) })),
    written: read.written.map((w) => ({
      ...w,
      crop: back(w.crop),
      ...(w.score ? { score: { ...w.score, crop: back(w.score.crop) } } : {}),
    })),
  };
}

function paperLevel(gray: Uint8Array, threshold: number): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < gray.length; i += 7) {
    if (gray[i] > threshold) {
      sum += gray[i];
      n += 1;
    }
  }
  return n ? sum / n : 255;
}

function writtenInkMm2(
  gray: Uint8Array,
  width: number,
  height: number,
  map: MapMm,
  item: Pick<
    Extract<PaperPageItem, { kind: 'written' }>,
    'boxMm' | 'lines' | 'style'
  >,
  inkCut: number
): number {
  const {
    sampleStepMm: step,
    writtenBoxInsetMm: inset,
    writtenFitMarginMm: fit,
  } = READER_THRESHOLDS;
  const x0 = item.boxMm.x + inset;
  const y0 = item.boxMm.y + inset;
  const cols = Math.max(0, Math.floor((item.boxMm.w - inset * 2) / step));
  const rowsN = Math.max(0, Math.floor((item.boxMm.h - inset * 2) / step));
  const bands = writtenBoxBandsMm(item);
  const masked = (v: number, list: typeof bands.rows): boolean =>
    list.some((b) => Math.abs(v - b.centreMm) <= b.weightMm / 2 + fit);
  const colMasked = Array.from({ length: cols }, (_, c) =>
    masked(x0 + (c + 0.5) * step, bands.cols)
  );
  const ink = new Uint8Array(cols * rowsN);
  for (let r = 0; r < rowsN; r += 1) {
    const y = y0 + (r + 0.5) * step;
    if (masked(y, bands.rows)) continue;
    for (let c = 0; c < cols; c += 1) {
      if (colMasked[c]) continue;
      const p = map({ x: x0 + (c + 0.5) * step, y });
      const px = Math.round(p.x);
      const py = Math.round(p.y);
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      if (gray[py * width + px] <= inkCut) ink[r * cols + c] = 1;
    }
  }
  let count = 0;
  for (let r = 0; r < rowsN; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i = r * cols + c;
      if (!ink[i]) continue;
      if (
        (c > 0 && ink[i - 1]) ||
        (c < cols - 1 && ink[i + 1]) ||
        (r > 0 && ink[i - cols]) ||
        (r < rowsN - 1 && ink[i + cols])
      ) {
        count += 1;
      }
    }
  }
  return count * step * step;
}

export interface GrayCrop {
  width: number;
  height: number;
  data: Uint8Array;
}

function warpToGray(
  page: RasterPage,
  mmToPx: AffineMmToPx,
  rect: RectMm,
  dpi: number
): GrayCrop {
  const scale = dpi / 25.4;
  const width = Math.max(1, Math.round(rect.w * scale));
  const height = Math.max(1, Math.round(rect.h * scale));
  const data = new Uint8Array(width * height);
  const src = page.data;
  const { a, b, c, d, e, f } = mmToPx;
  const lum = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= page.width || y >= page.height) return 255;
    const o = (y * page.width + x) * 4;
    return (src[o] * 299 + src[o + 1] * 587 + src[o + 2] * 114) / 1000;
  };
  for (let oy = 0; oy < height; oy += 1) {
    const my = rect.y + (oy + 0.5) / scale;
    for (let ox = 0; ox < width; ox += 1) {
      const mx = rect.x + (ox + 0.5) / scale;
      const fx = a * mx + b * my + c - 0.5;
      const fy = d * mx + e * my + f - 0.5;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const top = lum(x0, y0) * (1 - tx) + lum(x0 + 1, y0) * tx;
      const bottom = lum(x0, y0 + 1) * (1 - tx) + lum(x0 + 1, y0 + 1) * tx;
      data[oy * width + ox] = Math.round(top * (1 - ty) + bottom * ty);
    }
  }
  return { width, height, data };
}

export function cropWrittenBox(
  page: RasterPage,
  mmToPx: AffineMmToPx,
  boxMm: RectMm
): GrayCrop {
  const margin = READER_THRESHOLDS.writtenCropMarginMm;
  return warpToGray(
    page,
    mmToPx,
    {
      x: boxMm.x - margin,
      y: boxMm.y - margin,
      w: boxMm.w + margin * 2,
      h: boxMm.h + margin * 2,
    },
    READER_THRESHOLDS.writtenCropDpi
  );
}

export function blankWrittenCrop(boxMm: RectMm): GrayCrop {
  const margin = READER_THRESHOLDS.writtenCropMarginMm;
  const scale = READER_THRESHOLDS.writtenCropDpi / 25.4;
  const width = Math.max(1, Math.round((boxMm.w + margin * 2) * scale));
  const height = Math.max(1, Math.round((boxMm.h + margin * 2) * scale));
  return { width, height, data: new Uint8Array(width * height).fill(255) };
}

export function straightenPage(
  page: RasterPage,
  mmToPx: AffineMmToPx,
  orientation?: 'landscape'
): GrayCrop {
  const landscape = orientation === 'landscape';
  return warpToGray(
    page,
    mmToPx,
    {
      x: 0,
      y: 0,
      w: landscape ? LANDSCAPE_WIDTH_MM : PAGE_WIDTH_MM,
      h: landscape ? LANDSCAPE_HEIGHT_MM : PAGE_HEIGHT_MM,
    },
    PAPER_KEPT_PAGE_DPI
  );
}

export function readPaperPage(
  page: RasterPage,
  options: ReadPageOptions
): PageReadResult {
  if (page.width > page.height * 1.1) {
    const read = readUprightPage(turnRasterClockwise(page), options);
    return read.status === 'ok' ? unturnRead(read, page.height) : read;
  }
  return readUprightPage(page, options);
}

function readUprightPage(
  page: RasterPage,
  options: ReadPageOptions
): PageReadResult {
  const { width, height } = page;
  const columns = options.columnsPerPage ?? DEFAULT_COLUMNS_PER_PAGE;
  const gray = toGrayscale(page);
  const pageCut = otsuThreshold(gray, width, height);
  const dark = thresholdGray(gray, pageCut);
  const marks = findRegistrationMarks(dark, width, height);
  if (!marks) return { status: 'no-registration' };
  const fit = fitAffine(
    marks.map((px, i) => ({ mm: REGISTRATION_MARK_CENTERS_MM[i], px }))
  );
  if (!fit) return { status: 'no-registration' };
  const pxPerMm = affineScalePxPerMm(fit.transform);
  const registrationResidualMm = fit.residualPx / pxPerMm;
  if (registrationResidualMm > READER_THRESHOLDS.maxRegistrationResidualMm) {
    return { status: 'no-registration' };
  }

  const cellsUnder = (
    t: AffineMmToPx,
    cellRect: (i: number) => RectMm
  ): boolean[] =>
    Array.from({ length: MARKER_CELL_COUNT }, (_, i) => {
      const cell = shrink(cellRect(i), 1 - READER_THRESHOLDS.markerSampleInset);
      return (
        fillRatio(dark, width, height, (p) => applyAffine(t, p), cell, false) >=
        READER_THRESHOLDS.markerInked
      );
    });
  const hasLandscape = !!options.pageMaps?.some(
    (m) => m.orientation === 'landscape'
  );
  const candidates: {
    mmToPx: AffineMmToPx;
    rotated: boolean;
    landscape: boolean;
  }[] = [
    { mmToPx: fit.transform, rotated: false, landscape: false },
    { mmToPx: turnedAffine(fit.transform), rotated: true, landscape: false },
    ...(hasLandscape
      ? [
          {
            mmToPx: landscapeAffine(fit.transform, 'cw'),
            rotated: false,
            landscape: true,
          },
          {
            mmToPx: landscapeAffine(fit.transform, 'ccw'),
            rotated: true,
            landscape: true,
          },
        ]
      : []),
  ];
  let found: (typeof candidates)[number] | null = null;
  let marker: PaperMarkerPayload | null = null;
  for (const candidate of candidates) {
    const decoded = decodePaperMarker(
      cellsUnder(
        candidate.mmToPx,
        candidate.landscape ? landscapeMarkerCellRectMm : markerCellRectMm
      )
    );
    if (!decoded) continue;
    const printed = options.pageMaps?.find((m) => m.page === decoded.page);
    if (
      decoded.page !== RESOURCE_PAGE &&
      printed &&
      decoded.readByMap &&
      (printed.orientation === 'landscape') !== candidate.landscape
    ) {
      continue;
    }
    found = candidate;
    marker = decoded;
    break;
  }
  if (!marker || !found) return { status: 'no-marker' };
  if (marker.page === RESOURCE_PAGE) return { status: 'resource-page' };
  const rotated = found.rotated;
  const mmToPx = found.mmToPx;
  const map: MapMm = (p) => applyAffine(mmToPx, p);

  const pageMap = options.pageMaps?.find((m) => m.page === marker.page);
  if (marker.readByMap && !pageMap) return { status: 'needs-map' };
  const grid = pageMap ? pageMap.grid : columns;

  const ignoreMm: RectMm[] = [];
  if (grid === 1 && !found.landscape) ignoreMm.push(stimulusOtsuBand());
  if (pageMap) {
    for (const w of writtenItemsOf(pageMap)) ignoreMm.push(w.headerMm, w.boxMm);
  }
  const bubbleCut = ignoreMm.length
    ? otsuThreshold(
        gray,
        width,
        height,
        ignoreMm.map((r) => pixelBounds(map, r, width, height))
      )
    : pageCut;
  const bubbleDark =
    bubbleCut === pageCut ? dark : thresholdGray(gray, bubbleCut);

  const readRow = (
    indexOnPage: number,
    bubble: (choice: number) => RectMm,
    rowRect: RectMm,
    choiceCount = options.choiceCount,
    multi = false
  ): RowRead => {
    const fills = Array.from({ length: choiceCount }, (_, c) =>
      fillRatio(
        bubbleDark,
        width,
        height,
        map,
        shrink(bubble(c), READER_THRESHOLDS.bubbleSampleRadius),
        true
      )
    );
    return {
      indexOnPage,
      ...(multi ? classifyMultiRow(fills) : classifyRow(fills)),
      fills,
      crop: pixelBounds(
        map,
        {
          x: rowRect.x - 2,
          y: rowRect.y - 1.5,
          w: rowRect.w + 4,
          h: rowRect.h + 3,
        },
        width,
        height
      ),
    };
  };

  const readScore = (row: PaperScoreRow): ScoreRead => {
    const bubbles = scoreBubbles(row);
    const r = SCORE_BUBBLE_MM / 2;
    const fills = bubbles.map((b) =>
      fillRatio(
        bubbleDark,
        width,
        height,
        map,
        shrink(
          { x: b.centerMm.x - r, y: b.centerMm.y - r, w: r * 2, h: r * 2 },
          READER_THRESHOLDS.bubbleSampleRadius
        ),
        true
      )
    );
    const xs = bubbles.map((b) => b.centerMm.x);
    const ys = bubbles.map((b) => b.centerMm.y);
    const read = readScoreRow(row, fills, Number.POSITIVE_INFINITY);
    return {
      value: read.score,
      ...(read.doubt ? { doubt: read.doubt } : {}),
      fills,
      crop: pixelBounds(
        map,
        {
          x: row.originMm.x - 1,
          y: Math.min(...ys) - r - 1.5,
          w: Math.max(...xs) + r + 2 - row.originMm.x,
          h: Math.max(...ys) - Math.min(...ys) + r * 2 + 3,
        },
        width,
        height
      ),
    };
  };

  const readCriterion = (
    criterion: PaperRubricCriterionItem
  ): RubricCriterionRead => {
    const fills = criterion.levels.map((b) =>
      fillRatio(
        bubbleDark,
        width,
        height,
        map,
        shrink(rubricBubbleRectMm(b), READER_THRESHOLDS.bubbleSampleRadius),
        true
      )
    );
    const read = readRubricCriterion(criterion, fills);
    return {
      criterionId: criterion.criterionId,
      levelId: read.levelId,
      ...(read.doubt ? { doubt: read.doubt } : {}),
      fills,
      rowMm: criterion.rowMm,
    };
  };

  const rows: RowRead[] = [];
  const written: WrittenBoxRead[] = [];
  const rubrics: RubricPageRead[] = [];
  if (pageMap) {
    const items = mcItemsOf(pageMap).sort((a, b) => a.sheetRow - b.sheetRow);
    items.forEach((item, i) => {
      const row = readRow(
        i,
        (c) => itemBubbleRectMm(item, c, grid),
        itemRowRectMm(item, options.choiceCount, grid),
        itemChoiceCount(item, options.choiceCount),
        item.group === 'all'
      );
      rows.push({ ...row, sheetRow: item.sheetRow });
    });
    if (!marker.isKeySheet) {
      const inkCut = Math.max(
        bubbleCut,
        paperLevel(gray, bubbleCut) - READER_THRESHOLDS.writtenInkContrast
      );
      for (const item of writtenItemsOf(pageMap)) {
        const inkMm2 = writtenInkMm2(gray, width, height, map, item, inkCut);
        const m = READER_THRESHOLDS.writtenCropMarginMm;
        const score = item.score ? readScore(item.score) : null;
        written.push({
          questionId: item.questionId,
          label: item.label,
          page: marker.page,
          boxMm: item.boxMm,
          state:
            item.style === 'image' ||
            inkMm2 >= READER_THRESHOLDS.writtenMinInkMm2
              ? 'ink'
              : 'blank',
          inkMm2,
          crop: pixelBounds(
            map,
            {
              x: item.boxMm.x - m,
              y: item.boxMm.y - m,
              w: item.boxMm.w + m * 2,
              h: item.boxMm.h + m * 2,
            },
            width,
            height
          ),
          ...(score ? { score } : {}),
        });
      }
      for (const item of rubricItemsOf(pageMap)) {
        rubrics.push({
          questionId: item.questionId,
          label: item.label,
          page: marker.page,
          criteria: item.criteria.map(readCriterion),
        });
      }
    }
  } else {
    const count = rowsOnPage(marker.page, options.questionCount, columns);
    for (let i = 0; i < count; i += 1) {
      rows.push(
        readRow(
          i,
          (c) => bubbleRectMm(i, c, columns),
          questionRowRectMm(i, options.choiceCount, columns)
        )
      );
    }
  }

  return {
    status: 'ok',
    marker,
    rotated,
    rows,
    written,
    ...(rubrics.length ? { rubrics } : {}),
    ...(found.landscape ? { orientation: 'landscape' as const } : {}),
    mmToPx,
    registrationResidualMm,
    pxPerMm,
  };
}
