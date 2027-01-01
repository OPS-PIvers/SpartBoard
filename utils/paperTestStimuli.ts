import type {
  QuizPassage,
  QuizPassageRef,
  QuizQuestion,
  PaperSheetStimulus,
  QuizStimulus,
  QuizStimulusPaperPlacement,
} from '@/types';
import { parseWordBank, wordBankColumns } from './quizWordBank';
import {
  isPaperBlankStimulus,
  withPaperBlankStimuli,
} from './paperBlankChoices';
import { paperPrintWords, type PaperPrintWords } from './paperPrintWords';
import { stimulusDocFileId } from './quizStimuli';
import { passageExcerptHtml } from './quizPassagePrint';
import { letterLabel } from '@/utils/letterLabel';

export { stimulusDocFileId };

export type PaperTestStimulus =
  | { kind: 'passage'; title?: string; passage: QuizPassage }
  | { kind: 'text'; title?: string; text: string }
  | {
      kind: 'word-bank';
      title?: string;
      groups: string[][];
      columns: 1 | 2 | 3;
    }
  | {
      kind: 'image';
      title?: string;
      src: string;
      widthPx?: number;
      heightPx?: number;
    }
  | { kind: 'pages'; title?: string; pages: PaperTestPage[] }
  | { kind: 'link'; title: string; url: string };

export interface PaperTestPage {
  src: string;
  widthMm: number;
  heightMm: number;
}

export interface PaperTestStimulusFiles {
  images: Readonly<Record<string, string>>;
  imageSizes?: Readonly<Record<string, { widthPx: number; heightPx: number }>>;
  pages: Readonly<Record<string, readonly PaperTestPage[]>>;
}

const GDOC_KIND = /docs\.google\.com\/(document|presentation|spreadsheets)\//i;

export function isFetchedStimulus(s: QuizStimulus): boolean {
  if (s.type === 'image' || s.type === 'pdf') return !!s.driveFileId || !!s.url;
  return !!stimulusDocFileId(s);
}

export function stimulusLinkTitle(s: QuizStimulus): string {
  const named = s.tabLabel?.trim();
  if (named) return named;
  switch (s.type) {
    case 'video':
    case 'youtube':
      return 'Video';
    case 'audio':
      return 'Audio';
    case 'image':
      return 'Image';
    case 'pdf':
      return 'PDF';
    case 'gdoc-embed': {
      const kind = GDOC_KIND.exec(s.url)?.[1]?.toLowerCase();
      if (kind === 'presentation') return 'Google Slides';
      if (kind === 'spreadsheets') return 'Google Sheets';
      return 'Google Doc';
    }
    default:
      return 'Link';
  }
}

function stimulusLink(s: QuizStimulus): string {
  if (s.url && !/^(data|blob):/i.test(s.url)) return s.url;
  return s.driveFileId
    ? `https://drive.google.com/file/d/${s.driveFileId}/view`
    : '';
}

export function paperTestStimulus(
  s: QuizStimulus,
  files: PaperTestStimulusFiles
): PaperTestStimulus | null {
  const title = s.tabLabel?.trim();
  const withTitle = title ? { title } : {};
  switch (s.type) {
    case 'text': {
      if (s.passage)
        return { kind: 'passage', ...withTitle, passage: s.passage };
      const text = s.text?.trim();
      return text ? { kind: 'text', ...withTitle, text } : null;
    }
    case 'word-bank': {
      const groups = parseWordBank(s.text);
      return groups.length
        ? {
            kind: 'word-bank',
            ...withTitle,
            groups,
            columns: wordBankColumns(s.wordBankColumns),
          }
        : null;
    }
    case 'calculator':
      return null;
    default:
      break;
  }
  const image = files.images[s.id];
  if (image)
    return {
      kind: 'image',
      ...withTitle,
      src: image,
      ...files.imageSizes?.[s.id],
    };
  const pages = files.pages[s.id];
  if (pages?.length)
    return {
      kind: 'pages',
      ...withTitle,
      pages: pages.map((pg) => ({ ...pg })),
    };
  const url = stimulusLink(s);
  return url ? { kind: 'link', title: stimulusLinkTitle(s), url } : null;
}

export interface PrintedQuestionRef {
  questionId: string;
  row: number | string;
}

export interface PrintedQuestionStimuli {
  excerpt?: string;
  stimuli?: PaperTestStimulus[];
  resources?: string[];
}

export interface PaperTestResource {
  letter: string;
  item: PaperTestStimulus;
}

