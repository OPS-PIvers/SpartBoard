import { questionPartLabels } from '@/utils/quizPartGroups';
import { printedSelectCount } from '@/utils/quizSelectCount';
import { notScoredQuestionIds } from './quizSectionScoring';
import { isTeacherScored } from './quizTeacherScored';
import {
  categoriesOf,
  parseCategorizeAnswer,
} from '@/functions/src/shared/quizCategorize';
import { flattenPassage } from './quizPassage';
import type { QuizData, QuizQuestion, QuizStimulus } from '@/types';
import { CHOICE_LETTERS } from './paperSheetLayout';
import {
  matchingPairs,
  paperChoiceOrder,
  seededRandom,
} from './paperSheetPlan';
import {
  attachPaperTestStimuli,
  type PaperTestResource,
  type PaperTestStimulus,
  type PaperTestStimulusFiles,
  type PrintedQuestionStimuli,
} from './paperTestStimuli';
import {
  choiceHtml,
  PAPER_TEST_STYLES,
  resourcesHtml,
  stimulusItemHtml,
  TEST_MARGINS,
} from './paperTestPrint';
import { paperPrintWords } from './paperPrintWords';
import {
  escapeHtml,
  printHtmlDocument,
  type OpenWindow,
} from './printHtmlDocument';
import { choicePicturesFor, type ChoicePicture } from './quizAnswerImages';
import { formatAnswerForDisplay } from './quizAnswerDisplay';
import {
  hasArrangedOrder,
  keepsOptionOrder,
  rowsFromQuestion,
} from './quizChoiceRows';
import { isMultiBlank, splitBlanks } from './quizFibBlanks';
import { chooseLineFor, sessionSectionsFor } from './quizSections';
import { plainMathText, plainPromptText, promptPrintHtml } from './promptMath';
import { quoteCsvCell } from './quizTargetStats';
import { downloadCsv } from './quizResultsCsv';

export type QuizExportFormat = 'pdf' | 'csv';

export interface QuizExportOptions {
  answerKey: boolean;
}

export interface QuizExportQuestion {
  id: string;
  number: number;
  partLabel?: string;
  type: QuizQuestion['type'];
  typeLabel: string;
  text: string;
  instruction?: string;
  choices: string[];
  choicePictures?: (ChoicePicture | null)[];
  terms?: string[];
  categories?: string[];
  lines?: string[];
  answer: string;
  explanation?: string;
  points: number;
  keyNote?: string;
  section?: string;
}

export type QuizExportItem =
  | {
      kind: 'section';
      title: string;
      directions?: string;
      chooseLine?: string;
    }
  | { kind: 'question'; question: QuizExportQuestion }
  | { kind: 'bank'; title: string; count: number };

const TYPE_LABELS: Record<QuizQuestion['type'], string> = {
  MC: 'Multiple choice',
  MA: 'Choose all that apply',
  FIB: 'Fill in the blank',
  Matching: 'Matching',
  Ordering: 'Ordering',
  Categorize: 'Categorize',
  'free-response': 'Free response',
};

