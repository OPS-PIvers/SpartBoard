// launchSubAssignmentV1 — a substitute starts an activity in the teacher's own
// account (docs/plans/shipped/SUB_SHARE_COLLECTIONS.md §3.6, D7, D14). The substitute
// cannot write `users/{hostUid}/*` and the session must carry
// `teacherUid = host`, so the write runs here as admin once the caller is
// proven. Everything students can read is derived here from the answer key the
// share bundled; the caller supplies only run settings, from a closed
// allowlist. Rationale for not re-deriving the whole session: see the PR.

import { parseCalcSpec } from './quizCalculated';
import { inEditorOrder, keepsOptionOrder } from './quizChoiceOrder';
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
import { quizJoinCodeOwner } from './quizJoinCodeOwner';

/** Only the kinds D8 puts in v1; Poll and Activity Wall stay unlaunchable. */
const LAUNCHABLE_KINDS = [
  'quiz',
  'videoActivity',
  'guidedLearning',
  'flashcards',
] as const;
type LaunchKind = (typeof LAUNCHABLE_KINDS)[number];

const MAX_ROSTERS = 20;
const STIMULUS_QUOTES_FEATURE = 'quiz-stimulus-quotes';
const CROSS_OUT_FEATURE = 'quiz-cross-out';
const PASSAGE_TOOLS_FEATURE = 'quiz-passage-tools';
const INPUT_SIGNALS_FEATURE = 'input-signals';
const EXTRA_PICKS_FEATURE = 'choose-all-extra-picks';
const ANONYMOUS_JOIN_FEATURE = 'anonymous-join';
/** A session doc is capped at ~1 MiB by Firestore; stay well inside it. */
const MAX_PAYLOAD_BYTES = 700_000;

/** A code a student can still join, so a live one is a collision. */
const JOINABLE_STATUSES = new Set(['waiting', 'active', 'paused']);
const CODE_ATTEMPTS = 5;
/** Pointers read per candidate code; matches the client's own lookup cap. */
const MAX_POINTERS_PER_CODE = 20;

/**
 * Session fields a substitute may choose: how the run behaves, never what it
 * contains. Content, identity, targeting, grading visibility and the PLC
 * linkage are all set here or left off.
 */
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

/** The same for the teacher-side archive row. */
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

/** Any of these anywhere in a payload means the answer key is riding along. */
/**
 * The same boundary for a video activity. `settings` and `sessionOptions` are
 * nested behaviour bags (skipping, require-correct, score visibility); neither
 * carries a question or an answer.
 */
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

/** A teacher's clip range with only finite, non-negative seconds kept. */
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

/** A teacher's note stops, keeping only well-formed ones with text (at most 200). */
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

/**
 * The same for a guided activity, which has no pacing and no join code to
 * choose. `periodNames` is derived from the rosters here rather than accepted,
 * and `scoreVisibility` is not offered at all: publishing scores reveals the
 * answers and stays the teacher's own decision.
 */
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

/**
 * The same for a flashcard set. `kind` is not offered: a sub starts a Study
 * run, which is the teacher's own default, and the Check kind brings grading,
 * a mastery threshold and a score-visibility setting that reveals answers.
 */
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
  /** The item the widget has open — the id the share bundled a key for. */
  itemId: string;
  /** Run settings for the session doc; see `ALLOWED_SESSION_FIELDS`. */
  session: Record<string, unknown>;
  /** Run settings for the teacher's archive row. */
  assignment: Record<string, unknown>;
  /** Rosters from the share to target. Class-wide only in v1. */
  rosterIds: string[];
}

export interface LaunchSubAssignmentResult {
  sessionId: string;
  /** Quiz only. A video activity or guided activity is reached by class. */
  code?: string;
}

/** Kept as the callable's own name for its caller; see `SubShareCaller`. */
export type SubLaunchCaller = SubShareCaller;

/** Walks a payload for an answer-bearing key at any depth. */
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

/** Keeps only the allowlisted keys, and refuses anything else by name. */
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
  answerKeyboard?: unknown;
  calc?: unknown;
  stimulusIds?: string[];
  blankType?: unknown;
  blankChoices?: unknown;
  wordBank?: unknown;
  wordBankReuse?: unknown;
  promptAudio?: unknown;
}

// Mirrors the QuestionAudio shape; anything malformed is dropped.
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

// Mirrors FIB_BLANK_SEP in utils/quizFibBlanks.ts.
const FIB_BLANK_SEP = '\u001F';
const cleanBlankWord = (s: unknown): string =>
  typeof s === 'string' ? s.split(FIB_BLANK_SEP).join('').trim() : '';

