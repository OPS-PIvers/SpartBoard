import { parsePartGroups, sectionAward } from './quizSectionsChosen';
import { parseCalcSpec } from './quizCalculated';
import { categoriesOf, parseCategorizeAnswer } from './quizCategorize';
import { editorOrderPermutation, keepsOptionOrder } from './quizChoiceOrder';
import {
  entriesFor,
  keyTranslationsOf,
  localizedQuestion,
  servedByteLength,
  servedTranslations,
  type KeyTranslations,
  type PublicLayout,
  type Shuffled,
} from './subLaunchTranslations';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { randomUUID } from 'crypto';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import {
  dedupeById,
  isDriveFileId,
  toVaPublicQuestion,
  type VaKeyQuestion,
} from './videoActivityGrade';
import {
  bad,
  denied,
  requireSubLaunchEnabled,
  shortId,
  verifySubCaller,
  verifySubShare,
  type SubShareCaller,
} from './subShareAccess';
import {
  dedupeGlStepsById,
  toGlPublicStep,
  type GlKeyStep,
} from './guidedLearningPublicStep';
import { assertViewAsAllowed } from './viewAsGuard';
import { refusedClassTargets } from './verifiedClassList';
import { parseBankSlots, type BankSlot } from './quizBankDraw';
import { quizJoinCodeOwner } from './quizJoinCodeOwner';
import { STUDENT_PSEUDONYM_HMAC_SECRET } from './secrets';
import { QUIZ_READ_ALOUD_FEATURE_ID } from './quizReadAloudFeature';
import { CLASS_LIVE_SECRETS, classLive } from './supportStaff/classLive';
import {
  carryQuizSupports,
  savedReadAloudAll,
  stimulusReadAloudText,
  type CarryQuizSupportsArgs,
} from './subLaunchSupports';

const LAUNCHABLE_KINDS = [
  'quiz',
  'videoActivity',
  'guidedLearning',
  'flashcards',
] as const;
type LaunchKind = (typeof LAUNCHABLE_KINDS)[number];

const MAX_ROSTERS = 20;
export const VA_LIVE_FEATURE = 'video-activity-live';
export const VA_LIVE_LAUNCH_FEATURE = 'video-activity-live-launch';
const STIMULUS_QUOTES_FEATURE = 'quiz-stimulus-quotes';
const PASSAGE_TOOLS_FEATURE = 'quiz-passage-tools';
const INPUT_SIGNALS_FEATURE = 'input-signals';
const ANONYMOUS_JOIN_FEATURE = 'anonymous-join';
const MAX_PAYLOAD_BYTES = 700_000;

const JOINABLE_STATUSES = new Set(['waiting', 'active', 'paused']);
const CODE_ATTEMPTS = 5;
const MAX_POINTERS_PER_CODE = 20;

const ALLOWED_SESSION_FIELDS = new Set([
  'status',
  'sessionMode',
  'currentQuestionIndex',
  'startedAt',
  'endedAt',
  'autoProgressAt',
  'completenessModel',
  'handRaiseEnabled',
  'questionPhase',
  'pauseMessage',
  'periodNames',
  'attemptLimit',
  'mode',
  'openAt',
  'closeAt',
  'dueAt',
  'tabWarningsEnabled',
  'tabWarningThreshold',
  'tabAwayLimitSeconds',
  'tabAwayAutoSubmit',
  'blockCopyPaste',
  'showResultToStudent',
  'showCorrectAnswerToStudent',
  'showCorrectOnBoard',
  'speedBonusEnabled',
  'streakBonusEnabled',
  'showPodiumBetweenQuestions',
  'soundEffectsEnabled',
  'shuffleQuestions',
  'shuffleAnswerOptions',
]);

const ALLOWED_ASSIGNMENT_FIELDS = new Set([
  'className',
  'sessionMode',
  'sessionOptions',
  'teacherName',
  'periodName',
  'periodNames',
  'attemptLimit',
  'dueAt',
  'dueAtHasTime',
  'status',
  'mode',
  'openAt',
  'closeAt',
  'updatedAt',
]);

const ALLOWED_VA_SESSION_FIELDS = new Set([
  'status',
  'mode',
  'settings',
  'sessionOptions',
  'assignmentName',
  'periodNames',
  'openAt',
  'closeAt',
  'dueAt',
]);

export const vaClipFrom = (
  raw: unknown
): { start?: number; end?: number } | null => {
  if (!raw || typeof raw !== 'object') return null;
  const { start, end } = raw as Record<string, unknown>;
  const ok = (n: unknown): n is number =>
    typeof n === 'number' && Number.isFinite(n) && n >= 0;
  const clip = {
    ...(ok(start) && start > 0 ? { start } : {}),
    ...(ok(end) && (!ok(start) || end > start) ? { end } : {}),
  };
  return Object.keys(clip).length > 0 ? clip : null;
};

export const vaNotesFrom = (
  raw: unknown
): {
  id: string;
  timestamp: number;
  text: string;
  imageDriveFileId?: string;
}[] => {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (n): n is { id: string; timestamp: number; text: string } =>
        !!n &&
        typeof n === 'object' &&
        typeof (n as Record<string, unknown>).id === 'string' &&
        typeof (n as Record<string, unknown>).text === 'string' &&
        ((n as Record<string, unknown>).text as string).trim().length > 0 &&
        typeof (n as Record<string, unknown>).timestamp === 'number' &&
        Number.isFinite((n as Record<string, unknown>).timestamp) &&
        ((n as Record<string, unknown>).timestamp as number) >= 0
    )
    .slice(0, 200)
    .map((n) => ({
      id: n.id,
      timestamp: n.timestamp,
      text: n.text,
      ...(isDriveFileId((n as Record<string, unknown>).imageDriveFileId)
        ? {
            imageDriveFileId: (n as Record<string, unknown>)
              .imageDriveFileId as string,
          }
        : {}),
    }));
};

const ALLOWED_VA_ASSIGNMENT_FIELDS = new Set([
  'className',
  'status',
  'mode',
  'sessionSettings',
  'sessionOptions',
  'scoreVisibility',
  'periodNames',
  'dueAt',
  'updatedAt',
]);

const ALLOWED_GL_SESSION_FIELDS = new Set([
  'assignmentMode',
  'openAt',
  'closeAt',
  'dueAt',
]);

const ALLOWED_GL_ASSIGNMENT_FIELDS = new Set([
  'status',
  'assignmentMode',
  'openAt',
  'closeAt',
  'dueAt',
  'updatedAt',
]);

const ALLOWED_FC_SESSION_FIELDS = new Set([
  'status',
  'openAt',
  'closeAt',
  'dueAt',
]);

const ALLOWED_FC_ASSIGNMENT_FIELDS = new Set([
  'status',
  'openAt',
  'closeAt',
  'dueAt',
  'updatedAt',
]);

const ANSWER_FIELDS = [
  'correctAnswer',
  'incorrectAnswers',
  'matchingDistractors',
  'acceptableVariants',
  'alternateAnswers',
  'blankAlternates',
  'calc',
  'rubric',
  'revealedAnswers',
  'localizedFibAnswers',
  'lenientFibLocales',
];

export interface LaunchSubAssignmentInput {
  shareId: string;
  boardId: string;
  widgetId: string;
  kind: LaunchKind;
  itemId: string;
  session: Record<string, unknown>;
  assignment: Record<string, unknown>;
  rosterIds: string[];
}

export interface LaunchSubAssignmentResult {
  sessionId: string;
  code?: string;
}

export type SubLaunchCaller = SubShareCaller;

