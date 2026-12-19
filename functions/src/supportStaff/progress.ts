import { stripTagsOnce } from '../writingResponseState';
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import type { CaseloadKind } from './caseload';

function plainLabel(html: string): string {
  let text = html;
  let prev;
  do {
    prev = text;
    text = stripTagsOnce(text, true);
  } while (text !== prev);
  return text.replace(/[<>]/g, '');
}

type Doc = Record<string, unknown>;

export type CaseloadProgressUnit = 'answered' | 'mastered' | 'slides' | 'words';

export interface CaseloadBuckets {
  new: number;
  learning: number;
  familiar: number;
  mastered: number;
}

export interface CaseloadProgress {
  unit: CaseloadProgressUnit;
  done: number;
  total: number | null;
  buckets?: CaseloadBuckets;
}

export interface SessionProgressInfo {
  total: number | null;
  cardIds: string[];
  items: { id: string; label: string }[];
  threshold: number;
  flashcardKind: 'study' | 'check' | null;
}

const DEFAULT_MASTERY = 3;

const asRecord = (v: unknown): Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Doc) : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

const ms = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const t = v as { toMillis?: () => number } | null;
  return t && typeof t.toMillis === 'function' ? t.toMillis() : null;
};

const CONTENT: Partial<
  Record<CaseloadKind, { flag: string; doc: string; field: string }>
> = {
  'video-activity': {
    flag: 'questionsInContent',
    doc: 'questions',
    field: 'publicQuestions',
  },
  'guided-learning': {
    flag: 'stepsInContent',
    doc: 'steps',
    field: 'publicSteps',
  },
  flashcards: { flag: 'cardsInContent', doc: 'cards', field: 'cards' },
};

const ITEMS_FIELD: Partial<Record<CaseloadKind, string[]>> = {
  'video-activity': ['publicQuestions', 'questions'],
  'guided-learning': ['publicSteps'],
  flashcards: ['cards'],
};

const LABEL_MAX = 160;

const INFO_TTL_MS = 10 * 60_000;
const infoCache = new Map<string, { at: number; info: SessionProgressInfo }>();

export async function sessionProgressInfo(
  kind: CaseloadKind,
  ref: DocumentReference,
  session: Doc,
  now = Date.now()
): Promise<SessionProgressInfo> {
  const key = `${kind}:${ref.id}`;
  const hit = infoCache.get(key);
  if (hit && now - hit.at < INFO_TTL_MS) return hit.info;
  const info = await readProgressInfo(kind, ref, session);
  if (infoCache.size > 2000) infoCache.clear();
  infoCache.set(key, { at: now, info });
  return info;
}

async function readProgressInfo(
  kind: CaseloadKind,
  ref: DocumentReference,
  session: Doc
): Promise<SessionProgressInfo> {
  let items: unknown[] | null;
  const content = CONTENT[kind];
  if (content && session[content.flag] === true) {
    const snap = await ref.collection('content').doc(content.doc).get();
    items = list(snap.get(content.field));
  } else {
    const field = (ITEMS_FIELD[kind] ?? []).find((f) =>
      Array.isArray(session[f])
    );
    items = field ? list(session[field]) : null;
  }
  const total =
    kind === 'quiz' ? num(session.totalQuestions) : (items?.length ?? null);
  return {
    total,
    items: (items ?? []).flatMap((it, i) => {
      const r = asRecord(it);
      const id = typeof r.id === 'string' ? r.id : String(i);
      const raw = [r.term, r.label, r.text].find(
        (v): v is string => typeof v === 'string' && v.trim() !== ''
      );
      return kind === 'quiz'
        ? []
        : [
            {
              id,
              label: plainLabel(raw ?? '')
                .trim()
                .slice(0, LABEL_MAX),
            },
          ];
    }),
    cardIds:
      kind === 'flashcards'
        ? (items ?? [])
            .map((c) => asRecord(c).id)
            .filter((id): id is string => typeof id === 'string')
        : [],
    threshold: num(session.masteryThreshold) ?? DEFAULT_MASTERY,
    flashcardKind:
      kind !== 'flashcards'
        ? null
        : session.kind === 'check'
          ? 'check'
          : 'study',
  };
}

export async function readGlProgress(
  db: Firestore,
  sessionId: string,
  uid: string
): Promise<Doc | null> {
  const snap = await db
    .collection('guided_learning_sessions')
    .doc(sessionId)
    .collection('progress')
    .doc(uid)
    .get();
  return snap.exists ? (snap.data() ?? {}) : null;
}

const answeredLive = (e: unknown): boolean => {
  const r = asRecord(e);
  return (
    r.done === true ||
    (num(r.attempts) ?? 0) > 0 ||
    (typeof r.response === 'string' && r.response.trim() !== '')
  );
};

function flashcardProgress(
  d: Doc,
  info: SessionProgressInfo
): CaseloadProgress {
  const subset =
    info.flashcardKind === 'check'
      ? list(d.cardSubset).filter((id): id is string => typeof id === 'string')
      : [];
  const ids = subset.length > 0 ? subset : info.cardIds;
  if (info.flashcardKind === 'check') {
    const submitted = num(d.submittedAt) !== null && Array.isArray(d.answerLog);
    return {
      unit: 'answered',
      done: submitted
        ? list(d.answerLog).length
        : Object.values(asRecord(d.checkLog)).filter(answeredLive).length,
      total: num(d.total) ?? (ids.length || null),
    };
  }
  const cards = asRecord(d.cards);
  const buckets: CaseloadBuckets = {
    new: 0,
    learning: 0,
    familiar: 0,
    mastered: 0,
  };
  for (const id of ids) {
    const streak = num(asRecord(cards[id]).s) ?? 0;
    if (streak >= info.threshold) buckets.mastered += 1;
    else if (streak === 0) buckets.new += 1;
    else if (streak === 1) buckets.learning += 1;
    else buckets.familiar += 1;
  }
  return {
    unit: 'mastered',
    done: buckets.mastered,
    total: ids.length,
    buckets,
  };
}

