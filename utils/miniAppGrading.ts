export type MiniAppQuestionType =
  'mc' | 'multi' | 'tf' | 'numeric' | 'short' | 'order' | 'other';

export interface ManifestQuestion {
  id: string;
  type: MiniAppQuestionType;
  prompt: string;
  points?: number;
}

export interface AnswerKeyEntry {
  correct?: unknown;
  tolerance?: number;
  accepted?: string[];
}

export interface ResultItem {
  id: string;
  answer: unknown;
  correct?: boolean;
  points?: number;
}

export interface ParsedResult {
  items: ResultItem[];
  score?: number;
  maxScore?: number;
  data?: Record<string, unknown>;
}

export interface GradedItem {
  id: string;
  answer: unknown;
  correct: boolean | null;
  points: number;
  earned: number;
  gradedBy: 'server' | 'app' | null;
}

export interface GradeOutcome {
  items: GradedItem[];
  score: number | null;
  maxScore: number | null;
  gradedBy: 'server' | 'app' | null;
}

export const MAX_RESULT_ITEMS = 200;
export const MAX_RESULT_BYTES = 20_000;
const MAX_ID_LENGTH = 128;
const QUESTION_TYPES: readonly MiniAppQuestionType[] = [
  'mc',
  'multi',
  'tf',
  'numeric',
  'short',
  'order',
  'other',
];

export class MiniAppResultError extends Error {}

const fail = (message: string): never => {
  throw new MiniAppResultError(message);
};

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isQuestionType = (value: unknown): value is MiniAppQuestionType =>
  QUESTION_TYPES.includes(value as MiniAppQuestionType);

export const jsonBytes = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value ?? null)).length;

const NAME_KEY =
  /^(first|last|full|given|family|sur|middle|display|student|user|nick)?name$/;
const EMAIL_VALUE = /[^\s@]+@[^\s@]+\.[^\s@]+/;

const isPrivateKey = (key: string): boolean => {
  const flat = key.toLowerCase().replace(/[\s_-]/g, '');
  return NAME_KEY.test(flat) || flat.includes('email');
};

const isEmailLike = (value: unknown): boolean =>
  typeof value === 'string' && EMAIL_VALUE.test(value);

export function stripPrivateFields(value: unknown, depth = 0): unknown {
  if (depth > 20) return null;
  if (isEmailLike(value)) return null;
  if (Array.isArray(value))
    return value
      .filter((entry) => !isEmailLike(entry))
      .map((entry) => stripPrivateFields(entry, depth + 1));
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (isPrivateKey(key) || isEmailLike(entry)) continue;
      const cleaned = stripPrivateFields(entry, depth + 1);
      if (cleaned !== undefined) out[key] = cleaned;
    }
    return out;
  }
  return value;
}

export function parseMiniAppResult(raw: unknown): ParsedResult {
  if (!isRecord(raw)) return fail('The result must be an object.');
  if (jsonBytes(raw) > MAX_RESULT_BYTES)
    fail('The result is larger than 20 KB.');
  const rawItems = raw.items ?? [];
  if (!Array.isArray(rawItems)) return fail('items must be a list.');
  if (rawItems.length > MAX_RESULT_ITEMS)
    fail('A result can hold at most 200 items.');
  const seen = new Set<string>();
  const items = (rawItems as unknown[]).map((entry): ResultItem => {
    if (!isRecord(entry)) return fail('Each item must be an object.');
    const id = entry.id;
    if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID_LENGTH)
      return fail('Each item needs an id.');
    if (seen.has(id)) fail(`Item ${id} appears twice.`);
    seen.add(id);
    const item: ResultItem = { id, answer: entry.answer ?? null };
    if (entry.correct !== undefined) {
      if (typeof entry.correct !== 'boolean')
        fail(`Item ${id}: correct must be true or false.`);
      item.correct = entry.correct as boolean;
    }
    if (entry.points !== undefined) {
      if (!isFiniteNumber(entry.points) || entry.points < 0)
        fail(`Item ${id}: points must be a number of 0 or more.`);
      item.points = entry.points as number;
    }
    return item;
  });
  const parsed: ParsedResult = { items };
  if (raw.score !== undefined) {
    if (!isFiniteNumber(raw.score) || raw.score < 0)
      fail('score must be a number of 0 or more.');
    parsed.score = raw.score as number;
  }
  if (raw.maxScore !== undefined) {
    if (!isFiniteNumber(raw.maxScore) || raw.maxScore <= 0)
      fail('maxScore must be a number above 0.');
    parsed.maxScore = raw.maxScore as number;
  }
  if (raw.data !== undefined) {
    if (!isRecord(raw.data)) fail('data must be an object.');
    parsed.data = raw.data as Record<string, unknown>;
  }
  return parsed;
}