export function findAnswerField(
  value: unknown,
  depth: number = 0
): string | null {
  if (depth > 8 || value === null || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const hit = findAnswerField(entry, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (ANSWER_FIELDS.includes(key)) return key;
    const hit = findAnswerField(entry, depth + 1);
    if (hit) return hit;
  }
  return null;
}

export function pickAllowed(
  payload: Record<string, unknown>,
  allowed: Set<string>,
  label: string
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined) continue;
    if (!allowed.has(key)) bad(`${key} is not yours to set on the ${label}.`);
    out[key] = value;
  }
  return out;
}

interface KeyQuestion {
  id: string;
  type: string;
  text: string;
  timeLimit?: number;
  correctAnswer?: string;
  incorrectAnswers?: string[];
  optionOrder?: unknown;
  keepOptionOrder?: unknown;
  matchingDistractors?: string[];
  categories?: string[];
  orderingImages?: string[];
  answerImages?: { text?: unknown; url?: unknown }[];
  matchingTermImages?: { text?: unknown; url?: unknown }[];
  imageOnlyAnswers?: { text?: unknown; alt?: unknown }[];
  points?: number;
  placeholder?: string;
  minWords?: number;
  maxWords?: number;
  enforceWordLimit?: boolean;
  noSpellCheck?: boolean;
  teacherScored?: boolean;
  answerKeyboard?: unknown;
  calc?: unknown;
  stimulusIds?: string[];
  passageRef?: unknown;
  blankType?: unknown;
  blankChoices?: unknown;
  wordBank?: unknown;
  wordBankReuse?: unknown;
  promptAudio?: unknown;
  partGroup?: unknown;
  needsPartA?: unknown;
  selectCount?: unknown;
}

function publicPromptAudio(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  if (typeof a.driveFileId !== 'string' || !a.driveFileId) return null;
  return {
    driveFileId: a.driveFileId,
    durationSec: typeof a.durationSec === 'number' ? a.durationSec : 0,
    mimeType: typeof a.mimeType === 'string' ? a.mimeType : '',
    ...(typeof a.playLimit === 'number' && a.playLimit > 0
      ? { playLimit: a.playLimit }
      : {}),
  };
}

const FIB_BLANK_SEP = '\u001F';
const cleanBlankWord = (s: unknown): string =>
  typeof s === 'string' ? s.split(FIB_BLANK_SEP).join('').trim() : '';

export function publicBlankFieldsFromKey(
  q: KeyQuestion
): Record<string, unknown> {
  const answers = (q.correctAnswer ?? '').split(FIB_BLANK_SEP);
  if (q.blankType === 'dropdown') {
    const raw = Array.isArray(q.blankChoices) ? q.blankChoices : [];
    const lists = answers.map((_, i) => {
      const entry: unknown = raw[i];
      const choices =
        entry && typeof entry === 'object'
          ? (entry as { choices?: unknown }).choices
          : undefined;
      const seen = new Set<string>();
      const out: string[] = [];
      for (const c of Array.isArray(choices) ? choices : []) {
        const word = cleanBlankWord(c);
        if (!word || seen.has(word.toLowerCase())) continue;
        seen.add(word.toLowerCase());
        out.push(word);
      }
      return out;
    });
    if (lists.some((l) => l.length === 0)) return {};
    return {
      blankType: 'dropdown',
      blankChoices: lists.map((choices) => ({ choices })),
    };
  }
  if (q.blankType === 'drag') {
    const reuse = q.wordBankReuse === true;
    const seen = new Set<string>();
    const bank: string[] = [];
    const words = Array.isArray(q.wordBank) ? q.wordBank : [];
    for (const raw of words) {
      const w = cleanBlankWord(raw);
      if (!w) continue;
      if (reuse && seen.has(w.toLowerCase())) continue;
      seen.add(w.toLowerCase());
      bank.push(w);
    }
    if (bank.length === 0) return {};
    return {
      blankType: 'drag',
      wordBank: shuffled(bank),
      ...(reuse ? { wordBankReuse: true } : {}),
    };
  }
  return {};
}

export function blankCannotBeAnswered(q: KeyQuestion): boolean {
  if (q.type !== 'FIB') return false;
  const answers = (q.correctAnswer ?? '')
    .split(FIB_BLANK_SEP)
    .map(cleanBlankWord);
  const lower = (list: string[]) => list.map((w) => w.toLowerCase());
  if (q.blankType === 'dropdown') {
    const raw = Array.isArray(q.blankChoices) ? q.blankChoices : [];
    return answers.some((answer, i) => {
      const entry: unknown = raw[i];
      const choices =
        entry && typeof entry === 'object'
          ? (entry as { choices?: unknown }).choices
          : undefined;
      const list = lower(
        [
          ...new Set(Array.isArray(choices) ? choices.map(cleanBlankWord) : []),
        ].filter(Boolean)
      );
      return (
        list.length < 2 || (!!answer && !list.includes(answer.toLowerCase()))
      );
    });
  }
  if (q.blankType === 'drag') {
    const bank = lower(
      (Array.isArray(q.wordBank) ? q.wordBank : [])
        .map(cleanBlankWord)
        .filter(Boolean)
    );
    if (bank.length < 2) return true;
    const reuse = q.wordBankReuse === true;
    return lower(answers).some((answer) => {
      if (!answer) return false;
      const need = reuse
        ? 1
        : answers.filter((a) => a.toLowerCase() === answer).length;
      return bank.filter((w) => w === answer).length < need;
    });
  }
  return false;
}

function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function shuffledLayout(english: string[]): Shuffled {
  return { english, permutation: shuffled(english.map((_, i) => i)) };
}

const servedOrder = (layout: Shuffled): string[] =>
  layout.permutation.map((i) => layout.english[i]);

const ANSWER_KEYBOARDS = new Set(['math', 'es', 'fr', 'de', 'it', 'pt']);

function imagesForLabels(
  labels: string[],
  images: KeyQuestion['answerImages']
): string[] | undefined {
  if (!Array.isArray(images)) return undefined;
  const out = labels.map((label) => {
    const url = images.find(
      (img) => typeof img?.text === 'string' && img.text.trim() === label.trim()
    )?.url;
    return typeof url === 'string' && url.startsWith('https://') ? url : '';
  });
  return out.some(Boolean) ? out : undefined;
}

function publicImageOnlyAnswers(
  q: KeyQuestion,
  base: Record<string, unknown>
): { text: string; alt?: string }[] | undefined {
  if (!Array.isArray(q.imageOnlyAnswers)) return undefined;
  const pairs: [unknown, unknown][] = [
    [base.choices, base.choiceImages],
    [base.matchingLeft, base.matchingLeftImages],
    [base.matchingRight, base.matchingRightImages],
    [base.orderingItems, base.orderingImages],
    [base.categoryCards, base.categoryCardImages],
  ];
  const shown = (text: string) =>
    pairs.some(
      ([labels, images]) =>
        Array.isArray(labels) &&
        Array.isArray(images) &&
        labels.some(
          (label, i) =>
            typeof label === 'string' &&
            label.trim() === text &&
            typeof images[i] === 'string' &&
            images[i] !== ''
        )
    );
  const out: { text: string; alt?: string }[] = [];
  for (const entry of q.imageOnlyAnswers) {
    if (typeof entry?.text !== 'string' || !shown(entry.text.trim())) continue;
    out.push(
      typeof entry.alt === 'string' && entry.alt.trim()
        ? { text: entry.text, alt: entry.alt.trim() }
        : { text: entry.text }
    );
  }
  out.sort((a, b) => (a.text < b.text ? -1 : a.text > b.text ? 1 : 0));
  return out.length > 0 ? out : undefined;
}

