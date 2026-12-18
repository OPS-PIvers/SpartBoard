import { useSyncExternalStore } from 'react';
import type { FlashcardCard, FlashcardCardSpeak, FlashcardSet } from '@/types';
import { speakLanguageOf } from '@/config/pronunciationGroups';
import { logError } from '@/utils/logError';
import { callVoiceLookup, type SpeakLookupCall } from './lookupSpeakReferences';
import {
  keepSpeakConfirmation,
  speakForTerm,
  speakVersionMatches,
} from './speakEditorState';

export const VOICE_BATCH_SIZE = 5;
export const VOICE_PARALLEL_CALLS = 3;

export interface VoiceFillProgress {
  done: number;
  total: number;
}

export type VoiceFillWrite = (
  merge: (latest: FlashcardSet) => FlashcardSet,
  final: boolean
) => Promise<void>;

interface Job {
  queue: FlashcardCard[];
  keys: Map<string, string>;
  done: number;
  total: number;
  running: number;
  writing: Promise<void>;
  writeQueued: boolean;
  write: VoiceFillWrite;
  call: SpeakLookupCall;
  language: NonNullable<ReturnType<typeof speakLanguageOf>>;
}

const jobs = new Map<string, Job>();
const results = new Map<string, Map<string, FlashcardCardSpeak>>();
const listeners = new Set<() => void>();
const progress = new Map<string, VoiceFillProgress>();

let snapshot: ReadonlyMap<string, VoiceFillProgress> = new Map();
let exhaustedDay: string | null = null;

const utcDay = (): string => new Date().toISOString().slice(0, 10);

const isDailyVoiceLimit = (err: unknown): boolean => {
  const details =
    typeof err === 'object' && err !== null
      ? (err as { details?: unknown }).details
      : undefined;
  return (
    typeof details === 'object' &&
    details !== null &&
    (details as { reason?: unknown }).reason === 'speakVoiceDaily'
  );
};

