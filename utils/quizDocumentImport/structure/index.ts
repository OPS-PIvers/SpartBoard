import type { KeySource } from '../answerKey';
import { isExamView } from '../examView';
import { mergeAnswerKey } from '../mergeKey';
import { readKeyItems } from '../keyForms';
import { parseDocument } from '../parseQuestions';
import type {
  DocLine,
  ExtractedQuestion,
  ExtractedQuiz,
  KeySummary,
  ReaderOptions,
} from '../types';
import { applyStructure } from './apply';
import {
  applyPrintedKey,
  hasKeyedAnswer,
  hasPrintedRules,
  keyedCategoryNames,
  splitKeyLines,
  withMatchingCount,
} from './key';
import { paragraphsOf } from './passages';
import { scanTest } from './scan';

const MAX_KEY_LINE = 4000;

type ParsedTest = ReturnType<typeof parseDocument>;

function readScanned(
  lines: readonly DocLine[],
  options: ReaderOptions,
  key: readonly DocLine[]
): ParsedTest {
  const scan = scanTest(lines, keyedCategoryNames(key));
  const read = parseDocument(scan.lines, options);
  const shaped = applyStructure(scan, lines, read);
  const notes = scan.passages
    .filter((p) => p.uncertain)
    .map(
      (p) =>
        `Numbered lines 1 to ${paragraphsOf(p).length} came in as a passage. Check that none of them is a question.`
    );
  return { ...read, ...shaped, warnings: [...read.warnings, ...notes] };
}

const matchedBy = (quiz: { keySummary?: KeySummary } | null): number =>
  quiz?.keySummary?.matched ?? 0;

const answersIn = (questions: readonly ExtractedQuestion[]): number =>
  questions.filter(hasKeyedAnswer).length;

const hasLongLine = (lines: readonly DocLine[]): boolean =>
  lines.some((l) => l.text.length > MAX_KEY_LINE);

const hasOpenLists = (questions: readonly ExtractedQuestion[]): boolean =>
  questions.some(
    (q) =>
      q.type === 'Categorize' || (q.type === 'Ordering' && !q.correctAnswer)
  );

export function parseStructuredDocument(
  lines: readonly DocLine[],
  options: ReaderOptions = {}
): ParsedTest {
  if (isExamView(lines) || hasLongLine(lines)) {
    return parseDocument(lines, options);
  }
  const split = splitKeyLines(lines);
  const usual = readScanned(lines, options, split?.key ?? []);
  if (!split) return usual;
  const rules = hasPrintedRules(split.key);
  if (!rules && !hasOpenLists(usual.questions)) return usual;
  const { questions, texts, warnings } = readScanned(
    split.test,
    options,
    split.key
  );
  const keyed = applyPrintedKey(
    { title: '', questions, images: [], warnings },
    split.key,
    'document',
    options
  );
  if (!keyed || (!rules && matchedBy(keyed) < matchedBy(usual))) return usual;
  if (answersIn(keyed.questions) < answersIn(usual.questions)) return usual;
  return {
    questions: keyed.questions,
    texts,
    warnings: keyed.warnings,
    ...(keyed.keySummary ? { keySummary: keyed.keySummary } : {}),
  };
}

export function mergeKeyLines(
  quiz: ExtractedQuiz,
  lines: readonly DocLine[],
  source: KeySource,
  options: ReaderOptions
): ExtractedQuiz {
  const usual = mergeAnswerKey(
    quiz,
    readKeyItems(lines, options),
    source,
    options
  );
  if (hasLongLine(lines)) return usual;
  const rules = hasPrintedRules(lines);
  const structured =
    rules || hasOpenLists(quiz.questions)
      ? applyPrintedKey(quiz, lines, source, options)
      : null;
  if (
    structured &&
    answersIn(structured.questions) >= answersIn(usual.questions) &&
    (rules || matchedBy(structured) >= matchedBy(usual))
  ) {
    return structured;
  }
  return { ...usual, questions: usual.questions.map(withMatchingCount) };
}