export function readManifest(raw: unknown): ManifestQuestion[] {
  if (!isRecord(raw) || !Array.isArray(raw.questions)) return [];
  const out: ManifestQuestion[] = [];
  const seen = new Set<string>();
  for (const q of raw.questions as unknown[]) {
    if (!isRecord(q) || typeof q.id !== 'string' || seen.has(q.id)) continue;
    if (!isQuestionType(q.type)) continue;
    seen.add(q.id);
    out.push({
      id: q.id,
      type: q.type,
      prompt: typeof q.prompt === 'string' ? q.prompt : '',
      ...(isFiniteNumber(q.points) && q.points >= 0
        ? { points: q.points }
        : {}),
    });
  }
  return out;
}

export function readAnswerKey(raw: unknown): Map<string, AnswerKeyEntry> {
  const out = new Map<string, AnswerKeyEntry>();
  if (!isRecord(raw) || !isRecord(raw.questions)) return out;
  for (const [id, entry] of Object.entries(raw.questions)) {
    if (!isRecord(entry)) continue;
    const parsed: AnswerKeyEntry = {};
    if (entry.correct !== undefined) parsed.correct = entry.correct;
    if (isFiniteNumber(entry.tolerance) && entry.tolerance >= 0)
      parsed.tolerance = entry.tolerance;
    if (Array.isArray(entry.accepted))
      parsed.accepted = entry.accepted.filter(
        (a): a is string => typeof a === 'string'
      );
    out.set(id, parsed);
  }
  return out;
}

const scalar = (value: unknown): string | null =>
  typeof value === 'string' ||
  typeof value === 'number' ||
  typeof value === 'boolean'
    ? String(value)
    : null;

const normalizeText = (value: string): string =>
  value.trim().toLowerCase().replace(/\s+/g, ' ');

const sameScalar = (a: unknown, b: unknown): boolean => {
  const left = scalar(a);
  return left !== null && left === scalar(b);
};

const scalarList = (value: unknown): string[] | null => {
  if (!Array.isArray(value)) return null;
  const out = value.map(scalar);
  return out.every((v): v is string => v !== null) ? out : null;
};

export function keyGrades(
  type: MiniAppQuestionType,
  key: AnswerKeyEntry | undefined
): boolean {
  if (!key || type === 'other') return false;
  if (type === 'short')
    return (key.accepted?.length ?? 0) > 0 || typeof key.correct === 'string';
  if (type === 'multi' || type === 'order') return Array.isArray(key.correct);
  if (type === 'numeric') return isFiniteNumber(key.correct);
  return scalar(key.correct) !== null;
}

export function gradeAnswer(
  type: MiniAppQuestionType,
  key: AnswerKeyEntry,
  answer: unknown
): boolean {
  switch (type) {
    case 'mc':
      return sameScalar(answer, key.correct);
    case 'tf': {
      const a = scalar(answer)?.toLowerCase();
      const c = scalar(key.correct)?.toLowerCase();
      return a !== undefined && a === c;
    }
    case 'multi': {
      const a = scalarList(answer);
      const c = scalarList(key.correct);
      if (!a || !c) return false;
      const want = new Set(c);
      const got = new Set(a);
      return want.size === got.size && [...want].every((v) => got.has(v));
    }
    case 'order': {
      const a = scalarList(answer);
      const c = scalarList(key.correct);
      return (
        !!a && !!c && a.length === c.length && a.every((v, i) => v === c[i])
      );
    }
    case 'numeric': {
      const value =
        typeof answer === 'number'
          ? answer
          : typeof answer === 'string' && answer.trim() !== ''
            ? Number(answer)
            : NaN;
      if (!Number.isFinite(value) || !isFiniteNumber(key.correct)) return false;
      return Math.abs(value - key.correct) <= (key.tolerance ?? 0) + 1e-9;
    }
    case 'short': {
      if (typeof answer !== 'string' && typeof answer !== 'number')
        return false;
      const given = normalizeText(String(answer));
      const accepted = [
        ...(key.accepted ?? []),
        ...(typeof key.correct === 'string' ? [key.correct] : []),
      ].map(normalizeText);
      return accepted.includes(given);
    }
    default:
      return false;
  }
}