const notify = (): void => {
  snapshot = new Map(progress);
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const getSnapshot = () => snapshot;

export const useVoiceFillProgress = (): ReadonlyMap<
  string,
  VoiceFillProgress
> => useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

const overrideKey = (speak: FlashcardCardSpeak): string =>
  JSON.stringify(
    Object.entries(speak.ipaOverride ?? {}).sort(([a], [b]) =>
      a.localeCompare(b)
    )
  );

const fillKey = (speak: FlashcardCardSpeak): string =>
  JSON.stringify([
    speak.term,
    [...(speak.dialects ?? [])].sort(),
    overrideKey(speak),
  ]);

export const cardWaitsOnVoices = (card: FlashcardCard): boolean => {
  const speak = speakForTerm(card);
  return (
    !!speak &&
    speakVersionMatches(speak.g2pVersion, true) &&
    Array.isArray(speak.refs) &&
    Array.isArray(speak.dialects) &&
    speak.dialects.length > 0
  );
};

export function applyVoiceResults<T extends Pick<FlashcardSet, 'id' | 'cards'>>(
  set: T
): T {
  const found = results.get(set.id);
  if (!found) return set;
  let changed = false;
  const cards = set.cards.map((card) => {
    const next = found.get(card.id);
    const speak = speakForTerm(card);
    if (
      !next ||
      speakVersionMatches(next.g2pVersion, true) ||
      !speak ||
      !cardWaitsOnVoices(card) ||
      fillKey(speak) !== fillKey(next)
    )
      return card;
    changed = true;
    return { ...card, speak: keepSpeakConfirmation(speak, next) };
  });
  return changed ? { ...set, cards } : set;
}

const scheduleWrite = (
  setId: string,
  job: Job,
  final = false
): Promise<void> => {
  if (job.writeQueued && !final) return job.writing;
  job.writeQueued = true;
  job.writing = job.writing
    .then(async () => {
      job.writeQueued = false;
      await job.write((latest) => applyVoiceResults(latest), final);
    })
    .catch((err: unknown) => logError('speakVoiceFill.write', err, { setId }));
  return job.writing;
};

const variantCount = (card: FlashcardCard): number => {
  const speak = speakForTerm(card);
  const espeak = speak?.refs.filter((ref) => ref.source !== 'voice').length;
  return Math.max(
    1,
    Math.ceil((espeak ?? 0) / Math.max(1, speak?.dialects?.length ?? 1))
  );
};

const takeBatch = (job: Job): FlashcardCard[] => {
  const first = job.queue.shift();
  if (!first) return [];
  const dialects = JSON.stringify(speakForTerm(first)?.dialects);
  const batch = [first];
  let weight = variantCount(first);
  for (let i = 0; i < job.queue.length && weight < VOICE_BATCH_SIZE;) {
    const next = job.queue[i];
    if (
      JSON.stringify(speakForTerm(next)?.dialects) === dialects &&
      weight + variantCount(next) <= VOICE_BATCH_SIZE
    ) {
      batch.push(...job.queue.splice(i, 1));
      weight += variantCount(next);
    } else {
      i++;
    }
  }
  return batch;
};

async function runWorker(setId: string, job: Job): Promise<void> {
  for (let batch = takeBatch(job); batch.length > 0; batch = takeBatch(job)) {
    try {
      const dialects = speakForTerm(batch[0])?.dialects ?? [];
      const sent = new Map(
        batch.map((card) => [card.id, job.keys.get(card.id)] as const)
      );
      const out = await job.call({
        language: job.language,
        dialects,
        terms: batch.map((card) => {
          const ipaOverride = speakForTerm(card)?.ipaOverride;
          return {
            cardId: card.id,
            term: card.term,
            ...(ipaOverride ? { ipaOverride } : {}),
          };
        }),
      });
      const found = results.get(setId) ?? new Map<string, FlashcardCardSpeak>();
      results.set(setId, found);
      for (const card of batch) {
        const speak = out.cards[card.id];
        if (speak && job.keys.get(card.id) === sent.get(card.id)) {
          found.set(card.id, speak);
        }
      }
      void scheduleWrite(setId, job);
    } catch (err) {
      if (isDailyVoiceLimit(err)) {
        exhaustedDay = utcDay();
        job.queue = [];
      } else {
        logError('speakVoiceFill.lookup', err, { setId });
      }
    }
    job.done += batch.length;
    progress.set(setId, { done: job.done, total: job.total });
    notify();
  }
}

async function finish(setId: string, job: Job): Promise<void> {
  job.running--;
  if (job.running > 0 || job.queue.length > 0) return;
  await scheduleWrite(setId, job, true);
  if (jobs.get(setId) !== job || job.running > 0 || job.queue.length > 0)
    return;
  jobs.delete(setId);
  progress.delete(setId);
  notify();
}

export function startVoiceFill(
  set: Pick<FlashcardSet, 'id' | 'cards' | 'termLanguage'>,
  write: VoiceFillWrite,
  call: SpeakLookupCall = callVoiceLookup
): void {
  const language = speakLanguageOf(set.termLanguage);
  if (!language || exhaustedDay === utcDay()) return;
  const waiting = applyVoiceResults(set).cards.filter(cardWaitsOnVoices);
  if (waiting.length === 0) return;
  const job: Job = jobs.get(set.id) ?? {
    queue: [],
    keys: new Map(),
    done: 0,
    total: 0,
    running: 0,
    writing: Promise.resolve(),
    writeQueued: false,
    write,
    call,
    language,
  };
  job.write = write;
  job.call = call;
  job.language = language;
  for (const card of waiting) {
    const speak = speakForTerm(card);
    if (!speak) continue;
    const key = fillKey(speak);
    if (job.keys.get(card.id) === key) continue;
    job.keys.set(card.id, key);
    const queued = job.queue.length;
    job.queue = job.queue.filter((other) => other.id !== card.id);
    job.queue.push(card);
    if (job.queue.length > queued) job.total++;
  }
  if (job.queue.length === 0) return;
  jobs.set(set.id, job);
  progress.set(set.id, { done: job.done, total: job.total });
  notify();
  const batches = Math.ceil(
    job.queue.reduce((n, card) => n + variantCount(card), 0) / VOICE_BATCH_SIZE
  );
  while (job.running < Math.min(VOICE_PARALLEL_CALLS, batches)) {
    job.running++;
    void runWorker(set.id, job).finally(() => void finish(set.id, job));
  }
}

export function resetVoiceFillForTests(): void {
  jobs.clear();
  results.clear();
  progress.clear();
  exhaustedDay = null;
  notify();
}
