import { plainMathText, plainPromptText } from './promptMath';
/**
 * Renders paper answer sheets as a print document and hands it to the browser.
 *
 * Follows `components/widgets/DrawingWidget/exportCanvas.ts` deliberately: HTML
 * in a new window plus `window.print()`, so teachers get real printing and the
 * OS "Save as PDF" for free, with no PDF dependency. Everything is positioned
 * in millimetres from `paperSheetLayout.ts` so the scan reader can recompute
 * the same geometry. See docs/plans/shipped/QUIZ_PAPER_ANSWER_SHEETS.md §5.
 */

import type { ChoicePicture } from './quizAnswerImages';
import {
  BUBBLE_DIAMETER_MM,
  BUBBLE_LETTER_GREY,
  BUBBLE_LETTER_SIZE_PT,
  CHOICE_LETTERS,
  COLUMN_X_MM,
  DEFAULT_COLUMNS_PER_PAGE,
  FOOTER_RECT_MM,
  HEADER_RECT_MM,
  MARKER_CELL_COUNT,
  MAX_CHOICE_COUNT,
  MIN_CHOICE_COUNT,
  NUMBER_WIDTH_MM,
  BUBBLE_PITCH_MM,
  WRITTEN_LINE_PITCH_MM,
  PAGE_HEIGHT_MM,
  PAGE_WIDTH_MM,
  PROMPT_FIGURE_W_MM,
  PROMPT_GUTTER_MM,
  PROMPT_LABEL_MM,
  PT_CHAR_MM,
  PT_LINE_MM,
  REGISTRATION_MARK_CENTERS_MM,
  REGISTRATION_MARK_SIZE_MM,
  STIMULUS_RECT_MM,
  QUESTION_CHOICE_TEXT_GAP_MM,
  QUESTION_CHOICE_TOP_MM,
  QUESTION_STEM_H_MM,
  QUESTION_STEM_W_MM,
  QUESTION_STEM_X_MM,
  ACROSS_TERM_W_MM,
  ROW_PITCH_MM,
  bubbleRectAtOriginMm,
  markerCellRectMm,
  mcRowOriginMm,
  pageCountForQuestions,
  questionSlotOnPage,
  questionsPerPage,
  type PaperGrid,
  type PointMm,
  type RectMm,
} from './paperSheetLayout';
import {
  GROUP_INSTRUCTION_MM,
  GROUP_LEGEND_MM,
  GROUP_LIST_LINE_MM,
  BLANK_LABEL_MM,
  WRITTEN_OUTLINE_MM,
  WRITTEN_RULE_LINE_MM,
  isStimulusFreePage,
  itemBubbleRectMm,
  writtenBoxBandsMm,
  writtenItemsOf,
  writtenRuleYsMm,
} from './paperPageMap';
import {
  isPlaceholderLetterChoices,
  paperGroupRowOptions,
} from './paperSheetPlan';
import {
  encodePaperMarker,
  paperBatchTag,
  RESOURCE_PAGE,
} from './paperSheetMarker';
import type { PaperSheetPlan } from './paperSheetPlan';
import {
  CAPTION_SIZE_PT,
  layoutSheetStimuli,
} from './paperSheetStimulusLayout';
import { renderTemplateSvg } from './paperSheetTemplateSvg';
import { LANDSCAPE_FOOTER_RECT_MM } from './paperRubricPage';
import {
  RUBRIC_PAGE_STYLES,
  rubricPageHtml,
  type RubricWords,
} from './paperRubricPagePrint';
import {
  BLOCK_GAP_MM,
  RESOURCE_BODY_MM,
  RESOURCE_TITLE_TOP_MM,
  SHEET_BLOCK_STYLES,
  type SheetResourcePage,
  type SheetStimulusBlock,
} from './paperSheetStimulusBlocks';
import {
  escapeHtml,
  printHtmlDocument,
  type OpenWindow,
} from './printHtmlDocument';
import { SPARTRON_TAGLINE, spartronLogoSvg } from './spartronLogo';
import { paperPrintWords, type PaperPrintWords } from './paperPrintWords';
import {
  SCORE_BUBBLE_MM,
  SCORE_LABEL_W_MM,
  scoreBubbles,
} from './paperScoreRow';
import {
  cropViewportMm,
  markupCommentRows,
  markupNumberChipHtml,
  renderPaperMarkup,
} from './paperMarkupRender';
import type {
  PaperMarkupItem,
  PaperPageItem,
  PaperPageMap,
  PaperScoreRow,
  PaperSheetStimulus,
} from '@/types';

export interface PaperPrintJob {
  batchId: string;
  quizTitle: string;
  questionCount: number;
  choiceCount: number;
  sheets: readonly PaperSheetPlan[];
  /**
   * Answer columns per page; absent = 2, the layout every batch printed before
   * sheet stimuli existed used (docs/plans/shipped/QUIZ_PAPER_SHEET_STIMULI.md D1).
   * `'questions'` prints each row's question text beside its bubbles.
   */
  columnsPerPage?: PaperGrid;
  /** Question text per sheet row, for the `'questions'` grid. */
  questionTexts?: readonly PaperSheetQuestionText[];
  /** Imported test's own number per row index, printed small inside the number cell. */
  rowLabels?: readonly (string | undefined)[];
  /** Items printed in the sheet's right-hand band; every sheet gets them (D15). */
  sheetStimuli?: readonly PaperSheetStimulus[];
  /**
   * Image data for each stimulus by id, already fetched to an object URL by
   * the caller (D16). A stimulus with no entry is not drawn.
   */
  stimulusImageSrc?: Readonly<Record<string, string>>;
  /**
   * Whose classes this stack is for, when a PLC teammate printed it
   * (docs/plans/shipped/PLC_DELEGATED_PAPER_PRINTING.md D17). Absent on the self-print
   * path, which renders exactly as it did before delegation existed.
   */
  printedForTeacherName?: string;
  /**
   * Called once the print document has decoded the stimulus images, so a
   * caller that owns their object URLs knows when it may free them.
   */
  onImagesReady?: () => void;
  /** Page layout of a batch with written boxes (layoutVersion 2); every page then prints and reads by map. */
  pageMaps?: readonly PaperPageMap[];
  /** Stem per written question id, printed in its header when the header has room. */
  writtenTexts?: Readonly<Record<string, string>>;
  /** Matching, ordering and choose all text by page map id. */
  groupTexts?: Readonly<Record<string, PaperGroupText>>;
  /** The copy's language, for the fixed words around grouped questions; absent = English. */
  language?: string;
  /** Image `src` per written question id, printed lightly inside a custom image box. */
  writtenImages?: Readonly<Record<string, string>>;
  /** Fill in the blank: each blank's answer by question id, printed on the answer key's lines. */
  blankAnswers?: Readonly<Record<string, readonly string[]>>;
  /** What each prompt page prints, by its page map's `prompt` id (QUIZ_IMPORT_VERSIONS.md V25). */
  prompts?: Readonly<Record<string, PaperPromptPage>>;
  /** Per-version text, chosen by each sheet's `versionIndex`; keys stay the page maps' ids (V24). */
  versions?: readonly PaperPrintVersion[];
  /** A written question's own stimuli, above its box, by page map id. */
  stimulusBlocks?: Readonly<Record<string, SheetStimulusBlock>>;
  /** Pages after each student's sheet with the stimuli several questions share. */
  resourcePages?: readonly SheetResourcePage[];
  /** Question-text sheets: each section's heading, by the page map id of its first question. */
  sectionHeadings?: Readonly<Record<string, SheetStimulusBlock>>;
  /** By page map id: stimulus pages printed just before that question's page. */
  pagesBefore?: Readonly<Record<string, readonly SheetResourcePage[]>>;
  /** A test paper copy printed at the front of each student's packet. */
  testPaper?: string;
  /** Styles the test paper copies need. */
  testPaperStyles?: string;
  /** Rubric per page map question id, for the words on rubric pages (QUIZ_PAPER_RUBRIC_PAGES.md). */
  rubrics?: Readonly<Record<string, RubricWords>>;
}

/** What a matching, ordering or choose all question prints around its rows. */
export interface PaperGroupText {
  text: string;
  /** Lettered options for choose all and matching, or ordering's items, in printed order. */
  options: readonly string[];
  /** Matching: each term, in row order; a fill in the blank's row labels. */
  terms?: readonly string[];
  /** Drop-down blanks: each row's choice count, its choices in `options` one blank after another. */
  partChoices?: readonly number[];
  /** A picture per option, null where none; a picture-only option prints its picture. */
  pictures?: readonly (ChoicePicture | null)[];
  /** Matching: a picture per term, null where none. */
  termPictures?: readonly (ChoicePicture | null)[];
  /** Question-text sheets: the question's own stimuli, under its instruction. */
  stimulus?: SheetStimulusBlock;
}

/** A written question's full prompt and its figures, printed on the page before its box. */
export interface PaperPromptPage {
  text: string;
  stimuli: readonly PaperSheetStimulus[];
  /** The question's own stimuli, printed under the text in the header. */
  block?: SheetStimulusBlock;
}

