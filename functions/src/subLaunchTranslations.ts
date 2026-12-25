export interface QuestionStrings {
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
}

export interface KeyLocale {
  title?: string;
  questions: Record<string, QuestionStrings>;
}

export type KeyTranslations = Record<string, KeyLocale>;

export interface LocalizedStrings {
  text: string;
  choices?: string[];
  matchingLeft?: string[];
  matchingRight?: string[];
  orderingItems?: string[];
  categories?: string[];
  categoryCards?: string[];
  placeholder?: string;
}

export interface Shuffled {
  english: string[];
  permutation: number[];
}

export interface PublicLayout {
  choices?: Shuffled;
  multiAnswer?: boolean;
  matchingLeft?: string[];
  matchingRight?: Shuffled;
  categories?: string[];
  categoryCards?: Shuffled;
  orderingItems?: Shuffled;
  placeholder?: boolean;
}

const MAX_LOCALES = 20;
const MAX_LOCALE_LENGTH = 35;

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';

function textList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.every((s) => typeof s === 'string') ? value : undefined;
}

const STRING_LIST_KEYS = [
  'choices',
  'matchingLeft',
  'matchingRight',
  'matchingDistractors',
  'orderingItems',
  'categories',
  'categoryCards',
] as const;

function questionStrings(raw: unknown): QuestionStrings | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Record<string, unknown>;
  if (!isText(entry.text)) return null;
  const out: QuestionStrings = { text: entry.text };
  if (isText(entry.answer)) out.answer = entry.answer;
  if (isText(entry.placeholder)) out.placeholder = entry.placeholder;
  for (const key of STRING_LIST_KEYS) {
    const list = textList(entry[key]);
    if (list) out[key] = list;
  }
  return out;
}

export function keyTranslationsOf(raw: unknown): KeyTranslations {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: KeyTranslations = {};
  for (const [locale, value] of Object.entries(raw)) {
    if (Object.keys(out).length >= MAX_LOCALES) break;
    if (!locale || locale.length > MAX_LOCALE_LENGTH) continue;
    if (!value || typeof value !== 'object') continue;
    const { title, questions } = value as Record<string, unknown>;
    if (!questions || typeof questions !== 'object' || Array.isArray(questions))
      continue;
    const picked: Record<string, QuestionStrings> = {};
    for (const [id, entry] of Object.entries(questions)) {
      const strings = questionStrings(entry);
      if (strings) picked[id] = strings;
    }
    if (Object.keys(picked).length === 0) continue;
    out[locale] = { ...(isText(title) ? { title } : {}), questions: picked };
  }
  return out;
}

export function entriesFor(
  translations: KeyTranslations,
  questionId: string
): [string, QuestionStrings][] {
  const out: [string, QuestionStrings][] = [];
  for (const [locale, { questions }] of Object.entries(translations)) {
    const entry = questions[questionId];
    if (entry) out.push([locale, entry]);
  }
  return out;
}

function permuteAligned(
  source: string[] | undefined,
  shuffled: Shuffled
): string[] | undefined {
  if (!source || source.length !== shuffled.english.length) return undefined;
  return shuffled.permutation.map((i) => source[i]);
}

const hasDuplicates = (a: string[]) => new Set(a).size !== a.length;

function introducesAmbiguity(
  labels: string[] | undefined,
  english: string[]
): boolean {
  return !!labels && hasDuplicates(labels) && !hasDuplicates(english);
}

function carriesDelimiter(
  labels: string[] | undefined,
  chars: string
): boolean {
  return !!labels && labels.some((s) => [...chars].some((c) => s.includes(c)));
}

function localizedChoices(
  tr: QuestionStrings,
  layout: PublicLayout,
  out: LocalizedStrings
): void {
  if (!layout.choices) return;
  const choices = permuteAligned(tr.choices, layout.choices);
  if (!choices || introducesAmbiguity(choices, layout.choices.english)) return;
  if (layout.multiAnswer && carriesDelimiter(choices, '|')) return;
  out.choices = choices;
}

