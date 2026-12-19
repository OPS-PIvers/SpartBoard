import { assertWithinPageLimit } from './limits';
import {
  hasUnreadableMath,
  layoutPage,
  ocrItems,
  stripRunningLines,
  type LayoutItem,
  type LayoutLine,
  type OcrPage,
  type PageLines,
} from './pdfLayout';
import { figureKey, type FigureBox } from './pdfFigures';
import {
  isDrawnMarked,
  textMarks,
  type MarkRect,
  type PdfMarkOps,
  type TextMarks,
} from './pdfMarks';
import {
  dropRepeatedEdgePictures,
  growPicturesToLabels,
  placePictureLines,
  sharePicturesAcrossRanges,
  type PageBox,
  type PdfOperatorListLike,
  type PdfViewportLike,
  type PositionedLine,
} from './pdfPictures';
import { lineSegments, type DocLine } from './types';

const MIN_TEXT_LAYER_CHARS = 16;

export interface PdfTextItem {
  str: string;
  transform: number[];
  hasEOL?: boolean;
  width?: number;
  height?: number;
  fontName?: string;
  bold?: boolean;
  marked?: boolean;
}

export const isBoldFontName = (name: string | undefined): boolean =>
  /bold|black|heavy|demi/i.test(name ?? '');

export interface PdfFontPage {
  getOperatorList: () => Promise<unknown>;
  commonObjs: { get: (id: string) => unknown };
}

export async function markBoldItems(
  page: PdfFontPage,
  items: PdfTextItem[],
  drawing?: { ops: PdfMarkOps; pageWidth?: number }
): Promise<PdfTextItem[]> {
  return (await readPageText(page, items, drawing)).items;
}

export async function readPageText(
  page: PdfFontPage,
  items: PdfTextItem[],
  drawing?: { ops: PdfMarkOps; pageWidth?: number }
): Promise<{ items: PdfTextItem[]; rules: MarkRect[] }> {
  return markedItems(page, items, drawing);
}

async function markedItems(
  page: PdfFontPage,
  items: PdfTextItem[],
  drawing?: { ops: PdfMarkOps; pageWidth?: number }
): Promise<{ items: PdfTextItem[]; rules: MarkRect[] }> {
  const ids = new Set(items.map((i) => i.fontName).filter(Boolean));
  if (ids.size === 0 && !drawing) return { items, rules: [] };
  const bold = new Set<string>();
  let marks: TextMarks | null = null;
  try {
    const list = await page.getOperatorList();
    for (const id of ids) {
      const font = page.commonObjs.get(id as string) as { name?: string };
      if (isBoldFontName(font?.name)) bold.add(id as string);
    }
    if (drawing) marks = textMarks(list as PdfOperatorListLike, drawing.ops);
  } catch (err) {
    console.warn('[quizDocumentImport] could not read the fonts', err);
    return { items, rules: [] };
  }
  const rules = marks?.underlines ?? [];
  const drawn =
    marks && marks.underlines.length + marks.highlights.length > 0
      ? marks
      : null;
  if (bold.size === 0 && !drawn) return { items, rules };
  const result = items.map((i) => {
    const isBold = Boolean(i.fontName && bold.has(i.fontName));
    const marked =
      drawn !== null && isDrawnMarked(i, drawn, drawing?.pageWidth);
    if (!isBold && !marked) return i;
    return {
      ...i,
      ...(isBold ? { bold: true } : {}),
      ...(marked ? { marked: true } : {}),
    };
  });
  return { items: result, rules };
}

export interface PdfPageLike {
  getTextContent: () => Promise<{ items: PdfTextItem[]; rules?: MarkRect[] }>;
  height?: number;
  getPictures?: (items: readonly PdfTextItem[]) => Promise<{
    pictures: PageBox[];
    viewport: PdfViewportLike;
    inline?: PageBox[];
  }>;
}

export interface PdfDocumentLike {
  numPages: number;
  getPage: (n: number) => Promise<PdfPageLike>;
  destroy?: () => Promise<unknown> | void;
}

export interface PdfReaderDeps {
  loadPdf: (file: Blob) => Promise<PdfDocumentLike>;
  recognizePage?: (pageNumber: number) => Promise<OcrPage | string>;
}

export interface PdfContent {
  lines: DocLine[];
  pageCount: number;
  scannedPages: number[];
  usedOcr: boolean;
  pictures: FigureBox[];
  pageHeads: string[][];
}

