/**
 * The shape both document readers return
 * (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D1). The review table and the create
 * step work off this alone, so they never need to know whether the browser
 * reader or the AI reader produced it.
 */

import type { QuizQuestionType } from '@/types';
import { splitBlanks } from '@/utils/quizFibBlanks';
import type { AiExtractedQuiz } from './aiReader';

/** One column-separated piece of a line: a table cell, a tab stop, or a PDF x-gap. */
export interface DocSegment {
  text: string;
  /** Left edge in PDF points (or scaled OCR pixels); absent for Word and RTF. */
  x?: number;
  /** Right edge in the same units as `x`. */
  xEnd?: number;
  /** Left edge as a fraction of the PDF page width; PDFs only. */
  left?: number;
  /** Bold, underlined or highlighted somewhere in this segment. */
  emphasized?: boolean;
}

/** One line of a document, with the little formatting the parser cares about. */
export interface DocLine {
  /** The segments joined by a single space. */
  text: string;
  /** Present when the line had a column gap; absent means one segment holding `text`. */
  segments?: DocSegment[];
  /**
   * The line was bold, underlined or highlighted. Only meaningful on an
   * option line, where it is how a teacher marks the answer in Word.
   */
  emphasized?: boolean;
  /** 1-based page the line came from; PDFs only. */
  page?: number;
  /** Baseline in points up from the page bottom; PDFs only. */
  y?: number;
  /** Ids of pictures anchored to this line, into `ExtractedQuiz.images`. */
  imageIds?: string[];
  /** A picture's printed captions by its id, like `figure 2`, for questions that name it. */
  figureLabels?: Record<string, string[]>;
  /** A picture-only line heading its page, which belongs to the question under it. */
  leads?: boolean;
  /** A row of a Word table, one segment per cell. */
  tableRow?: boolean;
  /** Lettering drawn over this line's pictures that the picture files don't hold. */
  lostLabels?: string[];
  /** Where the line's baseline sits on its PDF page, as a fraction from the top. */
  top?: number;
  /** Small pictures, such as equations set as images, printed in this line: how far they reach up and down the page. */
  inlineImage?: { top: number; bottom: number };
  /** Each of those small pictures, as fractions of the page. */
  inlineBoxes?: { x: number; y: number; width: number; height: number }[];
  /** Pictures given to this line only because they are printed beside several questions. */
  besideIds?: string[];
  /** This line's picture is a crop of its own math, which plain text can't hold. */
  mathPicture?: boolean;
}

/** A line's segments, or the whole line as one segment when it had no gap. */
export const lineSegments = (line: DocLine): DocSegment[] =>
  line.segments ?? [
    {
      text: line.text,
      ...(line.emphasized ? { emphasized: true } : {}),
    },
  ];

/** An answer choice as the document wrote it. */
export interface ExtractedOption {
  /** The letter as printed, uppercased: A–F. */
  letter: string;
  text: string;
  /** A choice printed only as a picture: its crop key, then its image id; `text` is its generated label. */
  imageId?: string;
  /** The choice has its own words beside the picture, so `text` is shown, not a generated label. */
  textWithPicture?: boolean;
}

/** A picture lifted out of the document, not yet uploaded anywhere. */
export interface ExtractedImage {
  /** Stable within one extraction; questions point at it by id. */
  id: string;
  blob: Blob;
  contentType: string;
  /** Name inside the document archive, used as the stimulus label. */
  name: string;
}

/** Where a question sat in the printed test, for matching a key to it (R7). */
export interface QuestionRef {
  /** 1-based, counting only sections that hold questions. */
  section: number;
  /** The section heading as printed, e.g. "Section 2". */
  sectionName?: string;
  /** The number the heading printed, e.g. 2 for "Section 2". */
  sectionNumber?: number;
  /** The paragraph printed between the heading and its first question (E16). */
  sectionDirections?: string;
  /** The item number as printed within its section. */
  item: number;
  /** 'A' / 'B' for a Part A / Part B item. */
  part?: string;
}

/** A key's section: its place among the key's sections, and the number it printed. */
export interface KeySection {
  ordinal: number;
  printed?: number;
}

/** One answer a key gives, before it is matched to a question (R10–R12). */
export interface KeyItem {
  item: number;
  section?: KeySection;
  part?: string;
  /** A letter, `A, C`, True/False, or written text; '' when the key gives none. */
  answer: string;
  /** An ordering answer: the items' text in the right order. */
  ordering?: string[];
  points?: number;
  /** The points are the whole item's, to split between its parts. */
  pointsForItem?: boolean;
  /** The key scores this with a rubric rather than one answer. */
  rubric?: boolean;
  /** Under a test bank's Short Answer, Essay or Problem heading: a model answer, not a key. */
  written?: boolean;
  /** The key says the item isn't scored. */
  notScored?: boolean;
  /** A test bank's `OBJ:` and `TOP:` fields (E10). */
  objective?: string;
  topic?: string;
  /** A test bank's `NAT:` and `STA:` codes (E10). */
  standards?: string[];
}

