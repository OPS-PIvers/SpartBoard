import {
  mergeAnswerKey,
  readAnswerKeyFile,
  type ReadKeyFileOptions,
} from './index';
import { readAnswerKeyLines } from './keyFile';
import { mergeKeyLines } from './structure';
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

async function keyFileOptions(
  key: UploadedDocument
): Promise<ReadKeyFileOptions> {
  const kind = documentKind(key.file, key.fileName);
  return {
    fileName: key.fileName,
    ...(kind === 'pdf' ? { pdf: await browserPdfDeps(key.file) } : {}),
    ...(kind === 'image' ? { pdf: browserImageDeps(allPages(key)) } : {}),
  };
}

export async function readKeyDocument(
  key: UploadedDocument,
  multiAnswer = false
): Promise<KeyItem[]> {
  return readAnswerKeyFile(key.file, {
    ...(await keyFileOptions(key)),
    ...(multiAnswer ? { multiAnswer } : {}),
  });
}

async function withAnswerKey(
  quiz: ExtractedQuiz,
  key: UploadedDocument,
  multiAnswer: boolean,
  structure: boolean
): Promise<ExtractedQuiz> {
  try {
    if (structure) {
      const lines = await readAnswerKeyLines(
        key.file,
        await keyFileOptions(key)
      );
      return mergeKeyLines(quiz, lines, 'file', { multiAnswer });
    }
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
    ? withAnswerKey(
        read,
        key,
        options.multiAnswer === true,
        options.structure === true && read.readBy !== 'ai'
      )
    : read;
}

export type ReadUploadedTest = (
  test: UploadedDocument,
  options?: { useAi?: boolean; key?: UploadedDocument | null }
) => Promise<ExtractedQuiz>;