export function progressOf(
  kind: CaseloadKind,
  d: Doc | null,
  info: SessionProgressInfo | null,
  gl: Doc | null = null
): CaseloadProgress | null {
  const total = info?.total ?? null;
  switch (kind) {
    case 'quiz': {
      if (!d) return null;
      const served = list(d.servedQuestionIds).length;
      return {
        unit: 'answered',
        done: list(d.answers).length,
        total: served || total,
      };
    }
    case 'video-activity':
      return d
        ? { unit: 'answered', done: list(d.answers).length, total }
        : null;
    case 'guided-learning': {
      if (d && ms(d.completedAt) !== null && total !== null)
        return { unit: 'slides', done: total, total };
      if (!gl) return null;
      const furthest = Math.max(0, num(gl.furthestStepIdx) ?? 0) + 1;
      return {
        unit: 'slides',
        done: total !== null ? Math.min(furthest, total) : furthest,
        total,
      };
    }
    case 'flashcards':
      return d && info ? flashcardProgress(d, info) : null;
    case 'writing': {
      const words = num(asRecord(d?.summary).wordCount);
      return d && words !== null
        ? { unit: 'words', done: words, total: null }
        : null;
    }
    default:
      return null;
  }
}

export function activeAtOf(
  kind: CaseloadKind,
  d: Doc | null,
  gl: Doc | null = null
): number | null {
  const latest = (...vs: unknown[]): number | null => {
    const all = vs.map(ms).filter((v): v is number => v !== null);
    return all.length > 0 ? Math.max(...all) : null;
  };
  switch (kind) {
    case 'quiz':
      return d
        ? latest(d.lastWriteAt, d.attemptStartedAt, d.joinedAt, d.submittedAt)
        : null;
    case 'video-activity':
      return d
        ? latest(
            d.joinedAt,
            d.completedAt,
            ...list(d.answers).map((a) => asRecord(a).answeredAt)
          )
        : null;
    case 'guided-learning':
      return latest(gl?.updatedAt, d?.startedAt, d?.completedAt);
    case 'mini-app':
      return d ? latest(d.lastSubmittedAt, d.submittedAt) : null;
    case 'flashcards':
      return d ? latest(d.lastActiveAt, d.submittedAt) : null;
    case 'writing':
      return d
        ? latest(d.updatedAt, asRecord(d.summary).savedAt, d.turnedInAt)
        : null;
    default:
      return null;
  }
}

export type CaseloadDetailState =
  'done' | 'open' | 'new' | 'learning' | 'familiar' | 'mastered';

export interface CaseloadDetailItem {
  label: string;
  state: CaseloadDetailState;
  answer?: string | null;
  correct?: boolean | null;
}

const ANSWER_MAX = 500;

export function detailOf(
  kind: CaseloadKind,
  d: Doc | null,
  info: SessionProgressInfo | null,
  gl: Doc | null = null
): CaseloadDetailItem[] | null {
  if (!info || info.items.length === 0) return null;
  switch (kind) {
    case 'flashcards': {
      const check = info.flashcardKind === 'check';
      const subset = check
        ? list(d?.cardSubset).filter(
            (id): id is string => typeof id === 'string'
          )
        : [];
      const items =
        subset.length > 0
          ? info.items.filter((it) => subset.includes(it.id))
          : info.items;
      if (check) {
        const answered = new Set<string>([
          ...Object.entries(asRecord(d?.checkLog))
            .filter(([, e]) => answeredLive(e))
            .map(([id]) => id),
          ...list(d?.answerLog)
            .map((e) => asRecord(e).cardId)
            .filter((id): id is string => typeof id === 'string'),
        ]);
        return items.map((it) => ({
          label: it.label,
          state: answered.has(it.id) ? 'done' : 'open',
        }));
      }
      const cards = asRecord(d?.cards);
      return items.map((it) => {
        const streak = num(asRecord(cards[it.id]).s) ?? 0;
        const state: CaseloadDetailState =
          streak >= info.threshold
            ? 'mastered'
            : streak === 0
              ? 'new'
              : streak === 1
                ? 'learning'
                : 'familiar';
        return { label: it.label, state };
      });
    }
    case 'guided-learning': {
      const all = d !== null && ms(d.completedAt) !== null;
      const furthest = gl ? (num(gl.furthestStepIdx) ?? -1) : -1;
      return info.items.map((it, i) => ({
        label: it.label,
        state: all || i <= furthest ? 'done' : 'open',
      }));
    }
    case 'video-activity': {
      const byId = new Map(
        list(d?.answers).map((a) => [asRecord(a).questionId, asRecord(a)])
      );
      return info.items.map((it) => {
        const a = byId.get(it.id);
        const answer =
          typeof a?.answer === 'string' ? a.answer.slice(0, ANSWER_MAX) : null;
        return {
          label: it.label,
          state: a ? 'done' : 'open',
          answer,
          correct: typeof a?.isCorrect === 'boolean' ? a.isCorrect : null,
        };
      });
    }
    default:
      return null;
  }
}