export function gradeMiniAppResult(
  result: ParsedResult,
  manifest: ManifestQuestion[],
  key: Map<string, AnswerKeyEntry>
): GradeOutcome {
  const byId = new Map(result.items.map((item) => [item.id, item]));
  const graded: GradedItem[] = [];
  if (manifest.length > 0) {
    const known = new Set(manifest.map((q) => q.id));
    for (const item of result.items)
      if (!known.has(item.id))
        fail(`Item ${item.id} is not in the app's questions.`);
    for (const q of manifest) {
      const item = byId.get(q.id);
      const entry = key.get(q.id);
      if (keyGrades(q.type, entry)) {
        const points = q.points ?? 1;
        const correct =
          item && entry ? gradeAnswer(q.type, entry, item.answer) : false;
        graded.push({
          id: q.id,
          answer: item?.answer ?? null,
          correct,
          points,
          earned: correct ? points : 0,
          gradedBy: 'server',
        });
      } else if (item?.correct !== undefined) {
        const points = q.points ?? item.points ?? 1;
        graded.push({
          id: q.id,
          answer: item.answer,
          correct: item.correct,
          points,
          earned: item.correct ? points : 0,
          gradedBy: 'app',
        });
      } else if (item) {
        graded.push({
          id: q.id,
          answer: item.answer,
          correct: null,
          points: 0,
          earned: 0,
          gradedBy: null,
        });
      }
    }
  } else {
    for (const item of result.items) {
      const points = item.points ?? 1;
      graded.push({
        id: item.id,
        answer: item.answer,
        correct: item.correct ?? null,
        points: item.correct === undefined ? 0 : points,
        earned: item.correct ? points : 0,
        gradedBy: item.correct === undefined ? null : 'app',
      });
    }
  }
  const scored = graded.filter((g) => g.gradedBy !== null);
  if (scored.length > 0) {
    const maxScore = scored.reduce((sum, g) => sum + g.points, 0);
    return {
      items: graded,
      score: scored.reduce((sum, g) => sum + g.earned, 0),
      maxScore,
      gradedBy: scored.some((g) => g.gradedBy === 'app') ? 'app' : 'server',
    };
  }
  if (
    result.score !== undefined &&
    result.maxScore !== undefined &&
    result.score <= result.maxScore
  )
    return {
      items: graded,
      score: result.score,
      maxScore: result.maxScore,
      gradedBy: 'app',
    };
  return { items: graded, score: null, maxScore: null, gradedBy: null };
}

const MAX_LEAK_CHECK_LENGTH = 500;

const canonicalChar = (code: number): number => {
  if (code < 128) return code >= 97 && code <= 122 ? code - 32 : code;
  const ch = String.fromCharCode(code);
  const upper = ch.toUpperCase();
  if (upper.length !== 1) return code;
  const folded = upper.charCodeAt(0);
  return code >= 128 && folded < 128 ? code : folded;
};

interface AnswerTrie {
  next: Map<number, number>;
  ends: Map<number, Set<string>>;
  size: number;
}

const ANSWER_EDGE_SPAN = 0x10000;

function answerTrie(entries: [string, string[]][]): AnswerTrie {
  const trie: AnswerTrie = { next: new Map(), ends: new Map(), size: 1 };
  for (const [id, values] of entries) {
    for (const value of values) {
      let node = 0;
      for (let i = 0; i < value.length; i++) {
        const edge =
          node * ANSWER_EDGE_SPAN + canonicalChar(value.charCodeAt(i));
        let child = trie.next.get(edge);
        if (child === undefined) {
          child = trie.size++;
          trie.next.set(edge, child);
        }
        node = child;
      }
      const ids = trie.ends.get(node) ?? new Set<string>();
      ids.add(id);
      trie.ends.set(node, ids);
    }
  }
  return trie;
}

