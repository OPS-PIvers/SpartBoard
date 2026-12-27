import './functionsInit';
import { usageDistrict } from './usageDistrict';
import { ANTHROPIC_API_KEY } from './secrets';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { withDistrictCaller } from './districtScope';
import * as admin from './firebaseAdmin';
import { Type, Schema, ThinkingLevel } from '@google/genai';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { parseGeminiJson } from './parseGeminiJson';
import { LANGUAGE_TAG_RE } from './languageTag';
import { isGlobalFeatureGranted } from './featureGrant';
import { isExcludedFrom } from './permissionExclusion';
import {
  hashQuestionForTranslation,
  type HashableQuestion,
} from './quizTranslationHash';
import { categoriesOf, parseCategorizeAnswer } from './quizCategorize';
import { assertViewAsAllowed } from './viewAsGuard';
import { aiAccessMessages } from './aiMessages';
import { generateAi } from './aiRouter';
import { assertAiTeacherCaller } from './aiCallerGate';
import { safeErr } from './safeLog';
import { normalizeAnswerText } from './utils/normalizeAnswerText';

type Firestore = admin.firestore.Firestore;

export const QUIZ_TRANSLATION_SETTINGS_DOC = 'quiz_translation';

export const QUIZ_TRANSLATION_LANGUAGES: readonly {
  code: string;
  label: string;
}[] = [
  { code: 'es', label: 'Spanish' },
  { code: 'so', label: 'Somali' },
  { code: 'hmn', label: 'Hmong' },
  { code: 'ru', label: 'Russian' },
];
export const DEFAULT_MONTHLY_CAP_UNITS = 2000;
export const DEFAULT_MONTHLY_CAP_OUTPUT_TOKENS = 8_000_000;
export const TEACHER_DAILY_LIMIT = 40;
export const BACK_TRANSLATION_DAILY_LIMIT = 200;

export interface QuizTranslationSettings {
  enabledLanguages: string[];
  monthlyCapUnits: number;
  monthlyCapOutputTokens: number;
}

export interface TranslatableRubric {
  criteria?: { name?: string; descriptors?: string[] }[];
}

export interface TranslatableQuestion extends HashableQuestion {
  id: string;
  incorrectAnswers?: string[];
  needsKey?: boolean;
  matchingDistractors?: string[];
  rubricSnapshot?: TranslatableRubric;
  imageOnlyAnswers?: { text?: unknown }[];
}

export const PICTURE_TOKEN = '[picture]';

const imageOnlyLabels = (q: TranslatableQuestion | undefined): Set<string> =>
  new Set(
    (Array.isArray(q?.imageOnlyAnswers) ? q.imageOnlyAnswers : []).flatMap(
      (a) =>
        typeof a?.text === 'string' && a.text.trim() ? [a.text.trim()] : []
    )
  );

export function restoreImageOnlyLabels(
  q: TranslatableQuestion | undefined,
  t: QuestionTranslation
): QuestionTranslation {
  const labels = imageOnlyLabels(q);
  if (!q || labels.size === 0) return t;
  const keep = (english: string[], out: string[] | undefined) =>
    out && out.length === english.length
      ? out.map((s, i) => (labels.has(english[i].trim()) ? english[i] : s))
      : out;
  const pairs = parseMatchingPairs(q.correctAnswer);
  return {
    ...t,
    ...(t.choices ? { choices: keep(filteredChoices(q), t.choices) } : {}),
    ...(t.matchingLeft
      ? {
          matchingLeft: keep(
            pairs.map((p) => p.left),
            t.matchingLeft
          ),
        }
      : {}),
    ...(t.matchingRight
      ? {
          matchingRight: keep(
            pairs.map((p) => p.right),
            t.matchingRight
          ),
        }
      : {}),
    ...(t.matchingDistractors
      ? {
          matchingDistractors: keep(
            filteredDistractors(q),
            t.matchingDistractors
          ),
        }
      : {}),
    ...(t.orderingItems
      ? { orderingItems: keep(orderingItems(q), t.orderingItems) }
      : {}),
    ...(t.categoryCards
      ? { categoryCards: keep(categorizeCards(q), t.categoryCards) }
      : {}),
  };
}

export interface QuestionTranslation {
  text: string;
  answer?: string;
  choices?: string[];
  matchingLeft?: string[];
  matchingRight?: string[];
  matchingDistractors?: string[];
  orderingItems?: string[];
  categories?: string[];
  categoryCards?: string[];
  placeholder?: string;
  rubricSnapshot?: TranslatableRubric;
}

export interface TranslateQuizRequest {
  quizId: string;
  locale: string;
  title: string;
  sourceLanguage?: string;
  questions: TranslatableQuestion[];
  questionIds?: string[];
  bankSlots?: unknown;
}

export interface TranslateQuizResponse {
  title?: string;
  questions: Record<string, QuestionTranslation>;
  sourceHashes: Record<string, string>;
  model: string;
  outputTokens: number;
  cap: { remaining: number; total: number };
}

export type QuotaReason = 'daily' | 'units' | 'outputTokens';

export const MAX_TRANSLATABLE_QUESTIONS = 200;
export const MAX_TRANSLATABLE_QUESTIONS_BYTES = 200_000;
export const MAX_TRANSLATABLE_TITLE_CHARS = 1000;
export const MAX_BACK_TRANSLATION_CHARS = 5000;

