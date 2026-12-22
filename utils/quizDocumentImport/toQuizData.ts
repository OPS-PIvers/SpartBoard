import {
  findStandardRuns,
  normalizeStandardCode,
  removeRuns,
} from '@/utils/standardsInText';
import type {
  QuizData,
  QuizOrderEntry,
  QuizQuestion,
  QuizSection,
  QuizStimulus,
} from '@/types';
import { sectionsForQuestions } from '@/utils/quizSections';
import { questionFromRows } from '@/utils/quizChoiceRows';
import { choiceBlankFields } from './choiceBlanks';
import { importSections } from './importSections';
import { mathMarker } from './mathMarkup';
import { structureFieldsFor } from './structure/questionFields';
import {
  multiAnswerPart,
  type ExtractedOption,
  type ExtractedQuestion,
  type ExtractedQuiz,
  type SuggestedTarget,
} from './types';

function unkeyedOrdering(q: ExtractedQuestion): QuizQuestion {
  const items = q.options.map((o) => `${o.letter}. ${o.text}`).join(' / ');
  return {
    id: crypto.randomUUID(),
    timeLimit: 0,
    text: `${q.text} ${items}`.trim(),
    type: 'free-response',
    correctAnswer: '',
    incorrectAnswers: [],
    ...(q.points !== undefined ? { points: q.points } : {}),
    ...(q.sourceLabel ? { sourceLabel: q.sourceLabel } : {}),
    ...(q.imageIds.length > 0 ? { stimulusIds: [...q.imageIds] } : {}),
  };
}

function fibAlternates(
  q: ExtractedQuestion
): Pick<QuizQuestion, 'alternateAnswers' | 'blankAlternates'> {
  const alternates = q.blankAlternates;
  if (q.type !== 'FIB' || !alternates?.some((a) => a.answers.length > 0))
    return {};
  if (alternates.length === 1)
    return { alternateAnswers: [...alternates[0].answers] };
  return {
    blankAlternates: alternates.map((a) => ({ answers: [...a.answers] })),
  };
}

export function toQuizQuestion(q: ExtractedQuestion): QuizQuestion {
  if (q.type === 'Ordering') {
    const order = q.correctAnswer.trim();
    if (!order) return unkeyedOrdering(q);
    return {
      id: crypto.randomUUID(),
      timeLimit: 0,
      text: q.text,
      type: 'Ordering',
      correctAnswer: order,
      incorrectAnswers: [],
      ...(q.points !== undefined ? { points: q.points } : {}),
      ...(q.sourceLabel ? { sourceLabel: q.sourceLabel } : {}),
      ...(q.imageIds.length > 0 ? { stimulusIds: [...q.imageIds] } : {}),
    };
  }
  const isMulti = q.type === 'MA';
  const optionTexts = q.options.map((o) =>
    isMulti ? multiAnswerPart(o.text) : o.text
  );
  const answer = q.correctAnswer.trim();
  const isWritten = q.type === 'free-response';
  const rightSet = new Set(isMulti ? answer.split('|') : [answer]);

  const incorrectAnswers = answer
    ? optionTexts.filter((text) => !rightSet.has(text))
    : optionTexts;

  const printedOrder =
    q.type === 'MC' && answer
      ? questionFromRows(
          optionTexts.map((text, i) => ({
            text,
            correct: optionTexts.indexOf(answer) === i,
          })),
          false
        ).optionOrder
      : undefined;

  return {
    id: crypto.randomUUID(),
    timeLimit: 0,
    text: q.text,
    type: q.type,
    correctAnswer: isWritten ? '' : answer,
    ...(printedOrder ? { optionOrder: printedOrder } : {}),
    incorrectAnswers: isWritten ? [] : incorrectAnswers,
    ...(!isWritten && !answer ? { needsKey: true } : {}),
    ...(q.points !== undefined ? { points: q.points } : {}),
    ...(q.sourceLabel ? { sourceLabel: q.sourceLabel } : {}),
    ...(q.matchingDistractors?.length
      ? { matchingDistractors: [...q.matchingDistractors] }
      : {}),
    ...(q.allowPartialCredit ? { allowPartialCredit: true } : {}),
    ...(isWritten ? {} : choicePictures(q.options, optionTexts)),
    ...fibAlternates(q),
    ...choiceBlankFields(q),
    ...(q.imageIds.length > 0 ? { stimulusIds: [...q.imageIds] } : {}),
  };
}

