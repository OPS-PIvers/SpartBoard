// Reads a rubric in any layout with AI (Import's rubric Conversion) into a draft for RubricImportReview.
import { blobToBase64 } from '@/utils/quizDocumentImport/aiReader';
import {
  pointsFlags,
  toRubricCriterion,
} from '@/utils/quizDocumentImport/rubricImport';
import {
  AI_CONVERSION_REVIEW_NOTE,
  AI_CONVERSION_TRUNCATED_NOTE,
  convertWithAi,
  type ConversionInput,
  type RubricConversionResult,
} from './aiConversion';
import { rubricFromSend, type RubricFromSend } from './rubricFromSend';

/** Mirrors functions/src/importConversionAi.ts MAX_RUBRIC_FILE_BYTES. */
export const MAX_RUBRIC_FILE_BYTES = 8 * 1024 * 1024;

const DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** File type by extension, for files the browser leaves untyped (HEIC, some Word files). */
const BY_EXTENSION: Readonly<Record<string, string>> = {
  pdf: 'application/pdf',
  docx: DOCX,
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
};

const READABLE = new Set(Object.values(BY_EXTENSION));

/** The file picker's filter for a rubric the AI can read. */
export const RUBRIC_FILE_ACCEPT = [
  ...Object.keys(BY_EXTENSION).map((e) => `.${e}`),
  ...READABLE,
].join(',');

/** The type the AI reads this file as; null when it can't read it. */
export function rubricFileType(
  file: Pick<File, 'name' | 'type'>
): string | null {
  if (READABLE.has(file.type)) return file.type;
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  return BY_EXTENSION[ext] ?? null;
}

export interface RubricReadSource {
  /** A PDF, Word file or picture; read by the AI itself. */
  file?: File;
  /** Page or pasted text, when there is no file. */
  input?: ConversionInput;
}

const unique = (lines: string[]): string[] => [...new Set(lines)];

const titleFromFile = (name: string): string =>
  name.replace(/\.[^.]+$/, '').trim();

/** The AI's rubric as a draft: a levels grid through the Schoology reader's rules, scoring-guide rows as guide rows. */
export function rubricFromConversion(
  result: RubricConversionResult,
  fallbackTitle: string
): RubricFromSend {
  const title = result.title.trim() || fallbackTitle;
  const notes = [
    AI_CONVERSION_REVIEW_NOTE,
    ...(result.truncated ? [AI_CONVERSION_TRUNCATED_NOTE] : []),
  ];
  if (result.layout === 'guide') {
    const description = result.description?.trim();
    return {
      rubric: {
        title: title || 'Imported rubric',
        ...(description ? { description } : {}),
        criteria: result.rows.map((row) => toRubricCriterion(row, {})),
      },
      warnings: unique([
        ...notes,
        ...pointsFlags(result.rows).map((f) => f.message),
        ...result.warnings,
      ]),
    };
  }
  const read = rubricFromSend(
    {
      ...(result.description ? { description: result.description } : {}),
      criteria: result.criteria,
    },
    title
  );
  return {
    ...read,
    warnings: unique([...notes, ...read.warnings, ...result.warnings]),
  };
}

/** One AI read; throws with the message to show the teacher. */
export async function readRubricWithAi(
  source: RubricReadSource
): Promise<RubricFromSend> {
  const { file, input } = source;
  if (file) {
    const mimeType = rubricFileType(file);
    if (!mimeType)
      throw new Error(
        'That file can’t be read. Use a PDF, Word file or picture.'
      );
    if (file.size > MAX_RUBRIC_FILE_BYTES)
      throw new Error('That file is over 8 MB. Try a smaller file.');
    const title = titleFromFile(file.name);
    const result = await convertWithAi(
      'rubric',
      { title, url: '', text: '' },
      { file: { mimeType, data: await blobToBase64(file) } }
    );
    return rubricFromConversion(result, title);
  }
  if (!input) throw new Error('There is no rubric to read.');
  return rubricFromConversion(
    await convertWithAi('rubric', input),
    input.title.trim()
  );
}
