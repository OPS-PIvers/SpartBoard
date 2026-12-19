import { documentKind, isHeicFile } from './fileKind';

export interface UploadedDocument {
  file: Blob;
  fileName: string;
  pages?: Blob[];
}

const KEY_NAME = /key|answer|scoring|guide/i;
const KEY_ENTRY =
  /^\s*(?:q(?:uestion)?\s*)?\d{1,3}\s*[.):-]?\s*\(?(?:[a-f]|t|f|true|false)\)?\s*(?:$|[,;(]|\d{1,3}\s*[.):-]|\d*\s*pts?\b|\d*\s*points?\b)/i;
const CORRECT_ANSWER = /correct\s+answers?\s*:/gi;

export const HEIC_UNREADABLE =
  'Couldn’t open this iPhone photo. Export it as JPEG and try again.';

export function looksLikeKeyName(name: string): boolean {
  return KEY_NAME.test(name.replace(/\.[^.]+$/, ''));
}

export function looksLikeKeyText(lines: readonly string[]): boolean {
  const text = lines.map((l) => l.trim()).filter(Boolean);
  if (text.length === 0) return false;
  if ((text.join('\n').match(CORRECT_ANSWER) ?? []).length >= 3) return true;
  const entries = text.filter((l) => KEY_ENTRY.test(l)).length;
  return entries / text.length >= 0.5;
}

async function quickLines(file: Blob, name: string): Promise<string[]> {
  const kind = documentKind(file, name);
  if (kind === 'docx') {
    const { readDocx } = await import('./docxReader');
    return (await readDocx(file)).lines.map((l) => l.text);
  }
  if (kind === 'odt') {
    const { readOdt } = await import('./odtReader');
    return (await readOdt(file)).lines.map((l) => l.text);
  }
  if (kind === 'rtf') {
    const { readRtf } = await import('./rtfReader');
    return (await readRtf(file)).lines.map((l) => l.text);
  }
  if (kind === 'pdf') {
    const [{ browserPdfDeps }, { readPdf }] = await Promise.all([
      import('./pdfBrowserDeps'),
      import('./pdfReader'),
    ]);
    const { loadPdf } = await browserPdfDeps(file);
    return (await readPdf(file, { loadPdf }, { maxPages: 20 })).lines.map(
      (l) => l.text
    );
  }
  return [];
}

export async function looksLikeAnswerKey(
  file: Blob,
  name: string,
  readLines: (file: Blob, name: string) => Promise<string[]> = quickLines
): Promise<boolean> {
  if (looksLikeKeyName(name)) return true;
  try {
    return looksLikeKeyText(await readLines(file, name));
  } catch {
    return false;
  }
}

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function naturalCompare(a: string, b: string): number {
  return collator.compare(a, b);
}

export async function decodeIfHeic(file: File): Promise<File> {
  if (!isHeicFile(file)) return file;
  try {
    const { heicTo } = await import('heic-to/csp');
    const jpeg = await heicTo({
      blob: file,
      type: 'image/jpeg',
      quality: 0.9,
    });
    return new File([jpeg], file.name.replace(/\.(heic|heif)$/i, '.jpg'), {
      type: 'image/jpeg',
    });
  } catch (err) {
    console.warn('[quizImport] HEIC decode failed', err);
    throw new Error(HEIC_UNREADABLE, { cause: err });
  }
}
