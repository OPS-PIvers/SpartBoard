// Client side of Import's AI Conversions (docs/plans/IMPORT.md D8, D10, D11); the server is functions/src/importConversion.ts.
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { ImportBlock, ImportRubric } from './contract';
import type { AiRubricCriterion } from '@/utils/quizDocumentImport/types';
import type { ImportSource } from './guessTargets';

/** The targets an AI Conversion can produce in this slice. */
export type AiConversionTarget =
  'flashcards' | 'activityWall' | 'board' | 'rubric';

/** Plain text handed to the AI, with where it came from. */
export interface ConversionInput {
  title: string;
  url: string;
  text: string;
}

export interface FlashcardsConversionResult {
  target: 'flashcards';
  title: string;
  cards: { term: string; definition: string }[];
  truncated: boolean;
}

export type WallConversionLayout = 'wall' | 'columns' | 'wordcloud';

export interface ActivityWallConversionResult {
  target: 'activityWall';
  title: string;
  prompt: string;
  layout: WallConversionLayout;
  columns: string[];
  truncated: boolean;
}

export interface BoardConversionResult {
  target: 'board';
  title: string;
  templateId: string;
  slots: {
    zoneId: string;
    widgetType: string;
    config: Record<string, unknown>;
  }[];
  truncated: boolean;
}

/** Mirrors functions/src/importConversionAi.ts RubricConversion: a levels grid or scoring-guide rows. */
export interface RubricConversionResult {
  target: 'rubric';
  title: string;
  description?: string;
  layout: 'levels' | 'guide';
  criteria: ImportRubric['criteria'];
  rows: AiRubricCriterion[];
  warnings: string[];
  truncated: boolean;
}

/** A file the AI reads itself instead of page text (rubrics only). */
export interface ConversionFile {
  mimeType: string;
  data: string;
}

export type ConversionResultFor<T extends AiConversionTarget> = Extract<
  | FlashcardsConversionResult
  | ActivityWallConversionResult
  | BoardConversionResult
  | RubricConversionResult,
  { target: T }
>;

/** Shown wherever a teacher starts an AI Conversion. */
export const AI_CONVERSION_LIMIT_NOTE =
  'Converting with AI counts toward your daily AI limit.';

/** Shown on every review screen an AI Conversion lands in. */
export const AI_CONVERSION_REVIEW_NOTE =
  'Made with AI. Check it before you save.';

/** Shown when the Source was longer than the AI could read. */
export const AI_CONVERSION_TRUNCATED_NOTE =
  'This was long, so only the first part was read.';

/** Turns read blocks into plain text, keeping headings, list items and table rows on their own lines. */
export function blocksToText(blocks: readonly ImportBlock[]): string {
  return blocks
    .map((block) => {
      switch (block.type) {
        case 'heading':
          return `${'#'.repeat(Math.min(6, Math.max(1, block.level)))} ${block.text}`;
        case 'listItem':
          return `- ${block.text}`;
        case 'quote':
          return `> ${block.text}`;
        case 'paragraph':
          return block.text;
        case 'table':
          return block.rows.map((row) => row.cells.join('\t')).join('\n');
      }
    })
    .filter((line) => line.trim())
    .join('\n\n');
}

/** The text an AI Conversion reads from a Source; null when the Source has no text yet (a bare URL or an unread file). */
export function conversionInputFromSource(
  source: ImportSource
): ConversionInput | null {
  switch (source.kind) {
    case 'send': {
      const { blocks, cards } = source.item;
      // A big card set arrives without its table, so the cards are the page text.
      const cardRows: ImportBlock[] =
        cards?.cards.length && !blocks.some((b) => b.type === 'table')
          ? [
              {
                type: 'table',
                rows: cards.cards.map((c) => ({
                  cells: [c.term, c.definition],
                })),
              },
            ]
          : [];
      const text = blocksToText([...blocks, ...cardRows]);
      return text
        ? { title: source.item.title, url: source.item.url, text }
        : null;
    }
    case 'text':
      return source.text.trim()
        ? { title: '', url: '', text: source.text }
        : null;
    case 'file':
      return source.text?.trim()
        ? { title: source.fileName, url: '', text: source.text }
        : null;
    case 'url':
      return null;
  }
}

/** Mirrors functions/src/importConversionAi.ts MAX_SOURCE_TEXT_CHARS; longer text is cut here and flagged. */
export const MAX_CONVERSION_TEXT_CHARS = 1_000_000;

interface ConvertRequest {
  target: AiConversionTarget;
  source: ConversionInput;
  clipped: boolean;
  allowedWidgets?: string[];
  file?: ConversionFile;
}

/** Runs one AI Conversion; `allowedWidgets` (board only) limits the widgets to the ones the teacher can use. */
export async function convertWithAi<T extends AiConversionTarget>(
  target: T,
  source: ConversionInput,
  options: { allowedWidgets?: string[]; file?: ConversionFile } = {}
): Promise<ConversionResultFor<T>> {
  const call = httpsCallable<ConvertRequest, ConversionResultFor<T>>(
    functions,
    'importConvertV1',
    { timeout: 310_000 }
  );
  try {
    const clipped = source.text.length > MAX_CONVERSION_TEXT_CHARS;
    const result = await call({
      target,
      source: clipped
        ? { ...source, text: source.text.slice(0, MAX_CONVERSION_TEXT_CHARS) }
        : source,
      clipped,
      ...(target === 'board' && options.allowedWidgets
        ? { allowedWidgets: options.allowedWidgets }
        : {}),
      ...(target === 'rubric' && options.file ? { file: options.file } : {}),
    });
    return result.data;
  } catch (error) {
    throw new Error(
      error instanceof Error && error.message
        ? error.message
        : 'The AI could not convert this. Try again.',
      { cause: error }
    );
  }
}