export function publicQuestionFromKey(
  q: KeyQuestion,
  translations: KeyTranslations = {}
): Record<string, unknown> {
  const layout: PublicLayout = {};
  const base: Record<string, unknown> = {
    id: q.id,
    type: q.type,
    text: q.text,
    timeLimit: typeof q.timeLimit === 'number' ? q.timeLimit : 30,
  };
  const promptAudio = publicPromptAudio(q.promptAudio);
  if (promptAudio) base.promptAudio = promptAudio;
  if (keepsOptionOrder(q)) base.keepOptionOrder = true;
  if (typeof q.partGroup === 'string' && q.partGroup) {
    base.partGroup = q.partGroup;
    if (q.needsPartA === true) base.needsPartA = true;
  }
  if (q.type === 'MC') {
    const english = [q.correctAnswer ?? '', ...(q.incorrectAnswers ?? [])];
    const options = english.filter(Boolean);
    layout.choices = keepsOptionOrder(q)
      ? { english: options, permutation: editorOrderPermutation(q, options) }
      : shuffledLayout(options);
    const choices = servedOrder(layout.choices);
    base.choices = choices;
    const images = imagesForLabels(choices, q.answerImages);
    if (images) base.choiceImages = images;
  } else if (q.type === 'MA') {
    const nonBlank = (s: string) => s.trim().length > 0;
    const options = [
      ...(q.correctAnswer ?? '').split('|').filter(nonBlank),
      ...(q.incorrectAnswers ?? []).filter((s) => !!s && nonBlank(s)),
    ];
    layout.choices = keepsOptionOrder(q)
      ? { english: options, permutation: editorOrderPermutation(q, options) }
      : shuffledLayout(options);
    layout.multiAnswer = true;
    const choices = servedOrder(layout.choices);
    base.choices = choices;
    const images = imagesForLabels(choices, q.answerImages);
    if (images) base.choiceImages = images;
    if (
      typeof q.selectCount === 'number' &&
      Number.isInteger(q.selectCount) &&
      q.selectCount >= 1 &&
      q.selectCount <= choices.length
    )
      base.selectCount = q.selectCount;
  } else if (q.type === 'Matching') {
    const pairs = (q.correctAnswer ?? '').split('|').map((p) => {
      const sep = p.indexOf(':');
      return sep < 0
        ? { left: p, right: '' }
        : { left: p.slice(0, sep), right: p.slice(sep + 1) };
    });
    const left = pairs.map((p) => p.left);
    base.matchingLeft = left;
    layout.matchingLeft = left;
    layout.matchingRight = shuffledLayout([
      ...pairs.map((p) => p.right),
      ...(q.matchingDistractors ?? []).filter(Boolean),
    ]);
    const right = servedOrder(layout.matchingRight);
    base.matchingRight = right;
    const leftImages = imagesForLabels(left, q.matchingTermImages);
    if (leftImages) base.matchingLeftImages = leftImages;
    const rightImages = imagesForLabels(right, q.answerImages);
    if (rightImages) base.matchingRightImages = rightImages;
  } else if (q.type === 'Categorize') {
    layout.categoryCards = shuffledLayout(
      parseCategorizeAnswer(q.correctAnswer ?? '').map((p) => p.card)
    );
    const cards = servedOrder(layout.categoryCards);
    base.categories = categoriesOf(q).map((c) => c.trim());
    layout.categories = base.categories as string[];
    base.categoryCards = cards;
    const images = imagesForLabels(cards, q.answerImages);
    if (images) base.categoryCardImages = images;
  } else if (q.type === 'Ordering') {
    const items = (q.correctAnswer ?? '').split('|');
    layout.orderingItems = shuffledLayout(items);
    const order = layout.orderingItems.permutation;
    base.orderingItems = servedOrder(layout.orderingItems);
    const rawImages = Array.isArray(q.orderingImages) ? q.orderingImages : [];
    const images = order.map((i) => {
      const url: unknown = rawImages[i];
      return typeof url === 'string' && url.startsWith('https://') ? url : '';
    });
    if (images.some(Boolean)) base.orderingImages = images;
  } else if (q.type === 'free-response' && q.teacherScored === true) {
    base.teacherScored = true;
    if (q.points && q.points > 0) base.points = q.points;
  } else if (q.type === 'free-response') {
    if (q.placeholder) base.placeholder = q.placeholder;
    if (q.minWords && q.minWords > 0) base.minWords = q.minWords;
    if (q.maxWords && q.maxWords > 0) base.maxWords = q.maxWords;
    if (q.enforceWordLimit && (base.minWords || base.maxWords)) {
      base.enforceWordLimit = true;
    }
    if (q.noSpellCheck === true) base.noSpellCheck = true;
    if (q.points && q.points > 0) base.points = q.points;
    layout.placeholder = !!base.placeholder;
  }
  if (
    (q.type === 'FIB' ||
      (q.type === 'free-response' && q.teacherScored !== true)) &&
    typeof q.answerKeyboard === 'string' &&
    ANSWER_KEYBOARDS.has(q.answerKeyboard)
  )
    base.answerKeyboard = q.answerKeyboard;
  const calc = q.type === 'FIB' ? parseCalcSpec(q.calc) : undefined;
  if (calc) {
    base.calcVariables = calc.variables;
    base.calcSeed = calc.seed;
  }
  if (q.type === 'FIB') {
    const blanks = (q.correctAnswer ?? '').split(FIB_BLANK_SEP).length;
    if (blanks >= 2) base.blankCount = blanks;
    Object.assign(base, publicBlankFieldsFromKey(q));
  }
  const imageOnly = publicImageOnlyAnswers(q, base);
  if (imageOnly) base.imageOnlyAnswers = imageOnly;
  if (q.stimulusIds?.length) base.stimulusIds = [...q.stimulusIds];
  if (q.passageRef) base.passageRef = q.passageRef;
  const localized = localizedQuestion(entriesFor(translations, q.id), layout);
  if (localized) base.localized = localized;
  return base;
}

export function publicQuestionsFromKey(
  keyQuestions: unknown,
  translations: KeyTranslations = {}
): Record<string, unknown>[] {
  if (!Array.isArray(keyQuestions) || keyQuestions.length === 0) {
    denied('The shared quiz has no questions.');
  }
  const seen = new Set<string>();
  const out: Record<string, unknown>[] = [];
  for (const raw of keyQuestions) {
    if (!raw || typeof raw !== 'object') continue;
    const q = raw as KeyQuestion;
    if (typeof q.id !== 'string' || !q.id || seen.has(q.id)) continue;
    if (typeof q.type !== 'string' || typeof q.text !== 'string') continue;
    seen.add(q.id);
    if (blankCannotBeAnswered(q))
      denied(`Question ${out.length + 1} has a blank that cannot be answered.`);
    out.push(publicQuestionFromKey(q, translations));
  }
  if (out.length === 0) denied('The shared quiz has no usable questions.');
  return out;
}

export function sessionBankSlotsFromKey(
  raw: unknown,
  publicQuestions: readonly Record<string, unknown>[]
): BankSlot[] {
  const known = new Set(publicQuestions.map((q) => q.id));
  const claimed = new Set<string>();
  return parseBankSlots(raw).flatMap((slot) => {
    const poolQuestionIds = [...new Set(slot.poolQuestionIds)].filter(
      (id) => known.has(id) && !claimed.has(id)
    );
    for (const id of poolQuestionIds) claimed.add(id);
    const count = Math.min(slot.count, poolQuestionIds.length);
    return count > 0 ? [{ ...slot, count, poolQuestionIds }] : [];
  });
}