/** What one version prints in place of the job's own text. */
export interface PaperPrintVersion {
  label: string;
  questionTexts?: readonly PaperSheetQuestionText[];
  rowLabels?: readonly (string | undefined)[];
  writtenTexts?: Readonly<Record<string, string>>;
  groupTexts?: Readonly<Record<string, PaperGroupText>>;
  /** This version's fill in the blank answers, printed on its answer key. */
  blankAnswers?: Readonly<Record<string, readonly string[]>>;
  prompts?: Readonly<Record<string, PaperPromptPage>>;
  stimulusBlocks?: Readonly<Record<string, SheetStimulusBlock>>;
  resourcePages?: readonly SheetResourcePage[];
  pagesBefore?: Readonly<Record<string, readonly SheetResourcePage[]>>;
  testPaper?: string;
  rubrics?: Readonly<Record<string, RubricWords>>;
}

/** What a question-text row prints beside its bubbles. */
export interface PaperSheetQuestionText {
  text: string;
  /** Option text in bubble-letter order. */
  choices: readonly string[];
  /** A picture per choice, null where none; only a picture-only choice prints its picture here. */
  choicePictures?: readonly (ChoicePicture | null)[];
  /** The question's own stimuli, between its stem and its choices. */
  stimulus?: SheetStimulusBlock;
}

