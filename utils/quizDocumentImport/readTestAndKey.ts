import { mergeAnswerKey, readAnswerKeyFile } from './index';
import { documentKind } from './fileKind';
import { assertWithinByteLimitOf, byteLimitFor } from './limits';
import { browserPdfDeps } from './pdfBrowserDeps';
import { browserImageDeps } from './imageBrowserDeps';
import {
  readTestDocument,
  type ReadTestDocumentOptions,
} from './readTestDocument';
import type { ExtractedQuiz, KeyItem } from './types';
import type { UploadedDocument } from './uploadIntake';

export const KEY_FILE_UNREADABLE =
  'The answer key file couldn’t be read, so the answers below are only the ones printed on the test.';

const allPages = (doc: UploadedDocument): Blob[] => doc.pages ?? [doc.file];

export async function readKeyDocument(
  key: UploadedDocument,
  multiAnswer = false
): Promise<KeyItem[]> {
  const kind = documentKind(key.file, key.fileName);
  return readAnswerKeyFile(key.file, {
    fileName: key.fileName,
    ...(kind === 'pdf' ? { pdf: await browserPdfDeps(key.file) } : {}),
    ...(kind === 'image' ? { pdf: browserImageDeps(allPages(key)) } : {}),
    ...(multiAnswer ? { multiAnswer } : {}),
  });
}

async function withAnswerKey(
  quiz: ExtractedQuiz,
  key: UploadedDocument,
  multiAnswer: boolean
): Promise<ExtractedQuiz> {
  try {
    return mergeAnswerKey(
      quiz,
      await readKeyDocument(key, multiAnswer),
      'file',
      { multiAnswer }
    );
  } catch (err) {
    console.warn('[quizImport] could not read the answer key', err);
    return { ...quiz, warnings: [...quiz.warnings, KEY_FILE_UNREADABLE] };
  }
}

export interface ReadTestAndKeyOptions extends Omit<
  ReadTestDocumentOptions,
  'pages'
> {
  key?: UploadedDocument | null;
}

export async function readTestAndKey(
  test: UploadedDocument,
  { key, ...options }: ReadTestAndKeyOptions = {}
): Promise<ExtractedQuiz> {
  assertWithinByteLimitOf(
    byteLimitFor(documentKind(test.file, test.fileName)),
    [...allPages(test), ...(key ? allPages(key) : [])]
  );
  const read = await readTestDocument(test.file, test.fileName, {
    ...options,
    ...(test.pages ? { pages: test.pages } : {}),
  });
  return key && !read.testSet
    ? withAnswerKey(read, key, options.multiAnswer === true)
    : read;
}

export type ReadUploadedTest = (
  test: UploadedDocument,
  options?: { useAi?: boolean; key?: UploadedDocument | null }
) => Promise<ExtractedQuiz>;
