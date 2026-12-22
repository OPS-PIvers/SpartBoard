import JSZip from 'jszip';
import {
  DOCUMENT_UNZIP_TOO_LARGE,
  MAX_DOCUMENT_UNZIPPED_BYTES,
} from './limits';
import { ownEntry, verifiedRaster } from './rasterPicture';
import { unzipCapped, unzipText, type UnzipBudget } from './zipBudget';
import { DocxNumbering } from './docxNumbering';
import { isScriptRun, ommlText, toScript } from './mathText';
import type { DocLine, DocSegment, ExtractedImage, TextMark } from './types';
import { paragraphMarks } from './structure/docxMarks';

const MATH_OPEN = '\uE000';
const MATH_CLOSE = '\uE001';
const MATH_ARROW = /\uE000([^\uE000\uE001]+)\uE001\s*(?:>|→)/g;

const MAX_OVERLAY_WORDS = 4;
const TEST_LINE_OPENING = /^\(?(?:[A-Ha-h]|\d{1,3})[.)]\s+\S/;

function runScript(run: Element): 'sub' | 'sup' | null {
  const props = Array.from(run.children).find((c) => localName(c) === 'rPr');
  const align = props
    ? Array.from(props.children).find((c) => localName(c) === 'vertAlign')
    : undefined;
  const val = align?.getAttribute('w:val') ?? align?.getAttribute('val');
  return val === 'subscript' ? 'sub' : val === 'superscript' ? 'sup' : null;
}

function insideMath(node: Element): boolean {
  for (let el = node.parentElement; el; el = el.parentElement) {
    const name = localName(el);
    if (name === 'oMath') return true;
    if (name === 'p') return false;
  }
  return false;
}

const DOCUMENT_PATH = 'word/document.xml';
const RELS_PATH = 'word/_rels/document.xml.rels';
const NUMBERING_PATH = 'word/numbering.xml';
const STYLES_PATH = 'word/styles.xml';

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

export interface DocxContent {
  lines: DocLine[];
  images: ExtractedImage[];
}

const localName = (el: Element): string =>
  el.tagName.includes(':') ? el.tagName.split(':')[1] : el.tagName;

function runIsEmphasized(run: Element): boolean {
  const props = Array.from(run.children).find((c) => localName(c) === 'rPr');
  if (!props) return false;
  for (const p of Array.from(props.children)) {
    const name = localName(p);
    if (name === 'b' || name === 'u') {
      const val = p.getAttribute('w:val') ?? p.getAttribute('val');
      if (val === '0' || val === 'false' || val === 'none') continue;
      return true;
    }
    if (name === 'highlight') {
      const val = p.getAttribute('w:val') ?? p.getAttribute('val');
      if (val && val !== 'none') return true;
    }
  }
  return false;
}

function parseRels(xml: string): Map<string, string> {
  const map = new Map<string, string>();
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  for (const rel of Array.from(doc.getElementsByTagName('Relationship'))) {
    const id = rel.getAttribute('Id');
    const target = rel.getAttribute('Target');
    if (id && target) map.set(id, target.replace(/^\/+/, ''));
  }
  return map;
}

const SKIPPED_SUBTREES = new Set(['txbxContent', 'Fallback', 'pPr']);

function* ownNodes(el: Element): Generator<Element> {
  for (const c of Array.from(el.children)) {
    if (SKIPPED_SUBTREES.has(localName(c))) continue;
    yield c;
    yield* ownNodes(c);
  }
}

function textBoxesIn(el: Element): Element[] {
  const found: Element[] = [];
  for (const c of Array.from(el.children)) {
    const name = localName(c);
    if (name === 'Fallback') continue;
    if (name === 'txbxContent') found.push(c);
    else found.push(...textBoxesIn(c));
  }
  return found;
}

function embedIdsIn(paragraph: Element): string[] {
  const ids: string[] = [];
  for (const blip of ownNodes(paragraph)) {
    if (localName(blip) !== 'blip') continue;
    const id = blip.getAttribute('r:embed') ?? blip.getAttribute('embed');
    if (id) ids.push(id);
  }
  return ids;
}