/** A graded paper response redrawn onto its sheet (docs/plans/shipped/QUIZ_RESULTS_PRINT.md D22-D23). */
export interface SheetFill {
  /** Bubble the student filled, per sheet row; null where the row is empty. */
  filled: readonly (number | null)[];
  /** Bubble to ring as the key, per sheet row; null where no ring prints. */
  key: readonly (number | null)[];
  /** Margin mark per sheet row. */
  marks: readonly ('correct' | 'incorrect' | 'unclear' | null)[];
  /** Choose all rows: every bubble filled, and every key bubble ringed, by sheet row. */
  filledSets?: Readonly<Record<number, readonly number[]>>;
  keySets?: Readonly<Record<number, readonly number[]>>;
  /** Printed in the header box when set. */
  score?: string;
  /** Written boxes by question id; a box without an entry prints its rule lines (D42). */
  written?: Readonly<Record<string, SheetWrittenFill>>;
  /** Graded rubric levels by question id, then category id, filled on rubric pages. */
  rubricLevels?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

/** What a reprint draws in one written box. */
export interface SheetWrittenFill {
  /** Image URL of the handwriting; null when it failed to load, absent while loading. */
  crop?: string | null;
  /** Printed at the right of the box's header, e.g. "3/4". */
  points?: string;
  /** The graded score, filled into the box's score bubbles. */
  score?: number;
  /** The teacher's comment, in a strip along the bottom of the box. */
  comment?: string;
  /** Image markup drawn on the crop; its numbered comments join the strip. */
  markup?: readonly PaperMarkupItem[];
  /** The report prints the full comments too, so a cut-off strip says "see the report". */
  markupInReport?: boolean;
}

const mm = (n: number): string => `${n.toFixed(3)}mm`;

/** Gap between a custom image and its box outline. */
const WRITTEN_IMAGE_INSET_MM = 2;

/** `BUBBLE_LETTER_GREY` as a CSS colour, so the print and the reader's floor share one number. */
const letterGrey = (): string =>
  `#${BUBBLE_LETTER_GREY.toString(16).padStart(2, '0').repeat(3)}`;

function registrationMarksHtml(): string {
  return REGISTRATION_MARK_CENTERS_MM.map(
    (c) =>
      `<div class="reg" style="left:${mm(c.x - REGISTRATION_MARK_SIZE_MM / 2)};top:${mm(
        c.y - REGISTRATION_MARK_SIZE_MM / 2
      )}"></div>`
  ).join('');
}

function markerHtml(
  batchId: string,
  seat: number,
  page: number,
  isKeySheet: boolean,
  readByMap: boolean
): string {
  const bits = encodePaperMarker({
    batchTag: paperBatchTag(batchId),
    seat,
    page,
    isKeySheet,
    ...(readByMap ? { readByMap: true as const } : {}),
  });
  const cells: string[] = [];
  for (let i = 0; i < MARKER_CELL_COUNT; i += 1) {
    if (!bits[i]) continue;
    const r = markerCellRectMm(i);
    cells.push(
      `<div class="cell" style="left:${mm(r.x)};top:${mm(r.y)};width:${mm(r.w)};height:${mm(r.h)}"></div>`
    );
  }
  return cells.join('');
}

function footerHtml(rect: RectMm = FOOTER_RECT_MM): string {
  return `<div class="foot" style="left:${mm(rect.x)};top:${mm(
    rect.y
  )};width:${mm(rect.w)};height:${mm(
    rect.h
  )}">${spartronLogoSvg(4.2)}<span class="foot-tag">${escapeHtml(SPARTRON_TAGLINE)}</span></div>`;
}

/**
 * The stimulus stack for one page (D12).
 *
 * An image is an `<img>`; a template is drawn inline as SVG (D9).
 * `object-fit: contain` is the belt to the fit function's braces — a stored
 * pixel size that turns out to be wrong letterboxes rather than stretching
 * the teacher's diagram.
 */
function stimuliHtml(job: PaperPrintJob, page: number): string {
  // Two columns of answers leave no band to print into, whatever the job says.
  if (!job.sheetStimuli?.length || job.columnsPerPage !== 1) return '';
  const map = job.pageMaps?.[page - 1];
  // A box wider than the left column takes the band, so the stimulus waits for the next page (D10).
  if (map && (isStimulusFreePage(map) || map.prompt)) return '';
  const parts: string[] = [];
  for (const item of layoutSheetStimuli(job.sheetStimuli, page).items) {
    const src = job.stimulusImageSrc?.[item.stimulus.id];
    const r = item.rect;
    const box = `left:${mm(r.x)};top:${mm(r.y)};width:${mm(r.w)};height:${mm(r.h)}`;
    if (item.stimulus.source === 'image' && src) {
      parts.push(
        `<img class="stim" alt="" src="${escapeHtml(src)}" style="${box}" />`
      );
    }
    // A template is drawn, not fetched, so it never waits on anything (D9).
    if (item.stimulus.source === 'template' && item.stimulus.template) {
      parts.push(
        `<div class="stim" style="${box}">${renderTemplateSvg(
          item.stimulus.template,
          r.w,
          r.h
        )}</div>`
      );
    }
    if (item.captionRect && item.caption) {
      const c = item.captionRect;
      parts.push(
        `<div class="stim-cap" style="left:${mm(c.x)};top:${mm(c.y)};width:${mm(
          c.w
        )};height:${mm(c.h)}">${escapeHtml(item.caption)}</div>`
      );
    }
  }
  return parts.join('');
}

function headerHtml(
  sheet: PaperSheetPlan,
  quizTitle: string,
  page: number,
  pageCount: number,
  printedForTeacherName?: string,
  score?: string,
  versionLabel?: string
): string {
  const line2 = [
    printedForTeacherName,
    versionLabel,
    sheet.className,
    `Page ${page} of ${pageCount}`,
  ]
    .filter((part): part is string => !!part)
    .map(escapeHtml)
    .join(' · ');
  return `<div class="hdr" style="left:${mm(HEADER_RECT_MM.x)};top:${mm(
    HEADER_RECT_MM.y
  )};width:${mm(HEADER_RECT_MM.w)};height:${mm(HEADER_RECT_MM.h)}">
      <div class="hdr-name${sheet.isKeySheet ? ' hdr-key' : ''}">${escapeHtml(sheet.displayName)}</div>
      <div class="hdr-quiz">${escapeHtml(quizTitle)}</div>
      <div class="hdr-meta">${line2}</div>${
        score ? `\n      <div class="hdr-score">${escapeHtml(score)}</div>` : ''
      }
    </div>`;
}

/** A section heading above its first question; its height already counts the gap below it. */
function sectionHeadingHtml(block: SheetStimulusBlock, y: number): string {
  return `<div class="sb" style="left:${mm(QUESTION_STEM_X_MM)};top:${mm(y)};width:${mm(
    QUESTION_STEM_W_MM
  )};height:${mm(block.heightMm)}">${block.html}</div>`;
}

/** A stimulus block at its place on the sheet. */
function blockHtml(block: SheetStimulusBlock, x: number, y: number): string {
  return `<div class="sb" style="left:${mm(x)};top:${mm(y)};width:${mm(
    QUESTION_STEM_W_MM
  )};height:${mm(block.heightMm)}">${block.html}</div>`;
}

/** The stem above a question's bubbles, and each choice's text beside its own bubble. */
function questionTextHtml(
  origin: PointMm,
  q: PaperSheetQuestionText,
  numberDiv: (style: string) => string
): string {
  // The number rides on the stem's first line, however many lines the stem takes.
  const number = numberDiv(
    `left:${mm(origin.x - QUESTION_STEM_X_MM)};top:0;width:${mm(NUMBER_WIDTH_MM - 2)}`
  );
  // A stimulus sits on the choices, and the stem moves up above it by the room the plan reserved.
  const s = q.stimulus;
  const stimTop = s
    ? origin.y + QUESTION_CHOICE_TOP_MM - BLOCK_GAP_MM - s.heightMm
    : 0;
  const stemTop = s ? stimTop - BLOCK_GAP_MM - QUESTION_STEM_H_MM : origin.y;
  const parts = [
    `<div class="qt-stem-box" style="left:${mm(QUESTION_STEM_X_MM)};top:${mm(
      stemTop
    )};width:${mm(QUESTION_STEM_W_MM)};height:${mm(QUESTION_STEM_H_MM)}"><div class="qt-stem-line">${number}<div class="qt-stem">${escapeHtml(
      plainPromptText(q.text)
    )}</div></div></div>`,
  ];
  if (s) parts.push(blockHtml(s, QUESTION_STEM_X_MM, stimTop));
  // A stub's options are just the bubble letters, which say nothing to a student.
  if (!isPlaceholderLetterChoices(q.choices)) {
    q.choices.slice(0, MAX_CHOICE_COUNT).forEach((choice, i) => {
      const b = bubbleRectAtOriginMm(origin, i, 'questions');
      const x = b.x + b.w + QUESTION_CHOICE_TEXT_GAP_MM;
      const r = {
        x,
        y: b.y,
        w: QUESTION_STEM_X_MM + QUESTION_STEM_W_MM - x,
        h: b.h,
      };
      parts.push(
        `<div class="qt-choice" style="left:${mm(r.x)};top:${mm(r.y)};width:${mm(
          r.w
        )};height:${mm(r.h)}">${sheetChoiceHtml(choice, q.choicePictures?.[i])}</div>`
      );
    });
  }
  return parts.join('');
}

// A bubble row is one line tall, so only a picture-only choice prints its picture, at that height.
function sheetChoiceHtml(
  text: string,
  picture: ChoicePicture | null | undefined
) {
  return picture?.only
    ? `<img src="${escapeHtml(picture.url)}" alt="${escapeHtml(picture.alt ?? '')}" style="height:100%;width:auto;object-fit:contain">`
    : escapeHtml(plainMathText(text));
}

const MARK_GLYPH = { correct: '✓', incorrect: '✗', unclear: '?' } as const;
/** Rough width of a 10 pt margin mark. */
const MARK_W_MM = 4;

type McPageItem = Extract<PaperPageItem, { kind: 'mc' }>;

/** One answer row of a matching, ordering or choose all question, with its title or text when it is the first. */
function groupRowHtml(
  item: McPageItem,
  grid: PaperGrid,
  fill: SheetFill | undefined,
  text: PaperGroupText | undefined,
  words: PaperPrintWords
): string {
  const group = item.group ?? 'all';
  const choices = item.choices ?? 2;
  const part = item.part ?? 0;
  const parts: string[] = [];
  const bubble = (c: number, label: string): string => {
    const r = itemBubbleRectMm(item, c, grid);
    const row = item.sheetRow;
    const filled =
      fill?.filled[row] === c || !!fill?.filledSets?.[row]?.includes(c);
    const key = fill?.key[row] === c || !!fill?.keySets?.[row]?.includes(c);
    const cls = `bub${filled ? ' filled' : ''}${key ? ' key' : ''}`;
    return `<div class="${cls}" style="left:${mm(r.x)};top:${mm(r.y)};width:${mm(r.w)};height:${mm(r.h)}">${escapeHtml(label)}</div>`;
  };
  // Reprints mark each row right of its first line, or beside the number on a question-text sheet.
  const mark = fill?.marks[item.sheetRow];
  if (mark) {
    const r = itemBubbleRectMm(
      item,
      Math.min(choices, item.wrap ?? choices) - 1,
      grid
    );
    const after = r.x + BUBBLE_PITCH_MM;
    // A wide row in the left column would put the mark on the next column or the stimulus, so it moves left of the number.
    const limit = grid === 1 ? STIMULUS_RECT_MM.x : COLUMN_X_MM[1];
    const left =
      grid === 'questions' && !item.across
        ? COLUMN_X_MM[0] - BUBBLE_PITCH_MM
        : grid !== 'questions' &&
            item.originMm.x < COLUMN_X_MM[1] &&
            after + MARK_W_MM > limit
          ? item.originMm.x - MARK_W_MM - 1
          : after;
    const top =
      grid === 'questions' && !item.across
        ? group === 'blank'
          ? itemBubbleRectMm(item, 0, grid).y
          : item.originMm.y
        : r.y;
    parts.push(
      `<div class="rowmark" style="left:${mm(left)};top:${mm(top)}">${MARK_GLYPH[mark]}</div>`
    );
  }
  // Ordering across a question-text sheet bubbles each item's place, so its bubbles are numbered.
  const labelOf = (c: number): string =>
    item.across && group === 'order' ? String(c + 1) : CHOICE_LETTERS[c];

  if (grid !== 'questions') {
    const o = item.originMm;
    const number = group === 'all' ? item.label : `${item.label}.${part + 1}`;
    parts.push(
      `<div class="num" style="left:${mm(o.x)};top:${mm(o.y)};width:${mm(NUMBER_WIDTH_MM - 2)}">${escapeHtml(number)}</div>`
    );
    if (part === 0) {
      const first = itemBubbleRectMm(item, 0, grid);
      parts.push(
        `<div class="grp-title" style="left:${mm(first.x)};top:${mm(o.y - ROW_PITCH_MM + 0.4)}">${escapeHtml(words.groupTitle(group))}</div>`
      );
    }
    for (let c = 0; c < choices; c += 1)
      parts.push(bubble(c, CHOICE_LETTERS[c]));
    return parts.join('');
  }

  if (item.headTopMm !== undefined) {
    const top = item.headTopMm;
    const stemMm = item.stemMm ?? QUESTION_STEM_H_MM;
    parts.push(
      `<div class="num qnum" style="left:${mm(COLUMN_X_MM[0])};top:${mm(top)};width:${mm(NUMBER_WIDTH_MM - 2)}">${escapeHtml(item.label)}</div>`,
      `<div class="qt-stem" style="left:${mm(QUESTION_STEM_X_MM)};top:${mm(top)};width:${mm(QUESTION_STEM_W_MM)}">${escapeHtml(plainPromptText(text?.text ?? ''))}</div>`,
      `<div class="grp-inst" style="left:${mm(QUESTION_STEM_X_MM)};top:${mm(top + stemMm)};width:${mm(QUESTION_STEM_W_MM)}">${escapeHtml(
        words.groupInstruction(group, {
          across: !!item.across,
          unusedLetters:
            !text?.partChoices && (text?.terms?.length ?? choices) < choices,
          ...(group === 'blank' ? { parts: text?.terms?.length ?? 1 } : {}),
        })
      )}</div>`
    );
    if (text?.stimulus) {
      parts.push(
        blockHtml(
          text.stimulus,
          QUESTION_STEM_X_MM,
          top + stemMm + GROUP_INSTRUCTION_MM + 1.5
        )
      );
    }
    if (item.across) {
      const rowsTop = item.originMm.y;
      if (group === 'match' || (group === 'blank' && !text?.partChoices)) {
        const listTop =
          rowsTop - GROUP_LEGEND_MM - choices * GROUP_LIST_LINE_MM;
        (text?.options ?? []).slice(0, choices).forEach((o, c) => {
          parts.push(
            `<div class="qt-choice" style="left:${mm(QUESTION_STEM_X_MM)};top:${mm(listTop + c * GROUP_LIST_LINE_MM)};width:${mm(QUESTION_STEM_W_MM)};height:${mm(GROUP_LIST_LINE_MM)}">${escapeHtml(`${CHOICE_LETTERS[c]}.  `)}${sheetChoiceHtml(o, text?.pictures?.[c])}</div>`
          );
        });
      }
    }
  }

  if (item.across) {
    const o = item.originMm;
    const termed = group === 'match' || group === 'blank';
    const raw = termed ? text?.terms?.[part] : text?.options[part];
    const term =
      group === 'blank' ? words.blankTerm(raw === '' ? undefined : raw) : raw;
    const picture = termed
      ? text?.termPictures?.[part]
      : text?.pictures?.[part];
    const bubblesX = o.x + ACROSS_TERM_W_MM;
    parts.push(
      group === 'blank'
        ? `<div class="qt-choice" style="left:${mm(QUESTION_STEM_X_MM)};top:${mm(o.y)};width:${mm(bubblesX - QUESTION_STEM_X_MM - 2)};height:${mm(BUBBLE_DIAMETER_MM)}">${escapeHtml(term ?? '')}</div>`
        : `<div class="qt-choice" style="left:${mm(o.x)};top:${mm(o.y)};width:${mm(ACROSS_TERM_W_MM - 2)};height:${mm(BUBBLE_DIAMETER_MM)}">${sheetChoiceHtml(term ?? '', picture)}</div>`
    );
    for (let c = 0; c < choices; c += 1) parts.push(bubble(c, labelOf(c)));
    return parts.join('');
  }

  // A drop-down blank prints like multiple choice: its label, then its own choices down the page.
  const blankRow = group === 'blank' && !!text?.partChoices;
  const rowOptions =
    blankRow && text?.partChoices
      ? paperGroupRowOptions(text.options, part, text.partChoices)
      : (text?.options ?? []);
  const blankLetter = text?.terms?.[part];
  if (blankRow && (text?.terms?.length ?? 1) > 1) {
    const first = itemBubbleRectMm(item, 0, grid);
    parts.push(
      `<div class="qt-choice blank-label" style="left:${mm(QUESTION_STEM_X_MM)};top:${mm(first.y - BLANK_LABEL_MM)};width:${mm(QUESTION_STEM_W_MM)};height:${mm(BLANK_LABEL_MM)}">${escapeHtml(words.blankTerm(blankLetter === '' ? undefined : blankLetter))}</div>`
    );
  }
  // Choose all on a question-text sheet: one bubble per option, down the page.
  for (let c = 0; c < choices; c += 1) {
    const b = itemBubbleRectMm(item, c, grid);
    parts.push(bubble(c, CHOICE_LETTERS[c]));
    const x = b.x + b.w + QUESTION_CHOICE_TEXT_GAP_MM;
    parts.push(
      `<div class="qt-choice" style="left:${mm(x)};top:${mm(b.y)};width:${mm(QUESTION_STEM_X_MM + QUESTION_STEM_W_MM - x)};height:${mm(b.h)}">${sheetChoiceHtml(rowOptions[c] ?? '', blankRow ? null : text?.pictures?.[c])}</div>`
    );
  }
  return parts.join('');
}

/** One MC row: number, optional question text, bubbles and its reprint mark. */
function mcRowHtml(
  origin: PointMm,
  index: number,
  printedNumber: string,
  choiceCount: number,
  columnsPerPage: PaperGrid,
  fill?: SheetFill,
  questionTexts?: readonly PaperSheetQuestionText[],
  rowLabels?: readonly (string | undefined)[]
): string {
  const parts: string[] = [];
  const label = rowLabels?.[index];
  // The label shrinks and clips inside the fixed number cell so bubbles never move.
  const numberHtml = label
    ? `<span>${escapeHtml(printedNumber)}</span><span class="num-src">(${escapeHtml(label)})</span>`
    : escapeHtml(printedNumber);
  const numberDiv = (style: string): string =>
    `<div class="${columnsPerPage === 'questions' ? 'num qnum' : 'num'}${
      label ? ' labelled' : ''
    }" style="${style}">${numberHtml}</div>`;
  const text = questionTexts?.[index];
  // A question-text row prints one bubble per printed choice, plus any bubble an older sheet's student filled.
  const bubbles =
    columnsPerPage === 'questions' &&
    text &&
    text.choices.length >= 2 &&
    !isPlaceholderLetterChoices(text.choices)
      ? Math.min(
          choiceCount,
          Math.max(
            text.choices.length,
            (fill?.filled[index] ?? -1) + 1,
            (fill?.key[index] ?? -1) + 1
          )
        )
      : choiceCount;
  if (columnsPerPage === 'questions' && text) {
    parts.push(questionTextHtml(origin, text, numberDiv));
  } else {
    parts.push(
      numberDiv(
        `left:${mm(origin.x)};top:${mm(origin.y)};width:${mm(NUMBER_WIDTH_MM - 2)}`
      )
    );
  }
  for (let choice = 0; choice < bubbles; choice += 1) {
    const r = bubbleRectAtOriginMm(origin, choice, columnsPerPage);
    const cls = fill
      ? `bub${fill.filled[index] === choice ? ' filled' : ''}${
          fill.key[index] === choice ? ' key' : ''
        }`
      : 'bub';
    parts.push(
      `<div class="${cls}" style="left:${mm(r.x)};top:${mm(r.y)};width:${mm(r.w)};height:${mm(
        r.h
      )}">${CHOICE_LETTERS[choice]}</div>`
    );
  }
  const mark = fill?.marks[index];
  if (mark) {
    const r = bubbleRectAtOriginMm(origin, bubbles - 1, columnsPerPage);
    // Beside the number on the question-text grid, where choice text fills the row.
    const left =
      columnsPerPage === 'questions'
        ? COLUMN_X_MM[0] - BUBBLE_PITCH_MM
        : r.x + BUBBLE_PITCH_MM;
    const top = columnsPerPage === 'questions' ? origin.y : r.y;
    parts.push(
      `<div class="rowmark" style="left:${mm(left)};top:${mm(top)}">${
        MARK_GLYPH[mark]
      }</div>`
    );
  }
  return parts.join('');
}

function answerRowsHtml(
  page: number,
  questionCount: number,
  choiceCount: number,
  columnsPerPage: PaperGrid,
  fill?: SheetFill,
  questionTexts?: readonly PaperSheetQuestionText[],
  rowLabels?: readonly (string | undefined)[]
): { html: string; columns: number } {
  const perPage = questionsPerPage(columnsPerPage);
  const first = (page - 1) * perPage;
  const onThisPage = Math.min(perPage, questionCount - first);
  const parts: string[] = [];
  let columns = 0;

  for (let i = 0; i < onThisPage; i += 1) {
    const { column } = questionSlotOnPage(i, columnsPerPage);
    columns = Math.max(columns, column + 1);
    const index = first + i;
    parts.push(
      mcRowHtml(
        mcRowOriginMm(i, columnsPerPage),
        index,
        String(index + 1),
        choiceCount,
        columnsPerPage,
        fill,
        questionTexts,
        rowLabels
      )
    );
  }
  return { html: parts.join(''), columns };
}

type WrittenPageItem = Extract<PaperPageItem, { kind: 'written' }>;

/** Header width a reprint keeps for a written question's points. */
const WRITTEN_POINTS_MM = 14;

/** Line height of a written header's stem, as `.qt-stem` sets it. */
const STEM_LINE_MM = 3.6;

/** Header lines a written header can hold at the stem's line height. */
const headerStemLines = (h: number): number => Math.floor(h / STEM_LINE_MM);

/** A whole prompt printed in its box's header, with the sheet's version label and figure sources. */
interface WrittenPrompt {
  page: PaperPromptPage;
  label?: string;
  imageSrc?: Readonly<Record<string, string>>;
}

/** Version label, prompt text and figures inside a written header, so the prompt shares its box's page. */
function promptHeaderHtml(
  prompt: WrittenPrompt,
  h: RectMm,
  pointsW: number
): string {
  const right = h.x + h.w - pointsW;
  const band: RectMm = {
    x: right - PROMPT_FIGURE_W_MM,
    y: h.y,
    w: PROMPT_FIGURE_W_MM,
    h: h.h,
  };
  const placed = layoutSheetStimuli(prompt.page.stimuli, 1, band).items.filter(
    (item) => !!prompt.imageSrc?.[item.stimulus.id]
  );
  const x = h.x + NUMBER_WIDTH_MM;
  const w = (placed.length > 0 ? band.x - PROMPT_GUTTER_MM : right) - x;
  const parts: string[] = [];
  let top = h.y;
  if (prompt.label) {
    parts.push(
      `<div class="pr-label" style="left:${mm(x)};top:${mm(top)};width:${mm(w)}">${escapeHtml(prompt.label)}</div>`
    );
    top += PROMPT_LABEL_MM;
  }
  // The question's own stimuli sit at the foot of the header, just above the box.
  const block = prompt.page.block;
  const bottom = block ? h.y + h.h - block.heightMm - BLOCK_GAP_MM : h.y + h.h;
  const textH = bottom - top;
  const pt = promptFontPt(plainPromptText(prompt.page.text), w, textH);
  parts.push(
    `<div class="pr-text" style="left:${mm(x)};top:${mm(top)};width:${mm(w)};height:${mm(textH)};font-size:${pt}pt">${escapeHtml(plainPromptText(prompt.page.text))}</div>`
  );
  if (block) parts.push(blockHtml(block, x, h.y + h.h - block.heightMm));
  for (const item of placed) {
    const r = item.rect;
    parts.push(
      `<img class="stim" alt="" src="${escapeHtml(prompt.imageSrc?.[item.stimulus.id] ?? '')}" style="left:${mm(r.x)};top:${mm(r.y)};width:${mm(r.w)};height:${mm(r.h)}" />`
    );
  }
  return parts.join('');
}

/** Strip text size and line height, as `.wr-comment` sets them. */
const STRIP_PT = 9.5;
const STRIP_LINE_MM = 3.6;
/** The strip's top border and padding, as `.wr-comment` sets them. */
const STRIP_EDGE_MM = 0.8;
/** Width a number chip takes in the strip, with its gap. */
const STRIP_CHIP_MM = 7.4;

/** Most strip lines a box gives up to comments; the crop shrinks to fit the rest. */
const stripMaxLines = (boxH: number): number =>
  Math.max(
    2,
    Math.min(8, Math.floor((boxH * 0.35 - STRIP_EDGE_MM) / STRIP_LINE_MM))
  );

const words = (text: string): string[] => text.split(/\s+/).filter(Boolean);

/** Greedy line count at Arial's rough width, deliberately a little wide; chips count as `STRIP_CHIP_MM` of width. */
function stripLines(
  parts: readonly { chip?: boolean; text: string }[],
  widthMm: number
): number {
  const char = STRIP_PT * PT_CHAR_MM;
  let lines = 1;
  let used = 0;
  for (const part of parts) {
    const pieces = part.chip
      ? [STRIP_CHIP_MM, ...words(part.text).map((w) => w.length * char)]
      : words(part.text).map((w) => w.length * char);
    for (const need of pieces) {
      if (used > 0 && used + need > widthMm) {
        lines += 1;
        used = 0;
      }
      used += need + char;
    }
  }
  return lines;
}

/** `text` cut at a word, with an ellipsis, until `fits` says it does. */
function cutToFit(text: string, fits: (t: string) => boolean): string {
  const w = words(text);
  let t = text;
  while (w.length > 1 && !fits(t)) {
    w.pop();
    t = `${w.join(' ')}…`;
  }
  return t;
}

/**
 * The strip under a marked crop: the overall comment, then each numbered comment.
 * It grows to fit up to `stripMaxLines`; past that the last comments are cut at a word and the rest counted.
 */
function markupStrip(
  b: RectMm,
  comment: string | undefined,
  rows: readonly { number: number; text: string; ink: string }[],
  fill: Pick<SheetWrittenFill, 'markupInReport'>
): { html: string; heightMm: number; lines: number } | null {
  if (rows.length === 0) return null;
  const maxLines = stripMaxLines(b.h);
  // The overall comment keeps at most half the lines, so the numbered ones always show.
  const lead = comment
    ? cutToFit(
        comment,
        (t) => stripLines([{ text: t }], b.w) <= Math.max(1, maxLines >> 1)
      )
    : '';
  const shown = rows.map((r) => ({ ...r }));
  const count = () =>
    stripLines(
      [
        { text: lead },
        ...shown.map((r) => ({ chip: true, text: r.text })),
        ...(shown.length < rows.length ? [{ text: '+99 more' }] : []),
      ],
      b.w
    );
  while (shown.length > 1 && count() > maxLines) shown.pop();
  if (shown.length === 1) {
    shown[0].text = cutToFit(shown[0].text, (t) => {
      shown[0].text = t;
      return count() <= maxLines;
    });
  }
  const lines = Math.min(count(), maxLines);
  const hidden = rows.length - shown.length;
  const body = shown
    .map(
      (r) =>
        `${markupNumberChipHtml(r.number, r.ink, 3.6, 8)}${escapeHtml(r.text)}`
    )
    .join(' <span style="display:inline-block;width:3mm"></span>');
  const more = hidden
    ? ` <em>+${hidden} more${fill.markupInReport ? ', see the report' : ''}</em>`
    : '';
  return {
    html: `${lead ? `${escapeHtml(lead)} ` : ''}${body}${more}`,
    heightMm: lines * STRIP_LINE_MM + STRIP_EDGE_MM + 0.1,
    lines,
  };
}

/** The crop at its contain-fit size inside the box, with the markup over it in the crop's own millimetres. */
function markedCropHtml(
  src: string,
  alt: string,
  b: RectMm,
  availH: number,
  items: readonly PaperMarkupItem[]
): string {
  const view = cropViewportMm(b);
  const scale = Math.min(b.w / view.w, availH / view.h);
  const w = view.w * scale;
  const h = view.h * scale;
  const { svg } = renderPaperMarkup(items, view, { overlay: true, scale });
  return `<div class="wr-mk" style="position:absolute;left:${mm(b.x)};top:${mm(b.y)};width:${mm(w)};height:${mm(h)}"><img class="wr-crop" style="left:0;top:0;width:100%;height:100%" src="${escapeHtml(src)}" alt="${alt}">${svg}</div>`;
}

/** Where one page's box sits inside a multi-page answer's joined crop, in crop millimetres. */
interface CropSlice {
  topMm: number;
  ownMm: number;
  totalMm: number;
}

/** Each page's share of every multi-page answer's crop, by `page:questionId`; pieces carry the crop margin. */
function cropSlices(
  maps: readonly PaperPageMap[] | undefined
): Map<string, CropSlice> {
  const byId = new Map<string, { key: string; h: number }[]>();
  for (const map of maps ?? []) {
    for (const item of writtenItemsOf(map)) {
      const list = byId.get(item.questionId) ?? [];
      list.push({
        key: `${map.page}:${item.questionId}`,
        h: cropViewportMm(item.boxMm).h,
      });
      byId.set(item.questionId, list);
    }
  }
  const out = new Map<string, CropSlice>();
  for (const list of byId.values()) {
    if (list.length < 2) continue;
    const totalMm = list.reduce((t, p) => t + p.h, 0);
    let topMm = 0;
    for (const p of list) {
      out.set(p.key, { topMm, ownMm: p.h, totalMm });
      topMm += p.h;
    }
  }
  return out;
}

/** Score bubbles a reprint fills for `score`; empty when the row cannot show it. */
export function filledScoreBubbles(
  row: PaperScoreRow,
  score: number | undefined
): Set<number> {
  const out = new Set<number>();
  if (score === undefined || !Number.isInteger(score * 2) || score < 0)
    return out;
  const tens = Math.floor(score / 10);
  const ones = Math.floor(score) - tens * 10;
  if (tens > row.tens || ones >= row.ones) return out;
  scoreBubbles(row).forEach((b, i) => {
    if (
      (b.segment === 'tens' && b.value === tens * 10) ||
      (b.segment === 'ones' && b.value === ones) ||
      (b.segment === 'half' && score % 1 === 0.5)
    )
      out.add(i);
  });
  return out;
}

/** Room a one-line "Total (N possible):" label may take left of the bubbles. */
const SCORE_LABEL_MAX_W_MM = 40;

const formatPoints = (n: number): string =>
  Number.isInteger(n) ? String(n) : n.toFixed(1);

/** The score row under a written box (QUIZ_PAPER_SCORE_BUBBLES.md D2): label, tens, ones and ".5", with dividers. */
function scoreRowHtml(row: PaperScoreRow, score?: number): string {
  const bubbles = scoreBubbles(row);
  const filled = filledScoreBubbles(row, score);
  const r = SCORE_BUBBLE_MM / 2;
  const label =
    row.points !== undefined
      ? `Total (${formatPoints(row.points)} possible):`
      : 'Total:';
  // One line: the label runs left from the first bubble. Wrapped rows have the height for two lines in the label column.
  const labelW = row.wrap ? SCORE_LABEL_W_MM - 1 : SCORE_LABEL_MAX_W_MM;
  const labelRight = row.originMm.x + SCORE_LABEL_W_MM - 2;
  const parts = [
    `<div class="sc-label${row.wrap ? ' wrap' : ''}" style="left:${mm(
      row.wrap ? row.originMm.x : labelRight - labelW
    )};top:${mm(row.originMm.y)};width:${mm(labelW)};height:${mm(
      row.wrap ? 2 * SCORE_BUBBLE_MM : SCORE_BUBBLE_MM
    )}">${escapeHtml(label)}</div>`,
  ];
  bubbles.forEach((b, i) => {
    const prev = bubbles[i - 1];
    if (!row.wrap && prev && prev.segment !== b.segment) {
      const x = (prev.centerMm.x + r + b.centerMm.x - r) / 2;
      parts.push(
        `<div class="sc-div" style="left:${mm(x - 0.15)};top:${mm(b.centerMm.y - r)};width:${mm(0.3)};height:${mm(SCORE_BUBBLE_MM)}"></div>`
      );
    }
    parts.push(
      `<div class="bub${filled.has(i) ? ' filled' : ''}" style="left:${mm(b.centerMm.x - r)};top:${mm(
        b.centerMm.y - r
      )};width:${mm(SCORE_BUBBLE_MM)};height:${mm(SCORE_BUBBLE_MM)}">${escapeHtml(b.label)}</div>`
    );
  });
  return parts.join('');
}

/** A written question's box, then its score row when the plan printed one. */
function writtenItemHtml(
  item: WrittenPageItem,
  grid: PaperGrid,
  isKeySheet: boolean,
  stem?: string,
  fill?: SheetWrittenFill,
  prompt?: WrittenPrompt,
  imageSrc?: string,
  blankAnswers?: readonly string[],
  slice?: CropSlice,
  block?: SheetStimulusBlock
): string {
  const box = writtenBoxHtml(
    item,
    grid,
    isKeySheet,
    stem,
    fill,
    prompt,
    imageSrc,
    blankAnswers,
    slice,
    block
  );
  return item.score
    ? box + scoreRowHtml(item.score, isKeySheet ? undefined : fill?.score)
    : box;
}

/** A written question: number and stem in its header, then ruled lines to write on (D9, D12). */
function writtenBoxHtml(
  item: WrittenPageItem,
  grid: PaperGrid,
  isKeySheet: boolean,
  stem?: string,
  fill?: SheetWrittenFill,
  prompt?: WrittenPrompt,
  imageSrc?: string,
  blankAnswers?: readonly string[],
  slice?: CropSlice,
  block?: SheetStimulusBlock
): string {
  const h = item.headerMm;
  const pointsW = fill?.points ? WRITTEN_POINTS_MM : 0;
  const numberCls = grid === 'questions' ? 'num qnum' : 'num wr-num';
  const parts = [
    `<div class="${numberCls}" style="left:${mm(h.x)};top:${mm(h.y)};width:${mm(
      NUMBER_WIDTH_MM - 2
    )}">${escapeHtml(item.label)}</div>`,
  ];
  const lines = headerStemLines(h.h);
  if (item.continued) {
    const x = h.x + NUMBER_WIDTH_MM;
    parts.push(
      `<div class="qt-stem wr-stem" style="left:${mm(x)};top:${mm(h.y)};width:${mm(
        h.x + h.w - x
      )};height:${mm(STEM_LINE_MM)};-webkit-line-clamp:1">Continued</div>`
    );
  } else if (prompt) {
    parts.push(promptHeaderHtml(prompt, h, pointsW));
  } else if (stem?.trim() && lines >= 2) {
    // A reprint of a prompt-above-box page fills its taller header with the whole stem.
    const shown = lines;
    const x = grid === 'questions' ? QUESTION_STEM_X_MM : h.x + NUMBER_WIDTH_MM;
    parts.push(
      `<div class="qt-stem wr-stem" style="left:${mm(x)};top:${mm(h.y)};width:${mm(
        h.x + h.w - x - pointsW
      )};height:${mm(shown * STEM_LINE_MM)};-webkit-line-clamp:${shown}">${escapeHtml(
        plainPromptText(stem)
      )}</div>`
    );
  }
  const b = item.boxMm;
  // The plan left room above the box for the question's own stimuli.
  if (block && !prompt && !item.continued)
    parts.push(
      blockHtml(block, QUESTION_STEM_X_MM, b.y - BLOCK_GAP_MM - block.heightMm)
    );
  const box = `left:${mm(b.x)};top:${mm(b.y)};width:${mm(b.w)};height:${mm(b.h)}`;
  // A box rounded up to whole slots has spare lines; only the first `blanks` are blanks.
  const ruleYs = item.blanks ? writtenRuleYsMm(item) : [];
  const blankYs = item.blanks ? ruleYs.slice(0, item.blanks) : [];
  // Several blanks: each line gets its letter just left of the box, outside the ink check.
  if (blankYs.length > 1) {
    blankYs.forEach((y, i) =>
      parts.push(
        `<div class="wr-blank" style="left:${mm(b.x - 6)};top:${mm(
          y - 5
        )};width:${mm(5)}">${String.fromCharCode(97 + i)}</div>`
      )
    );
  }
  if (isKeySheet && blankYs.length > 0) {
    blankYs.forEach((y, i) =>
      parts.push(
        `<div class="wr-blank-key" style="left:${mm(b.x + 2)};top:${mm(
          y - 6
        )};width:${mm(b.w - 4)}">${escapeHtml(blankAnswers?.[i] ?? '')}</div>`
      )
    );
    ruleYs.forEach((y) =>
      parts.push(
        `<div class="wr-rule" style="left:${mm(b.x)};top:${mm(
          y - WRITTEN_RULE_LINE_MM
        )};width:${mm(b.w)};height:${mm(WRITTEN_RULE_LINE_MM)}"></div>`
      )
    );
    return parts.join('');
  }
  // The key never carries handwriting, so its boxes print as a band nobody writes in (D16).
  if (isKeySheet) {
    parts.push(`<div class="wr-key" style="${box}">Graded by teacher</div>`);
    return parts.join('');
  }
  if (fill && slice) {
    // One page of a multi-page answer: its share of the joined crop, with points on the first page only.
    if (fill.points && !item.continued) {
      parts.push(
        `<div class="wr-pts" style="left:${mm(h.x + h.w - pointsW)};top:${mm(h.y)};width:${mm(
          pointsW
        )}">${escapeHtml(fill.points)}</div>`
      );
    }
    const alt = escapeHtml(`Handwritten answer, question ${item.label}`);
    parts.push(
      fill.crop
        ? `<div class="wr-slice" style="${box}"><img style="left:0;top:${
            (-slice.topMm / slice.ownMm) * 100
          }%;width:100%;height:${(slice.totalMm / slice.ownMm) * 100}%" src="${escapeHtml(
            fill.crop
          )}" alt="${alt}"></div>`
        : `<div class="wr-missing" style="${box}">${
            fill.crop === undefined
              ? 'Loading handwriting'
              : 'Handwriting unavailable'
          }</div>`
    );
    const comment = fill.comment?.trim();
    if (comment && !item.continued) {
      parts.push(
        `<div class="wr-comment" style="left:${mm(b.x)};top:${mm(
          b.y + b.h - WRITTEN_LINE_PITCH_MM
        )};width:${mm(b.w)};height:${mm(WRITTEN_LINE_PITCH_MM)}">${escapeHtml(comment)}</div>`
      );
    }
    return parts.join('');
  }
  if (fill) {
    if (fill.points) {
      parts.push(
        `<div class="wr-pts" style="left:${mm(h.x + h.w - pointsW)};top:${mm(h.y)};width:${mm(
          pointsW
        )}">${escapeHtml(fill.points)}</div>`
      );
    }
    const comment = fill.comment?.trim();
    const strip = fill.markup
      ? markupStrip(b, comment, markupCommentRows(fill.markup), fill)
      : null;
    const stripH = strip ? strip.heightMm : comment ? WRITTEN_LINE_PITCH_MM : 0;
    const cropBox = `left:${mm(b.x)};top:${mm(b.y)};width:${mm(b.w)};height:${mm(
      b.h - stripH
    )}`;
    const alt = escapeHtml(`Handwritten answer, question ${item.label}`);
    if (fill.crop && fill.markup?.length) {
      parts.push(markedCropHtml(fill.crop, alt, b, b.h - stripH, fill.markup));
    } else {
      parts.push(
        fill.crop
          ? `<img class="wr-crop" style="${cropBox}" src="${escapeHtml(
              fill.crop
            )}" alt="${alt}">`
          : `<div class="wr-missing" style="${cropBox}">${
              fill.crop === undefined
                ? 'Loading handwriting'
                : 'Handwriting unavailable'
            }</div>`
      );
    }
    if (strip) {
      parts.push(
        `<div class="wr-comment" style="left:${mm(b.x)};top:${mm(
          b.y + b.h - stripH
        )};width:${mm(b.w)};height:${mm(stripH)};-webkit-line-clamp:${strip.lines}">${strip.html}</div>`
      );
    } else if (comment) {
      parts.push(
        `<div class="wr-comment" style="left:${mm(b.x)};top:${mm(
          b.y + b.h - stripH
        )};width:${mm(b.w)};height:${mm(stripH)}">${escapeHtml(comment)}</div>`
      );
    }
    return parts.join('');
  }
  // The outline shows students where to stay; the reader's inset keeps it out of the ink check.
  parts.push(`<div class="wr-outline" style="${box}"></div>`);
  if (item.style === 'image' && imageSrc) {
    const pad = WRITTEN_IMAGE_INSET_MM;
    parts.push(
      `<img class="wr-img" style="left:${mm(b.x + pad)};top:${mm(b.y + pad)};width:${mm(
        b.w - pad * 2
      )};height:${mm(b.h - pad * 2)}" src="${escapeHtml(imageSrc)}" alt="">`
    );
  }
  const bands = writtenBoxBandsMm(item);
  for (const r of bands.rows) {
    parts.push(
      `<div class="wr-rule" style="left:${mm(b.x)};top:${mm(
        r.centreMm - r.weightMm / 2
      )};width:${mm(b.w)};height:${mm(r.weightMm)}"></div>`
    );
  }
  for (const c of bands.cols) {
    parts.push(
      `<div class="wr-rule" style="left:${mm(c.centreMm - c.weightMm / 2)};top:${mm(
        b.y
      )};width:${mm(c.weightMm)};height:${mm(b.h)}"></div>`
    );
  }
  return parts.join('');
}

/** Point sizes a prompt tries, largest first, until its text fits the column. */
const PROMPT_SIZES_PT = [11, 10, 9, 8, 7] as const;

/** Rough Arial line count, enough to pick a size that keeps a prompt on its page. */
function promptFontPt(text: string, widthMm: number, heightMm: number): number {
  for (const pt of PROMPT_SIZES_PT) {
    const charsPerLine = Math.max(1, Math.floor(widthMm / (pt * PT_CHAR_MM)));
    const lines = text
      .split('\n')
      .reduce((n, p) => n + Math.max(1, Math.ceil(p.length / charsPerLine)), 0);
    if (lines * pt * PT_LINE_MM <= heightMm) return pt;
  }
  return PROMPT_SIZES_PT[PROMPT_SIZES_PT.length - 1];
}

/** A written question's version, prompt and figures, on the page before its box (V25). */
function promptPageHtml(
  prompt: PaperPromptPage | undefined,
  label: string | undefined,
  imageSrc: Readonly<Record<string, string>> | undefined
): string {
  if (!prompt) return '';
  const band = STIMULUS_RECT_MM;
  const placed = layoutSheetStimuli(prompt.stimuli, 1, band).items.filter(
    (item) => !!imageSrc?.[item.stimulus.id]
  );
  const x = HEADER_RECT_MM.x;
  const right = placed.length > 0 ? band.x - PROMPT_GUTTER_MM : band.x + band.w;
  const w = right - x;
  const parts: string[] = [];
  let top = band.y;
  if (label) {
    parts.push(
      `<div class="pr-label" style="left:${mm(x)};top:${mm(top)};width:${mm(w)}">${escapeHtml(label)}</div>`
    );
    top += 7;
  }
  const h = band.y + band.h - top;
  const pt = promptFontPt(plainPromptText(prompt.text), w, h);
  parts.push(
    `<div class="pr-text" style="left:${mm(x)};top:${mm(top)};width:${mm(w)};height:${mm(h)};font-size:${pt}pt">${escapeHtml(plainPromptText(prompt.text))}</div>`
  );
  for (const item of placed) {
    const r = item.rect;
    parts.push(
      `<img class="stim" alt="" src="${escapeHtml(imageSrc?.[item.stimulus.id] ?? '')}" style="left:${mm(r.x)};top:${mm(r.y)};width:${mm(r.w)};height:${mm(r.h)}" />`
    );
  }
  return parts.join('');
}

/** Everything a map page prints between its header and footer. */
function mapPageBodyHtml(
  map: PaperPageMap,
  job: PaperPrintJob,
  sheet: PaperSheetPlan,
  choiceCount: number,
  fill?: SheetFill,
  versionLabel?: string
): string {
  if (map.prompt) {
    return promptPageHtml(
      job.prompts?.[map.prompt],
      versionLabel,
      job.stimulusImageSrc
    );
  }
  const parts: string[] = [];
  const slices = fill ? cropSlices(job.pageMaps) : undefined;
  for (const item of map.items) {
    // Rubric pages draw elsewhere (QUIZ_PAPER_RUBRIC_PAGES.md S1).
    if (item.kind === 'rubric') continue;
    const heading =
      item.sectionTopMm !== undefined
        ? job.sectionHeadings?.[item.questionId]
        : undefined;
    if (heading && item.sectionTopMm !== undefined)
      parts.push(sectionHeadingHtml(heading, item.sectionTopMm));
    if (item.kind === 'mc' && item.group) {
      parts.push(
        groupRowHtml(
          item,
          map.grid,
          fill,
          job.groupTexts?.[item.questionId],
          paperPrintWords(job.language)
        )
      );
    } else if (item.kind === 'mc') {
      parts.push(
        mcRowHtml(
          item.originMm,
          item.sheetRow,
          item.label,
          choiceCount,
          map.grid,
          fill,
          job.questionTexts,
          job.rowLabels
        )
      );
    } else {
      const page = job.prompts?.[item.questionId];
      // Older batches printed the prompt on an item-free page before the box.
      const ownPromptPage = job.pageMaps?.some(
        (m) => m.prompt === item.questionId
      );
      parts.push(
        writtenItemHtml(
          item,
          map.grid,
          sheet.isKeySheet,
          job.writtenTexts?.[item.questionId],
          fill?.written?.[item.questionId],
          page && !ownPromptPage
            ? { page, label: versionLabel, imageSrc: job.stimulusImageSrc }
            : undefined,
          job.writtenImages?.[item.questionId],
          job.blankAnswers?.[item.questionId],
          slices?.get(`${map.page}:${item.questionId}`),
          job.stimulusBlocks?.[item.questionId]
        )
      );
    }
  }
  return parts.join('');
}

/**
 * Every page of one student's sheet, each self-identifying (plan Q12). A
 * `fill` redraws a graded response and leaves off the marker grid and
 * registration squares, so a reprint can never be scanned back in (D23).
 */
function sheetPagesHtml(
  sheet: PaperSheetPlan,
  printJob: PaperPrintJob,
  pageCount: number,
  fill?: SheetFill
): string {
  return sheetPageList(sheet, printJob, pageCount, fill).join('');
}

/** Each printed page of one sheet, in order. */
function sheetPageList(
  sheet: PaperSheetPlan,
  printJob: PaperPrintJob,
  pageCount: number,
  fill?: SheetFill
): string[] {
  const version =
    sheet.versionIndex !== undefined
      ? printJob.versions?.[sheet.versionIndex]
      : undefined;
  const job: PaperPrintJob = version
    ? {
        ...printJob,
        ...(version.questionTexts
          ? { questionTexts: version.questionTexts }
          : {}),
        ...(version.rowLabels ? { rowLabels: version.rowLabels } : {}),
        ...(version.writtenTexts ? { writtenTexts: version.writtenTexts } : {}),
        ...(version.groupTexts ? { groupTexts: version.groupTexts } : {}),
        ...(version.blankAnswers ? { blankAnswers: version.blankAnswers } : {}),
        ...(version.prompts ? { prompts: version.prompts } : {}),
        ...(version.stimulusBlocks
          ? { stimulusBlocks: version.stimulusBlocks }
          : {}),
        ...(version.resourcePages
          ? { resourcePages: version.resourcePages }
          : {}),
        ...(version.pagesBefore ? { pagesBefore: version.pagesBefore } : {}),
        ...(version.testPaper ? { testPaper: version.testPaper } : {}),
        ...(version.rubrics ? { rubrics: version.rubrics } : {}),
      }
    : printJob;
  const versionLabel = version?.label;
  const choiceCount = Math.min(
    Math.max(job.choiceCount, MIN_CHOICE_COUNT),
    MAX_CHOICE_COUNT
  );
  const columnsPerPage = job.columnsPerPage ?? DEFAULT_COLUMNS_PER_PAGE;
  const pages: string[] = [];
  // Stimulus pages only go out with a student's own unmarked sheet.
  const packet = !fill && !sheet.isKeySheet;
  if (packet && job.testPaper) pages.push(job.testPaper);
  for (let page = 1; page <= pageCount; page += 1) {
    const map = job.pageMaps?.[page - 1];
    if (packet && map) {
      for (const item of map.items) {
        if (item.kind === 'written' && item.continued) continue;
        for (const r of job.pagesBefore?.[item.questionId] ?? [])
          pages.push(stimulusPageHtml(job, sheet, r));
      }
    }
    const rubricItem =
      map?.orientation === 'landscape' && map.items[0]?.kind === 'rubric'
        ? map.items[0]
        : null;
    if (rubricItem) {
      pages.push(
        rubricPageHtml({
          item: rubricItem,
          rubric: job.rubrics?.[rubricItem.questionId],
          batchId: job.batchId,
          seat: sheet.seat,
          page,
          pageCount,
          isKeySheet: sheet.isKeySheet,
          displayName: sheet.displayName,
          quizTitle: job.quizTitle,
          metaParts: [job.printedForTeacherName, versionLabel, sheet.className],
          ...(fill
            ? {
                reprint: true,
                filledLevels: fill.rubricLevels?.[rubricItem.questionId] ?? {},
              }
            : {}),
          footerHtml: footerHtml(LANDSCAPE_FOOTER_RECT_MM),
        })
      );
      continue;
    }
    let body: string;
    if (map) {
      body = mapPageBodyHtml(map, job, sheet, choiceCount, fill, versionLabel);
    } else {
      const rows = answerRowsHtml(
        page,
        job.questionCount,
        choiceCount,
        columnsPerPage,
        fill,
        job.questionTexts,
        job.rowLabels
      );
      body = rows.html;
    }
    const scanMarks = fill
      ? ''
      : `${registrationMarksHtml()}${markerHtml(
          job.batchId,
          sheet.seat,
          page,
          sheet.isKeySheet,
          !!job.pageMaps
        )}`;
    pages.push(
      `<div class="sheet">${scanMarks}${headerHtml(
        sheet,
        job.quizTitle,
        page,
        pageCount,
        job.printedForTeacherName,
        fill?.score,
        versionLabel
      )}${body}${stimuliHtml(job, page)}${footerHtml()}</div>`
    );
  }
  // Each student's packet carries the shared stimuli; a reprint or the key does not.
  if (packet) {
    for (const r of job.resourcePages ?? [])
      pages.push(stimulusPageHtml(job, sheet, r));
  }
  return pages;
}

/** A stimulus page in a student's packet; its marker tells an import to skip it. */
function stimulusPageHtml(
  job: PaperPrintJob,
  sheet: PaperSheetPlan,
  r: SheetResourcePage
): string {
  return `<div class="sheet">${registrationMarksHtml()}${markerHtml(
    job.batchId,
    sheet.seat,
    RESOURCE_PAGE,
    false,
    false
  )}${resourceHeaderHtml(sheet, job.quizTitle, r.title)}<div class="sb" style="left:${mm(
    RESOURCE_BODY_MM.x
  )};top:${mm(RESOURCE_BODY_MM.y)};width:${mm(RESOURCE_BODY_MM.w)};height:${mm(
    RESOURCE_BODY_MM.h
  )}">${r.html}</div>${footerHtml()}</div>`;
}

/** A resource page's header: whose packet it is, and which resource. */
function resourceHeaderHtml(
  sheet: PaperSheetPlan,
  quizTitle: string,
  title: string
): string {
  return `<div class="hdr" style="left:${mm(HEADER_RECT_MM.x)};top:${mm(
    HEADER_RECT_MM.y
  )};width:${mm(HEADER_RECT_MM.w)};height:${mm(HEADER_RECT_MM.h)}">
      <div class="hdr-name">${escapeHtml(sheet.displayName)}</div>
      <div class="hdr-quiz">${escapeHtml(quizTitle)}</div>
    </div><div class="res-title" style="left:${mm(RESOURCE_BODY_MM.x)};top:${mm(
      RESOURCE_TITLE_TOP_MM
    )};width:${mm(RESOURCE_BODY_MM.w)}">${escapeHtml(title)}</div>`;
}

const SHEET_STYLES = `
  .sheet {
    position: relative;
    width: ${PAGE_WIDTH_MM}mm;
    height: ${PAGE_HEIGHT_MM}mm;
    overflow: hidden;
    page-break-after: always;
    font-family: Arial, Helvetica, sans-serif;
    color: #000;
  }
  .sheet:last-child { page-break-after: auto; }
  .reg, .cell, .hdr, .num, .bub, .foot, .stim, .stim-cap, .qt-stem, .qt-stem-box, .qt-choice, .wr-rule, .wr-outline, .wr-img, .wr-key, .wr-blank, .wr-blank-key { position: absolute; }
  .wr-blank { font-size: 10pt; font-weight: 700; text-align: right; color: #000; }
  .wr-blank-key { font-size: 11pt; font-weight: 700; color: #000; white-space: nowrap; overflow: hidden; }
  .wr-rule { background: ${letterGrey()}; }
  .wr-img { object-fit: contain; opacity: 0.35; filter: grayscale(1); }
  .wr-outline { box-sizing: border-box; border: ${WRITTEN_OUTLINE_MM}mm solid ${letterGrey()}; }
  .sc-label { position: absolute; font-size: 8pt; font-weight: 700; line-height: ${SCORE_BUBBLE_MM}mm; white-space: nowrap; text-align: right; }
  .sc-label.wrap { font-size: 7pt; line-height: 3.5mm; white-space: normal; text-align: left; }
  .sc-div { position: absolute; background: #000; }
  .wr-key {
    background: #e5e5e5;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 10pt;
    font-weight: 700;
    color: #333;
  }
  .qt-stem {
    font-size: 9pt;
    line-height: 3.6mm;
    color: #000;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    overflow: hidden;
  }
  /* A short stem sits on its choices, so the spare room falls after the previous question. */
  .qt-stem-box { display: flex; flex-direction: column; justify-content: flex-end; }
  .qt-stem-line { position: relative; }
  .qt-stem-line > .qt-stem { position: static; }
  .blank-label { font-weight: 600; }
  .qt-choice {
    font-size: 9pt;
    line-height: ${BUBBLE_DIAMETER_MM}mm;
    color: #000;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .stim { object-fit: contain; }
  .pr-label, .pr-text { position: absolute; color: #000; }
  .pr-label { font-size: 12pt; font-weight: 700; }
  .pr-text { line-height: 1.35; white-space: pre-wrap; overflow: hidden; }
  .stim-cap {
    font-size: ${CAPTION_SIZE_PT}pt;
    line-height: 1.3;
    text-align: center;
    overflow: hidden;
    color: #000;
  }
  .foot {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 3mm;
  }
  .foot svg { display: block; }
  .foot-tag {
    font-size: 8pt;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: #000;
  }
  .reg {
    width: ${REGISTRATION_MARK_SIZE_MM}mm;
    height: ${REGISTRATION_MARK_SIZE_MM}mm;
    background: #000;
  }
  .cell { background: #000; }
  .hdr { font-size: 10pt; line-height: 1.35; }
  .hdr-name { font-size: 13pt; font-weight: 700; }
  .hdr-key { letter-spacing: 0.08em; }
  .hdr-quiz { font-size: 11pt; }
  .hdr-meta { font-size: 9pt; color: #333; }
  .res-title { position: absolute; font-size: 18pt; font-weight: 700; line-height: 1.2; text-align: center; padding-bottom: 1.5mm; border-bottom: 0.4mm solid #000; }${SHEET_BLOCK_STYLES}
  .num {
    font-size: 8pt;
    text-align: right;
    line-height: ${BUBBLE_DIAMETER_MM}mm;
  }
  .num.labelled {
    display: flex;
    justify-content: flex-end;
    align-items: baseline;
    gap: 0.6mm;
    white-space: nowrap;
    overflow: hidden;
  }
  .num.labelled span:first-child { flex-shrink: 0; }
  .num-src {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 5.5pt;
    color: #444;
  }
  .num.qnum { font-size: 9pt; font-weight: 700; line-height: 3.6mm; }
  .num.wr-num { line-height: 3.6mm; }
  .grp-title { position: absolute; font-size: 7pt; color: #444; white-space: nowrap; }
  .grp-inst { position: absolute; font-size: 9pt; font-style: italic; line-height: 4mm; color: #222; }
  .bub {
    border: 0.35mm solid #000;
    border-radius: 50%;
    background: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
    line-height: 1;
    font-size: ${BUBBLE_LETTER_SIZE_PT}pt;
    color: ${letterGrey()};
  }
`;

const STYLES = `
  @page { size: ${PAGE_WIDTH_MM}mm ${PAGE_HEIGHT_MM}mm; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }${SHEET_STYLES}${RUBRIC_PAGE_STYLES}`;

/**
 * Sheet styles for a reprint inside another document: a named page keeps the
 * sheet margin-free beside a report that has its own margins.
 */
export const SHEET_REPRINT_STYLES = `
  @page reprint { size: ${PAGE_WIDTH_MM}mm ${PAGE_HEIGHT_MM}mm; margin: 0; }
  .sheet-set .sheet { page: reprint; }
  .sheet-set, .sheet-set * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }${SHEET_STYLES}${RUBRIC_PAGE_STYLES}
  .rowmark { position: absolute; font-size: 10pt; font-weight: 700; line-height: ${BUBBLE_DIAMETER_MM}mm; }
  .hdr-score { font-size: 11pt; font-weight: 700; }
  .bub.filled { background: #000; color: #fff; }
  .bub.key { outline: 0.9mm double #000; outline-offset: 0.3mm; }
  .wr-crop, .wr-missing, .wr-pts, .wr-comment { position: absolute; }
  .wr-crop { object-fit: contain; object-position: left top; }
  .wr-slice { position: absolute; overflow: hidden; }
  .wr-slice img { position: absolute; }
  .wr-missing { border: 0.3mm dashed #666; display: flex; align-items: center; justify-content: center; font-size: 10pt; font-style: italic; color: #333; }
  .wr-pts { font-size: 10pt; font-weight: 700; text-align: right; line-height: 3.6mm; }
  .wr-comment { border-top: 0.3mm solid #000; font-size: 9.5pt; line-height: 3.6mm; padding-top: 0.4mm; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
`;

/** One graded sheet's pages, for a reprint. */
export function buildFilledSheetHtml(
  sheet: PaperSheetPlan,
  job: Pick<
    PaperPrintJob,
    | 'batchId'
    | 'quizTitle'
    | 'questionCount'
    | 'choiceCount'
    | 'columnsPerPage'
    | 'questionTexts'
    | 'pageMaps'
    | 'writtenTexts'
    | 'prompts'
    | 'stimulusImageSrc'
    | 'rubrics'
  >,
  pageCount: number,
  fill: SheetFill
): string {
  return sheetPagesHtml(sheet, { ...job, sheets: [sheet] }, pageCount, fill);
}

/**
 * Open the print dialog on a batch of answer sheets.
 *
 * `openWindow` is a test seam, matching `exportPdf`. Throws the same
 * distinguishable error when a pop-up blocker refuses the window, so the UI can
 * tell "blocked" from "render failed".
 */
export function printPaperSheets(
  job: PaperPrintJob,
  openWindow?: OpenWindow
): void {
  if (job.sheets.length === 0) return;
  printHtmlDocument(
    {
      title: `${job.quizTitle} — response sheets`,
      styles: STYLES + (job.testPaperStyles ?? ''),
      body: buildPaperSheetsHtml(job),
      // A remote image that has not decoded yet prints as an empty box.
      awaitImages:
        !!job.sheetStimuli?.length ||
        hasPromptImages(job) ||
        Object.keys(job.writtenImages ?? {}).length > 0 ||
        hasBlockImages(job) ||
        [job, ...(job.versions ?? [])].some((s) =>
          s.testPaper?.includes('<img')
        ),
      ...(job.onImagesReady ? { onImagesReady: job.onImagesReady } : {}),
    },
    openWindow
  );
}

/** Stimulus blocks and resource pages print pictures the window has to decode first. */
function hasBlockImages(job: PaperPrintJob): boolean {
  const sets = [job, ...(job.versions ?? [])];
  return sets.some(
    (s) =>
      Object.values(s.stimulusBlocks ?? {}).some((b) =>
        b.html.includes('<img')
      ) ||
      (s.resourcePages ?? []).some((r) => r.html.includes('<img')) ||
      Object.values(s.pagesBefore ?? {}).some((ps) =>
        ps.some((r) => r.html.includes('<img'))
      ) ||
      Object.values(s.prompts ?? {}).some((p) =>
        p.block?.html.includes('<img')
      ) ||
      ('questionTexts' in s &&
        (s.questionTexts ?? []).some((q) => q.stimulus?.html.includes('<img')))
  );
}

function hasPromptImages(job: PaperPrintJob): boolean {
  const all = [job.prompts, ...(job.versions ?? []).map((v) => v.prompts)];
  return all.some((p) => p && Object.values(p).some((x) => x.stimuli.length));
}

/** The document `printPaperSheets` would write. Exported for tests and preview. */
export function buildPaperSheetsHtml(job: PaperPrintJob): string {
  const pageCount = job.pageMaps
    ? job.pageMaps.length
    : pageCountForQuestions(job.questionCount, job.columnsPerPage);
  return job.sheets.map((s) => sheetPagesHtml(s, job, pageCount)).join('');
}

/** A preview page's kind: a fixed-size sheet, or a test paper copy that runs as long as it needs. */
export interface PaperPreviewPage {
  kind: 'sheet' | 'test';
  /** A whole document for one sandboxed frame. */
  doc: string;
  /** A landscape rubric page. */
  landscape?: true;
}

/** Each page of the job's first sheet, for the print dialog's preview. */
export function buildPaperSheetsPreviewPages(
  job: PaperPrintJob
): PaperPreviewPage[] {
  const sheet = job.sheets[0];
  if (!sheet) return [];
  const pageCount = job.pageMaps
    ? job.pageMaps.length
    : pageCountForQuestions(job.questionCount, job.columnsPerPage);
  const styles = `${STYLES}${job.testPaperStyles ?? ''}
  .tp { width: ${PAGE_WIDTH_MM}mm; }
  .tp > table.page-margins { min-height: ${PAGE_HEIGHT_MM}mm; }
  .tp > table.page-margins > tbody > tr > td { vertical-align: top; }`;
  return sheetPageList(sheet, job, pageCount).map((html) => ({
    kind: html.startsWith('<div class="tp">') ? 'test' : 'sheet',
    ...(html.startsWith('<div class="sheet landscape">')
      ? { landscape: true as const }
      : {}),
    doc: `<!doctype html><html><head><meta charset="utf-8"><style>${styles}</style></head><body>${html}</body></html>`,
  }));
}