export interface TranslationDeps {
  db: Firestore;
  generate: (input: {
    integration: 'quiz-translation' | 'response-translation';
    systemInstruction: string;
    prompt: string;
    responseSchema?: Schema;
    maxOutputTokens: number;
  }) => Promise<{
    text: string | undefined;
    finishReason?: string;
    outputTokens: number;
    model: string;
  }>;
  now: () => number;
}

export function monthlyTranslationDocId(nowMs: number): string {
  const d = new Date(nowMs);
  return `global_translation_${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function teacherDailyTranslationDocId(uid: string, nowMs: number) {
  return `${uid}_translation_${new Date(nowMs).toISOString().slice(0, 10)}`;
}

export async function loadTranslationSettings(
  db: Firestore
): Promise<QuizTranslationSettings> {
  let raw: Record<string, unknown> | undefined;
  try {
    const snap = await db
      .collection('admin_settings')
      .doc(QUIZ_TRANSLATION_SETTINGS_DOC)
      .get();
    raw = snap.exists ? snap.data() : undefined;
  } catch {
    raw = undefined;
  }
  const codes = QUIZ_TRANSLATION_LANGUAGES.map((l) => l.code);
  const enabled = Array.isArray(raw?.enabledLanguages)
    ? (raw.enabledLanguages as unknown[]).filter(
        (c): c is string => typeof c === 'string' && codes.includes(c)
      )
    : null;
  const cap = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0
      ? Math.floor(value)
      : fallback;
  return {
    enabledLanguages: enabled ?? codes,
    monthlyCapUnits: cap(raw?.monthlyCapUnits, DEFAULT_MONTHLY_CAP_UNITS),
    monthlyCapOutputTokens: cap(
      raw?.monthlyCapOutputTokens,
      DEFAULT_MONTHLY_CAP_OUTPUT_TOKENS
    ),
  };
}

const inc = (n: number) => admin.firestore.FieldValue.increment(n);

const usageRefs = (db: Firestore, uid: string, nowMs: number) => ({
  monthlyRef: db.collection('ai_usage').doc(monthlyTranslationDocId(nowMs)),
  dailyRef: db
    .collection('ai_usage')
    .doc(teacherDailyTranslationDocId(uid, nowMs)),
});

export async function reserveTranslationUnit(
  db: Firestore,
  uid: string,
  settings: QuizTranslationSettings,
  nowMs: number,
  district: { orgId?: string } = {}
): Promise<{ remaining: number; total: number }> {
  const { monthlyRef, dailyRef } = usageRefs(db, uid, nowMs);
  const permRef = db.collection('global_permissions').doc('quiz-translation');
  return db.runTransaction(async (tx) => {
    const [monthly, daily, perm] = await Promise.all([
      tx.get(monthlyRef),
      tx.get(dailyRef),
      tx.get(permRef),
    ]);
    const config = (perm.data()?.config ?? {}) as {
      dailyLimit?: unknown;
      dailyLimitEnabled?: unknown;
    };
    const dailyLimit =
      typeof config.dailyLimit === 'number'
        ? config.dailyLimit
        : TEACHER_DAILY_LIMIT;
    const num = (snap: admin.firestore.DocumentSnapshot, field: string) =>
      snap.exists ? Number(snap.get(field) ?? 0) : 0;
    const units = num(monthly, 'units');
    const tokens = num(monthly, 'outputTokens');
    const remaining = Math.max(0, settings.monthlyCapUnits - units);
    const total = settings.monthlyCapUnits;
    const block = (reason: QuotaReason, message: string): never => {
      throw new HttpsError('resource-exhausted', message, {
        capRemaining: remaining,
        capTotal: total,
        reason,
      });
    };
    if (units >= settings.monthlyCapUnits)
      block('units', 'This month’s translation limit has been reached.');
    if (tokens >= settings.monthlyCapOutputTokens)
      block('outputTokens', 'This month’s translation limit has been reached.');
    if (config.dailyLimitEnabled !== false && num(daily, 'count') >= dailyLimit)
      block('daily', 'Daily translation limit reached. Try again tomorrow.');
    tx.set(monthlyRef, { units: inc(1), updatedAt: nowMs }, { merge: true });
    tx.set(
      dailyRef,
      { count: inc(1), updatedAt: nowMs, ...district },
      { merge: true }
    );
    return { remaining: Math.max(0, remaining - 1), total };
  });
}

async function billTokens(
  field: 'outputTokens' | 'backOutputTokens',
  db: Firestore,
  uid: string,
  outputTokens: number,
  nowMs: number
): Promise<void> {
  if (outputTokens <= 0) return;
  const { monthlyRef } = usageRefs(db, uid, nowMs);
  await monthlyRef.set(
    { [field]: inc(outputTokens), updatedAt: nowMs },
    { merge: true }
  );
}

export const billTranslationTokens = (
  ...args: [db: Firestore, uid: string, outputTokens: number, nowMs: number]
) => billTokens('outputTokens', ...args);

export const billBackTranslationTokens = (
  ...args: [db: Firestore, uid: string, outputTokens: number, nowMs: number]
) => billTokens('backOutputTokens', ...args);

export async function reserveBackTranslationUnit(
  db: Firestore,
  uid: string,
  nowMs: number,
  district: { orgId?: string } = {}
): Promise<void> {
  const { monthlyRef, dailyRef } = usageRefs(db, uid, nowMs);
  const permRef = db.collection('global_permissions').doc('quiz-translation');
  return db.runTransaction(async (tx) => {
    const [daily, perm] = await Promise.all([
      tx.get(dailyRef),
      tx.get(permRef),
    ]);
    const config = (perm.data()?.config ?? {}) as {
      answerDailyLimit?: unknown;
      answerDailyLimitEnabled?: unknown;
    };
    const limit =
      typeof config.answerDailyLimit === 'number'
        ? config.answerDailyLimit
        : BACK_TRANSLATION_DAILY_LIMIT;
    const used = daily.exists ? Number(daily.get('backCount') ?? 0) : 0;
    if (config.answerDailyLimitEnabled !== false && used >= limit)
      throw new HttpsError(
        'resource-exhausted',
        'Daily back-translation limit reached. Try again tomorrow.'
      );
    tx.set(
      dailyRef,
      { backCount: inc(1), updatedAt: nowMs, ...district },
      { merge: true }
    );
    tx.set(
      monthlyRef,
      { backUnits: inc(1), updatedAt: nowMs },
      { merge: true }
    );
  });
}

export async function assertQuizTranslationFeature(
  db: Firestore,
  email: string | undefined,
  uid: string
): Promise<void> {
  const granted = await isGlobalFeatureGranted(
    db,
    'quiz-translation',
    email ?? null,
    uid
  ).catch(() => false);
  if (!granted)
    throw new HttpsError(
      'permission-denied',
      'Quiz translation is not available for your account.'
    );
}

export async function assertGeminiEnabled(
  db: Firestore,
  email?: string | null
): Promise<void> {
  const snap = await db
    .collection('global_permissions')
    .doc('gemini-functions')
    .get();
  const off = snap.data()?.enabled === false;
  if (off || isExcludedFrom(snap.data(), email)) {
    const messages = aiAccessMessages('gemini-functions');
    throw new HttpsError(
      'permission-denied',
      off ? messages.disabled : messages.noAccess
    );
  }
}

const nonBlank = (s: string | undefined): s is string =>
  !!s && s.trim().length > 0;

export const filteredChoices = (q: TranslatableQuestion): string[] =>
  isMultiAnswer(q.type)
    ? [
        ...(q.correctAnswer ?? '').split('|').filter(nonBlank),
        ...(q.incorrectAnswers ?? []).filter(nonBlank),
      ]
    : [
        ...(q.needsKey
          ? [q.correctAnswer ?? '']
          : [q.correctAnswer].filter(nonBlank)),
        ...(q.incorrectAnswers ?? []).filter(Boolean),
      ];

export const filteredDistractors = (q: TranslatableQuestion): string[] =>
  (q.matchingDistractors ?? []).filter(Boolean);

export function parseMatchingPairs(
  correctAnswer: string | undefined
): { left: string; right: string }[] {
  return (correctAnswer ?? '')
    .split('|')
    .filter(Boolean)
    .map((pair) => {
      const idx = pair.indexOf(':');
      return idx === -1
        ? { left: pair, right: '' }
        : { left: pair.slice(0, idx), right: pair.slice(idx + 1) };
    });
}

export const orderingItems = (q: TranslatableQuestion): string[] =>
  (q.correctAnswer ?? '').split('|').filter(Boolean);

export const categorizeCards = (q: TranslatableQuestion): string[] =>
  parseCategorizeAnswer(q.correctAnswer ?? '').map((pair) => pair.card);

const FIB_BLANK_RE = /_{2,}/g;
const FIB_TOKEN_RE = /\[\[\d+\]\]/g;

export const isFillInTheBlank = (type: string) => type === 'FIB';

export function tokenizeFibStem(text: string): {
  text: string;
  blanks: string[];
} {
  const blanks: string[] = [];
  const tokenized = text.replace(FIB_BLANK_RE, (match) => {
    blanks.push(match);
    return `[[${blanks.length}]]`;
  });
  return { text: tokenized, blanks };
}

export const fibTokens = (text: string): string[] =>
  text.match(FIB_TOKEN_RE) ?? [];

const FIB_BLANK_SEP = '\u001F';

const fibKeyBlanks = (key: string): number => key.split(FIB_BLANK_SEP).length;

const fibAnswerForPrompt = (key: string): string =>
  key.split(FIB_BLANK_SEP).join(' | ');

export function restoreFibStem(text: string, blanks: string[]): string {
  return text.replace(FIB_TOKEN_RE, (token) => {
    const index = Number(token.slice(2, -2));
    return blanks[index - 1] ?? token;
  });
}

const sortedTokens = (text: string): string => fibTokens(text).sort().join(',');

function isMultiAnswer(type: string): boolean {
  return type === 'MA';
}
const isMatching = (type: string) => type === 'Matching';
const isOrdering = (type: string) => type === 'Ordering';
const isCategorize = (type: string) => type === 'Categorize';
const isMultipleChoice = (type: string) => type === 'MC' || type === 'MA';
const isFreeResponse = (type: string) => type === 'free-response';

const hasForbiddenChar = (values: string[]): boolean =>
  values.some((v) => v.includes('|') || v.includes(':'));

export function validateQuizTranslation(
  source: TranslatableQuestion[],
  requestedIds: string[],
  output: Record<string, QuestionTranslation>
): string | null {
  const byId = new Map(source.map((q) => [q.id, q]));
  for (const id of Object.keys(output)) {
    if (!requestedIds.includes(id))
      return `Unexpected question id in the translation: ${id}.`;
  }
  for (const id of requestedIds) {
    const q = byId.get(id);
    const t = output[id];
    if (!q) return `Unknown question id: ${id}.`;
    if (!t) return `Missing translation for question ${id}.`;
    if (
      typeof t.text !== 'string' ||
      (t.text.trim() === '' && (q.text ?? '').trim() !== '')
    )
      return `Empty translated text for question ${id}.`;

    if (isMultipleChoice(q.type)) {
      const expected = filteredChoices(q);
      if ((t.choices?.length ?? 0) !== expected.length)
        return `Question ${id}: expected ${expected.length} choices, got ${t.choices?.length ?? 0}.`;
      const normalized = (t.choices ?? []).map(normalizeAnswerText);
      if (new Set(normalized).size !== normalized.length)
        return `Question ${id}: translated choices are not mutually distinct.`;
      if (
        isMultiAnswer(q.type) &&
        (t.choices ?? []).some((c) => c.includes('|'))
      )
        return `Question ${id}: choose-all choices may not contain "|".`;
    }

    if (isMatching(q.type)) {
      const pairs = parseMatchingPairs(q.correctAnswer);
      if ((t.matchingLeft?.length ?? 0) !== pairs.length)
        return `Question ${id}: expected ${pairs.length} matchingLeft entries, got ${t.matchingLeft?.length ?? 0}.`;
      if ((t.matchingRight?.length ?? 0) !== pairs.length)
        return `Question ${id}: expected ${pairs.length} matchingRight entries, got ${t.matchingRight?.length ?? 0}.`;
      const distractors = filteredDistractors(q);
      if ((t.matchingDistractors?.length ?? 0) !== distractors.length)
        return `Question ${id}: expected ${distractors.length} matchingDistractors, got ${t.matchingDistractors?.length ?? 0}.`;
      if (
        hasForbiddenChar([
          ...(t.matchingLeft ?? []),
          ...(t.matchingRight ?? []),
          ...(t.matchingDistractors ?? []),
        ])
      )
        return `Question ${id}: matching strings may not contain "|" or ":".`;
    }

    if (isOrdering(q.type)) {
      const items = orderingItems(q);
      if ((t.orderingItems?.length ?? 0) !== items.length)
        return `Question ${id}: expected ${items.length} orderingItems, got ${t.orderingItems?.length ?? 0}.`;
      if (hasForbiddenChar(t.orderingItems ?? []))
        return `Question ${id}: ordering strings may not contain "|" or ":".`;
    }

    if (isCategorize(q.type)) {
      const categories = categoriesOf(q);
      const cards = categorizeCards(q);
      if ((t.categories?.length ?? 0) !== categories.length)
        return `Question ${id}: expected ${categories.length} categories, got ${t.categories?.length ?? 0}.`;
      if ((t.categoryCards?.length ?? 0) !== cards.length)
        return `Question ${id}: expected ${cards.length} categoryCards, got ${t.categoryCards?.length ?? 0}.`;
      if (
        hasForbiddenChar([...(t.categories ?? []), ...(t.categoryCards ?? [])])
      )
        return `Question ${id}: categorize strings may not contain "|" or ":".`;
      const distinct = (values: string[]) =>
        new Set(values.map(normalizeAnswerText)).size === values.length;
      if (!distinct(t.categories ?? []) || !distinct(t.categoryCards ?? []))
        return `Question ${id}: translated categories and cards are not mutually distinct.`;
    }

    if (isFillInTheBlank(q.type)) {
      const expected = tokenizeFibStem(q.text ?? '');
      if (sortedTokens(t.text) !== sortedTokens(expected.text))
        return `Question ${id}: the translated stem must keep exactly the ${expected.blanks.length} blank token(s) from the English stem.`;
      if (
        (q.correctAnswer ?? '').trim() !== '' &&
        (typeof t.answer !== 'string' || t.answer.trim() === '')
      )
        return `Question ${id}: a translated accepted answer is required.`;
      const blanks = fibKeyBlanks(q.correctAnswer ?? '');
      if (
        blanks > 1 &&
        (typeof t.answer !== 'string' ||
          t.answer.split('|').filter((a) => a.trim() !== '').length !== blanks)
      )
        return `Question ${id}: the translated answer must list ${blanks} answers separated by " | ".`;
    }

    if (isFreeResponse(q.type) && q.rubricSnapshot) {
      const src = q.rubricSnapshot.criteria ?? [];
      const out = t.rubricSnapshot?.criteria ?? [];
      if (out.length !== src.length)
        return `Question ${id}: expected ${src.length} rubric criteria, got ${out.length}.`;
      for (let i = 0; i < src.length; i++) {
        const srcCount = src[i].descriptors?.length ?? 0;
        const outCount = out[i].descriptors?.length ?? 0;
        if (srcCount !== outCount)
          return `Question ${id}: rubric criterion ${i + 1} expected ${srcCount} descriptors, got ${outCount}.`;
      }
    }
  }
  return null;
}

export function buildQuizTranslationResponseSchema(): Schema {
  const stringArray = { type: Type.ARRAY, items: { type: Type.STRING } };
  return {
    type: Type.OBJECT,
    required: ['title', 'questions'],
    properties: {
      title: { type: Type.STRING },
      questions: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          required: ['id', 'text'],
          properties: {
            id: { type: Type.STRING },
            text: { type: Type.STRING },
            answer: { type: Type.STRING },
            choices: stringArray,
            matchingLeft: stringArray,
            matchingRight: stringArray,
            matchingDistractors: stringArray,
            orderingItems: stringArray,
            categories: stringArray,
            categoryCards: stringArray,
            placeholder: { type: Type.STRING },
            rubric: {
              type: Type.OBJECT,
              properties: {
                criteria: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      descriptors: stringArray,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
}

export const TRANSLATION_LOCALE_NOTES: Readonly<Record<string, string>> = {
  es: 'Use neutral Latin American Spanish familiar to students in US schools, with “ ” quotation marks throughout.',
  so: 'Use standard Somali Latin-script orthography as used in Somali-language schooling.',
  hmn: 'Use White Hmong (Hmoob Dawb) in the Romanized Popular Alphabet.',
  ru: 'Use standard Russian school vocabulary: a US high school is «старшая школа», a test is «тест» or «проверочная работа», cheating is «списывание», fabrication is «фальсификация», helping others cheat is «помощь другим в нарушениях» (not «пособничество»), and a student’s full name is «имя и фамилия». Write ё wherever it belongs and use «ёлочки» quotation marks.',
};

export function buildSystemInstruction(
  locale: string,
  languageLabel: string
): string {
  const note = TRANSLATION_LOCALE_NOTES[locale];
  return [
    `You are an experienced K-12 teacher and professional translator who writes classroom assessments in ${languageLabel}.`,
    `Translate an English quiz into ${languageLabel} (BCP-47 code "${locale}") for students who are still learning English.`,
    `Translate meaning, not words. Write what a native ${languageLabel}-speaking teacher would put on a test: natural, clear, grade-appropriate wording with the everyday school vocabulary students know. Avoid literal calques and legal or technical register.`,
    'Render US school terms (grade levels, high school, assessments, academic integrity) with their usual equivalents in that language.',
    'Students read the source materials (articles, passages, videos) in English. Every title of an article, section, book or video, and every phrase the English puts in quotation marks, is something students must find there: write your translation followed by the original English in parentheses.',
    'Preserve every qualifier and hedge exactly (may, might, probably, appear to, some, many, most, all, only, not). They often decide which answer is correct.',
    'Keep the full meaning of every answer choice; never shorten, merge or generalize a choice.',
    'Copy every equation between ⟦ and ⟧ exactly as written, keeping the ⟦ and ⟧ marks.',
    'Keep the formatting marks around the same translated words: **bold**, *italic* and ++underline++. Keep each line that starts with "• " or a number and ". " as its own line with that start.',
    `Copy ${PICTURE_TOKEN} exactly as written; it stands for a picture.`,
    'When a question asks what an English word or phrase means, keep that word or phrase in English inside quotation marks and translate everything else, including the answer choices.',
    'Write personal names in the target script with standard transliteration, followed by the original spelling in parentheses the first time each appears in a question; in Latin-script languages keep names unchanged. Brand and product names (for example YouTube, Meta) stay as written.',
    'Use the established name for organizations, laws, places and historical events when that language has one, rather than translating the English words.',
    'Keep the assessment fair: add no hints or explanations, do not simplify away the concept being tested, keep answer choices parallel in grammar and length, and never make the correct choice easier to spot than the distractors.',
    'Use the target language’s quotation marks and punctuation, and proofread for spelling and grammar.',
    ...(note ? [note] : []),
    'Preserve numbers, units, code, LaTeX and markup verbatim.',
    'Keep every array the same length and the same order as the input array it mirrors.',
    'Multiple-choice options must remain mutually distinct after translation.',
    'Never introduce the characters "|" or ":" into matching, ordering or categorize strings.',
    'Fill-in-the-blank stems contain blank tokens like [[1]]. Reproduce every token verbatim, exactly once, adding none and dropping none; place each where the blank belongs in the target language.',
    'For a fill-in-the-blank question also translate "answer" — the accepted answer a student types.',
    'When a fill-in-the-blank "answer" lists one answer per blank separated by " | ", keep the same number of answers in the same order, separated by " | ".',
    'Return JSON only, with one entry per requested question id and no extras.',
  ].join(' ');
}

export function buildTranslationPrompt(
  title: string,
  source: TranslatableQuestion[],
  requestedIds: string[]
): string {
  const context = source.map((q) => ({
    id: q.id,
    type: q.type,
    text: isFillInTheBlank(q.type)
      ? tokenizeFibStem(q.text ?? '').text
      : q.text,
  }));
  const payload = source
    .filter((q) => requestedIds.includes(q.id))
    .map((q) => {
      const labels = imageOnlyLabels(q);
      const mask = (s: string) => (labels.has(s.trim()) ? PICTURE_TOKEN : s);
      return {
        id: q.id,
        type: q.type,
        text: isFillInTheBlank(q.type)
          ? tokenizeFibStem(q.text ?? '').text
          : (q.text ?? ''),
        ...(isFillInTheBlank(q.type) && (q.correctAnswer ?? '').trim() !== ''
          ? { answer: fibAnswerForPrompt(q.correctAnswer ?? '') }
          : {}),
        ...(isMultipleChoice(q.type)
          ? { choices: filteredChoices(q).map(mask) }
          : {}),
        ...(isMatching(q.type)
          ? {
              matchingPairs: parseMatchingPairs(q.correctAnswer).map((p) => ({
                left: mask(p.left),
                right: mask(p.right),
              })),
              matchingDistractors: filteredDistractors(q).map(mask),
            }
          : {}),
        ...(isOrdering(q.type)
          ? { orderingItems: orderingItems(q).map(mask) }
          : {}),
        ...(isCategorize(q.type)
          ? {
              categories: categoriesOf(q),
              categoryCards: categorizeCards(q).map(mask),
            }
          : {}),
        ...(q.placeholder ? { placeholder: q.placeholder } : {}),
        ...(q.rubricSnapshot ? { rubric: q.rubricSnapshot } : {}),
      };
    });
  return [
    `Quiz title: ${JSON.stringify(title)}`,
    'Full quiz for terminology consistency (do not translate entries absent from the list below):',
    JSON.stringify(context),
    'Translate exactly these questions:',
    JSON.stringify(payload),
  ].join('\n');
}

interface RawTranslatedQuestion extends QuestionTranslation {
  id?: string;
  rubric?: TranslatableRubric;
}

function pickForType(
  type: string,
  q: RawTranslatedQuestion
): QuestionTranslation {
  const text = typeof q.text === 'string' ? q.text : '';
  if (isMultipleChoice(type))
    return { text, ...(q.choices ? { choices: q.choices } : {}) };
  if (isMatching(type))
    return {
      text,
      ...(q.matchingLeft ? { matchingLeft: q.matchingLeft } : {}),
      ...(q.matchingRight ? { matchingRight: q.matchingRight } : {}),
      ...(q.matchingDistractors
        ? { matchingDistractors: q.matchingDistractors }
        : {}),
    };
  if (isOrdering(type))
    return {
      text,
      ...(q.orderingItems ? { orderingItems: q.orderingItems } : {}),
    };
  if (isCategorize(type))
    return {
      text,
      ...(q.categories ? { categories: q.categories } : {}),
      ...(q.categoryCards ? { categoryCards: q.categoryCards } : {}),
    };
  if (isFillInTheBlank(type))
    return {
      text,
      ...(typeof q.answer === 'string' ? { answer: q.answer } : {}),
    };
  if (isFreeResponse(type))
    return {
      text,
      ...(typeof q.placeholder === 'string'
        ? { placeholder: q.placeholder }
        : {}),
      ...(q.rubric ? { rubricSnapshot: q.rubric } : {}),
    };
  return { text };
}

function shapeOutput(
  parsed: {
    title?: string;
    questions?: RawTranslatedQuestion[];
  },
  byId: Map<string, TranslatableQuestion>
): { title?: string; questions: Record<string, QuestionTranslation> } {
  const questions: Record<string, QuestionTranslation> = {};
  for (const q of parsed.questions ?? []) {
    if (!q || typeof q.id !== 'string') continue;
    const source = byId.get(q.id);
    const shaped = restoreImageOnlyLabels(
      source,
      pickForType(source?.type ?? '', q)
    );
    if (source && !source.text?.trim()) shaped.text = '';
    questions[q.id] = shaped;
  }
  return {
    ...(typeof parsed.title === 'string' ? { title: parsed.title } : {}),
    questions,
  };
}

export function parseTranslateQuizRequest(raw: unknown): TranslateQuizRequest {
  const data = (raw ?? {}) as Record<string, unknown>;
  const quizId = typeof data.quizId === 'string' ? data.quizId.trim() : '';
  const locale = typeof data.locale === 'string' ? data.locale.trim() : '';
  const title = typeof data.title === 'string' ? data.title : '';
  if (!quizId) throw new HttpsError('invalid-argument', 'quizId is required.');
  if (!LANGUAGE_TAG_RE.test(locale))
    throw new HttpsError('invalid-argument', 'A language tag is required.');
  if (title.length > MAX_TRANSLATABLE_TITLE_CHARS)
    throw new HttpsError(
      'invalid-argument',
      `The quiz title may be at most ${MAX_TRANSLATABLE_TITLE_CHARS} characters.`
    );
  if (!Array.isArray(data.questions) || data.questions.length === 0)
    throw new HttpsError('invalid-argument', 'questions are required.');
  const questions = data.questions as TranslatableQuestion[];
  if (questions.length > MAX_TRANSLATABLE_QUESTIONS)
    throw new HttpsError(
      'invalid-argument',
      `A quiz may have at most ${MAX_TRANSLATABLE_QUESTIONS} questions to translate.`
    );
  if (
    Buffer.byteLength(JSON.stringify(questions), 'utf8') >
    MAX_TRANSLATABLE_QUESTIONS_BYTES
  )
    throw new HttpsError(
      'invalid-argument',
      'That quiz is too large to translate.'
    );
  if (questions.some((q) => !q || typeof q.id !== 'string' || !q.id))
    throw new HttpsError('invalid-argument', 'Every question needs an id.');
  const questionIds = Array.isArray(data.questionIds)
    ? (data.questionIds as unknown[]).filter(
        (id): id is string => typeof id === 'string'
      )
    : undefined;
  if (questionIds && questionIds.length === 0)
    throw new HttpsError(
      'invalid-argument',
      'questionIds must name at least one question.'
    );
  return {
    quizId,
    locale,
    title,
    ...(typeof data.sourceLanguage === 'string'
      ? { sourceLanguage: data.sourceLanguage }
      : {}),
    questions,
    ...(questionIds ? { questionIds } : {}),
    ...(data.bankSlots !== undefined ? { bankSlots: data.bankSlots } : {}),
  };
}

export const isEnglishSource = (lang: string | undefined): boolean =>
  !lang || lang.toLowerCase().startsWith('en');

export async function translateQuiz(
  request: TranslateQuizRequest,
  uid: string,
  deps: TranslationDeps,
  district: { orgId?: string } = {}
): Promise<TranslateQuizResponse> {
  if (request.bankSlots != null)
    throw new HttpsError(
      'failed-precondition',
      'Quizzes that draw from a question bank cannot be translated.'
    );
  if (!isEnglishSource(request.sourceLanguage))
    throw new HttpsError(
      'failed-precondition',
      'Only quizzes written in English can be translated.'
    );

  const settings = await loadTranslationSettings(deps.db);
  if (!settings.enabledLanguages.includes(request.locale))
    throw new HttpsError(
      'failed-precondition',
      'That language is not enabled for translation.'
    );

  const isFullQuiz = !request.questionIds;
  const requestedIds =
    request.questionIds ?? request.questions.map((q) => q.id);
  const unknown = requestedIds.filter(
    (id) => !request.questions.some((q) => q.id === id)
  );
  if (unknown.length > 0)
    throw new HttpsError(
      'invalid-argument',
      `Unknown question ids: ${unknown.join(', ')}.`
    );

  const label =
    QUIZ_TRANSLATION_LANGUAGES.find((l) => l.code === request.locale)?.label ??
    request.locale;
  let model = '';
  const systemInstruction = buildSystemInstruction(request.locale, label);
  const basePrompt = buildTranslationPrompt(
    request.title,
    request.questions,
    requestedIds
  );
  const responseSchema = buildQuizTranslationResponseSchema();
  const maxOutputTokens = isFullQuiz ? 16384 : 4096;
  const byId = new Map(request.questions.map((q) => [q.id, q]));

  const nowMs = deps.now();
  const cap = await reserveTranslationUnit(
    deps.db,
    uid,
    settings,
    nowMs,
    district
  );

  let outputTokens = 0;
  let shaped: {
    title?: string;
    questions: Record<string, QuestionTranslation>;
  } | null = null;
  let complaint: string | null = null;

  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const prompt =
        attempt === 0
          ? basePrompt
          : `${basePrompt}\nYour previous output was rejected: ${complaint}\nReturn corrected JSON that fixes this.`;
      const result = await deps.generate({
        integration: 'quiz-translation',
        systemInstruction,
        prompt,
        responseSchema,
        maxOutputTokens,
      });
      outputTokens += result.outputTokens;
      model = result.model;
      if (result.finishReason === 'MAX_TOKENS')
        throw new HttpsError(
          'invalid-argument',
          'The translation was cut off before it finished. Try regenerating fewer questions.'
        );
      if (!result.text)
        throw new HttpsError('internal', 'Empty response from the translator.');
      const parsed = parseGeminiJson<{
        title?: string;
        questions?: RawTranslatedQuestion[];
      }>(result.text);
      const candidate = shapeOutput(parsed, byId);
      complaint = validateQuizTranslation(
        request.questions,
        requestedIds,
        candidate.questions
      );
      if (!complaint) {
        shaped = candidate;
        break;
      }
    }
  } finally {
    try {
      await billTranslationTokens(deps.db, uid, outputTokens, nowMs);
    } catch (err) {
      console.error('Failed to bill quiz-translation tokens', safeErr(err));
    }
  }

  if (!shaped)
    throw new HttpsError(
      'invalid-argument',
      complaint ?? 'The translation did not match the quiz structure.'
    );

  for (const [id, entry] of Object.entries(shaped.questions)) {
    const q = byId.get(id);
    if (!q || !isFillInTheBlank(q.type)) continue;
    entry.text = restoreFibStem(
      entry.text,
      tokenizeFibStem(q.text ?? '').blanks
    );
    if (fibKeyBlanks(q.correctAnswer ?? '') > 1 && entry.answer)
      entry.answer = entry.answer
        .split('|')
        .map((a) => a.trim())
        .join(FIB_BLANK_SEP);
  }

  const sourceHashes: Record<string, string> = {};
  for (const id of requestedIds) {
    const q = request.questions.find((item) => item.id === id);
    if (q) sourceHashes[id] = hashQuestionForTranslation(q);
  }

  return {
    ...(isFullQuiz && shaped.title ? { title: shaped.title } : {}),
    questions: shaped.questions,
    sourceHashes,
    model,
    outputTokens,
    cap,
  };
}

export async function translateResponse(
  input: { text: string; sourceLocale: string },
  uid: string,
  deps: TranslationDeps,
  district: { orgId?: string } = {}
): Promise<{ text: string; model: string }> {
  const settings = await loadTranslationSettings(deps.db);
  if (!settings.enabledLanguages.includes(input.sourceLocale))
    throw new HttpsError(
      'failed-precondition',
      'That language is not enabled for translation.'
    );

  const nowMs = deps.now();
  await reserveBackTranslationUnit(deps.db, uid, nowMs, district);

  let outputTokens = 0;
  try {
    const result = await deps.generate({
      integration: 'response-translation',
      systemInstruction:
        'You translate a K-12 student’s quiz answer into English for their teacher. ' +
        'Translate faithfully, preserve numbers and proper nouns, add nothing, and return JSON only.',
      prompt: `Source language code: ${input.sourceLocale}\nStudent response:\n${JSON.stringify(input.text)}`,
      responseSchema: {
        type: Type.OBJECT,
        required: ['text'],
        properties: { text: { type: Type.STRING } },
      },
      maxOutputTokens: 2048,
    });
    outputTokens = result.outputTokens;
    if (result.finishReason === 'MAX_TOKENS')
      throw new HttpsError(
        'invalid-argument',
        'The response was too long to translate.'
      );
    if (!result.text)
      throw new HttpsError('internal', 'Empty response from the translator.');
    const parsed = parseGeminiJson<{ text?: string }>(result.text);
    if (typeof parsed.text !== 'string' || parsed.text.trim() === '')
      throw new HttpsError('internal', 'The translator returned no text.');
    return { text: parsed.text, model: result.model };
  } finally {
    try {
      await billBackTranslationTokens(deps.db, uid, outputTokens, nowMs);
    } catch (err) {
      console.error('Failed to bill back-translation tokens', safeErr(err));
    }
  }
}

function buildDefaultDeps(): TranslationDeps {
  return {
    db: admin.firestore(),
    now: () => Date.now(),
    generate: async ({
      integration,
      systemInstruction,
      prompt,
      responseSchema,
      maxOutputTokens,
    }) => {
      const result = await generateAi(admin.firestore(), {
        integration,
        parts: [{ text: prompt }],
        systemInstruction,
        responseMimeType: 'application/json',
        ...(responseSchema ? { responseSchema } : {}),
        thinkingLevel: ThinkingLevel.LOW,
        temperature: 0.2,
        maxOutputTokens,
        claudeTimeoutMs: integration === 'quiz-translation' ? 150_000 : 45_000,
      });
      return {
        text: result.text,
        finishReason:
          result.stopped === 'max_tokens' ? 'MAX_TOKENS' : result.finishReason,
        outputTokens: result.outputTokens,
        model: result.model,
      };
    },
  };
}

export const translateQuizV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 300,
    maxInstances: 10,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
    secrets: [ANTHROPIC_API_KEY],
  },
  withDistrictCaller(async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign-in required.');
    if (request.auth.token.studentRole === true)
      throw new HttpsError('permission-denied', 'Teacher account required.');
    if (request.auth.token.email_verified !== true)
      throw new HttpsError(
        'permission-denied',
        'Caller email must be verified.'
      );
    const deps = buildDefaultDeps();
    await assertAiTeacherCaller(deps.db, request.auth.token);
    await assertQuizTranslationFeature(
      deps.db,
      request.auth.token.email,
      request.auth.uid
    );
    await assertGeminiEnabled(deps.db, request.auth.token.email);
    return translateQuiz(
      parseTranslateQuizRequest(request.data),
      request.auth.uid,
      deps,
      usageDistrict(request.auth.token)
    );
  })
);

export const translateResponseV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 120,
    maxInstances: 10,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
    secrets: [ANTHROPIC_API_KEY],
  },
  withDistrictCaller(async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign-in required.');
    if (request.auth.token.studentRole === true)
      throw new HttpsError('permission-denied', 'Teacher account required.');
    if (request.auth.token.email_verified !== true)
      throw new HttpsError(
        'permission-denied',
        'Caller email must be verified.'
      );
    const deps = buildDefaultDeps();
    await assertAiTeacherCaller(deps.db, request.auth.token);
    const data = (request.data ?? {}) as Record<string, unknown>;
    const text = typeof data.text === 'string' ? data.text.trim() : '';
    const sourceLocale =
      typeof data.sourceLocale === 'string' ? data.sourceLocale.trim() : '';
    if (!text) throw new HttpsError('invalid-argument', 'text is required.');
    if (text.length > MAX_BACK_TRANSLATION_CHARS)
      throw new HttpsError(
        'invalid-argument',
        'That response is too long to translate.'
      );
    if (!LANGUAGE_TAG_RE.test(sourceLocale))
      throw new HttpsError('invalid-argument', 'A language tag is required.');
    await assertQuizTranslationFeature(
      deps.db,
      request.auth.token.email,
      request.auth.uid
    );
    await assertGeminiEnabled(deps.db, request.auth.token.email);
    return translateResponse(
      { text, sourceLocale },
      request.auth.uid,
      deps,
      usageDistrict(request.auth.token)
    );
  })
);