export function sessionSectionsFromKey(
  raw: unknown,
  publicQuestions: readonly Record<string, unknown>[]
): Record<string, unknown>[] {
  if (!Array.isArray(raw)) return [];
  const known = new Set(publicQuestions.map((q) => q.id));
  const claimed = new Set<unknown>();
  const out: Record<string, unknown>[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const s = entry as Record<string, unknown>;
    if (typeof s.id !== 'string' || !s.id || typeof s.title !== 'string')
      continue;
    const ids = Array.isArray(s.questionIds)
      ? s.questionIds.filter(
          (id): id is string =>
            typeof id === 'string' && known.has(id) && !claimed.has(id)
        )
      : [];
    const unique = [...new Set(ids)];
    if (unique.length === 0) continue;
    for (const id of unique) claimed.add(id);
    const count = s.chooseCount;
    const award = sectionAward({
      notScored: s.notScored === true,
      awardPoints:
        typeof s.awardPoints === 'number' ? s.awardPoints : undefined,
    });
    out.push({
      id: s.id,
      title: s.title,
      ...(typeof s.directions === 'string' && s.directions
        ? { directions: s.directions }
        : {}),
      ...(typeof count === 'number' && Number.isInteger(count) && count > 0
        ? { chooseCount: count }
        : {}),
      ...(s.keepOrder === true ? { keepOrder: true } : {}),
      ...(s.notScored === true ? { notScored: true } : {}),
      ...(award > 0 ? { awardPoints: award } : {}),
      ...parsePartGroups(s.partGroups, unique),
      questionIds: unique,
    });
  }
  return out;
}

export function vaQuestionsFromKey(keyQuestions: unknown): {
  key: VaKeyQuestion[];
  publicQuestions: Record<string, unknown>[];
} {
  if (!Array.isArray(keyQuestions) || keyQuestions.length === 0) {
    denied('The shared video activity has no questions.');
  }
  const usable = keyQuestions.filter(
    (q): q is VaKeyQuestion =>
      !!q &&
      typeof q === 'object' &&
      typeof (q as VaKeyQuestion).id === 'string' &&
      !!(q as VaKeyQuestion).id
  );
  const key = dedupeById(usable);
  if (key.length === 0) {
    denied('The shared video activity has no usable questions.');
  }
  return {
    key,
    publicQuestions: key.map(
      (q) => toVaPublicQuestion(q) as unknown as Record<string, unknown>
    ),
  };
}

const GL_MODES = new Set(['structured', 'guided', 'explore']);

interface GlKeySet {
  id?: unknown;
  title?: unknown;
  mode?: unknown;
  imageUrls?: unknown;
  imageKinds?: unknown;
  videoTrims?: unknown;
  steps?: unknown;
  schemaVersion?: unknown;
  hotspotPulse?: unknown;
  imageTransition?: unknown;
  welcomeEnabled?: unknown;
  welcomeMessage?: unknown;
  welcomeImageUrl?: unknown;
  welcomeImageAlt?: unknown;
  watchPace?: unknown;
}

export function glPublicStepsFromKey(
  steps: unknown
): Record<string, unknown>[] {
  if (!Array.isArray(steps) || steps.length === 0) {
    denied('The shared guided activity has no steps.');
  }
  const usable = steps.filter(
    (s): s is GlKeyStep =>
      !!s &&
      typeof s === 'object' &&
      typeof (s as GlKeyStep).id === 'string' &&
      !!(s as GlKeyStep).id
  );
  const out = dedupeGlStepsById(usable).map(toGlPublicStep);
  if (out.length === 0) {
    denied('The shared guided activity has no usable steps.');
  }
  return out;
}

export function glSessionPresentation(set: GlKeySet): Record<string, unknown> {
  const imageUrls = Array.isArray(set.imageUrls) ? set.imageUrls : [];
  const kinds = Array.isArray(set.imageKinds) ? set.imageKinds : null;
  const trims = Array.isArray(set.videoTrims) ? set.videoTrims : null;
  const message =
    typeof set.welcomeMessage === 'string' && set.welcomeMessage.trim()
      ? set.welcomeMessage
      : '';
  const image =
    typeof set.welcomeImageUrl === 'string' && set.welcomeImageUrl
      ? set.welcomeImageUrl
      : '';
  const alt =
    typeof set.welcomeImageAlt === 'string' && set.welcomeImageAlt.trim()
      ? set.welcomeImageAlt
      : '';
  const welcome =
    set.welcomeEnabled === true && (message || image)
      ? {
          welcomeEnabled: true,
          ...(message ? { welcomeMessage: message } : {}),
          ...(image
            ? {
                welcomeImageUrl: image,
                ...(alt ? { welcomeImageAlt: alt } : {}),
              }
            : {}),
        }
      : {};
  return {
    imageUrls,
    ...(kinds?.some((k) => k === 'video')
      ? { imageKinds: kinds.slice(0, imageUrls.length) }
      : {}),
    ...(trims?.some(Boolean)
      ? { videoTrims: trims.slice(0, imageUrls.length) }
      : {}),
    ...(typeof set.schemaVersion === 'number'
      ? { schemaVersion: set.schemaVersion }
      : {}),
    ...(typeof set.hotspotPulse === 'string' &&
    set.hotspotPulse !== 'consistent'
      ? { hotspotPulse: set.hotspotPulse }
      : {}),
    ...(typeof set.imageTransition === 'string' &&
    set.imageTransition !== 'none'
      ? { imageTransition: set.imageTransition }
      : {}),
    ...welcome,
    ...(set.watchPace === 'calm' ? { watchPace: set.watchPace } : {}),
  };
}

interface FcCard {
  id: string;
  term: string;
  definition: string;
  termImageUrl?: string;
  definitionImageUrl?: string;
}

const isCardImageUrl = (url: unknown): url is string =>
  typeof url === 'string' &&
  /^https:\/\/lh3\.googleusercontent\.com\/d\/[\w-]{10,200}$/u.test(url);

export function fcCardsFromBundle(cards: unknown): FcCard[] {
  if (!Array.isArray(cards) || cards.length === 0) {
    denied('The shared flashcard set has no cards.');
  }
  const seen = new Set<string>();
  const out: FcCard[] = [];
  for (const raw of cards) {
    if (!raw || typeof raw !== 'object') continue;
    const card = raw as Partial<FcCard>;
    if (typeof card.id !== 'string' || !card.id || seen.has(card.id)) continue;
    if (typeof card.term !== 'string') continue;
    if (typeof card.definition !== 'string') continue;
    seen.add(card.id);
    out.push({
      id: card.id,
      term: card.term,
      definition: card.definition,
      ...(isCardImageUrl(card.termImageUrl)
        ? { termImageUrl: card.termImageUrl }
        : {}),
      ...(isCardImageUrl(card.definitionImageUrl)
        ? { definitionImageUrl: card.definitionImageUrl }
        : {}),
    });
  }
  if (out.length === 0) {
    denied('The shared flashcard set has no usable cards.');
  }
  return out;
}

export interface SubLaunchTargeting {
  classIds: string[];
  classPeriodByClassId: Record<string, string>;
}

export async function resolveTargeting(
  db: admin.firestore.Firestore,
  hostUid: string,
  sharedRosters: unknown,
  picked: string[]
): Promise<SubLaunchTargeting> {
  const shared = new Set(
    (Array.isArray(sharedRosters) ? sharedRosters : [])
      .map((r) =>
        r && typeof r === 'object' ? (r as { id?: unknown }).id : undefined
      )
      .filter((id): id is string => typeof id === 'string' && !id.includes('/'))
  );
  for (const id of picked) {
    if (!shared.has(id)) denied('That class is not one the share covers.');
  }
  const snaps = await Promise.all(
    picked.map((id) => db.doc(`users/${hostUid}/rosters/${id}`).get())
  );
  const classIds: string[] = [];
  const classPeriodByClassId: Record<string, string> = {};
  for (const snap of snaps) {
    const data = snap.data();
    if (!data) continue;
    const classId: unknown = data.classlinkClassId ?? data.testClassId;
    if (typeof classId !== 'string' || !classId) continue;
    if (classIds.includes(classId)) continue;
    classIds.push(classId);
    if (typeof data.name === 'string' && data.name) {
      classPeriodByClassId[classId] = data.name;
    }
  }
  const unverified = new Set(await refusedClassTargets(db, hostUid, classIds));
  const kept = classIds.filter((id) => !unverified.has(id));
  for (const id of unverified) delete classPeriodByClassId[id];
  if (kept.length === 0) {
    denied('Those rosters have no class a student can sign in to.');
  }
  return { classIds: kept, classPeriodByClassId };
}