function localizedMatching(
  tr: QuestionStrings,
  layout: PublicLayout,
  out: LocalizedStrings
): void {
  const englishLeft = layout.matchingLeft;
  if (!englishLeft || !layout.matchingRight) return;
  const left =
    tr.matchingLeft && tr.matchingLeft.length === englishLeft.length
      ? tr.matchingLeft
      : undefined;
  const merged = tr.matchingRight
    ? [...tr.matchingRight, ...(tr.matchingDistractors ?? [])]
    : undefined;
  const right = permuteAligned(merged, layout.matchingRight);
  if (
    carriesDelimiter(left, ':|') ||
    carriesDelimiter(right, ':|') ||
    introducesAmbiguity(left, englishLeft) ||
    introducesAmbiguity(right, layout.matchingRight.english)
  )
    return;
  if (left) out.matchingLeft = left;
  if (right) out.matchingRight = right;
}

function localizedCategorize(
  tr: QuestionStrings,
  layout: PublicLayout,
  out: LocalizedStrings
): void {
  const categories = layout.categories;
  if (!categories || !layout.categoryCards) return;
  const cards = permuteAligned(tr.categoryCards, layout.categoryCards);
  const names =
    tr.categories?.length === categories.length ? tr.categories : undefined;
  if (
    carriesDelimiter(cards, ':|') ||
    carriesDelimiter(names, '|') ||
    introducesAmbiguity(cards, layout.categoryCards.english) ||
    introducesAmbiguity(names, categories)
  )
    return;
  if (cards) out.categoryCards = cards;
  if (names) out.categories = names;
}

function localizedOrdering(
  tr: QuestionStrings,
  layout: PublicLayout,
  out: LocalizedStrings
): void {
  if (!layout.orderingItems) return;
  const items = permuteAligned(tr.orderingItems, layout.orderingItems);
  if (
    items &&
    !carriesDelimiter(items, '|') &&
    !introducesAmbiguity(items, layout.orderingItems.english)
  )
    out.orderingItems = items;
}

export function localizedQuestion(
  entries: [string, QuestionStrings][],
  layout: PublicLayout
): Record<string, LocalizedStrings> | undefined {
  if (entries.length === 0) return undefined;
  const localized: Record<string, LocalizedStrings> = {};
  for (const [locale, tr] of entries) {
    const out: LocalizedStrings = { text: tr.text };
    localizedChoices(tr, layout, out);
    localizedMatching(tr, layout, out);
    localizedCategorize(tr, layout, out);
    localizedOrdering(tr, layout, out);
    if (layout.placeholder && tr.placeholder) out.placeholder = tr.placeholder;
    localized[locale] = out;
  }
  return localized;
}

type PublicQuestion = Record<string, unknown> & { id?: unknown };

export interface ServedTranslations {
  publicQuestions: PublicQuestion[];
  quizTitleLocalized?: Record<string, string>;
  localizedFibAnswers?: Record<string, Record<string, string[]>>;
  lenientFibLocales?: string[];
}

function servedFor(
  fullQuestions: readonly PublicQuestion[],
  translations: KeyTranslations,
  keyQuestions: readonly { id?: unknown; type?: unknown }[],
  locales: ReadonlySet<string>,
  quizLanguage: string | undefined
): ServedTranslations {
  const publicQuestions = fullQuestions.map((q) => {
    const { localized, ...rest } = q;
    if (!localized || typeof localized !== 'object') return rest;
    const kept = Object.fromEntries(
      Object.entries(localized).filter(([locale]) => locales.has(locale))
    );
    return Object.keys(kept).length > 0 ? { ...rest, localized: kept } : rest;
  });
  const titles: Record<string, string> = {};
  const fib: Record<string, Record<string, string[]>> = {};
  const fibIds = new Set(
    keyQuestions
      .filter((q) => q.type === 'FIB' && typeof q.id === 'string')
      .map((q) => q.id as string)
  );
  for (const locale of locales) {
    const entry = translations[locale];
    if (!entry) continue;
    if (entry.title) titles[locale] = entry.title;
    for (const [id, strings] of Object.entries(entry.questions)) {
      if (!fibIds.has(id) || !strings.answer) continue;
      fib[id] = { ...(fib[id] ?? {}), [locale]: [strings.answer] };
    }
  }
  const lenient = lenientLocalesFor(fib, quizLanguage);
  return {
    publicQuestions,
    ...(Object.keys(titles).length > 0 ? { quizTitleLocalized: titles } : {}),
    ...(Object.keys(fib).length > 0 ? { localizedFibAnswers: fib } : {}),
    ...(lenient.length > 0 ? { lenientFibLocales: lenient } : {}),
  };
}