function paragraphSegments(paragraph: Element): DocSegment[] {
  const segments: DocSegment[] = [{ text: '' }];
  for (const node of ownNodes(paragraph)) {
    const name = localName(node);
    const current = segments[segments.length - 1];
    if (name === 'tab') {
      segments.push({ text: '' });
      continue;
    }
    if (name === 'br' || name === 'cr') {
      current.text += ' ';
      continue;
    }
    if (name === 'noBreakHyphen') {
      current.text += '-';
      continue;
    }
    if (name === 'oMath' && !insideMath(node)) {
      current.text += `${MATH_OPEN}${ommlText(node)}${MATH_CLOSE}`;
      continue;
    }
    if (name !== 't' || insideMath(node)) continue;
    const run = node.parentElement;
    const chunk = node.textContent ?? '';
    const script = run ? runScript(run) : null;
    current.text +=
      script && isScriptRun(chunk)
        ? chunk.replace(chunk.trim(), toScript(chunk, script))
        : chunk;
    if (run && /[A-Za-z0-9]/.test(chunk) && runIsEmphasized(run)) {
      current.emphasized = true;
    }
  }
  for (const segment of segments) {
    segment.text = segment.text
      .replaceAll(MATH_CLOSE + MATH_OPEN, '')
      .replace(MATH_ARROW, ' —$1→ ')
      .replaceAll(MATH_OPEN, '')
      .replaceAll(MATH_CLOSE, '');
  }
  return segments;
}

const joinSegments = (segments: readonly DocSegment[]): string =>
  segments.map((s) => s.text).join(' ');

const extensionOf = (path: string): string =>
  path.split('.').pop()?.toLowerCase() ?? '';