// Mirrors utils/quizBlankTypes publicBlankFields: choices and the word bank travel, the key never does.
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

// Mirrors utils/quizBlankTypes blankTypeProblem: true when a dropdown or drag blank cannot be answered as authored.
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

// Mirrors AnswerKeyboard in types.ts and ACCENT_SETS in config/studentKeyboards.ts.
const ANSWER_KEYBOARDS = new Set(['math', 'es', 'fr', 'de', 'it', 'pt']);

/**
 * Server mirror of the student-safe projection in `toPublicQuestion`
 * (`hooks/useQuizSession.ts`), minus translations, learning targets and
 * recording: a sub-launched run has no reviewed locales and no media gate, so
 * those are simply absent rather than mirrored.
 */
// Mirrors utils/quizAnswerImages imagesForLabels: https only, aligned, absent when empty.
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

// Mirrors utils/quizAnswerImages publicImageOnlyAnswers: only labels the payload shows with a picture.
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
  // Sorted by label so the list never gives away the key order.
  out.sort((a, b) => (a.text < b.text ? -1 : a.text > b.text ? 1 : 0));
  return out.length > 0 ? out : undefined;
}

export function publicQuestionFromKey(q: KeyQuestion): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: q.id,
    type: q.type,
    text: q.text,
    timeLimit: typeof q.timeLimit === 'number' ? q.timeLimit : 30,
  };
  const promptAudio = publicPromptAudio(q.promptAudio);
  if (promptAudio) base.promptAudio = promptAudio;
  if (keepsOptionOrder(q)) base.keepOptionOrder = true;
  if (q.type === 'MC') {
    const english = [q.correctAnswer ?? '', ...(q.incorrectAnswers ?? [])];
    const options = english.filter(Boolean);
    const choices = keepsOptionOrder(q)
      ? inEditorOrder(q, options)
      : shuffled(options);
    base.choices = choices;
    const images = imagesForLabels(choices, q.answerImages);
    if (images) base.choiceImages = images;
  } else if (q.type === 'MA') {
    // Right options then wrong (utils/quizMultiAnswer multiAnswerOptions), shuffled so neither side shows.
    const nonBlank = (s: string) => s.trim().length > 0;
    const options = [
      ...(q.correctAnswer ?? '').split('|').filter(nonBlank),
      ...(q.incorrectAnswers ?? []).filter((s) => !!s && nonBlank(s)),
    ];
    const choices = keepsOptionOrder(q)
      ? inEditorOrder(q, options)
      : shuffled(options);
    base.choices = choices;
    const images = imagesForLabels(choices, q.answerImages);
    if (images) base.choiceImages = images;
  } else if (q.type === 'Matching') {
    // Only the first colon separates term from definition, so a definition
    // containing one survives intact.
    const pairs = (q.correctAnswer ?? '').split('|').map((p) => {
      const sep = p.indexOf(':');
      return sep < 0
        ? { left: p, right: '' }
        : { left: p.slice(0, sep), right: p.slice(sep + 1) };
    });
    const left = pairs.map((p) => p.left);
    base.matchingLeft = left;
    // Shuffled with the distractors mixed in, and the distractor list itself
    // never travels — otherwise a student reads the wrong options off devtools.
    const right = shuffled([
      ...pairs.map((p) => p.right),
      ...(q.matchingDistractors ?? []).filter(Boolean),
    ]);
    base.matchingRight = right;
    const leftImages = imagesForLabels(left, q.matchingTermImages);
    if (leftImages) base.matchingLeftImages = leftImages;
    const rightImages = imagesForLabels(right, q.answerImages);
    if (rightImages) base.matchingRightImages = rightImages;
  } else if (q.type === 'Ordering') {
    const items = (q.correctAnswer ?? '').split('|');
    const order = shuffled(items.map((_, i) => i));
    base.orderingItems = order.map((i) => items[i]);
    // Mirrors utils/quizOrderingImages alignedOrderingImages: https only, padded, absent when empty.
    const rawImages = Array.isArray(q.orderingImages) ? q.orderingImages : [];
    const images = order.map((i) => {
      const url: unknown = rawImages[i];
      return typeof url === 'string' && url.startsWith('https://') ? url : '';
    });
    if (images.some(Boolean)) base.orderingImages = images;
  } else if (q.type === 'free-response') {
    if (q.placeholder) base.placeholder = q.placeholder;
    if (q.minWords && q.minWords > 0) base.minWords = q.minWords;
    if (q.maxWords && q.maxWords > 0) base.maxWords = q.maxWords;
    if (q.enforceWordLimit && (base.minWords || base.maxWords)) {
      base.enforceWordLimit = true;
    }
    if (q.noSpellCheck === true) base.noSpellCheck = true;
    if (q.points && q.points > 0) base.points = q.points;
  }
  if (
    (q.type === 'FIB' || q.type === 'free-response') &&
    typeof q.answerKeyboard === 'string' &&
    ANSWER_KEYBOARDS.has(q.answerKeyboard)
  )
    base.answerKeyboard = q.answerKeyboard;
  // Mirrors toPublicQuestion: ranges and seed only, never the formula.
  const calc = q.type === 'FIB' ? parseCalcSpec(q.calc) : undefined;
  if (calc) {
    base.calcVariables = calc.variables;
    base.calcSeed = calc.seed;
  }
  if (q.type === 'FIB') {
    // Mirrors useQuizSession toPublicQuestion: blankCount only for two or more blanks.
    const blanks = (q.correctAnswer ?? '').split(FIB_BLANK_SEP).length;
    if (blanks >= 2) base.blankCount = blanks;
    Object.assign(base, publicBlankFieldsFromKey(q));
  }
  const imageOnly = publicImageOnlyAnswers(q, base);
  if (imageOnly) base.imageOnlyAnswers = imageOnly;
  if (q.stimulusIds?.length) base.stimulusIds = [...q.stimulusIds];
  return base;
}