export interface ReadPdfOptions {
  maxPages?: number;
  pictures?: boolean;
  marks?: boolean;
}

function positionLine(
  line: DocLine,
  viewport: PdfViewportLike
): PositionedLine {
  const [a, b, c, d, e, f] = viewport.transform;
  const at = (x: number, y: number) => ({
    x: (a * x + c * y + e) / viewport.width,
    y: (b * x + d * y + f) / viewport.height,
  });
  const segments = lineSegments(line);
  const x0 = segments[0]?.x;
  const last = segments[segments.length - 1];
  const x1 = last?.xEnd ?? last?.x;
  const y = line.y ?? 0;
  const start = at(x0 ?? 0, y);
  if (x0 === undefined || x1 === undefined || x1 <= x0) {
    return { line, top: start.y };
  }
  const end = at(x1, y);
  return {
    line,
    top: start.y,
    left: Math.min(start.x, end.x),
    right: Math.max(start.x, end.x),
  };
}

const INLINE_REACH = 0.02;

function mathBox(line: LayoutLine, viewport: PdfViewportLike): PageBox | null {
  const xs = line.segments.flatMap((s) =>
    s.x === undefined ? [] : [s.x, s.xEnd ?? s.x]
  );
  if (xs.length === 0) return null;
  const size = line.size ?? 12;
  const [a, b, c, d, e, f] = viewport.transform;
  const at = (x: number, y: number) => ({
    x: (a * x + c * y + e) / viewport.width,
    y: (b * x + d * y + f) / viewport.height,
  });
  const p = at(Math.min(...xs), line.y + 1.6 * size);
  const q = at(Math.max(...xs), line.y - size);
  const box = {
    x: Math.min(p.x, q.x),
    y: Math.min(p.y, q.y),
    width: Math.abs(q.x - p.x),
    height: Math.abs(q.y - p.y),
  };
  return box.width > 0 && box.height > 0 ? box : null;
}

const toLayoutItem = (item: PdfTextItem): LayoutItem => ({
  str: item.str,
  x: item.transform[4],
  y: item.transform[5],
  ...(item.width !== undefined ? { width: item.width } : {}),
  fontSize: Math.hypot(item.transform[2] ?? 0, item.transform[3] ?? 0),
  ...(item.bold || item.marked ? { bold: true } : {}),
});

const toUnmarkedItem = (item: PdfTextItem): LayoutItem => {
  const { bold: _bold, ...plain } = toLayoutItem(item);
  return plain;
};

const HEAD_LINES = 3;

export function groupItemsIntoLines(items: readonly PdfTextItem[]): string[] {
  return layoutPage(items.map(toLayoutItem)).map((l) => l.text);
}