function answerValueStarts(html: string): number[] {
  const starts: number[] = [];
  const words = /\w+/g;
  const opening = /['"]?\s*[:=]\s*(?:\[\s*)?['"]/y;
  for (let word = words.exec(html); word; word = words.exec(html)) {
    if (!/correct|answer|solution/i.test(word[0])) continue;
    opening.lastIndex = words.lastIndex;
    if (opening.test(html)) starts.push(opening.lastIndex);
  }
  return starts;
}

const isQuote = (code: number) => code === 34 || code === 39;

function leakedAnswers(
  html: string,
  entries: [string, string[]][]
): Set<string> {
  const leaked = new Set<string>();
  if (entries.every(([, values]) => values.length === 0)) return leaked;
  const starts = answerValueStarts(html);
  if (starts.length === 0) return leaked;
  const trie = answerTrie(entries);
  const folded = new Uint16Array(html.length);
  for (let i = 0; i < html.length; i++)
    folded[i] = canonicalChar(html.charCodeAt(i));
  for (const start of starts) {
    let node = 0;
    for (let i = start; i < html.length; i++) {
      const child = trie.next.get(node * ANSWER_EDGE_SPAN + folded[i]);
      if (child === undefined) break;
      node = child;
      const ids = trie.ends.get(node);
      if (ids && isQuote(html.charCodeAt(i + 1)))
        for (const id of ids) leaked.add(id);
    }
  }
  return leaked;
}

export function checkMiniAppSource(
  html: string,
  rawManifest: unknown,
  rawKey: unknown
): string[] {
  const problems: string[] = [];
  if (!/SpartBoard\.submit\s*\(/.test(html))
    problems.push('The app never sends results to SpartBoard.');
  if (!/data-spart-submit/.test(html))
    problems.push('The app has no Submit button for SpartBoard to show.');
  const questions =
    isRecord(rawManifest) && Array.isArray(rawManifest.questions)
      ? (rawManifest.questions as unknown[])
      : [];
  const seen = new Set<string>();
  for (const q of questions) {
    const id = isRecord(q) && typeof q.id === 'string' ? q.id.trim() : '';
    if (!id) problems.push('Every question needs an ID.');
    else if (seen.has(id)) problems.push(`Two questions use the ID ${id}.`);
    seen.add(id);
  }
  const key = [...readAnswerKey(rawKey)];
  const leaked = leakedAnswers(
    html,
    key.map(([id, entry]): [string, string[]] => [
      id,
      [
        ...(Array.isArray(entry.correct)
          ? (entry.correct as unknown[])
          : [entry.correct]),
        ...(entry.accepted ?? []),
      ].filter(
        (v): v is string =>
          typeof v === 'string' &&
          v.length > 1 &&
          v.length <= MAX_LEAK_CHECK_LENGTH
      ),
    ])
  );
  for (const [id] of key) {
    if (!seen.has(id))
      problems.push(`The answer key has ${id}, which is not a question.`);
    if (leaked.has(id))
      problems.push(`The app shows the answer to ${id} in its code.`);
  }
  return [...new Set(problems)];
}

export function miniAppSubmitCheck(html: string): {
  len: number;
  submits: boolean;
} {
  return {
    len: html.length,
    submits:
      /SPART_MINIAPP_(RESULT|SUBMIT)\b/.test(html) ||
      (/SpartBoard/.test(html) &&
        (/\bsubmit\s*(?:['"]\s*)?(?:\]\s*)?\(/.test(html) ||
          destructuresSubmit(html))),
  };
}

function destructuresSubmit(html: string): boolean {
  const assigned = /\s*=/y;
  let brace = html.indexOf('{');
  let segmentStart = 0;
  for (
    let close = html.indexOf('}');
    close !== -1 && brace !== -1;
    segmentStart = close + 1, close = html.indexOf('}', segmentStart)
  ) {
    if (brace < segmentStart) brace = html.indexOf('{', segmentStart);
    if (brace === -1 || brace > close) continue;
    assigned.lastIndex = close + 1;
    if (!assigned.test(html)) continue;
    if (/\bsubmit\b/.test(html.slice(brace, close))) return true;
  }
  return false;
}