export async function allocateJoinCode(
  db: admin.firestore.Firestore,
  newCode: () => string
): Promise<string> {
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
    const candidate = newCode();
    if ((await quizJoinCodeOwner(db, candidate)) !== null) continue;
    const pointers = await db
      .collection('quiz_join_codes')
      .doc(candidate)
      .collection('sessions')
      .limit(MAX_POINTERS_PER_CODE)
      .get();
    if (pointers.empty) return candidate;
    const sessions = await Promise.all(
      pointers.docs.map((d) => db.doc(`quiz_sessions/${d.id}`).get())
    );
    const live = sessions.some((snap) => {
      const status: unknown = snap.data()?.status;
      return typeof status === 'string' && JOINABLE_STATUSES.has(status);
    });
    if (!live) return candidate;
  }
  return newCode();
}

function approxBytes(value: unknown): number {
  return JSON.stringify(value ?? null).length;
}

export interface SubLaunchDeps {
  now: () => number;
  newId: () => string;
  newCode: () => string;
  hostHasFeature: (
    db: admin.firestore.Firestore,
    hostUid: string,
    featureId: string
  ) => Promise<boolean>;
  hostAllowsAnonymousJoin: (
    db: admin.firestore.Firestore,
    hostUid: string,
    rosterIds: readonly string[]
  ) => Promise<boolean>;
  hostOrgId?: (hostUid: string) => Promise<string>;
  carryQuizSupports?: (
    db: admin.firestore.Firestore,
    args: CarryQuizSupportsArgs
  ) => Promise<void>;
}

function randomJoinCode(): string {
  return Math.random()
    .toString(36)
    .substring(2, 8)
    .toUpperCase()
    .padEnd(6, '0');
}

async function verifiedHostEmail(hostUid: string): Promise<string | null> {
  return (
    admin
      .auth()
      .getUser(hostUid)
      // An unverified email must never match admins/{email} or a beta list.
      .then((u) => (u.emailVerified ? (u.email ?? null) : null))
      .catch(() => null)
  );
}

async function liveHostHasFeature(
  db: admin.firestore.Firestore,
  hostUid: string,
  featureId: string
): Promise<boolean> {
  const email = await verifiedHostEmail(hostUid);
  const { isGlobalFeatureGranted } = await import('./featureGrant');
  return isGlobalFeatureGranted(db, featureId, email, hostUid).catch(
    () => false
  );
}

async function liveHostOrgId(hostUid: string): Promise<string> {
  try {
    const orgId: unknown = (await admin.auth().getUser(hostUid)).customClaims
      ?.orgId;
    return typeof orgId === 'string' ? orgId : '';
  } catch {
    return '';
  }
}

async function liveHostAllowsAnonymousJoin(
  db: admin.firestore.Firestore,
  hostUid: string,
  rosterIds: readonly string[]
): Promise<boolean> {
  const unavailable = () =>
    new HttpsError('unavailable', 'Could not start this activity. Try again.');
  try {
    const snap = await db
      .collection('global_permissions')
      .doc(ANONYMOUS_JOIN_FEATURE)
      .get();
    if (!snap.exists) return true;
    const host = await admin.auth().getUser(hostUid);
    const email = host.emailVerified ? (host.email ?? null) : null;
    const { isGlobalFeatureGranted } = await import('./featureGrant');
    if (
      !(await isGlobalFeatureGranted(
        db,
        ANONYMOUS_JOIN_FEATURE,
        email,
        hostUid
      ))
    )
      return false;
    const { classBuildingsAllowJoinCodes } =
      await import('./anonymousJoinBuildings');
    return await classBuildingsAllowJoinCodes(
      db,
      hostUid,
      rosterIds,
      snap.data()?.buildings
    );
  } catch {
    throw unavailable();
  }
}

export const SUB_LAUNCH_READ_ALOUD_DEADLINE_MS = 15_000;