/** A learning target the test printed ("ELT 1.1 - I can …"), offered in review (R9, R20). */
export interface SuggestedTarget {
  code?: string;
  label: string;
}

/** Text several questions share, becoming one `text` stimulus (R25). */
export interface ExtractedText {
  id: string;
  text: string;
  label: string;
}

export interface ExtractedQuestion {
  /** Position in the quiz, 1-based; the printed number lives in `ref`. */
  number: number;
  /** Where the test printed it; absent when a reader doesn't know. */
  ref?: QuestionRef;
  /** The printed number, set only when it differs from `number` (R23). */
  sourceLabel?: string;
  /** Point value, when the key or test gave one (R12). */
  points?: number;
  suggestedTarget?: SuggestedTarget;
  /** Why the row should start unticked in review, e.g. a survey item (R9). */
  suggestUntick?: string;
  /** A shared lead-in or passage, by `ExtractedText.id` (R25). */
  sharedTextId?: string;
  /** The section's directions as copied to the front of `text`, which a real section takes back (E16). */
  directionsLeadIn?: string;
  text: string;
  type: QuizQuestionType;
  /** Empty for anything that isn't multiple choice. */
  options: ExtractedOption[];
  /** The answer text, or '' when the document never gave one. */
  correctAnswer: string;
  /** Pictures this question uses, by `ExtractedImage.id`. */
  imageIds: string[];
  /** PDFs: the whole-question picture kept until its picture choices are cropped. */
  choiceFallbackId?: string;
  /** Row notes for the review table; never fatal. */
  warnings: string[];
  /** The ExamView section kind that decides how a key applies (QUIZ_EXAMVIEW_IMPORT E5). */
  examView?: ExamViewKind;
  /** ExamView matching items that share one term list (E6). */
  matchingGroup?: string;
  /** The matching group's directions line (E6). */
  matchingDirections?: string;
  /** Matching only: terms no item uses (E6). */
  matchingDistractors?: string[];
  /** Matching only: score each pair (E6). */
  allowPartialCredit?: boolean;
  /** Its choices are bare letters added from the key, for a question answered off a picture. */
  lettersFromKey?: boolean;
  /** Standard codes a test bank key lists for this item (E10). */
  standardCodes?: string[];
  /** Modified True/False: the key's word that makes a false statement true (E7). */
  correction?: string;
  /** FIB only: other accepted answers per blank, index-aligned with the blanks in `correctAnswer`; maps, as Firestore has no nested arrays. */
  blankAlternates?: { answers: string[] }[];
  /** FIB only: how students fill the blanks; absent = typed. Set through `choiceBlanks.ts`, which checks it grades. */
  blankType?: 'dropdown' | 'drag';
  /** FIB dropdown only: each blank's choices, index-aligned with the blanks; includes its answer. */
  blankChoices?: { choices: string[] }[];
  /** FIB drag only: every word in the bank, each blank's answer included. */
  wordBank?: string[];
  /** FIB drag only: a bank word can fill more than one blank. */
  wordBankReuse?: boolean;
}

/** What an ExamView section heading says its items are (E5). */
export type ExamViewKind =
  | 'mc'
  | 'tf'
  | 'modifiedTf'
  | 'completion'
  | 'numeric'
  | 'matching'
  | 'written';

/** What a key merge did, for the review banner (R13, R19). */
export interface KeySummary {
  source: 'document' | 'file';
  /** Key entries that gave an answer. */
  entries: number;
  /** Questions that got an answer from the key. */
  matched: number;
  /** Printed labels of entries with no question, e.g. `2·3`. */
  unmatchedLabels: string[];
  /** Questions where a key file overruled the test's own answer. */
  conflicts: number;
}

export interface ExtractedQuiz {
  /** Defaults to the document's name (D11). */
  title: string;
  questions: ExtractedQuestion[];
  images: ExtractedImage[];
  /** Shared passages and lead-ins (R25). */
  texts?: ExtractedText[];
  /** Notes about the document as a whole. */
  warnings: string[];
  /** The last key merged onto these questions; a key file's wins. */
  keySummary?: KeySummary;
  /** Which reader ran; set only for a teacher who has AI access. */
  readBy?: 'ai' | 'plain';
  /** Set when the AI reader found versions; `questions` is then empty (QUIZ_IMPORT_VERSIONS V7). */
  testSet?: ImportedTestSet;
}