export function defaultPaperPlacement(
  s: Pick<QuizStimulus, 'type' | 'placement'>,
  questionCount: number
): QuizStimulusPaperPlacement {
  if (s.type === 'image' && s.placement === 'inline') return 'question';
  return questionCount > 1 ? 'resource' : 'question';
}

export function paperPlacementOf(
  s: Pick<QuizStimulus, 'type' | 'placement' | 'paperPlacement'>,
  questionCount: number
): QuizStimulusPaperPlacement {
  return s.paperPlacement ?? defaultPaperPlacement(s, questionCount);
}

export function attachPaperTestStimuli(
  printed: readonly PrintedQuestionRef[],
  questionsById: ReadonlyMap<
    string,
    Pick<QuizQuestion, 'id' | 'stimulusIds' | 'passageRef'>
  >,
  stimuli: readonly QuizStimulus[],
  files: PaperTestStimulusFiles,
  forceResource?: ReadonlySet<string>,
  leaveOut?: ReadonlySet<string>
): {
  questions: Map<string, PrintedQuestionStimuli>;
  resources: PaperTestResource[];
  inlineIds: Map<string, string[]>;
} {
  const inlineIds = new Map<string, string[]>();
  const byId = new Map(stimuli.map((s) => [s.id, s]));
  const uses = new Map<string, number>();
  for (const p of printed)
    for (const id of new Set(questionsById.get(p.questionId)?.stimulusIds))
      uses.set(id, (uses.get(id) ?? 0) + 1);
  const items = new Map<string, PaperTestStimulus | null>();
  const itemOf = (s: QuizStimulus) => {
    if (!items.has(s.id)) items.set(s.id, paperTestStimulus(s, files));
    return items.get(s.id) ?? null;
  };
  const letters = new Map<string, string>();
  const resources: PaperTestResource[] = [];
  const questions = new Map<string, PrintedQuestionStimuli>();
  for (const p of printed) {
    const inQuestion: PaperTestStimulus[] = [];
    const refs: string[] = [];
    for (const id of new Set(questionsById.get(p.questionId)?.stimulusIds)) {
      const s = byId.get(id);
      const item = s && !leaveOut?.has(id) ? itemOf(s) : null;
      if (!s || !item) continue;
      if (
        !forceResource?.has(id) &&
        paperPlacementOf(s, uses.get(id) ?? 0) === 'question'
      ) {
        inQuestion.push(item);
        inlineIds.set(p.questionId, [
          ...(inlineIds.get(p.questionId) ?? []),
          id,
        ]);
        continue;
      }
      let letter = letters.get(id);
      if (!letter) {
        letter = letterLabel(resources.length);
        letters.set(id, letter);
        resources.push({ letter, item });
      }
      refs.push(letter);
    }
    const q = questionsById.get(p.questionId);
    const excerpt = passageExcerptHtml(
      q?.passageRef,
      stimuli.filter((s) => q?.stimulusIds?.includes(s.id))
    );
    if (inQuestion.length || refs.length || excerpt)
      questions.set(p.questionId, {
        ...(excerpt ? { excerpt } : {}),
        ...(inQuestion.length ? { stimuli: inQuestion } : {}),
        ...(refs.length ? { resources: refs } : {}),
      });
  }
  return { questions, resources, inlineIds };
}

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

const readPassageRef = (v: unknown): QuizPassageRef | undefined =>
  isRecord(v) &&
  typeof v.stimulusId === 'string' &&
  typeof v.from === 'number' &&
  typeof v.to === 'number'
    ? { stimulusId: v.stimulusId, from: v.from, to: v.to }
    : undefined;

export interface TeammateQuizStimuli {
  stimuli: QuizStimulus[];
  questionsById: Map<
    string,
    Pick<QuizQuestion, 'id' | 'stimulusIds' | 'passageRef'>
  >;
}

export function teammateBoxImages(
  quiz: { questions: readonly unknown[] } | null | undefined
): Map<string, PaperSheetStimulus> {
  const out = new Map<string, PaperSheetStimulus>();
  for (const q of quiz?.questions ?? []) {
    if (!isRecord(q) || typeof q.id !== 'string') continue;
    const img = q.paperBoxImage;
    if (q.paperBoxStyle !== 'image' || !isRecord(img)) continue;
    if (img.source !== 'image' || typeof img.id !== 'string' || !img.id)
      continue;
    const driveFileId =
      typeof img.driveFileId === 'string' ? img.driveFileId : undefined;
    const url = typeof img.url === 'string' ? img.url : undefined;
    if (!driveFileId && !url) continue;
    out.set(q.id, {
      id: img.id,
      label: typeof img.label === 'string' ? img.label : '',
      source: 'image',
      ...(driveFileId ? { driveFileId } : {}),
      ...(url ? { url } : {}),
    });
  }
  return out;
}