/** The whole shared quiz, student-safe, in the key's own order. */
export function publicQuestionsFromKey(
  keyQuestions: unknown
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
    out.push(publicQuestionFromKey(q));
  }
  if (out.length === 0) denied('The shared quiz has no usable questions.');
  return out;
}

/**
 * The question set a sub-launched video activity runs on: the teacher's own
 * key, deduped so "Question X of N" can't be inflated by a repeated id, and
 * the student-safe projection of it. `toVaPublicQuestion` is the same mirror
 * the scrub trigger uses, so a sub-launched run grades like any other.
 */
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

/**
 * The steps a sub-launched guided activity runs on: deduped so a repeated id
 * cannot inflate "Step X of N", then projected through the same mirror the
 * teacher's own `createSession` uses.
 */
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

/**
 * The display settings the student player reads, mirrored on the same terms
 * the teacher's own `createSession` mirrors them: only when they differ from
 * the default, so a sub-launched session doc looks like any other.
 */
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

// Mirrors isFlashcardImageUrl in utils/flashcardImageUrls.ts.
const isCardImageUrl = (url: unknown): url is string =>
  typeof url === 'string' &&
  /^https:\/\/lh3\.googleusercontent\.com\/d\/[\w-]{10,200}$/u.test(url);

/**
 * The deck a sub-launched run studies. Field by field rather than a spread:
 * `content/` is broadly readable, so whatever else a bundled card picked up
 * does not travel onto a session doc the world can read. Deduped by id for
 * the same reason every other kind is — a repeated id miscounts the deck.
 */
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

/**
 * Resolves the rosters the sub picked into the class ids a session targets.
 * A sub can only name rosters the share itself lists — the only ids they can
 * see — and the class ids come from the host's own roster docs, so there is no
 * class id for a caller to guess or supply.
 */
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
    // SSO students read this at join time to stamp their own class period.
    if (typeof data.name === 'string' && data.name) {
      classPeriodByClassId[classId] = data.name;
    }
  }
  // Roster docs are host-written, so only classes on the host's verified list are kept.
  const unverified = new Set(await refusedClassTargets(db, hostUid, classIds));
  const kept = classIds.filter((id) => !unverified.has(id));
  for (const id of unverified) delete classPeriodByClassId[id];
  if (kept.length === 0) {
    denied('Those rosters have no class a student can sign in to.');
  }
  return { classIds: kept, classPeriodByClassId };
}

/**
 * Server mirror of `allocateJoinCode` (`hooks/useQuizAssignments.ts`): a code
 * has one owner for good, so a candidate someone has claimed is rejected, as is
 * an unclaimed legacy code with a joinable session. Falls back to an unchecked
 * code; the batch's owner `create` then fails rather than sharing a code.
 */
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
  /** Server twin of the host teacher's own canAccessFeature. */
  hostHasFeature: (
    db: admin.firestore.Firestore,
    hostUid: string,
    featureId: string
  ) => Promise<boolean>;
  /** Server twin of the host's `canAccessFeature('anonymous-join') !== false`: a missing permission doc counts as allowed. */
  hostAllowsAnonymousJoin: (
    db: admin.firestore.Firestore,
    hostUid: string,
    rosterIds: readonly string[]
  ) => Promise<boolean>;
  /** The host's district claim; '' or 'orono' leaves the session unstamped, as the host's own assign does. */
  hostOrgId?: (hostUid: string) => Promise<string>;
}