export function lenientLocalesFor(
  answers: Record<string, Record<string, string[]>>,
  quizLanguage: string | undefined
): string[] {
  const own = (quizLanguage?.trim() ? quizLanguage : 'en')
    .toLowerCase()
    .split('-')[0];
  const locales = new Set<string>();
  for (const byLocale of Object.values(answers))
    for (const locale of Object.keys(byLocale))
      if (locale !== '*' && locale.toLowerCase().split('-')[0] !== own)
        locales.add(locale);
  return [...locales].sort();
}

export const SESSION_DOC_BYTE_BUDGET = 900_000;

export const READ_ALOUD_MANIFEST_BYTES_PER_PART = 260;

const PART_LIST_KEYS = [
  'choices',
  'matchingLeft',
  'matchingRight',
  'orderingItems',
  'categories',
  'categoryCards',
] as const;

export function estimateReadAloudPartCount(
  questions: readonly Record<string, unknown>[]
): number {
  return questions.reduce(
    (total, q) =>
      total +
      1 +
      PART_LIST_KEYS.reduce(
        (sum, key) =>
          sum + (Array.isArray(q[key]) ? (q[key] as unknown[]).length : 0),
        0
      ),
    0
  );
}

export function readAloudManifestReserve(
  partCount: number,
  localeCount: number
): number {
  return (
    partCount *
    READ_ALOUD_MANIFEST_BYTES_PER_PART *
    (1 + Math.max(0, localeCount))
  );
}

export const servedByteLength = (value: unknown): number =>
  Buffer.byteLength(JSON.stringify(value ?? null), 'utf8');

export function servedTranslations(args: {
  fullQuestions: readonly PublicQuestion[];
  translations: KeyTranslations;
  keyQuestions: unknown;
  studentsByLocale: Record<string, number>;
  quizLanguage: string | undefined;
  sessionBytes: (served: ServedTranslations) => number;
  readAloudPlanned?: boolean;
  budget?: number;
}): ServedTranslations | null {
  const partCount = args.readAloudPlanned
    ? estimateReadAloudPartCount(args.fullQuestions)
    : 0;
  const keyQuestions = Array.isArray(args.keyQuestions)
    ? (args.keyQuestions as { id?: unknown; type?: unknown }[])
    : [];
  const budget = args.budget ?? SESSION_DOC_BYTE_BUDGET;
  const locales = Object.keys(args.studentsByLocale)
    .filter((locale) => !!args.translations[locale])
    .sort(
      (a, b) =>
        (args.studentsByLocale[a] ?? 0) - (args.studentsByLocale[b] ?? 0) ||
        a.localeCompare(b)
    );
  const kept = new Set(locales);
  const dropped: string[] = [];
  for (const locale of locales) {
    const served = servedFor(
      args.fullQuestions,
      args.translations,
      keyQuestions,
      kept,
      args.quizLanguage
    );
    const reserve = readAloudManifestReserve(partCount, kept.size);
    if (args.sessionBytes(served) + reserve <= budget) break;
    kept.delete(locale);
    dropped.push(locale);
  }
  if (dropped.length > 0)
    console.error('[subLaunch] session over budget; dropped locales', dropped);
  if (kept.size === 0) return null;
  return servedFor(
    args.fullQuestions,
    args.translations,
    keyQuestions,
    kept,
    args.quizLanguage
  );
}