export async function readDocx(
  file: Blob,
  options: { marks?: boolean } = {}
): Promise<DocxContent> {
  const zip = await new JSZip().loadAsync(file);
  const budget: UnzipBudget = { remaining: MAX_DOCUMENT_UNZIPPED_BYTES };
  const text = (entry: JSZip.JSZipObject) =>
    unzipText(entry, budget, DOCUMENT_UNZIP_TOO_LARGE);
  const optionalText = async (path: string) => {
    const entry = zip.file(path);
    return entry ? text(entry) : undefined;
  };

  const documentFile = zip.file(DOCUMENT_PATH);
  if (!documentFile) {
    throw new Error(
      "This Word file couldn't be read. Try saving it again as .docx."
    );
  }

  const relsFile = zip.file(RELS_PATH);
  const rels: Map<string, string> = relsFile
    ? parseRels(await text(relsFile))
    : new Map<string, string>();

  const numbering = new DocxNumbering({
    numberingXml: await optionalText(NUMBERING_PATH),
    stylesXml: await optionalText(STYLES_PATH),
  });

  const xml = await text(documentFile);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const body =
    Array.from(doc.getElementsByTagName('*')).find(
      (el) => localName(el) === 'body'
    ) ?? doc.documentElement;

  const images: ExtractedImage[] = [];
  const imageIdByTarget = new Map<string, string>();
  const rejected = new Set<string>();

  const imagesOf = async (paragraph: Element): Promise<string[]> => {
    const imageIds: string[] = [];
    for (const embedId of embedIdsIn(paragraph)) {
      const target = rels.get(embedId);
      if (!target) continue;
      const path = target.startsWith('word/') ? target : `word/${target}`;
      const named = ownEntry(IMAGE_TYPES, extensionOf(path));
      if (!named || rejected.has(path)) continue;

      let id = imageIdByTarget.get(path);
      if (!id) {
        const entry = zip.file(path);
        if (!entry) continue;
        const verified = await verifiedRaster(
          new Blob(await unzipCapped(entry, budget, DOCUMENT_UNZIP_TOO_LARGE))
        );
        if (!verified) {
          rejected.add(path);
          continue;
        }
        id = `img-${images.length + 1}`;
        imageIdByTarget.set(path, id);
        images.push({
          id,
          blob: verified.blob,
          contentType: verified.contentType,
          name: path.split('/').pop() ?? path,
        });
      }
      imageIds.push(id);
    }
    return imageIds;
  };

  const readParagraph = async (
    paragraph: Element
  ): Promise<{ segments: DocSegment[]; imageIds: string[] }> => {
    const prefix = numbering.prefixFor(paragraph);
    const own = paragraphSegments(paragraph);
    return {
      segments: prefix ? [{ text: prefix }, ...own] : own,
      imageIds: await imagesOf(paragraph),
    };
  };

  const lines: DocLine[] = [];
  const marksOf = (paragraph: Element): { marks?: TextMark[] } => {
    const marks = options.marks ? paragraphMarks(paragraph) : [];
    return marks.length > 0 ? { marks } : {};
  };

  const pushLine = (
    segments: DocSegment[],
    imageIds: string[],
    extra: Pick<DocLine, 'tableRow' | 'lostLabels' | 'marks'> = {}
  ): void => {
    const text = joinSegments(segments);
    if (!text.trim() && imageIds.length === 0) return;
    const emphasized = segments.some((s) => s.emphasized);
    lines.push({
      text,
      ...(segments.length > 1 ? { segments } : {}),
      ...(emphasized ? { emphasized: true } : {}),
      ...(imageIds.length > 0 ? { imageIds } : {}),
      ...extra,
    });
  };

  const overlayLabels = (boxes: readonly Element[]): string[] | null => {
    const holdsPicture = boxes.some((box) =>
      Array.from(box.getElementsByTagName('*')).some((el) =>
        ['drawing', 'pict', 'blip', 'imagedata'].includes(localName(el))
      )
    );
    if (holdsPicture) return null;
    const labels = boxes.flatMap((box) =>
      Array.from(box.getElementsByTagName('*'))
        .filter((el) => localName(el) === 'p')
        .map((el) => joinSegments(paragraphSegments(el)).trim())
        .filter(Boolean)
    );
    if (labels.length === 0) return null;
    return labels.every(
      (t) =>
        t.split(/\s+/).length <= MAX_OVERLAY_WORDS && !TEST_LINE_OPENING.test(t)
    )
      ? labels
      : null;
  };

  const readCell = async (
    cell: Element
  ): Promise<{ segment: DocSegment; imageIds: string[] }> => {
    const pieces: string[] = [];
    const imageIds: string[] = [];
    let emphasized = false;
    const visit = async (el: Element): Promise<void> => {
      for (const c of Array.from(el.children)) {
        const name = localName(c);
        if (name === 'p') {
          const read = await readParagraph(c);
          const text = joinSegments(read.segments).trim();
          if (text) pieces.push(text);
          if (read.segments.some((s) => s.emphasized)) emphasized = true;
          imageIds.push(...read.imageIds);
          for (const box of textBoxesIn(c)) await visit(box);
        } else if (name !== 'tcPr' && name !== 'tblPr' && name !== 'trPr') {
          await visit(c);
        }
      }
    };
    await visit(cell);
    return {
      segment: {
        text: pieces.join(' '),
        ...(emphasized ? { emphasized: true } : {}),
      },
      imageIds,
    };
  };

  const readRow = async (row: Element): Promise<void> => {
    const segments: DocSegment[] = [];
    const imageIds: string[] = [];
    for (const cell of Array.from(row.getElementsByTagName('*'))) {
      if (localName(cell) !== 'tc') continue;
      let parentRow = cell.parentElement;
      while (parentRow && localName(parentRow) !== 'tr')
        parentRow = parentRow.parentElement;
      if (parentRow !== row) continue;
      const props = Array.from(cell.children).find(
        (c) => localName(c) === 'tcPr'
      );
      const vMerge = props
        ? Array.from(props.children).find((c) => localName(c) === 'vMerge')
        : undefined;
      const mergeVal = vMerge
        ? (vMerge.getAttribute('w:val') ?? vMerge.getAttribute('val'))
        : null;
      if (vMerge && mergeVal !== 'restart') {
        segments.push({ text: '' });
        continue;
      }
      const read = await readCell(cell);
      segments.push(read.segment);
      imageIds.push(...read.imageIds);
    }
    pushLine(segments, imageIds, { tableRow: true });
  };

  const walk = async (el: Element): Promise<void> => {
    for (const c of Array.from(el.children)) {
      const name = localName(c);
      if (name === 'p') {
        const read = await readParagraph(c);
        const boxes = textBoxesIn(c);
        const lost =
          read.imageIds.length > 0 && boxes.length > 0
            ? overlayLabels(boxes)
            : null;
        if (lost) {
          pushLine(
            read.segments,
            read.imageIds,
            lost.length > 0 ? { lostLabels: lost } : {}
          );
          continue;
        }
        pushLine(read.segments, read.imageIds, marksOf(c));
        for (const box of boxes) await walk(box);
      } else if (name === 'tr') {
        await readRow(c);
      } else if (name !== 'sectPr' && name !== 'tblPr' && name !== 'tblGrid') {
        await walk(c);
      }
    }
  };
  await walk(body);

  return { lines, images };
}