/** One version as review and creation see it, pictures already cropped. */
export interface ImportedVersion {
  label: string;
  title: string;
  questions: ExtractedQuestion[];
  warnings: string[];
}

/** A versioned test after the browser has cropped and compared its pictures (V4, V7). */
export interface ImportedTestSet {
  title: string;
  /** The file's name, which the library folder takes (V6). */
  fileTitle: string;
  versions: ImportedVersion[];
  rubrics: AiExtractedRubric[];
  groups: VersionGroup[];
  /** Each version's own pictures; questions point at them by id. */
  images: ExtractedImage[];
  /** Image id to the identical image in an earlier version. */
  sharedImages: Record<string, string>;
  /** Image id to the version that prints it. */
  imageVersion: Record<string, number>;
  warnings: string[];
}

/** The neutral status line naming the reader, or '' when there is none. */
export const readByLabel = (readBy: ExtractedQuiz['readBy']): string =>
  readBy === 'ai'
    ? 'Converted with AI.'
    : readBy === 'plain'
      ? 'Converted without AI.'
      : '';

/** True when the reader found the question but no answer for it (D5). */
export const questionNeedsKey = (q: ExtractedQuestion): boolean =>
  q.type !== 'free-response' &&
  // An unkeyed ordering item comes in as a written response (see toQuizData).
  q.type !== 'Ordering' &&
  splitBlanks(q.correctAnswer).some((a) => !a.trim());

/** An option as a choose-all key part; `|` separates the parts, so it can't appear inside one. */
export const multiAnswerPart = (text: string): string =>
  text.replace(/\|/g, '/').trim();

/** The `|`-joined key `QuizQuestion` stores for choose-all-that-apply. */
export const multiAnswerKey = (texts: readonly string[]): string =>
  texts.map(multiAnswerPart).filter(Boolean).join('|');

/** "Select all that apply" and its cousins, in a question's own wording. */
export const SELECT_ALL_WORDING =
  /\b(?:select|choose|mark|check|circle|pick|identify|click)\s+(?:all|each|every)\b|\ball\s+(?:that|which)\s+apply\b|\bmore\s+than\s+one\s+(?:correct\s+)?(?:answer|choice|option)\b/i;

/** Copies a picture an export links to on another site; null when it can't. */
export type RemoteImageFetcher = (
  url: string
) => Promise<{ blob: Blob; contentType: string } | null>;

/** Reader switches; `multiAnswer` lets a read produce choose-all-that-apply questions. */
export interface ReaderOptions {
  multiAnswer?: boolean;
  /** A choice printed only as a picture comes in as that picture, not the whole question. */
  answerPictures?: boolean;
  /** Long text blocks become passage stimuli without a "read the passage" cue. */
  passages?: boolean;
  /** Lets an LMS export bring in pictures hosted outside the zip. */
  fetchRemoteImage?: RemoteImageFetcher;
}

/** 1-based, inclusive (QUIZ_IMPORT_VERSIONS V12). */
export interface PageRange {
  start: number;
  end: number;
}

/** One version of a multi-version test, as the AI reader returns it (V7). */
export interface AiExtractedVersion {
  /** The heading as printed, e.g. "Version A". */
  label: string;
  /** Absent for a Word file. */
  pages?: PageRange;
  title: string;
  /** Figure pages are the whole file's. */
  questions: AiExtractedQuiz['questions'];
  warnings: string[];
}

/** One lettered rubric row; credit and notes are verbatim (V2, V3). */
export interface AiRubricCriterion {
  letter: string;
  prompt: string;
  points: number;
  credit: string[];
  notes: string[];
}

/** A rubric as printed, not yet paired with a version (V14). */
export interface AiExtractedRubric {
  label: string;
  pages?: PageRange;
  title: string;
  printedTotal?: number;
  criteria: AiRubricCriterion[];
  warnings: string[];
}

export type VersionGroupKind = 'parallel' | 'retake' | 'split';

/** The AI's proposed grouping, confirmed in review (V8). */
export interface VersionGroup {
  kind: VersionGroupKind;
  name: string;
  /** Indexes into `ExtractedTestSet.versions`. */
  versions: number[];
}

/** A picture pass 1 found, with every version that prints it. */
export interface SharedFigure {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
  versions: number[];
}

/** What the AI reader returns for a file with versions; mirrors the server's `ExtractedTestSet`. */
export interface ExtractedTestSet {
  kind: 'test-set';
  title: string;
  versions: AiExtractedVersion[];
  rubrics: AiExtractedRubric[];
  groups: VersionGroup[];
  figures: SharedFigure[];
  warnings: string[];
}

export const isTestSet = (
  result: AiExtractedQuiz | ExtractedTestSet
): result is ExtractedTestSet =>
  (result as Partial<ExtractedTestSet>).kind === 'test-set';