function choicePictures(
  options: readonly ExtractedOption[],
  texts: readonly string[]
): Pick<QuizQuestion, 'answerImages' | 'imageOnlyAnswers'> {
  const pictured = options.flatMap((o, i) =>
    o.imageId
      ? [{ text: texts[i], url: o.imageId, labelled: !!o.textWithPicture }]
      : []
  );
  if (pictured.length === 0) return {};
  const imageOnly = pictured.filter((p) => !p.labelled);
  return {
    answerImages: pictured.map(({ text, url }) => ({ text, url })),
    ...(imageOnly.length
      ? { imageOnlyAnswers: imageOnly.map(({ text }) => ({ text })) }
      : {}),
  };
}

function markChoices(
  q: ExtractedQuestion,
  mark: (text: string) => string
): ExtractedQuestion {
  if (q.type !== 'MC' && q.type !== 'MA') return q;
  const part = (text: string) =>
    q.type === 'MA' ? multiAnswerPart(text) : text;
  const marked = new Map<string, string>();
  for (const o of q.options) {
    const text = part(o.text);
    const drawn = mark(text);
    marked.set(text, drawn.includes('|') ? text : drawn);
  }
  if (new Set(marked.values()).size !== marked.size) return q;
  const swap = (text: string) => marked.get(text) ?? text;
  const answer = q.correctAnswer.trim();
  return {
    ...q,
    options: q.options.map((o) => ({ ...o, text: swap(part(o.text)) })),
    correctAnswer:
      q.type === 'MA' ? answer.split('|').map(swap).join('|') : swap(answer),
  };
}

export const readerNotes = (q: ExtractedQuestion): string[] => [
  ...q.warnings,
  ...(q.type === 'Ordering' && !q.correctAnswer.trim()
    ? [
        'This looks like an ordering question, but no order was given, so it came in as a written question with the items listed.',
      ]
    : []),
];

export interface ReviewExtras {
  allQuestions: QuizQuestion[];
  untick: ReadonlyMap<string, string>;
  notes: ReadonlyMap<string, readonly string[]>;
  suggestedTargets: ReadonlyMap<string, SuggestedTarget>;
  standardCodes: ReadonlyMap<string, readonly string[]>;
  keySummary?: ExtractedQuiz['keySummary'];
  order?: QuizOrderEntry[];
  sections?: QuizSection[];
  structured?: boolean;
}

const reviewExtras = new Map<string, ReviewExtras>();

export const reviewExtrasFor = (data: QuizData): ReviewExtras | undefined =>
  reviewExtras.get(data.id);