export async function readPdf(
  file: Blob,
  deps: PdfReaderDeps,
  options: ReadPdfOptions = {}
): Promise<PdfContent> {
  const pdf = await deps.loadPdf(file);
  const pageCount = pdf.numPages;
  const pages: PageLines[] = [];
  const plainOcr = new Map<number, DocLine[]>();
  const scannedPages: number[] = [];
  let usedOcr = false;
  const picturesByPage = new Map<
    number,
    { pictures: PageBox[]; viewport: PdfViewportLike; inline?: PageBox[] }
  >();

  try {
    if (options.maxPages !== undefined) {
      assertWithinPageLimit(pageCount, options.maxPages);
    }

    for (let n = 1; n <= pageCount; n += 1) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      const pageLines = layoutPage(
        content.items.map(options.marks ? toLayoutItem : toUnmarkedItem),
        (content.rules ?? []).map((r) => ({
          x0: r.x0,
          x1: r.x1,
          y: (r.y0 + r.y1) / 2,
        }))
      );
      const charCount = pageLines.map((l) => l.text).join('').length;

      if (charCount >= MIN_TEXT_LAYER_CHARS) {
        if (options.pictures && page.getPictures) {
          try {
            picturesByPage.set(n, await page.getPictures(content.items));
          } catch (err) {
            console.warn('[quizDocumentImport] could not find pictures', err);
          }
        }
        pages.push({
          page: n,
          lines: pageLines,
          ...(page.height !== undefined ? { height: page.height } : {}),
        });
        continue;
      }

      scannedPages.push(n);
      if (!deps.recognizePage) continue;
      usedOcr = true;
      const recognized = await deps.recognizePage(n);
      if (typeof recognized === 'string') {
        const lines: DocLine[] = [];
        for (const raw of recognized.split(/\r?\n/)) {
          const text = raw.replace(/\s+/g, ' ').trim();
          if (text) lines.push({ text, page: n });
        }
        plainOcr.set(n, lines);
        continue;
      }
      pages.push({
        page: n,
        lines: layoutPage(ocrItems(recognized)),
        height: recognized.height / recognized.scale,
      });
    }
  } finally {
    await pdf.destroy?.();
  }

  const headsByPage = new Map(
    pages.map((p) => [p.page, p.lines.map((l) => l.text)])
  );
  for (const [n, ocrLines] of plainOcr)
    headsByPage.set(
      n,
      ocrLines.map((l) => l.text)
    );
  const pageHeads = Array.from({ length: pageCount }, (_, i) =>
    (headsByPage.get(i + 1) ?? []).slice(0, HEAD_LINES)
  );
  const laidOut = new Map(stripRunningLines(pages).map((p) => [p.page, p]));
  const pictureNumbers = [...picturesByPage.keys()];
  const kept = new Map(
    dropRepeatedEdgePictures(
      pictureNumbers.map((n) => picturesByPage.get(n)?.pictures ?? [])
    ).map((boxes, i) => [pictureNumbers[i], boxes])
  );
  const lines: DocLine[] = [];
  const pictures: FigureBox[] = [];
  for (let n = 1; n <= pageCount; n += 1) {
    const page = laidOut.get(n);
    if (page) {
      const pageLines: DocLine[] = page.lines.map((line) => ({
        text: line.text,
        segments: line.segments,
        ...(line.segments.some((s) => s.emphasized)
          ? { emphasized: true }
          : {}),
        page: n,
        y: line.y,
      }));
      const onPage = kept.get(n) ?? [];
      const viewport = picturesByPage.get(n)?.viewport;
      if (viewport) {
        const tops = page.lines.map(
          (_, i) => positionLine(pageLines[i], viewport).top
        );
        tops.forEach((top, i) => {
          pageLines[i].top = top;
        });
        const [a, , c, , e] = viewport.transform;
        page.lines.forEach((line, i) => {
          const segments = pageLines[i].segments;
          if (!segments?.some((s) => s.x !== undefined)) return;
          pageLines[i].segments = segments.map((s) =>
            s.x === undefined
              ? s
              : { ...s, left: (a * s.x + c * line.y + e) / viewport.width }
          );
        });
        for (const box of picturesByPage.get(n)?.inline ?? []) {
          const middle = box.y + box.height / 2;
          let at = -1;
          tops.forEach((top, i) => {
            if (top - INLINE_REACH <= middle && (at < 0 || top >= tops[at])) {
              at = i;
            }
          });
          if (at < 0) continue;
          const had = pageLines[at].inlineImage;
          pageLines[at].inlineImage = {
            top: Math.min(had?.top ?? 1, box.y),
            bottom: Math.max(had?.bottom ?? 0, box.y + box.height),
          };
          pageLines[at].inlineBoxes = [
            ...(pageLines[at].inlineBoxes ?? []),
            { x: box.x, y: box.y, width: box.width, height: box.height },
          ];
        }
        page.lines.forEach((line, i) => {
          const box = hasUnreadableMath(line.text)
            ? mathBox(line, viewport)
            : null;
          if (!box) return;
          pageLines[i].imageIds = [figureKey({ page: n, ...box })];
          pageLines[i].mathPicture = true;
          pictures.push({ page: n, ...box });
        });
      }
      if (viewport && onPage.length > 0) {
        const positioned = pageLines.map((line) =>
          positionLine(line, viewport)
        );
        const grown = growPicturesToLabels(positioned, onPage);
        lines.push(...placePictureLines(n, positioned, grown));
        pictures.push(...grown.map((box) => ({ page: n, ...box })));
      } else {
        lines.push(...pageLines);
      }
    }
    lines.push(...(plainOcr.get(n) ?? []));
  }

  return {
    lines: pictures.length > 0 ? sharePicturesAcrossRanges(lines) : lines,
    pageCount,
    scannedPages,
    usedOcr,
    pictures,
    pageHeads,
  };
}