const stringList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

function teammateBlankStimuli(
  q: Record<string, unknown>,
  id: string,
  words: PaperPrintWords
): QuizStimulus[] {
  if (q.type !== 'FIB' || typeof q.correctAnswer !== 'string') return [];
  if (q.blankType !== 'dropdown' && q.blankType !== 'drag') return [];
  const blankChoices = Array.isArray(q.blankChoices)
    ? q.blankChoices.map((b) => ({
        choices: isRecord(b) ? stringList(b.choices) : [],
      }))
    : undefined;
  const question: QuizQuestion = {
    id,
    timeLimit: 0,
    text: '',
    type: 'FIB',
    correctAnswer: q.correctAnswer,
    incorrectAnswers: [],
    blankType: q.blankType,
    ...(blankChoices ? { blankChoices } : {}),
    ...(Array.isArray(q.wordBank) ? { wordBank: stringList(q.wordBank) } : {}),
    ...(q.wordBankReuse === true ? { wordBankReuse: true } : {}),
  };
  const holder: { questions: QuizQuestion[]; stimuli?: QuizStimulus[] } = {
    questions: [question],
  };
  return withPaperBlankStimuli(holder, words).stimuli ?? [];
}

export function teammateQuizStimuli(
  quiz:
    | { questions: readonly unknown[]; stimuli?: readonly unknown[] }
    | null
    | undefined
): TeammateQuizStimuli {
  const words = paperPrintWords();
  const stimuli = (quiz?.stimuli ?? []).filter(
    (s): s is QuizStimulus =>
      isRecord(s) &&
      typeof s.id === 'string' &&
      typeof s.type === 'string' &&
      (s.url === undefined || typeof s.url === 'string') &&
      (s.text === undefined || typeof s.text === 'string') &&
      (s.tabLabel === undefined || typeof s.tabLabel === 'string')
  );
  const questionsById = new Map<
    string,
    Pick<QuizQuestion, 'id' | 'stimulusIds' | 'passageRef'>
  >();
  const banks: QuizStimulus[] = [];
  for (const q of quiz?.questions ?? []) {
    if (!isRecord(q) || typeof q.id !== 'string') continue;
    const ids = Array.isArray(q.stimulusIds)
      ? q.stimulusIds.filter((id): id is string => typeof id === 'string')
      : [];
    for (const bank of teammateBlankStimuli(q, q.id, words)) {
      banks.push(bank);
      ids.push(bank.id);
    }
    const passageRef = readPassageRef(q.passageRef);
    if (ids.length)
      questionsById.set(q.id, {
        id: q.id,
        stimulusIds: ids,
        ...(passageRef ? { passageRef } : {}),
      });
  }
  const used = new Set(
    [...questionsById.values()].flatMap((q) => q.stimulusIds ?? [])
  );
  return {
    stimuli: [
      ...stimuli
        .filter((s) => used.has(s.id))
        .map((s) => ({ ...s, url: s.url ?? '' })),
      ...banks,
    ],
    questionsById,
  };
}

export function teammateTestPaper<
  Row extends { row: number | string; questionId?: string; group?: string },
>(
  rows: readonly Row[],
  quiz: TeammateQuizStimuli,
  files: PaperTestStimulusFiles
): {
  questions: (Omit<Row, 'questionId'> & PrintedQuestionStimuli)[];
  resources: PaperTestResource[];
} {
  const printed = rows.flatMap((r) =>
    r.questionId ? [{ questionId: r.questionId, row: r.row }] : []
  );
  const questionsById = new Map(quiz.questionsById);
  for (const r of rows) {
    const q = r.questionId ? questionsById.get(r.questionId) : undefined;
    if (r.group !== 'blank' || !q) continue;
    questionsById.set(q.id, {
      ...q,
      stimulusIds: q.stimulusIds?.filter((id) => !isPaperBlankStimulus({ id })),
    });
  }
  const placed = attachPaperTestStimuli(
    printed,
    questionsById,
    quiz.stimuli,
    files
  );
  return {
    questions: rows.map(({ questionId, ...rest }) => ({
      ...rest,
      ...(questionId ? placed.questions.get(questionId) : undefined),
    })),
    resources: placed.resources,
  };
}