export function extractedToQuizData(
  extracted: ExtractedQuiz,
  options: {
    title?: string;
    now?: number;
    sections?: boolean;
    standardsFromText?: ReadonlySet<string>;
    equations?: boolean;
  } = {}
): QuizData {
  const now = options.now ?? Date.now();
  const stimulusIdByText = new Map<string, string>();
  const stimuli: QuizStimulus[] = (extracted.texts ?? []).map((t) => {
    const id = crypto.randomUUID();
    stimulusIdByText.set(t.id, id);
    return {
      id,
      type: 'text',
      url: '',
      text: t.text,
      label: t.label,
      readAloudSource: 'text',
      ...(t.passage ? { passage: t.passage } : {}),
    };
  });

  const found = options.sections ? importSections(extracted.questions) : [];
  const sections: QuizSection[] = found.map((s) => ({
    id: crypto.randomUUID(),
    title: s.title,
    ...(s.directions ? { directions: s.directions } : {}),
    ...(s.chooseCount ? { chooseCount: s.chooseCount } : {}),
    ...(s.stopAfter ? { stopAfter: true } : {}),
    ...(s.notScored ? { notScored: true } : {}),
    ...(s.awardPoints ? { awardPoints: s.awardPoints } : {}),
  }));
  const opens = new Map(
    found.map((s, i) => [s.questionIndexes[0], sections[i]])
  );

  const untick = new Map<string, string>();
  const notes = new Map<string, readonly string[]>();
  const suggestedTargets = new Map<string, SuggestedTarget>();
  const standardCodes = new Map<string, readonly string[]>();
  const markMath = options.equations
    ? mathMarker(
        extracted.questions.map((q) =>
          [q.text, ...q.options.map((o) => o.text)].join('\n')
        )
      )
    : null;
  const printedNumbers = extracted.questions.some((q) => q.sourceLabel);
  const withStructure = structureFieldsFor(stimulusIdByText);
  const allQuestions = extracted.questions.map((read, index) => {
    const leadIn = opens.get(index)?.directions ? read.directionsLeadIn : '';
    const trimmed =
      leadIn && read.text.startsWith(leadIn)
        ? { ...read, text: read.text.slice(leadIn.length).trim() }
        : read;
    const known = options.standardsFromText;
    const runs = known
      ? findStandardRuns(trimmed.text).filter((r) =>
          r.codes.every((c) => known.has(normalizeStandardCode(c)))
        )
      : [];
    const q =
      runs.length > 0
        ? {
            ...trimmed,
            text: removeRuns(trimmed.text, runs),
            standardCodes: [
              ...new Set([
                ...(trimmed.standardCodes ?? []),
                ...runs.flatMap((r) => r.codes),
              ]),
            ],
          }
        : trimmed;
    const plain = toQuizQuestion(markMath ? markChoices(q, markMath) : q);
    const marked = markMath ? { ...plain, text: markMath(plain.text) } : plain;
    const built =
      printedNumbers && !marked.sourceLabel
        ? { ...marked, sourceLabel: String(read.number) }
        : marked;
    const shared = q.sharedTextId
      ? stimulusIdByText.get(q.sharedTextId)
      : undefined;
    const question = withStructure(
      q,
      shared
        ? { ...built, stimulusIds: [shared, ...(built.stimulusIds ?? [])] }
        : built
    );
    if (q.suggestUntick) untick.set(question.id, q.suggestUntick);
    const unsure = readerNotes(read);
    if (unsure.length > 0) notes.set(question.id, unsure);
    if (q.suggestedTarget) suggestedTargets.set(question.id, q.suggestedTarget);
    if (q.standardCodes?.length)
      standardCodes.set(question.id, q.standardCodes);
    return question;
  });

  const order: QuizOrderEntry[] = allQuestions.flatMap((q, index) => {
    const section = opens.get(index);
    return [
      ...(section ? [{ kind: 'section' as const, id: section.id }] : []),
      { kind: 'question' as const, id: q.id },
    ];
  });
  const questions = allQuestions.filter((q) => !untick.has(q.id));
  const placed =
    sections.length > 0
      ? sectionsForQuestions({ questions, order, sections })
      : {};
  const data: QuizData = {
    id: crypto.randomUUID(),
    title: (options.title ?? extracted.title).trim() || 'Imported Quiz',
    questions,
    ...(placed.sections
      ? { order: placed.order, sections: placed.sections }
      : {}),
    ...(stimuli.length > 0 ? { stimuli } : {}),
    createdAt: now,
    updatedAt: now,
  };
  if (reviewExtras.size >= 8) {
    reviewExtras.delete(reviewExtras.keys().next().value as string);
  }
  reviewExtras.set(data.id, {
    allQuestions,
    ...(sections.length > 0 ? { order, sections } : {}),
    ...(extracted.structured ? { structured: true } : {}),
    untick,
    notes,
    suggestedTargets,
    standardCodes,
    ...(extracted.keySummary ? { keySummary: extracted.keySummary } : {}),
  });
  return data;
}
