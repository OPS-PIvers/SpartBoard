import type { QuizPassage, QuizQuestionType } from '@/types';
import type { PromptFormatTag } from '@/utils/promptFormat';
import { splitBlanks } from '@/utils/quizFibBlanks';
import type { AiExtractedQuiz } from './aiReader';

export interface DocSegment {
  text: string;
  x?: number;
  xEnd?: number;
  left?: number;
  emphasized?: boolean;
}

export interface TextMark {
  text: string;
  before: string;
  tags: PromptFormatTag[];
}

export interface SectionBreak {
  name: string;
  printed?: number;
  ungraded: boolean;
}

export interface DocLine {
  text: string;
  anchor?: number;
  sectionBreak?: SectionBreak;
  marks?: TextMark[];
  segments?: DocSegment[];
  emphasized?: boolean;
  page?: number;
  y?: number;
  imageIds?: string[];
  figureLabels?: Record<string, string[]>;
  leads?: boolean;
  tableRow?: boolean;
  lostLabels?: string[];
  top?: number;
  inlineImage?: { top: number; bottom: number };
  inlineBoxes?: { x: number; y: number; width: number; height: number }[];
  besideIds?: string[];
  mathPicture?: boolean;
}

export const lineSegments = (line: DocLine): DocSegment[] =>
  line.segments ?? [
    {
      text: line.text,
      ...(line.emphasized ? { emphasized: true } : {}),
    },
  ];

export interface ExtractedOption {
  letter: string;
  text: string;
  imageId?: string;
  textWithPicture?: boolean;
}

export interface ExtractedImage {
  id: string;
  blob: Blob;
  contentType: string;
  name: string;
}

export interface QuestionRef {
  section: number;
  sectionName?: string;
  sectionNumber?: number;
  sectionDirections?: string;
  sectionStop?: boolean;
  sectionNotScored?: boolean;
  sectionAward?: number;
  item: number;
  part?: string;
}

export interface KeySection {
  ordinal: number;
  printed?: number;
}

export interface KeyItem {
  item: number;
  section?: KeySection;
  part?: string;
  answer: string;
  ordering?: string[];
  points?: number;
  pointsForItem?: boolean;
  rubric?: boolean;
  written?: boolean;
  notScored?: boolean;
  objective?: string;
  topic?: string;
  standards?: string[];
}

export interface SuggestedTarget {
  code?: string;
  label: string;
}

export interface ExtractedText {
  id: string;
  text: string;
  label: string;
  passage?: QuizPassage;
}

export interface ExtractedPassageRef {
  textId: string;
  from: number;
  to: number;
}

export interface ExtractedQuestion {
  number: number;
  anchor?: number;
  partGroup?: string;
  needsPartA?: boolean;
  orderingCredit?: 'position';
  selectCount?: number;
  passageRef?: ExtractedPassageRef;
  teacherScored?: boolean;
  categories?: string[];
  ref?: QuestionRef;
  sourceLabel?: string;
  points?: number;
  suggestedTarget?: SuggestedTarget;
  suggestUntick?: string;
  sharedTextId?: string;
  directionsLeadIn?: string;
  text: string;
  type: QuizQuestionType;
  options: ExtractedOption[];
  correctAnswer: string;
  imageIds: string[];
  choiceFallbackId?: string;
  warnings: string[];
  examView?: ExamViewKind;
  matchingGroup?: string;
  matchingDirections?: string;
  matchingDistractors?: string[];
  allowPartialCredit?: boolean;
  lettersFromKey?: boolean;
  standardCodes?: string[];
  correction?: string;
  blankAlternates?: { answers: string[] }[];
  blankType?: 'dropdown' | 'drag';
  blankChoices?: { choices: string[] }[];
  wordBank?: string[];
  wordBankReuse?: boolean;
}

export type ExamViewKind =
  | 'mc'
  | 'tf'
  | 'modifiedTf'
  | 'completion'
  | 'numeric'
  | 'matching'
  | 'written';

export interface KeySummary {
  source: 'document' | 'file';
  entries: number;
  matched: number;
  unmatchedLabels: string[];
  conflicts: number;
}

export interface ExtractedQuiz {
  title: string;
  questions: ExtractedQuestion[];
  images: ExtractedImage[];
  texts?: ExtractedText[];
  warnings: string[];
  keySummary?: KeySummary;
  readBy?: 'ai' | 'plain';
  structured?: boolean;
  testSet?: ImportedTestSet;
}

export interface ImportedVersion {
  label: string;
  title: string;
  questions: ExtractedQuestion[];
  warnings: string[];
}

export interface ImportedTestSet {
  title: string;
  fileTitle: string;
  versions: ImportedVersion[];
  rubrics: AiExtractedRubric[];
  groups: VersionGroup[];
  images: ExtractedImage[];
  sharedImages: Record<string, string>;
  imageVersion: Record<string, number>;
  warnings: string[];
}

export const readByLabel = (readBy: ExtractedQuiz['readBy']): string =>
  readBy === 'ai'
    ? 'Converted with AI.'
    : readBy === 'plain'
      ? 'Converted without AI.'
      : '';

export const questionNeedsKey = (q: ExtractedQuestion): boolean =>
  q.type !== 'free-response' &&
  q.type !== 'Ordering' &&
  splitBlanks(q.correctAnswer).some((a) => !a.trim());

export const multiAnswerPart = (text: string): string =>
  text.replace(/\|/g, '/').trim();

export const multiAnswerKey = (texts: readonly string[]): string =>
  texts.map(multiAnswerPart).filter(Boolean).join('|');

export const SELECT_ALL_WORDING =
  /\b(?:select|choose|mark|check|circle|pick|identify|click)\s+(?:all|each|every)\b|\ball\s+(?:that|which)\s+apply\b|\bmore\s+than\s+one\s+(?:correct\s+)?(?:answer|choice|option)\b/i;

export type RemoteImageFetcher = (
  url: string
) => Promise<{ blob: Blob; contentType: string } | null>;

export interface ReaderOptions {
  multiAnswer?: boolean;
  answerPictures?: boolean;
  passages?: boolean;
  structure?: boolean;
  fetchRemoteImage?: RemoteImageFetcher;
}

export interface PageRange {
  start: number;
  end: number;
}

export interface AiExtractedVersion {
  label: string;
  pages?: PageRange;
  title: string;
  questions: AiExtractedQuiz['questions'];
  warnings: string[];
}

export interface AiRubricCriterion {
  letter: string;
  prompt: string;
  points: number;
  credit: string[];
  notes: string[];
}

export interface AiExtractedRubric {
  label: string;
  pages?: PageRange;
  title: string;
  printedTotal?: number;
  criteria: AiRubricCriterion[];
  warnings: string[];
}

export type VersionGroupKind = 'parallel' | 'retake' | 'split';

export interface VersionGroup {
  kind: VersionGroupKind;
  name: string;
  versions: number[];
}

export interface SharedFigure {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
  versions: number[];
}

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
