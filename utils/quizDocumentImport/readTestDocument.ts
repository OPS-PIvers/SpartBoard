import { readQuizDocument } from './index';
import {
  readQuizDocumentWithAi,
  type AiExtractFn,
  type AiExtractVersionsFn,
} from './aiReader';
import { decodeFigurePixels } from './figurePixelsBrowser';
import type { ExtractedQuiz, RemoteImageFetcher } from './types';
import { documentKind } from './fileKind';
import { browserPdfDeps } from './pdfBrowserDeps';
import { browserImageDeps } from './imageBrowserDeps';
import { browserPdfCropper } from './pdfCropBrowser';
import { readPdf } from './pdfReader';
import { MAX_DOCUMENT_PAGES, PageLimitError } from './limits';
import type { DocLine } from './types';

async function pdfTextLines(file: Blob): Promise<DocLine[]> {
  const { loadPdf } = await browserPdfDeps(file);
  const { lines } = await readPdf(
    file,
    { loadPdf },
    {
      maxPages: MAX_DOCUMENT_PAGES,
    }
  );
  return lines;
}

export const AI_READER_FELL_BACK =
  'The document was read the simple way because the smarter reader wasn’t available. Check the questions and answers below.';

export interface ReadTestDocumentOptions {
  aiExtract?: AiExtractFn;
  aiExtractVersions?: AiExtractVersionsFn;
  plainVersions?: boolean;
  useAi?: boolean;
  multiAnswer?: boolean;
  passages?: boolean;
  structure?: boolean;
  pdfMarks?: boolean;
  answerPictures?: boolean;
  pages?: readonly Blob[];
  fetchRemoteImage?: RemoteImageFetcher;
}

export async function readTestDocument(
  file: Blob,
  fileName: string,
  options: ReadTestDocumentOptions = {}
): Promise<ExtractedQuiz> {
  const kind = documentKind(file, fileName);
  const pages = options.pages?.length ? options.pages : [file];
  const plainVersions = options.plainVersions === true && kind === 'pdf';
  const inBrowser = async (): Promise<ExtractedQuiz> =>
    readQuizDocument(file, {
      fileName,
      ...(kind === 'pdf'
        ? { pdf: await browserPdfDeps(file), pdfCropper: browserPdfCropper }
        : {}),
      ...(kind === 'image' ? { pdf: browserImageDeps(pages), pages } : {}),
      ...(options.multiAnswer ? { multiAnswer: true } : {}),
      ...(options.passages ? { passages: true } : {}),
      ...(options.structure ? { structure: true } : {}),
      ...(options.pdfMarks ? { pdfMarks: true } : {}),
      ...(options.answerPictures ? { answerPictures: true } : {}),
      ...(options.fetchRemoteImage
        ? { fetchRemoteImage: options.fetchRemoteImage }
        : {}),
      ...(plainVersions
        ? { versions: true, decodePixels: decodeFigurePixels }
        : {}),
    });

  if (!options.aiExtract) return inBrowser();
  if (
    options.useAi === false ||
    kind === 'rtf' ||
    kind === 'odt' ||
    kind === 'examview' ||
    kind === 'cartridge' ||
    kind === 'image'
  ) {
    try {
      const extracted = await inBrowser();
      const plainFoundNothing =
        options.useAi === false &&
        (kind === 'pdf' || kind === 'docx') &&
        !extracted.testSet &&
        !extracted.questions.some((q) => q.text.trim());
      if (!plainFoundNothing) return { ...extracted, readBy: 'plain' };
    } catch (err) {
      const aiCanOpen =
        kind === 'pdf' &&
        options.aiExtractVersions &&
        err instanceof PageLimitError;
      if (!aiCanOpen) throw err;
    }
  }

  try {
    const extracted = await readQuizDocumentWithAi(file, {
      fileName,
      extract: options.aiExtract,
      cropper: browserPdfCropper,
      readPdfLines: pdfTextLines,
      ...(options.multiAnswer ? { multiAnswer: true } : {}),
      ...(options.aiExtractVersions
        ? {
            extractVersions: options.aiExtractVersions,
            decodePixels: decodeFigurePixels,
          }
        : {}),
    });
    return { ...extracted, readBy: 'ai' };
  } catch (err) {
    console.warn('[quizImport] AI reader unavailable', err);
    let extracted: ExtractedQuiz;
    try {
      extracted = await inBrowser();
    } catch (browserErr) {
      if (options.aiExtractVersions) throw err;
      throw browserErr;
    }
    return {
      ...extracted,
      readBy: 'plain',
      warnings: [AI_READER_FELL_BACK, ...extracted.warnings],
      ...(extracted.testSet
        ? {
            testSet: {
              ...extracted.testSet,
              warnings: [AI_READER_FELL_BACK, ...extracted.testSet.warnings],
            },
          }
        : {}),
    };
  }
}