async function liveCarryQuizSupports(
  db: admin.firestore.Firestore,
  args: CarryQuizSupportsArgs
): Promise<void> {
  try {
    const hmacSecret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    if (!hmacSecret) return;
    const [{ handleSetAssignmentTargets }, readAloud] = await Promise.all([
      import('./studentAssignmentTargets'),
      import('./quizReadAloud'),
    ]);
    await carryQuizSupports(db, args, {
      hmacSecret,
      setTargets: handleSetAssignmentTargets,
      isLive: classLive(db),
      prepareReadAloud: (sessionId, hostUid) =>
        readAloud.prepareReadAloudAfterTargets(
          sessionId,
          hostUid,
          [],
          SUB_LAUNCH_READ_ALOUD_DEADLINE_MS
        ),
    });
  } catch (err: unknown) {
    console.error('[subLaunch] supports were not carried', {
      sessionId: args.sessionId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export const liveSubLaunchDeps: SubLaunchDeps = {
  now: () => Date.now(),
  newId: () => randomUUID(),
  newCode: randomJoinCode,
  hostHasFeature: liveHostHasFeature,
  hostAllowsAnonymousJoin: liveHostAllowsAnonymousJoin,
  hostOrgId: liveHostOrgId,
  carryQuizSupports: liveCarryQuizSupports,
};

interface VaLaunchArgs {
  db: admin.firestore.Firestore;
  hostUid: string;
  itemId: string;
  keyData: admin.firestore.DocumentData | undefined;
  rawSession: unknown;
  rawAssignment: unknown;
  targeting: SubLaunchTargeting;
  pickedRosters: string[];
  sessionId: string;
  now: number;
  stamp: Record<string, unknown>;
  hostHasLiveLaunch: () => Promise<boolean>;
}

export function liveVaSessionFields(
  sessionOptions: unknown,
  now: number
): Record<string, unknown> {
  const options =
    sessionOptions && typeof sessionOptions === 'object'
      ? (sessionOptions as Record<string, unknown>)
      : {};
  return {
    sessionMode: 'teacher',
    status: 'waiting',
    settings: {
      autoPlay: false,
      requireCorrectAnswer: false,
      allowSkipping: true,
    },
    sessionOptions: {
      ...options,
      rewindOnIncorrectSeconds: 0,
      pointPenaltyOnIncorrect: 0,
      attemptLimit: 1,
    },
    live: {
      currentQuestionId: null,
      questionPhase: 'closed',
      resultsShown: false,
      answerRevealed: false,
      askedQuestionIds: [],
      skippedQuestionIds: [],
      playheadSeconds: 0,
      updatedAt: now,
    },
  };
}

function vaPacing(
  rawSession: Record<string, unknown>,
  rawAssignment: Record<string, unknown>
): {
  live: boolean;
  session: Record<string, unknown>;
  assignment: Record<string, unknown>;
} {
  const { sessionMode, ...session } = rawSession;
  const { sessionMode: assignmentMode, ...assignment } = rawAssignment;
  if (
    sessionMode !== undefined &&
    sessionMode !== 'student' &&
    sessionMode !== 'teacher'
  ) {
    bad('sessionMode must be student or teacher.');
  }
  if (assignmentMode !== undefined && assignmentMode !== sessionMode) {
    bad('The assignment pacing must match the session.');
  }
  return { live: sessionMode === 'teacher', session, assignment };
}

async function launchVideoActivity(
  args: VaLaunchArgs
): Promise<LaunchSubAssignmentResult> {
  const { db, hostUid, itemId, keyData, targeting, sessionId, now, stamp } =
    args;
  const payload = keyData?.payload as
    | {
        activity?: {
          id?: string;
          title?: string;
          youtubeUrl?: string;
          clip?: unknown;
          notes?: unknown;
          questions?: unknown;
        };
      }
    | undefined;
  const activity = payload?.activity;
  if (!keyData || !activity) {
    denied('The teacher did not leave this activity for a substitute.');
  }
  if (activity.id !== itemId) denied('That activity does not match the share.');

  const pacing = vaPacing(
    args.rawSession as Record<string, unknown>,
    args.rawAssignment as Record<string, unknown>
  );
  const session = pickAllowed(
    pacing.session,
    ALLOWED_VA_SESSION_FIELDS,
    'session'
  );
  const assignment = pickAllowed(
    pacing.assignment,
    ALLOWED_VA_ASSIGNMENT_FIELDS,
    'assignment'
  );
  const answerField = findAnswerField(session) ?? findAnswerField(assignment);
  if (answerField) bad(`${answerField} must not reach a student session.`);

  const activitySnap = await db
    .doc(`users/${hostUid}/video_activities/${itemId}`)
    .get();
  const activityDriveFileId: unknown = activitySnap.data()?.driveFileId;
  if (typeof activityDriveFileId !== 'string' || !activityDriveFileId) {
    denied('That activity is no longer in the teacher’s library.');
  }

  const youtubeUrl =
    typeof activity.youtubeUrl === 'string' ? activity.youtubeUrl : '';
  if (!youtubeUrl) denied('The shared video activity has no video.');
  const activityTitle =
    typeof activity.title === 'string' && activity.title
      ? activity.title
      : 'Video activity';
  const { key, publicQuestions } = vaQuestionsFromKey(activity.questions);
  const clip = vaClipFrom(activity.clip);
  const notes = vaNotesFrom(activity.notes);
  if (pacing.live && !(await args.hostHasLiveLaunch())) {
    denied('Live mode is not on for this teacher.');
  }

  const batch = db.batch();
  batch.set(db.doc(`video_activity_sessions/${sessionId}`), {
    ...session,
    ...stamp,
    ...targeting,
    ...(pacing.live ? liveVaSessionFields(session.sessionOptions, now) : {}),
    classId: targeting.classIds[0],
    rosterIds: args.pickedRosters,
    id: sessionId,
    activityId: itemId,
    activityTitle,
    youtubeUrl,
    ...(clip ? { clip } : {}),
    ...(notes.length > 0 ? { notes } : {}),
    questions: [],
    publicQuestions,
    allowedPins: [],
    createdAt: now,
  });
  batch.set(db.doc(`video_activity_sessions/${sessionId}/key/answers`), {
    questions: key,
  });
  batch.set(
    db.doc(`users/${hostUid}/video_activity_assignments/${sessionId}`),
    {
      ...assignment,
      ...stamp,
      ...targeting,
      ...(pacing.live ? { sessionMode: 'teacher' } : {}),
      classId: targeting.classIds[0],
      rosterIds: args.pickedRosters,
      id: sessionId,
      activityId: itemId,
      activityTitle,
      activityDriveFileId,
      createdAt: now,
      updatedAt: now,
    }
  );
  await batch.commit();

  return { sessionId };
}

interface GlLaunchArgs {
  db: admin.firestore.Firestore;
  hostUid: string;
  itemId: string;
  keyData: admin.firestore.DocumentData | undefined;
  rawSession: unknown;
  rawAssignment: unknown;
  targeting: SubLaunchTargeting;
  pickedRosters: string[];
  sessionId: string;
  now: number;
  stamp: Record<string, unknown>;
}

async function launchGuidedLearning(
  args: GlLaunchArgs
): Promise<LaunchSubAssignmentResult> {
  const { hostUid, itemId, keyData, targeting, sessionId, now, stamp } = args;
  const set = (keyData?.payload as { set?: GlKeySet } | undefined)?.set;
  if (!keyData || !set) {
    denied('The teacher did not leave this activity for a substitute.');
  }
  if (set.id !== itemId) denied('That activity does not match the share.');

  const session = pickAllowed(
    args.rawSession as Record<string, unknown>,
    ALLOWED_GL_SESSION_FIELDS,
    'session'
  );
  const assignment = pickAllowed(
    args.rawAssignment as Record<string, unknown>,
    ALLOWED_GL_ASSIGNMENT_FIELDS,
    'assignment'
  );
  const answerField = findAnswerField(session) ?? findAnswerField(assignment);
  if (answerField) bad(`${answerField} must not reach a student session.`);

  const setSnap = await args.db
    .doc(`users/${hostUid}/guided_learning/${itemId}`)
    .get();
  if (!setSnap.exists) {
    denied('That activity is no longer in the teacher’s library.');
  }

  const setTitle =
    typeof set.title === 'string' && set.title ? set.title : 'Guided activity';
  const publicSteps = glPublicStepsFromKey(set.steps);
  const periodNames = Array.from(
    new Set(Object.values(targeting.classPeriodByClassId))
  );

  const sessionDoc = {
    ...session,
    ...glSessionPresentation(set),
    ...stamp,
    classIds: targeting.classIds,
    classId: targeting.classIds[0],
    ...(periodNames.length > 0 ? { periodNames } : {}),
    rosterIds: args.pickedRosters,
    id: sessionId,
    title: setTitle,
    mode: GL_MODES.has(String(set.mode)) ? set.mode : 'guided',
    publicSteps,
    createdAt: now,
  };
  if (approxBytes(sessionDoc) > MAX_PAYLOAD_BYTES) {
    denied('That guided activity is too large to start from a share.');
  }

  const batch = args.db.batch();
  batch.set(args.db.doc(`guided_learning_sessions/${sessionId}`), sessionDoc);
  batch.set(
    args.db.doc(`users/${hostUid}/guided_learning_assignments/${sessionId}`),
    {
      ...assignment,
      ...stamp,
      rosterIds: args.pickedRosters,
      id: sessionId,
      sessionId,
      setId: itemId,
      setTitle,
      source: 'personal',
      targetMode: 'class',
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    }
  );
  await batch.commit();

  return { sessionId };
}

interface FcLaunchArgs {
  db: admin.firestore.Firestore;
  hostUid: string;
  itemId: string;
  bundle: admin.firestore.DocumentData | undefined;
  rawSession: unknown;
  rawAssignment: unknown;
  targeting: SubLaunchTargeting;
  pickedRosters: string[];
  sessionId: string;
  now: number;
  stamp: Record<string, unknown>;
}

async function launchFlashcards(
  args: FcLaunchArgs
): Promise<LaunchSubAssignmentResult> {
  const { hostUid, itemId, bundle, targeting, sessionId, now, stamp } = args;
  const set = (
    bundle?.payload as
      | {
          set?: {
            id?: unknown;
            title?: unknown;
            termLanguage?: unknown;
            definitionLanguage?: unknown;
            cards?: unknown;
          };
        }
      | undefined
  )?.set;
  if (!bundle || !set) {
    denied('The teacher did not leave this activity for a substitute.');
  }
  if (set.id !== itemId) denied('That activity does not match the share.');

  const session = pickAllowed(
    args.rawSession as Record<string, unknown>,
    ALLOWED_FC_SESSION_FIELDS,
    'session'
  );
  const assignment = pickAllowed(
    args.rawAssignment as Record<string, unknown>,
    ALLOWED_FC_ASSIGNMENT_FIELDS,
    'assignment'
  );
  const answerField = findAnswerField(session) ?? findAnswerField(assignment);
  if (answerField) bad(`${answerField} must not reach a student session.`);

  const setSnap = await args.db
    .doc(`users/${hostUid}/flashcard_sets/${itemId}`)
    .get();
  if (!setSnap.exists) {
    denied('That set is no longer in the teacher’s library.');
  }

  const setTitle =
    typeof set.title === 'string' && set.title ? set.title : 'Flashcards';
  const cards = fcCardsFromBundle(set.cards);
  const periodNames = Array.from(
    new Set(Object.values(targeting.classPeriodByClassId))
  );
  const kind = 'study';

  const sessionDoc = {
    ...session,
    ...stamp,
    id: sessionId,
    setId: itemId,
    title: setTitle,
    kind,
    termLanguage:
      typeof set.termLanguage === 'string' ? set.termLanguage : 'en',
    definitionLanguage:
      typeof set.definitionLanguage === 'string'
        ? set.definitionLanguage
        : 'en',
    cards,
    classIds: targeting.classIds,
    classId: targeting.classIds[0],
    ...(periodNames.length > 0 ? { periodNames } : {}),
    rosterIds: args.pickedRosters,
    createdAt: now,
  };
  if (approxBytes(sessionDoc) > MAX_PAYLOAD_BYTES) {
    denied('That set is too large to start from a share.');
  }

  const batch = args.db.batch();
  batch.set(args.db.doc(`flashcard_sessions/${sessionId}`), sessionDoc);
  batch.set(
    args.db.doc(`users/${hostUid}/flashcard_assignments/${sessionId}`),
    {
      ...assignment,
      ...stamp,
      id: sessionId,
      sessionId,
      setId: itemId,
      setTitle,
      kind,
      rosterIds: args.pickedRosters,
      classIds: targeting.classIds,
      periodNames,
      targetMode: 'class',
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    }
  );
  await batch.commit();

  return { sessionId };
}

export async function handleLaunchSubAssignment(
  db: admin.firestore.Firestore,
  caller: SubLaunchCaller | null,
  data: unknown,
  deps: SubLaunchDeps = liveSubLaunchDeps
): Promise<LaunchSubAssignmentResult> {
  const { caller: sub, email } = verifySubCaller(caller ?? null);

  const input = (data ?? {}) as Partial<LaunchSubAssignmentInput>;
  const shareId = shortId(input.shareId, 'shareId');
  const boardId = shortId(input.boardId, 'boardId');
  const widgetId = shortId(input.widgetId, 'widgetId');
  const itemId = shortId(input.itemId, 'itemId');
  const kind = input.kind as LaunchKind;
  if (!LAUNCHABLE_KINDS.includes(kind)) {
    bad('That activity cannot be started from a share yet.');
  }
  const pickedRosters = Array.isArray(input.rosterIds) ? input.rosterIds : [];
  if (pickedRosters.length === 0) bad('Pick at least one class.');
  if (pickedRosters.length > MAX_ROSTERS) bad('Too many classes.');
  for (const id of pickedRosters) shortId(id, 'rosterIds');
  const rawSession = input.session;
  const rawAssignment = input.assignment;
  if (!rawSession || typeof rawSession !== 'object')
    bad('session is required.');
  if (!rawAssignment || typeof rawAssignment !== 'object') {
    bad('assignment is required.');
  }
  if (
    approxBytes(rawSession) + approxBytes(rawAssignment) >
    MAX_PAYLOAD_BYTES
  ) {
    bad('That activity is too large to start from a share.');
  }

  await requireSubLaunchEnabled(
    db,
    'Starting an activity from a share is turned off.'
  );
  const { share, hostUid, expiresAt } = await verifySubShare(
    db,
    shareId,
    { email, uid: sub.uid },
    deps.now()
  );

  const boardSnap = await db
    .doc(`shared_collections/${shareId}/boards/${boardId}`)
    .get();
  const board = boardSnap.data();
  if (!boardSnap.exists || !board) denied('That board is not in the share.');
  const dashboard = (board as { dashboard?: { widgets?: unknown } }).dashboard;
  const widgets: unknown[] = Array.isArray(dashboard?.widgets)
    ? dashboard.widgets
    : [];
  const onBoard = widgets.some(
    (w) =>
      !!w && typeof w === 'object' && (w as { id?: unknown }).id === widgetId
  );
  if (!onBoard) denied('That widget is not on the shared board.');

  const targeting = await resolveTargeting(
    db,
    hostUid,
    share.sharedRosters,
    pickedRosters
  );

  const bundlePath =
    kind === 'flashcards'
      ? `shared_collections/${shareId}/content/flashcards_${itemId}`
      : `shared_collections/${shareId}/keys/${kind}_${itemId}`;
  const keySnap = await db.doc(bundlePath).get();
  const sessionId = deps.newId();
  const now = deps.now();
  const hostOrgId = deps.hostOrgId ? await deps.hostOrgId(hostUid) : '';
  const stamp = {
    teacherUid: hostUid,
    ...(hostOrgId && hostOrgId !== 'orono' ? { orgId: hostOrgId } : {}),
    launchedBy: { uid: sub.uid, email, shareId },
    subMonitorUids: [sub.uid],
    subMonitorUntil: expiresAt,
    ...(kind === 'quiz' || kind === 'videoActivity'
      ? {
          allowAnonymousJoin: await deps.hostAllowsAnonymousJoin(
            db,
            hostUid,
            pickedRosters
          ),
        }
      : {}),
  };

  if (kind === 'flashcards') {
    return launchFlashcards({
      db,
      hostUid,
      itemId,
      bundle: keySnap.exists ? keySnap.data() : undefined,
      rawSession,
      rawAssignment,
      targeting,
      pickedRosters,
      sessionId,
      now,
      stamp,
    });
  }

  if (kind === 'guidedLearning') {
    return launchGuidedLearning({
      db,
      hostUid,
      itemId,
      keyData: keySnap.exists ? keySnap.data() : undefined,
      rawSession,
      rawAssignment,
      targeting,
      pickedRosters,
      sessionId,
      now,
      stamp,
    });
  }

  if (kind === 'videoActivity') {
    return launchVideoActivity({
      db,
      hostUid,
      itemId,
      keyData: keySnap.exists ? keySnap.data() : undefined,
      rawSession,
      rawAssignment,
      targeting,
      pickedRosters,
      sessionId,
      now,
      stamp,
      hostHasLiveLaunch: async () =>
        (await deps.hostHasFeature(db, hostUid, VA_LIVE_FEATURE)) &&
        (await deps.hostHasFeature(db, hostUid, VA_LIVE_LAUNCH_FEATURE)),
    });
  }

  const keyPayload = keySnap.data()?.payload as
    | {
        quiz?: {
          id?: string;
          title?: string;
          questions?: unknown;
          stimuli?: unknown;
          language?: string;
          sessionSections?: unknown;
          sessionBankSlots?: unknown;
          resolvedDriveFileId?: unknown;
          translations?: unknown;
        };
      }
    | undefined;
  const keyQuiz = keyPayload?.quiz;
  if (!keySnap.exists || !keyQuiz) {
    denied('The teacher did not leave this activity for a substitute.');
  }
  if (keyQuiz.id !== itemId) denied('That activity does not match the share.');

  const session = pickAllowed(rawSession, ALLOWED_SESSION_FIELDS, 'session');
  const assignment = pickAllowed(
    rawAssignment,
    ALLOWED_ASSIGNMENT_FIELDS,
    'assignment'
  );
  const answerField = findAnswerField(session) ?? findAnswerField(assignment);
  if (answerField) bad(`${answerField} must not reach a student session.`);

  const quizSnap = await db.doc(`users/${hostUid}/quizzes/${itemId}`).get();
  const quizDriveFileId: unknown = quizSnap.data()?.driveFileId;
  if (typeof quizDriveFileId !== 'string' || !quizDriveFileId) {
    denied('That quiz is no longer in the teacher’s library.');
  }

  const code = await allocateJoinCode(db, deps.newCode);
  const stimulusQuotesOn = await deps.hostHasFeature(
    db,
    hostUid,
    STIMULUS_QUOTES_FEATURE
  );
  const passageToolsOn = await deps.hostHasFeature(
    db,
    hostUid,
    PASSAGE_TOOLS_FEATURE
  );
  const inputSignalsOn = await deps.hostHasFeature(
    db,
    hostUid,
    INPUT_SIGNALS_FEATURE
  );
  const readAloudOn = await deps.hostHasFeature(
    db,
    hostUid,
    QUIZ_READ_ALOUD_FEATURE_ID
  );
  const readAloudAll = readAloudOn && savedReadAloudAll(quizSnap.data());
  const readAloudText = stimulusReadAloudText(
    keyQuiz.questions,
    keyQuiz.stimuli
  );
  const keyTranslations = keyTranslationsOf(keyQuiz.translations);
  const translatedQuestions = publicQuestionsFromKey(
    keyQuiz.questions,
    keyTranslations
  );
  const publicQuestions = translatedQuestions.map((q) =>
    Object.fromEntries(Object.entries(q).filter(([k]) => k !== 'localized'))
  );
  const quizTitle =
    typeof keyQuiz.title === 'string' && keyQuiz.title ? keyQuiz.title : 'Quiz';
  const sections = sessionSectionsFromKey(
    keyQuiz.sessionSections,
    publicQuestions
  );
  const bankSlots = sessionBankSlotsFromKey(
    keyQuiz.sessionBankSlots,
    publicQuestions
  );
  const pooledCount = bankSlots.reduce(
    (sum, slot) => sum + slot.poolQuestionIds.length,
    0
  );
  const drawnCount = bankSlots.reduce((sum, slot) => sum + slot.count, 0);
  const resolvedDriveFileId =
    bankSlots.length > 0 && isDriveFileId(keyQuiz.resolvedDriveFileId)
      ? keyQuiz.resolvedDriveFileId
      : null;
  const content = {
    code,
    quizId: itemId,
    quizTitle,
    publicQuestions,
    totalQuestions: publicQuestions.length - pooledCount + drawnCount,
    ...(bankSlots.length > 0 ? { bankSlots } : {}),
    mediaResponseEnabled: false,
    showLearningTargets: false,
    ...(stimulusQuotesOn ? { allowStimulusQuotes: true } : {}),
    allowCrossOut: true,
    ...(passageToolsOn
      ? { allowStimulusHighlights: true, allowLineReader: true }
      : {}),
    orderingList: true,
    ...(inputSignalsOn ? { inputSignals: true } : {}),
    extraPickScoring: true,
    stimulusTabs: true,
    ...(session.sessionMode === 'student' ? { reviewStep: true } : {}),
    ...(Array.isArray(keyQuiz.stimuli) ? { stimuli: keyQuiz.stimuli } : {}),
    ...(sections.length ? { sections } : {}),
    ...(typeof keyQuiz.language === 'string'
      ? { language: keyQuiz.language }
      : {}),
    ...(readAloudAll ? { readAloudAll: true } : {}),
    ...(Object.keys(readAloudText).length > 0
      ? { readAloudTextByStimulusId: readAloudText }
      : {}),
  };
  const sessionRef = db.doc(`quiz_sessions/${sessionId}`);
  const assignmentRef = db.doc(
    `users/${hostUid}/quiz_assignments/${sessionId}`
  );
  const sessionDoc = {
    ...session,
    ...content,
    ...stamp,
    ...targeting,
    classId: targeting.classIds[0],
    rosterIds: pickedRosters,
    id: sessionId,
    assignmentId: sessionId,
  };
  const batch = db.batch();
  batch.set(sessionRef, sessionDoc);
  batch.set(assignmentRef, {
    ...assignment,
    sessionOptions: {
      ...(assignment.sessionOptions &&
      typeof assignment.sessionOptions === 'object'
        ? assignment.sessionOptions
        : {}),
      readAloudAll,
    },
    extraPickScoring: true,
    ...stamp,
    ...targeting,
    classId: targeting.classIds[0],
    rosterIds: pickedRosters,
    id: sessionId,
    quizId: itemId,
    quizTitle,
    quizDriveFileId: resolvedDriveFileId ?? quizDriveFileId,
    ...(resolvedDriveFileId ? { resolvedDriveFileId } : {}),
    code,
    targetMode: 'class',
    mediaResponseEnabled: false,
    createdAt: now,
    updatedAt: now,
  });
  batch.create(db.doc(`quiz_join_codes/${code}`), {
    teacherUid: hostUid,
    createdAt: now,
  });
  batch.set(db.doc(`quiz_join_codes/${code}/sessions/${sessionId}`), {
    sessionId,
    teacherUid: hostUid,
    createdAt: now,
  });
  await batch.commit();

  const translatable =
    bankSlots.length === 0 && Object.keys(keyTranslations).length > 0;
  const applyTranslations = async (
    studentsByLocale: Record<string, number>,
    readAloudPlanned: boolean
  ): Promise<void> => {
    const served = servedTranslations({
      readAloudPlanned,
      fullQuestions: translatedQuestions,
      translations: keyTranslations,
      keyQuestions: keyQuiz.questions,
      studentsByLocale,
      quizLanguage:
        typeof keyQuiz.language === 'string' ? keyQuiz.language : undefined,
      sessionBytes: (next) =>
        servedByteLength({
          ...sessionDoc,
          publicQuestions: next.publicQuestions,
          quizTitleLocalized: next.quizTitleLocalized,
        }),
    });
    if (!served) return;
    const writes = db.batch();
    writes.update(sessionRef, {
      publicQuestions: served.publicQuestions,
      ...(served.quizTitleLocalized
        ? { quizTitleLocalized: served.quizTitleLocalized }
        : {}),
    });
    if (served.localizedFibAnswers)
      writes.update(assignmentRef, {
        localizedFibAnswers: served.localizedFibAnswers,
        ...(served.lenientFibLocales
          ? { lenientFibLocales: served.lenientFibLocales }
          : {}),
      });
    await writes.commit();
  };

  if (deps.carryQuizSupports) {
    await deps.carryQuizSupports(db, {
      hostUid,
      sessionId,
      classIds: targeting.classIds,
      rosterIds: pickedRosters,
      readAloudAll,
      readAloudOn,
      now,
      ...(translatable ? { applyTranslations } : {}),
    });
  }

  return { sessionId, code };
}

export const launchSubAssignmentV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 120,
    cors: ALLOWED_ORIGINS,
    secrets: [STUDENT_PSEUDONYM_HMAC_SECRET, ...CLASS_LIVE_SECRETS],
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    return handleLaunchSubAssignment(
      admin.firestore(),
      request.auth
        ? {
            uid: request.auth.uid,
            email: request.auth.token.email ?? null,
            emailVerified: request.auth.token.email_verified === true,
            anonymous:
              request.auth.token.firebase?.sign_in_provider === 'anonymous',
            studentRole: request.auth.token.studentRole === true,
          }
        : null,
      request.data
    );
  }
);
