// Reads a Schoology Assessment from the `/iapi2/test-quiz` JSON its editor loads; questions are Learnosity definitions.

import type { ExtractedQuestion } from '@/utils/quizDocumentImport/types';
import { joinBlanks, splitBlanks } from '@/utils/quizFibBlanks';
import {
  importedDropdown,
  importedWordBank,
} from '@/utils/quizDocumentImport/choiceBlanks';
import { multiAnswerKey } from '@/utils/quizDocumentImport/types';
import {
  absoluteUrl,
  asOptions,
  finishRead,
  htmlContent,
  matchingKey,
  orderingKey,
  partImages,
  placeholderQuestion,
  SchoologyReadError,
  type HtmlContent,
  type SchoologyQuizSettings,
  type SchoologyRead,
} from './readResult';

export interface AssessmentInput {
  /** `GET /iapi2/test-quiz/{commonAssessmentId}`. */
  assessment: unknown;
  /** `GET /iapi2/test-quiz/{activeVersionId}/components`. */
  components: unknown;
  origin?: string;
}

/** The parts of a Learnosity question definition the readers use. */
interface LearnosityQuestion {
  type?: string;
  stimulus?: string;
  template?: string;
  options?: { label?: string; value?: string }[] | null;
  multiple_responses?: boolean;
  duplicate_responses?: boolean;
  stimulus_list?: string[];
  possible_responses?: unknown[];
  list?: string[];
  validation?: {
    valid_response?: { value?: unknown };
    alt_responses?: { value?: unknown }[];
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const at = (v: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>((o, k) => (isRecord(o) ? o[k] : undefined), v);

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => (x == null ? '' : String(x))) : [];

/** A Learnosity `{{response}}` is a blank. */
const RESPONSE = /\{\{\s*response\s*\}\}/g;

function blanksOf(
  def: LearnosityQuestion,
  origin?: string
): { content: HtmlContent; count: number } {
  const stem = [def.stimulus ?? '', def.template ?? ''].filter(Boolean);
  const content = htmlContent(stem.join('\n'), origin);
  const text = content.text.replace(RESPONSE, '___');
  return {
    content: { ...content, text },
    count: (def.template ?? '').match(RESPONSE)?.length ?? 0,
  };
}

/** Per blank: the key's answer, then each alternate response's answer. */
function acceptedPerBlank(def: LearnosityQuestion, count: number): string[][] {
  const main = strings(def.validation?.valid_response?.value);
  const alts = (def.validation?.alt_responses ?? []).map((r) =>
    strings(r.value)
  );
  return Array.from({ length: Math.max(count, main.length) }, (_, i) => [
    ...new Set(
      [main[i] ?? '', ...alts.map((a) => a[i] ?? '')]
        .map((a) => a.trim())
        .filter(Boolean)
    ),
  ]);
}

function fibFrom(
  number: number,
  def: LearnosityQuestion,
  warnings: string[],
  origin?: string
): ExtractedQuestion {
  const { content, count } = blanksOf(def, origin);
  const accepted = acceptedPerBlank(def, count);
  return {
    number,
    text: content.text,
    type: 'FIB',
    options: [],
    correctAnswer: joinBlanks(accepted.map((a) => a[0] ?? '')),
    imageIds: content.imageUrls,
    ...(accepted.some((a) => a.length > 1)
      ? {
          blankAlternates: accepted.map((a) => ({ answers: a.slice(1) })),
        }
      : {}),
    warnings,
  };
}

function mcq(
  number: number,
  def: LearnosityQuestion,
  origin?: string
): ExtractedQuestion {
  const prompt = htmlContent(def.stimulus ?? '', origin);
  const warnings: string[] = [];
  const imageIds = [...prompt.imageUrls];
  const options = (def.options ?? []).map((option, index) => {
    const content = htmlContent(option.label ?? '', origin);
    if (content.imageUrls.length > 0) {
      imageIds.push(...content.imageUrls);
      warnings.push(
        `The image in choice ${String.fromCharCode(65 + index)} was added to the question.`
      );
    }
    return {
      value: option.value ?? String(index),
      text: content.text || `Image ${String.fromCharCode(65 + index)}`,
    };
  });
  const keyed = new Set(strings(def.validation?.valid_response?.value));
  const right = options.filter((o) => keyed.has(o.value)).map((o) => o.text);
  const multi =
    right.length > 1 || (def.multiple_responses && right.length > 0);
  return {
    number,
    text: prompt.text,
    type: multi ? 'MA' : 'MC',
    options: asOptions(options.map((o) => o.text)),
    correctAnswer: multi ? multiAnswerKey(right) : (right[0] ?? ''),
    imageIds,
    warnings,
  };
}

function association(
  number: number,
  def: LearnosityQuestion,
  origin?: string
): ExtractedQuestion {
  const prompt = htmlContent(def.stimulus ?? '', origin);
  const terms = strings(def.stimulus_list).map(
    (t) => htmlContent(t, origin).text
  );
  const matches = strings(def.validation?.valid_response?.value).map(
    (m) => htmlContent(m, origin).text
  );
  const key = matchingKey(terms.map((t, i) => [t, matches[i] ?? ''] as const));
  const used = new Set(matches);
  const distractors = strings(def.possible_responses)
    .map((r) => htmlContent(r, origin).text)
    .filter((r) => r && !used.has(r));
  return {
    number,
    text: prompt.text,
    type: 'Matching',
    options: [],
    correctAnswer: key.answer,
    imageIds: prompt.imageUrls,
    ...(distractors.length > 0 ? { matchingDistractors: distractors } : {}),
    warnings: key.warnings,
  };
}

function orderlist(
  number: number,
  def: LearnosityQuestion,
  origin?: string
): ExtractedQuestion {
  const prompt = htmlContent(def.stimulus ?? '', origin);
  const list = strings(def.list).map((item) => htmlContent(item, origin).text);
  const order = (def.validation?.valid_response?.value as unknown[]) ?? [];
  const inOrder = Array.isArray(order)
    ? order.map((i) => list[Number(i)]).filter((x): x is string => !!x)
    : [];
  const keyed = inOrder.length === list.length;
  return {
    number,
    text: prompt.text,
    type: 'Ordering',
    options: asOptions(list),
    correctAnswer: keyed ? orderingKey(inOrder) : '',
    imageIds: prompt.imageUrls,
    warnings: [],
  };
}

function written(
  number: number,
  def: LearnosityQuestion,
  origin?: string
): ExtractedQuestion {
  const prompt = htmlContent(def.stimulus ?? '', origin);
  return {
    number,
    text: prompt.text,
    type: 'free-response',
    options: [],
    correctAnswer: '',
    imageIds: prompt.imageUrls,
    warnings: [],
  };
}

/** The key's answers as the plain text the choices are read to. */
function plainKey(
  def: LearnosityQuestion,
  origin?: string
): LearnosityQuestion {
  const plain = (v: unknown) =>
    strings(v).map((a) => htmlContent(a, origin).text);
  return {
    ...def,
    validation: {
      valid_response: { value: plain(def.validation?.valid_response?.value) },
      alt_responses: (def.validation?.alt_responses ?? []).map((r) => ({
        value: plain(r.value),
      })),
    },
  };
}

function withBlanks(
  question: ExtractedQuestion,
  mapped: ReturnType<typeof importedDropdown>
): ExtractedQuestion {
  return 'fields' in mapped
    ? { ...question, ...mapped.fields }
    : { ...question, warnings: [...question.warnings, mapped.warning] };
}

/** Dropdown blanks stay dropdown blanks. */
function clozedropdown(
  number: number,
  def: LearnosityQuestion,
  origin?: string
): ExtractedQuestion {
  const question = fibFrom(number, plainKey(def, origin), [], origin);
  const lists = Array.isArray(def.possible_responses)
    ? def.possible_responses.map((list) =>
        strings(list).map((c) => htmlContent(c, origin).text)
      )
    : [];
  return withBlanks(
    question,
    importedDropdown(splitBlanks(question.correctAnswer), lists)
  );
}

/** A Learnosity word bank: plain words, or the words of each group. */
function bankWords(def: LearnosityQuestion, origin?: string): string[] {
  const groups = at(def, 'group_possible_responses', 'groups');
  const words = Array.isArray(groups)
    ? groups.flatMap((g) => strings(at(g, 'responses')))
    : strings(def.possible_responses);
  return words.map((w) => htmlContent(w, origin).text);
}

/** Drag-into-the-blank questions keep their word bank. */
function clozeassociation(
  number: number,
  def: LearnosityQuestion,
  origin?: string
): ExtractedQuestion {
  const question = fibFrom(number, plainKey(def, origin), [], origin);
  return withBlanks(
    question,
    importedWordBank(
      splitBlanks(question.correctAnswer),
      bankWords(def, origin),
      def.duplicate_responses === true
    )
  );
}

type Reader = (
  number: number,
  def: LearnosityQuestion,
  origin?: string
) => ExtractedQuestion;

const READERS: Record<string, Reader> = {
  mcq,
  association,
  orderlist,
  clozetext: (n, d, o) => fibFrom(n, d, [], o),
  clozeassociation,
  clozedropdown,
  shorttext: (n, d, o) => fibFrom(n, { ...d, template: '' }, [], o),
  longtextV2: written,
  longtext: written,
  plaintext: written,
};

/** Every string in a value, at any depth. */
const allStrings = (v: unknown): string[] =>
  typeof v === 'string'
    ? [v]
    : Array.isArray(v)
      ? v.flatMap(allStrings)
      : isRecord(v)
        ? Object.values(v).flatMap(allStrings)
        : [];

const PART_NAMES: Record<string, string> = {
  association: 'matching pairs',
  orderlist: 'ordering items',
};

/** Images in the parts a reader keeps as text: matching rows, ordering items, word banks and dropdowns. */
function answerPartImages(
  def: LearnosityQuestion,
  origin?: string
): { imageUrls: string[]; warnings: string[] } {
  if (!def.type || def.type === 'mcq') return { imageUrls: [], warnings: [] };
  const parts = [
    def.stimulus_list,
    def.possible_responses,
    def.list,
    def.validation,
  ]
    .flatMap(allStrings)
    .filter((html) => /<img/i.test(html))
    .map((html) => htmlContent(html, origin));
  return partImages(parts, PART_NAMES[def.type] ?? 'answer options');
}

/** Every image a question type SpartBoard can't rebuild shows, such as the picture under a label-the-image question. */
function allImages(def: LearnosityQuestion, origin?: string): string[] {
  const urls: string[] = [];
  const walk = (v: unknown, key: string, parent: string) => {
    if (typeof v === 'string') {
      if (/<img/i.test(v)) urls.push(...htmlContent(v, origin).imageUrls);
      else if (parent === 'image' && (key === 'src' || key === 'source') && v)
        urls.push(absoluteUrl(v, origin));
      return;
    }
    if (Array.isArray(v)) v.forEach((x) => walk(x, key, parent));
    else if (isRecord(v))
      for (const [k, x] of Object.entries(v)) walk(x, k, key);
  };
  walk(def, '', '');
  return [...new Set(urls)];
}

/** Learnosity keeps one short-answer key outside any blank. */
function shortTextKey(def: LearnosityQuestion): LearnosityQuestion {
  return def.type === 'shorttext'
    ? {
        ...def,
        validation: {
          valid_response: { value: [def.validation?.valid_response?.value] },
          alt_responses: (def.validation?.alt_responses ?? []).map((r) => ({
            value: [r.value],
          })),
        },
      }
    : def;
}

function assessmentSettings(raw: unknown): SchoologyQuizSettings {
  const minutes = Number(at(raw, 'time_limit'));
  const attempts = Number(at(raw, 'attempts'));
  return {
    shuffleQuestions: !!at(raw, 'randomize_order'),
    ...(minutes > 0 ? { timeLimitMinutes: minutes } : {}),
    ...(attempts > 0 ? { attempts } : {}),
  };
}

function parseDefinition(raw: unknown): LearnosityQuestion | null {
  if (typeof raw !== 'string') return isRecord(raw) ? raw : null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function readAssessment(input: AssessmentInput): SchoologyRead {
  const quiz = at(input.assessment, 'data', 'commonAssessment');
  const components = at(input.components, 'data', 'components');
  if (!isRecord(quiz) || !Array.isArray(components)) {
    throw new SchoologyReadError(
      'Schoology sent the assessment in a shape this reader does not know.'
    );
  }
  const warnings: string[] = [];
  const unsupported: number[] = [];
  const questions: ExtractedQuestion[] = [];
  for (const component of components) {
    const version = at(
      component,
      'metadata',
      'question_domain',
      'current_version'
    );
    if (!isRecord(version)) {
      warnings.push(
        'One item on the assessment was not a question and was left out.'
      );
      continue;
    }
    const number = questions.length + 1;
    const pointsField = at(component, 'metadata', 'points');
    // Number(null) and Number('') are 0, which would make the question worth nothing.
    const pointsRaw =
      typeof pointsField === 'number' ||
      (typeof pointsField === 'string' && pointsField.trim() !== '')
        ? Number(pointsField)
        : NaN;
    const points = Number.isFinite(pointsRaw) ? pointsRaw : undefined;
    const def = parseDefinition(version.definition);
    const reader = def?.type ? READERS[def.type] : undefined;
    if (!def || !reader) {
      unsupported.push(number);
      const prompt =
        def?.stimulus ??
        (typeof version.stimulus === 'string' ? version.stimulus : '');
      const content = htmlContent(prompt, input.origin);
      const imageUrls = [
        ...new Set([
          ...content.imageUrls,
          ...(def ? allImages(def, input.origin) : []),
        ]),
      ];
      questions.push(
        placeholderQuestion(
          number,
          { ...content, imageUrls },
          def?.type ?? 'unknown',
          points
        )
      );
      continue;
    }
    const question = reader(number, shortTextKey(def), input.origin);
    const parts = answerPartImages(def, input.origin);
    const moved = parts.imageUrls.filter(
      (url) => !question.imageIds.includes(url)
    );
    if (moved.length > 0) {
      question.imageIds = [...new Set([...question.imageIds, ...moved])];
      question.warnings.push(...parts.warnings);
    }
    if (points !== undefined) question.points = points;
    if (!question.text) question.warnings.push('No question text was found.');
    questions.push(question);
  }
  if (questions.length === 0) {
    throw new SchoologyReadError('no questions were found.');
  }
  const title = typeof quiz.title === 'string' ? quiz.title.trim() : '';
  return finishRead(
    title || 'Schoology assessment',
    questions,
    unsupported,
    assessmentSettings(quiz.common_assessment_settings_domain),
    warnings
  );
}
