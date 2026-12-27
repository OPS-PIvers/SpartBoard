import { readKeyItems } from './keyForms';
import { documentKind } from './fileKind';
import { readDocx } from './docxReader';
import { readOdt } from './odtReader';
import { readRtf } from './rtfReader';
import { readPdf, type PdfReaderDeps } from './pdfReader';
import { MAX_DOCUMENT_PAGES, assertWithinByteLimit } from './limits';

export interface ReadKeyFileOptions {
  fileName?: string;
  pdf?: PdfReaderDeps;
  multiAnswer?: boolean;
}

import type { DocLine, KeyItem } from './types';

export { keyFromLines } from './answerKey';
export { applyAnswerKey, mergeAnswerKey } from './mergeKey';

export async function readAnswerKeyFile(
  file: Blob,
  options: ReadKeyFileOptions = {}
): Promise<KeyItem[]> {
  return readKeyItems(await readAnswerKeyLines(file, options), {
    multiAnswer: options.multiAnswer === true,
  });
}

export async function readAnswerKeyLines(
  file: Blob,
  options: Omit<ReadKeyFileOptions, 'multiAnswer'> = {}
): Promise<DocLine[]> {
  const fileName = options.fileName ?? (file as File).name ?? '';
  const kind = documentKind(file, fileName);
  if (!kind) {
    throw new Error(
      'That answer key can’t be read. Upload a PDF, a Word or OpenDocument file, a rich text file (.rtf) or a Google Doc.'
    );
  }
  if (kind === 'cartridge' || kind === 'examview') {
    throw new Error(
      kind === 'cartridge'
        ? 'An LMS export already carries its answers, so it can’t also be used as a separate answer key.'
        : 'An ExamView test already carries its answers, so it can’t also be used as a separate answer key.'
    );
  }
  assertWithinByteLimit(file);

  if (kind === 'docx' || kind === 'odt') {
    const { lines } =
      kind === 'docx' ? await readDocx(file) : await readOdt(file);
    return lines;
  }
  if (kind === 'rtf') {
    const { lines } = await readRtf(file);
    return lines;
  }
  if (!options.pdf) {
    throw new Error('Reading a PDF answer key needs the PDF reader.');
  }
  const { lines } = await readPdf(file, options.pdf, {
    maxPages: MAX_DOCUMENT_PAGES,
  });
  return lines;
}