/** The teacher client's own shape: six uppercase alphanumerics. */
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
    // No district on an Auth error: Orono launches keep working, other districts' students fail closed.
    return '';
  }
}

async function liveHostAllowsAnonymousJoin(
  db: admin.firestore.Firestore,
  hostUid: string,
  rosterIds: readonly string[]
): Promise<boolean> {
  // The value is stamped once at create time, so a failed read asks the sub to retry instead of closing joins.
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
    // Each picked class's own building decides, as the teacher's join-code display does.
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

export const liveSubLaunchDeps: SubLaunchDeps = {
  now: () => Date.now(),
  newId: () => randomUUID(),
  newCode: randomJoinCode,
  hostHasFeature: liveHostHasFeature,
  hostAllowsAnonymousJoin: liveHostAllowsAnonymousJoin,
  hostOrgId: liveHostOrgId,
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
}

/**
 * A video activity has no join code: students reach it by class, the same way
 * the teacher's own assign does. The key rides in the session's own
 * `key/answers` doc, which is where the grading callable already looks.
 */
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

  const session = pickAllowed(
    args.rawSession as Record<string, unknown>,
    ALLOWED_VA_SESSION_FIELDS,
    'session'
  );
  const assignment = pickAllowed(
    args.rawAssignment as Record<string, unknown>,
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

  const batch = db.batch();
  batch.set(db.doc(`video_activity_sessions/${sessionId}`), {
    ...session,
    ...stamp,
    ...targeting,
    classId: targeting.classIds[0],
    // The PIN rules and pinLoginV1 treat a session without rosterIds as not ClassLink-rostered.
    rosterIds: args.pickedRosters,
    id: sessionId,
    activityId: itemId,
    activityTitle,
    youtubeUrl,
    ...(clip ? { clip } : {}),
    ...(notes.length > 0 ? { notes } : {}),
    // The key never rides the session doc; it goes in `key/answers` below.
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

/**
 * A guided activity has no join code and no answer-key doc of its own: the
 * session carries only `publicSteps`, and grading happens against the
 * teacher's own set, which the share already bundled for the sub.
 */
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

  // The teacher's own library is the authority that the set still exists; a
  // share outlives a delete, and a row pointing at nothing grades nothing.
  const setSnap = await args.db
    .doc(`users/${hostUid}/guided_learning/${itemId}`)
    .get();
  if (!setSnap.exists) {
    denied('That activity is no longer in the teacher’s library.');
  }

  const setTitle =
    typeof set.title === 'string' && set.title ? set.title : 'Guided activity';
  const publicSteps = glPublicStepsFromKey(set.steps);
  // The post-PIN period picker reads these; the sub never supplies them.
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
    // GL's own `mode` is the play mode, not the assignment mode.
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
      // A bundled set always came from the teacher's Drive; a building set is
      // never bundled, so it can't be launched from a share.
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

/**
 * A flashcard set has no answer to withhold — the back of a card is what the
 * student is learning — so it bundles into `content/` rather than `keys/`, and
 * this is the one kind whose deck is read from there. The run is a Study one:
 * see `ALLOWED_FC_SESSION_FIELDS`.
 */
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
  // The teacher's own assign form defaults to collecting no submission, which
  // is this kind; a graded Check stays theirs to set up.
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
  // The share stores the frozen board under `dashboard`, not flat.
  const dashboard = (board as { dashboard?: { widgets?: unknown } }).dashboard;
  const widgets: unknown[] = Array.isArray(dashboard?.widgets)
    ? dashboard.widgets
    : [];
  const onBoard = widgets.some(
    (w) =>
      !!w && typeof w === 'object' && (w as { id?: unknown }).id === widgetId
  );
  if (!onBoard) denied('That widget is not on the shared board.');

  // A session is visible to students purely by `classIds`, so the caller names
  // rosters the share lists and the class ids are resolved here (plan §3.6
  // step 4). A sub never supplies a class id at all.
  const targeting = await resolveTargeting(
    db,
    hostUid,
    share.sharedRosters,
    pickedRosters
  );

  // Flashcards are the one kind bundled into `content/` rather than `keys/`:
  // a card's back is the thing being learned, so there is no key to withhold.
  const bundlePath =
    kind === 'flashcards'
      ? `shared_collections/${shareId}/content/flashcards_${itemId}`
      : `shared_collections/${shareId}/keys/${kind}_${itemId}`;
  const keySnap = await db.doc(bundlePath).get();
  const sessionId = deps.newId();
  const now = deps.now();
  const hostOrgId = deps.hostOrgId ? await deps.hostOrgId(hostUid) : '';
  // Ownership, the ids and the monitor window are written here or not at all.
  const stamp = {
    teacherUid: hostUid,
    ...(hostOrgId && hostOrgId !== 'orono' ? { orgId: hostOrgId } : {}),
    launchedBy: { uid: sub.uid, email, shareId },
    subMonitorUids: [sub.uid],
    subMonitorUntil: expiresAt,
    // Quiz and video sessions carry the value the host's own assign stamps, so PIN joins honor the sign-in rule.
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
  // Belt and braces: the allowlists already exclude every answer-bearing
  // field, so a hit here means one has been added without being reviewed.
  const answerField = findAnswerField(session) ?? findAnswerField(assignment);
  if (answerField) bad(`${answerField} must not reach a student session.`);

  // The teacher's own record is the authority for the Drive file the monitor
  // hydrates from; the caller never names it.
  const quizSnap = await db.doc(`users/${hostUid}/quizzes/${itemId}`).get();
  const quizDriveFileId: unknown = quizSnap.data()?.driveFileId;
  if (typeof quizDriveFileId !== 'string' || !quizDriveFileId) {
    denied('That quiz is no longer in the teacher’s library.');
  }

  // Minted here, not accepted: a code is global across every teacher, so a
  // caller's own code could eclipse another teacher's live session.
  const code = await allocateJoinCode(db, deps.newCode);
  // Same stamp the teacher's own assign writes: on by default, only with their flag.
  const stimulusQuotesOn = await deps.hostHasFeature(
    db,
    hostUid,
    STIMULUS_QUOTES_FEATURE
  );
  const crossOutOn = await deps.hostHasFeature(db, hostUid, CROSS_OUT_FEATURE);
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
  const extraPicks = (await deps.hostHasFeature(
    db,
    hostUid,
    EXTRA_PICKS_FEATURE
  ))
    ? { extraPickScoring: true }
    : {};
  const publicQuestions = publicQuestionsFromKey(keyQuiz.questions);
  const quizTitle =
    typeof keyQuiz.title === 'string' && keyQuiz.title ? keyQuiz.title : 'Quiz';
  // Derived from the key, so a sub cannot change what students see. Media
  // response and learning targets stay off: neither gate travels in a share.
  const content = {
    code,
    quizId: itemId,
    quizTitle,
    publicQuestions,
    totalQuestions: publicQuestions.length,
    mediaResponseEnabled: false,
    showLearningTargets: false,
    ...(stimulusQuotesOn ? { allowStimulusQuotes: true } : {}),
    ...(crossOutOn ? { allowCrossOut: true } : {}),
    ...(passageToolsOn
      ? { allowStimulusHighlights: true, allowLineReader: true }
      : {}),
    orderingList: true,
    ...(inputSignalsOn ? { inputSignals: true } : {}),
    ...extraPicks,
    stimulusTabs: true,
    ...(session.sessionMode === 'student' ? { reviewStep: true } : {}),
    ...(Array.isArray(keyQuiz.stimuli) ? { stimuli: keyQuiz.stimuli } : {}),
    ...(typeof keyQuiz.language === 'string'
      ? { language: keyQuiz.language }
      : {}),
  };
  const batch = db.batch();
  batch.set(db.doc(`quiz_sessions/${sessionId}`), {
    ...session,
    ...content,
    ...stamp,
    ...targeting,
    classId: targeting.classIds[0],
    rosterIds: pickedRosters,
    id: sessionId,
    assignmentId: sessionId,
  });
  batch.set(db.doc(`users/${hostUid}/quiz_assignments/${sessionId}`), {
    ...assignment,
    ...extraPicks,
    ...stamp,
    ...targeting,
    classId: targeting.classIds[0],
    rosterIds: pickedRosters,
    id: sessionId,
    quizId: itemId,
    quizTitle,
    quizDriveFileId,
    code,
    targetMode: 'class',
    mediaResponseEnabled: false,
    createdAt: now,
    updatedAt: now,
  });
  // create, not set: it fails if another account claimed the code meanwhile.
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

  return { sessionId, code };
}

export const launchSubAssignmentV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 120,
    cors: ALLOWED_ORIGINS,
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