function seededShuffle(items: readonly string[]): string[] {
  const out = [...items].sort();
  const rand = seededRandom(out.join('\u0001'));
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const lettered = (choices: readonly string[], picks: readonly string[]) =>
  choices
    .flatMap((c, i) =>
      picks.includes(c)
        ? [`${CHOICE_LETTERS[i] ?? String(i + 1)}. ${plainMathText(c)}`]
        : []
    )
    .join(', ');

function fibAnswer(q: QuizQuestion): string {
  if (q.calc) return '';
  if (isMultiBlank(q)) {
    return splitBlanks(q.correctAnswer)
      .map((part, i) => {
        const also = q.blankAlternates?.[i]?.answers ?? [];
        const accepted = [part, ...also].filter((a) => a.trim());
        return `Blank ${i + 1}: ${accepted.join(' or ')}`;
      })
      .join('; ');
  }
  return [q.correctAnswer, ...(q.alternateAnswers ?? [])]
    .filter((a) => a.trim())
    .join(' or ');
}

function fibLines(q: QuizQuestion): string[] | undefined {
  if (q.blankType === 'dropdown' && q.blankChoices?.length) {
    return q.blankChoices.map(
      (b, i) =>
        `${q.blankChoices && q.blankChoices.length > 1 ? `Blank ${i + 1}` : 'Choices'}: ${seededShuffle(b.choices).join(', ')}`
    );
  }
  if (q.blankType === 'drag' && q.wordBank?.length)
    return [`Word bank: ${seededShuffle(q.wordBank).join(', ')}`];
  return undefined;
}

export function quizExportQuestion(
  q: QuizQuestion,
  number: number,
  section?: string,
  partLabel?: string
): QuizExportQuestion {
  const base = {
    id: q.id,
    number,
    type: q.type,
    typeLabel: TYPE_LABELS[q.type] ?? q.type,
    text: q.text,
    points: q.points ?? 1,
    ...(q.explanation?.trim() ? { explanation: q.explanation.trim() } : {}),
    ...(section ? { section } : {}),
    ...(partLabel ? { partLabel } : {}),
  };
  switch (q.type) {
    case 'MC': {
      const choices = paperChoiceOrder(q);
      const pictures = choicePicturesFor(q, choices);
      return {
        ...base,
        choices,
        ...(pictures ? { choicePictures: pictures } : {}),
        answer: lettered(choices, [q.correctAnswer]),
      };
    }
    case 'MA': {
      const { selectCount } = printedSelectCount(q);
      const rows = rowsFromQuestion(q);
      const texts = rows.map((r) => r.text);
      const choices =
        keepsOptionOrder(q) || hasArrangedOrder(q)
          ? texts
          : seededShuffle(texts);
      const pictures = choicePicturesFor(q, choices);
      return {
        ...base,
        instruction: selectCount
          ? `Select ${selectCount}.`
          : 'Select all that apply.',
        choices,
        ...(pictures ? { choicePictures: pictures } : {}),
        answer: lettered(
          choices,
          rows.filter((r) => r.correct).map((r) => r.text)
        ),
      };
    }
    case 'Matching': {
      const pairs = matchingPairs(q.correctAnswer);
      const choices = seededShuffle([
        ...pairs.map(([, right]) => right),
        ...(q.matchingDistractors ?? []),
      ]);
      return {
        ...base,
        instruction: 'Match each term to a letter.',
        terms: pairs.map(([left]) => left),
        choices,
        answer: pairs
          .map(
            ([left, right], i) =>
              `${i + 1}. ${plainMathText(left)} = ${lettered(choices, [right])}`
          )
          .join('; '),
      };
    }
    case 'Ordering': {
      const items = q.correctAnswer.split('|').filter((s) => s.trim());
      const choices = seededShuffle(items);
      return {
        ...base,
        instruction: 'Put these in order.',
        choices,
        answer: plainMathText(formatAnswerForDisplay(q.correctAnswer, q.type)),
      };
    }
    case 'Categorize': {
      const pairs = parseCategorizeAnswer(q.correctAnswer);
      const categories = categoriesOf(q);
      const choices = seededShuffle(pairs.map((p) => p.card));
      const pictures = choicePicturesFor(q, choices);
      return {
        ...base,
        instruction: 'Sort these into the categories.',
        categories,
        choices,
        ...(pictures ? { choicePictures: pictures } : {}),
        answer: categories
          .map(
            (category) =>
              `${plainMathText(category)}: ${pairs
                .filter((p) => p.category === category.trim())
                .map((p) => plainMathText(p.card))
                .join(', ')}`
          )
          .join('; '),
      };
    }
    case 'FIB': {
      const lines = fibLines(q);
      return {
        ...base,
        choices: [],
        ...(lines ? { lines } : {}),
        answer: plainMathText(fibAnswer(q)),
      };
    }
    case 'free-response':
      return { ...base, choices: [], answer: '' };
  }
}

export function quizExportItems(quiz: QuizData): QuizExportItem[] {
  const byId = new Map(quiz.questions.map((q) => [q.id, q]));
  const slots = new Map((quiz.bankSlots ?? []).map((s) => [s.id, s]));
  const sections = new Map((quiz.sections ?? []).map((s) => [s.id, s]));
  const served = new Map(sessionSectionsFor(quiz).map((s) => [s.id, s]));
  const order = quiz.order?.length
    ? [...quiz.order]
    : [
        ...quiz.questions.map((q) => ({ kind: 'question' as const, id: q.id })),
        ...(quiz.bankSlots ?? []).map((s) => ({
          kind: 'slot' as const,
          id: s.id,
        })),
      ];
  const listed = new Set(order.map((e) => e.id));
  for (const q of quiz.questions)
    if (!listed.has(q.id)) order.push({ kind: 'question', id: q.id });

  const partLabels = questionPartLabels(
    order.flatMap((e) => (e.kind === 'question' ? (byId.get(e.id) ?? []) : []))
  );
  const unscored = notScoredQuestionIds({ order, sections: quiz.sections });
  const out: QuizExportItem[] = [];
  let number = 0;
  let section: string | undefined;
  for (const entry of order) {
    if (entry.kind === 'section') {
      const record = sections.get(entry.id);
      if (!record) continue;
      section = record.title;
      const live = served.get(entry.id);
      const chooseLine = live ? chooseLineFor(live) : null;
      out.push({
        kind: 'section',
        title: record.title,
        ...(record.directions?.trim()
          ? { directions: record.directions.trim() }
          : {}),
        ...(chooseLine ? { chooseLine } : {}),
      });
    } else if (entry.kind === 'question') {
      const q = byId.get(entry.id);
      if (!q) continue;
      number += 1;
      out.push({
        kind: 'question',
        question: {
          ...quizExportQuestion(q, number, section, partLabels.get(q.id)),
          ...(unscored.has(q.id)
            ? { keyNote: 'Not scored', points: 0 }
            : isTeacherScored(q)
              ? { keyNote: 'Teacher scored' }
              : {}),
        },
      });
    } else {
      const slot = slots.get(entry.id);
      if (!slot) continue;
      out.push({
        kind: 'bank',
        title: slot.bankTitle,
        count:
          slot.mode === 'random'
            ? (slot.count ?? 0)
            : (slot.questionIds?.length ?? 0),
      });
    }
  }
  return out;
}

const questionsOf = (items: readonly QuizExportItem[]) =>
  items.flatMap((i) => (i.kind === 'question' ? [i.question] : []));

function placeStimuli(
  quiz: QuizData,
  questions: readonly QuizExportQuestion[],
  files: PaperTestStimulusFiles
) {
  return attachPaperTestStimuli(
    questions.map((q) => ({ questionId: q.id, row: q.number })),
    new Map(quiz.questions.map((q) => [q.id, q])),
    quiz.stimuli ?? [],
    files
  );
}

export const bankLine = (title: string, count: number): string =>
  `${count} ${count === 1 ? 'question' : 'questions'} from the question bank "${title}". Each student gets different questions.`;

const lettersHtml = (
  choices: readonly string[],
  pictures?: readonly (ChoicePicture | null)[]
) =>
  `<ol class="c">${choices
    .map(
      (c, i) =>
        `<li><span class="letter">${CHOICE_LETTERS[i] ?? i + 1}.</span><span class="text">${choiceHtml(c, pictures?.[i])}</span></li>`
    )
    .join('')}</ol>`;

const partHtml = (q: QuizExportQuestion): string =>
  q.partLabel ? `<p class="part">${escapeHtml(q.partLabel)}</p>` : '';

function questionHtml(
  q: QuizExportQuestion,
  placed: PrintedQuestionStimuli | undefined
): string {
  const words = paperPrintWords();
  const stimuli = placed?.stimuli?.length
    ? `<div class="q-stim">${placed.stimuli.map(stimulusItemHtml).join('')}</div>`
    : '';
  const uses = placed?.resources?.length
    ? `<p class="use-res">${escapeHtml(words.useResources(placed.resources))}</p>`
    : '';
  const instruction = q.instruction
    ? `<p class="group-line">${escapeHtml(q.instruction)}</p>`
    : '';
  const lines = (q.lines ?? [])
    .map((l) => `<p class="group-line">${escapeHtml(plainMathText(l))}</p>`)
    .join('');
  const table = q.categories
    ? `<table class="cats"><tr>${q.categories
        .map((c) => `<th>${choiceHtml(c, null)}</th>`)
        .join(
          ''
        )}</tr><tr>${q.categories.map(() => '<td></td>').join('')}</tr></table>`
    : '';
  const body = q.terms
    ? `<div class="match"><ol class="c terms">${q.terms
        .map(
          (t, i) =>
            `<li><span class="letter">${i + 1}.</span><span class="text">${choiceHtml(t, null)}</span></li>`
        )
        .join('')}</ol>${lettersHtml(q.choices)}</div>`
    : q.choices.length
      ? `${lettersHtml(q.choices, q.choicePictures)}${table}`
      : '';
  const tall = placed?.stimuli?.some(
    (s) => s.kind === 'pages' || s.kind === 'image'
  )
    ? ' class="tall"'
    : '';
  return `<li${tall}><span class="num">${q.number}.</span><div>${partHtml(q)}${placed?.excerpt ?? ''}<div class="text">${promptPrintHtml(q.text)}</div>${stimuli}${uses}${instruction}${lines}${body}</div></li>`;
}

function answerKeyHtml(questions: readonly QuizExportQuestion[]): string {
  return `<div class="key"><h2>Answer key</h2><ol class="q">${questions
    .map((q) => {
      const why = q.explanation ? escapeHtml(plainMathText(q.explanation)) : '';
      const main = q.answer
        ? escapeHtml(q.answer)
        : why || `<span class="muted">${q.keyNote ?? 'No answer key'}</span>`;
      const extra = q.answer && why ? `<p class="why">${why}</p>` : '';
      return `<li><span class="num">${q.number}.</span><div>${partHtml(q)}<div class="text">${main}</div>${extra}</div></li>`;
    })
    .join('')}</ol></div>`;
}

const EXPORT_STYLES = `
  .key { break-before: page; }
  .key h2 { font-size: 13pt; margin: 0 0 4mm; }
  .key ol.q > li { margin-bottom: 3mm; }
  .key .why { margin: 1mm 0 0; font-size: 10pt; white-space: pre-wrap; }
  .key .muted { color: #555; font-style: italic; }
  .bank { margin: 0 0 4mm; font-style: italic; }
  table.cats { width: 100%; table-layout: fixed; border-collapse: collapse; margin: 2mm 0 0; break-inside: avoid; }
  table.cats th, table.cats td { border: 0.3mm solid #000; padding: 1.5mm 2mm; overflow-wrap: anywhere; }
  table.cats td { height: 35mm; }
`;

export function buildQuizExportHtml(
  quiz: QuizData,
  files: PaperTestStimulusFiles,
  options: QuizExportOptions
): string {
  const items = quizExportItems(quiz);
  const questions = questionsOf(items);
  const placed = placeStimuli(quiz, questions, files);
  const words = paperPrintWords();
  const list = items
    .map((item) => {
      if (item.kind === 'question')
        return questionHtml(
          item.question,
          placed.questions.get(item.question.id)
        );
      if (item.kind === 'bank')
        return `<li class="section"><p class="bank">${escapeHtml(bankLine(item.title, item.count))}</p></li>`;
      return `<li class="section"><h2>${escapeHtml(item.title)}</h2>${
        item.directions ? `<p>${escapeHtml(item.directions)}</p>` : ''
      }${item.chooseLine ? `<p><strong>${escapeHtml(item.chooseLine)}</strong></p>` : ''}</li>`;
    })
    .join('');
  return `<h1>${escapeHtml(quiz.title)}</h1><ol class="q">${list}</ol>${resourcesHtml(
    placed.resources,
    words
  )}${options.answerKey ? answerKeyHtml(questions) : ''}`;
}

export function printQuizExport(
  quiz: QuizData,
  files: PaperTestStimulusFiles,
  options: QuizExportOptions,
  openWindow?: OpenWindow
): void {
  const body = buildQuizExportHtml(quiz, files, options);
  printHtmlDocument(
    {
      title: quiz.title,
      styles: PAPER_TEST_STYLES + EXPORT_STYLES,
      body,
      awaitImages: body.includes('<img'),
      marginMm: TEST_MARGINS,
    },
    openWindow
  );
}

const stimulusText = (item: PaperTestStimulus): string => {
  const title = item.title ? `${item.title}: ` : '';
  switch (item.kind) {
    case 'text':
      return `${title}${item.text}`;
    case 'passage':
      return `${title}${flattenPassage(item.passage)}`;
    case 'word-bank':
      return `${title}${item.groups.map((g) => g.join(', ')).join('; ')}`;
    case 'link':
      return `${item.title}: ${item.url}`;
    case 'image':
    case 'pages':
      return title.trim();
  }
};

const choicesText = (q: QuizExportQuestion): string => {
  const letteredLines = q.choices.map((c, i) => {
    const pic = q.choicePictures?.[i];
    const label = pic?.only ? (pic.alt ?? 'Picture') : plainMathText(c);
    return `${CHOICE_LETTERS[i] ?? i + 1}. ${label}${pic ? ` (picture: ${pic.url})` : ''}`;
  });
  const terms = (q.terms ?? []).map((t, i) => `${i + 1}. ${plainMathText(t)}`);
  return [
    ...(q.instruction ? [q.instruction] : []),
    ...terms,
    ...(q.categories
      ? [`Categories: ${q.categories.map(plainMathText).join(', ')}`]
      : []),
    ...letteredLines,
    ...(q.lines ?? []).map(plainMathText),
  ].join('\n');
};

export function buildQuizExportCsv(
  quiz: QuizData,
  options: QuizExportOptions
): string {
  const items = quizExportItems(quiz);
  const questions = questionsOf(items);
  const placed = placeStimuli(quiz, questions, { images: {}, pages: {} });
  const headers = [
    'Number',
    'Section',
    'Type',
    'Question',
    'Choices',
    ...(options.answerKey ? ['Correct answer', 'Explanation'] : []),
    'Points',
    'Stimulus',
  ];
  const words = paperPrintWords();
  const rows: string[][] = questions.map((q) => {
    const p = placed.questions.get(q.id);
    const stimulus = [
      ...(p?.stimuli ?? []).map(stimulusText),
      ...(p?.resources?.length ? [words.useResources(p.resources)] : []),
    ]
      .filter(Boolean)
      .join('\n\n');
    return [
      q.partLabel ? `${q.number} ${q.partLabel}` : String(q.number),
      q.section ?? '',
      q.typeLabel,
      plainPromptText(q.text),
      choicesText(q),
      ...(options.answerKey ? [q.answer, q.explanation ?? ''] : []),
      String(q.points),
      stimulus,
    ];
  });
  const blank = (cells: Record<number, string>) =>
    headers.map((_, i) => cells[i] ?? '');
  const questionCol = headers.indexOf('Question');
  const typeCol = headers.indexOf('Type');
  const resourceRows = placed.resources.map((r: PaperTestResource) =>
    blank({
      0: words.resource(r.letter),
      [typeCol]: 'Resource',
      [questionCol]: stimulusText(r.item),
    })
  );
  const bankRows = items.flatMap((i) =>
    i.kind === 'bank'
      ? [
          blank({
            [typeCol]: 'Question bank',
            [questionCol]: bankLine(i.title, i.count),
          }),
        ]
      : []
  );
  return [headers, ...rows, ...bankRows, ...resourceRows]
    .map((line) => line.map((cell) => quoteCsvCell(cell)).join(','))
    .join('\r\n');
}

export function downloadQuizExportCsv(
  quiz: QuizData,
  options: QuizExportOptions
): void {
  downloadCsv(buildQuizExportCsv(quiz, options), quiz.title);
}

export const quizExportStimuli = (quiz: QuizData): QuizStimulus[] => {
  const used = new Set(quiz.questions.flatMap((q) => q.stimulusIds ?? []));
  return (quiz.stimuli ?? []).filter((s) => used.has(s.id));
};
