import type { QuizPassage, QuizPassageRef, QuizStimulus } from '@/types';
import { escapeHtml } from './printHtmlDocument';
import { promptPrintHtml } from './promptMath';
import { driveImageUrl } from './quizStimuli';
import {
  isNumberedPassage,
  passageRows,
  questionExcerpt,
  type PassageRow,
} from './quizPassage';

const indentStyle = (numbered: boolean) =>
  numbered ? 'padding-left:2.25em;' : '';

export function passageRowsHtml(
  passage: QuizPassage,
  rows: readonly PassageRow[]
): string {
  const numbered = isNumberedPassage(passage);
  const indent = indentStyle(numbered);
  return rows
    .map(({ block, number }) => {
      if (block.kind === 'image') {
        const src = block.driveFileId
          ? driveImageUrl(block.driveFileId)
          : block.url;
        return `<div style="${indent}margin:0 0 2mm"><img src="${escapeHtml(src)}" alt="${escapeHtml(block.alt ?? '')}" style="display:block;max-width:100%;height:45mm;object-fit:contain;object-position:left"></div>`;
      }
      const mark =
        numbered && number !== null
          ? `<span style="position:absolute;left:0;width:1.6em;text-align:right;font-weight:bold;font-size:0.85em">${number}</span>`
          : '';
      const weight = block.kind === 'heading' ? 'font-weight:bold;' : '';
      return `<div style="position:relative;${indent}${weight}white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 1.8mm">${mark}${promptPrintHtml(block.text)}</div>`;
    })
    .join('');
}

export function passageHeaderHtml(passage: QuizPassage): string {
  const indent = indentStyle(isNumberedPassage(passage));
  const title = passage.title?.trim();
  const byline = passage.byline?.trim();
  return `${
    title
      ? `<div style="${indent}font-weight:bold;font-size:1.2em;margin:0 0 1mm">${promptPrintHtml(title)}</div>`
      : ''
  }${
    byline
      ? `<div style="${indent}font-size:0.9em;margin:0 0 2mm">${promptPrintHtml(byline)}</div>`
      : ''
  }`;
}

export const passageHtml = (passage: QuizPassage): string =>
  passageHeaderHtml(passage) + passageRowsHtml(passage, passageRows(passage));

export function passageExcerptHtml(
  ref: QuizPassageRef | undefined,
  stimuli: readonly QuizStimulus[] | undefined
): string {
  const excerpt = questionExcerpt(ref, stimuli);
  if (!excerpt) return '';
  return `<div class="excerpt" style="border:0.3mm solid #000;padding:2mm 3mm 0.2mm;margin:0 0 2mm;font-weight:normal;font-style:normal">${passageRowsHtml(excerpt.passage, excerpt.rows)}</div>`;
}
