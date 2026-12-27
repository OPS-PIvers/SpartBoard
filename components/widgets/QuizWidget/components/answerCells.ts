import {
  imageForLabel,
  imageOnlyAnswersFromRows,
  imageOnlyFor,
  newImageOnlyLabel,
} from '@/utils/quizAnswerImages';
import type { QuizAnswerImage, QuizImageOnlyAnswer } from '@/types';
import { PICTURE_ONLY_PLACEHOLDER } from './ChoiceOptionsEditor';

export interface Cell {
  text: string;
  image?: string;
  label?: string;
  alt?: string;
}

export const cellImageOnly = (c: Cell): boolean =>
  !c.text.trim() && !!c.image && !!c.label;

export const savedText = (c: Cell): string =>
  cellImageOnly(c) ? (c.label ?? '') : c.text;

export const blankCell = (): Cell => ({ text: '' });

export function readCell(
  text: string,
  images: readonly QuizAnswerImage[] | undefined,
  imageOnly: readonly QuizImageOnlyAnswer[] | undefined
): Cell {
  const image = imageForLabel(images, text);
  const only = image ? imageOnlyFor(imageOnly, text) : undefined;
  return only
    ? { text: '', image, label: text, alt: only.alt ?? '' }
    : { text, image };
}

export function labelCells<T extends Cell>(cells: T[], taken: string[]): T[] {
  if (cells.every((c) => !c.image || c.label)) return cells;
  return cells.map((c) => {
    if (!c.image || c.label) return c;
    const label = newImageOnlyLabel(taken);
    taken.push(label);
    return { ...c, label };
  });
}

export const cellTaken = (cells: readonly Cell[]): string[] =>
  cells.flatMap((c) => [c.text, c.label ?? '']);

export const cellPlaceholder = (cell: Cell, fallback: string): string =>
  cellImageOnly(cell) ? PICTURE_ONLY_PLACEHOLDER : fallback;

export const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `row-${Math.random().toString(36).slice(2)}`;

export const sanitizeTerm = (value: string): string =>
  value.replace(/\|/g, '｜').replace(/:/g, '：');
export const sanitizeDefinition = (value: string): string =>
  value.replace(/\|/g, '｜');
export const sanitizeOrderingItem = (value: string): string =>
  value.replace(/\|/g, '｜');

export const imageOnlyFromCells = (cells: readonly Cell[]) =>
  imageOnlyAnswersFromRows(
    cells.map((c) => ({
      text: savedText(c),
      imageOnly: cellImageOnly(c),
      alt: c.alt,
    }))
  );
