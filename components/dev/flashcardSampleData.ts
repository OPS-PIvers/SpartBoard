// Spanish food set with Speak sounds, and a class's Check and study progress on it, for the Playground's Flashcards views.

import type {
  FlashcardCard,
  FlashcardCardProgress,
  FlashcardSet,
  FlashcardSpeakProgress,
  FlashcardSpeakReference,
} from '@/types';
import type { FlashcardResultRecord } from '@/utils/flashcardResults';
import { normalizeFlashcardsSpeakAdminConfig } from '@/config/flashcardsSpeakAdmin';
import { buildSpeakStamp } from '@/components/widgets/Flashcards/utils/flashcardAssign';

const NOW = Date.now();
const MIN = 60_000;
const DAY = 86_400_000;

/** A sample student: their id and their class. */
export interface SampleStudent {
  uid: string;
  classId: string;
}

// Spanish words with the sounds Speak marks, as sound:letters pairs.
const WORDS: Array<[string, string, string]> = [
  ['manzana', 'apple', 'm:m a:a n:n s:z a:a n:n a:a'],
  ['pan', 'bread', 'p:p a:a n:n'],
  ['queso', 'cheese', 'k:qu e:e s:s o:o'],
  ['leche', 'milk', 'l:l e:e tʃ:ch e:e'],
  ['agua', 'water', 'a:a ɣ:g u:u a:a'],
  ['arroz', 'rice', 'a:a r:rr o:o s:z'],
  ['pollo', 'chicken', 'p:p o:o ʝ:ll o:o'],
  ['pescado', 'fish', 'p:p e:e s:s k:c a:a ð:d o:o'],
  ['huevo', 'egg', 'w:hu e:e β:v o:o'],
  ['naranja', 'orange', 'n:n a:a ɾ:r a:a n:n x:j a:a'],
  ['fresa', 'strawberry', 'f:f ɾ:r e:e s:s a:a'],
  ['zanahoria', 'carrot', 's:z a:a n:n a:ah o:o ɾ:r i:i a:a'],
  ['cebolla', 'onion', 's:c e:e b:b o:o ʝ:ll a:a'],
  ['tomate', 'tomato', 't:t o:o m:m a:a t:t e:e'],
  ['galleta', 'cookie', 'ɡ:g a:a ʝ:ll e:e t:t a:a'],
  ['jugo', 'juice', 'x:j u:u ɣ:g o:o'],
  ['carne', 'meat', 'k:c a:a ɾ:r n:n e:e'],
  ['sopa', 'soup', 's:s o:o p:p a:a'],
  ['ensalada', 'salad', 'e:e n:n s:s a:a l:l a:a ð:d a:a'],
  ['mantequilla', 'butter', 'm:m a:a n:n t:t e:e k:qu i:i ʝ:ll a:a'],
];

const speakRef = (spelled: string): FlashcardSpeakReference => {
  const sounds = spelled.split(' ').map((pair) => pair.split(':'));
  const letterSpans: number[] = [];
  let at = 0;
  for (const [, letters] of sounds) {
    letterSpans.push(at, at + letters.length);
    at += letters.length;
  }
  return {
    dialect: 'es-419',
    tokens: sounds.map(([token]) => token),
    stress: [0],
    letterSpans,
  };
};

export const CARDS: FlashcardCard[] = WORDS.map(
  ([term, definition, sounds]) => ({
    id: `card-${term}`,
    term,
    definition,
    speak: {
      term,
      refs: [speakRef(sounds)],
      g2pVersion: 'dev',
      status: 'ready',
    },
  })
);

export const SET: FlashcardSet = {
  id: 'pg-food-set',
  title: 'Spanish: food and drink',
  description: '',
  termLanguage: 'es-MX',
  definitionLanguage: 'en-US',
  cards: CARDS,
  speak: {
    dialects: ['es-419'],
    preset: 'beginner',
    strict: false,
    groups: {},
    attempts: 3,
    example: false,
  },
  folderId: null,
  createdAt: NOW - 30 * DAY,
  updatedAt: NOW - 2 * DAY,
};

export const SPEAK_STAMP = buildSpeakStamp(
  SET,
  true,
  normalizeFlashcardsSpeakAdminConfig({ attempts: 3, unclearConfidence: 0.5 }),
  true
);

// Common wrong answers, so the card results read like a real class.
const WRONG: Record<string, string> = {
  'card-manzana': 'orange',
  'card-queso': 'cake',
  'card-arroz': 'beans',
  'card-pescado': 'chicken',
  'card-naranja': 'apple',
  'card-zanahoria': 'potato',
  'card-cebolla': 'garlic',
  'card-galleta': 'cake',
  'card-mantequilla': 'jam',
  'card-huevo': 'bread',
};

// Most students miss a few cards; every sixth one is still struggling.
const missFor = (student: number, card: number): boolean =>
  (student * 7 + card * 3) % 11 < (student % 6 === 5 ? 6 : (student % 4) + 1);

/** Check progress: the last 3 opened but not started, the 6 before them working (one hand up, one idle), the rest submitted. */
export const checkResults = (
  students: readonly SampleStudent[]
): FlashcardResultRecord[] =>
  students.map(({ uid, classId }, s) => {
    const notStarted = students.length - 3;
    const working = notStarted - 6;
    if (s >= notStarted)
      return {
        studentUid: uid,
        classId,
        studyMs: 0,
        lastActiveAt: NOW - 20 * MIN,
      };
    const answerLog = CARDS.map((card, c) => {
      const miss = missFor(s, c);
      return {
        cardId: card.id,
        response: miss ? (WRONG[card.id] ?? '') : card.definition,
        correct: !miss,
        attempts: miss ? 2 : 1,
      };
    });
    if (s >= working) {
      const answered = 6 + (s - working) * 2;
      return {
        studentUid: uid,
        classId,
        studyMs: answered * 40_000,
        lastActiveAt: s === notStarted - 1 ? NOW - 6 * MIN : NOW - 20_000,
        checkLog: Object.fromEntries(
          answerLog
            .slice(0, answered)
            .map((entry) => [
              entry.cardId,
              { response: entry.response, attempts: 1, done: true },
            ])
        ),
        ...(s === working + 1 ? { handRaisedAt: NOW - 90_000 } : {}),
        ...(s === working + 3 ? { tabSwitchWarnings: 1 } : {}),
      };
    }
    const score = answerLog.filter((entry) => entry.correct).length;
    return {
      studentUid: uid,
      classId,
      studyMs: 9 * MIN + s * 23_000,
      lastActiveAt: NOW - (30 - s) * MIN,
      submittedAt: NOW - (30 - s) * MIN,
      score,
      total: CARDS.length,
      answerLog,
      completedAttempts: s % 5 === 0 ? 2 : 1,
      ...(s === 2
        ? { flags: [{ cardId: 'card-queso', response: 'the cheese' }] }
        : s === 9
          ? {
              flags: [
                { cardId: 'card-huevo', response: 'eggs' },
                { cardId: 'card-galleta', response: 'biscuit', accepted: true },
              ],
            }
          : {}),
    };
  });

export const cardProgress = (s: number, c: number): FlashcardCardProgress => {
  // The first four students have mastered every card.
  const level =
    s < 4 ? 4 : Math.max(0, Math.min(4, ((s * 5 + c * 3) % 7) - (c % 3)));
  return {
    s: level as FlashcardCardProgress['s'],
    due: NOW + level * DAY,
    c: level + 1,
    w: missFor(s, c) ? 2 : (c + s) % 4 === 0 ? 1 : 0,
  };
};

const speakProgress = (s: number, c: number): FlashcardSpeakProgress => {
  const base = cardProgress(s + 3, c);
  const best = 55 + ((s * 11 + c * 7) % 45);
  return {
    ...base,
    best,
    last: Math.max(30, best - (c % 3) * 12),
    tries: 1 + (c % 3),
  };
};

const SPEAK_SOUNDS = ['ɾ', 'r', 'x', 'ʝ', 'β', 'ð', 'ɣ', 'tʃ', 'e', 'o'];

/** Study progress across modes; the last 4 opened the set but not started. */
export const studyResults = (
  students: readonly SampleStudent[]
): FlashcardResultRecord[] =>
  students.map(({ uid, classId }, s) => {
    if (s >= students.length - 4)
      return { studentUid: uid, classId, studyMs: 0, lastActiveAt: NOW - DAY };
    const reach = s < 4 ? CARDS.length : 8 + ((s * 3) % 13);
    const speaks = s % 3 !== 2;
    return {
      studentUid: uid,
      classId,
      round: 2 + (s % 4),
      studyMs: (12 + s * 3) * MIN,
      lastActiveAt: NOW - (s % 6) * 7 * MIN,
      modesUsed: speaks
        ? ['flashcards', 'write', 'speak']
        : ['flashcards', 'test'],
      cards: Object.fromEntries(
        CARDS.slice(0, reach).map((card, c) => [card.id, cardProgress(s, c)])
      ),
      tests: [
        { at: NOW - 2 * DAY, count: 20, score: 11 + (s % 6) },
        { at: NOW - DAY, count: 20, score: 14 + (s % 6) },
      ],
      ...(speaks
        ? {
            speak: Object.fromEntries(
              CARDS.slice(0, reach - 2).map((card, c) => [
                card.id,
                speakProgress(s, c),
              ])
            ),
            speakSounds: Object.fromEntries(
              SPEAK_SOUNDS.map((token, t) => [
                token,
                {
                  n: 6 + ((s + t) % 9),
                  m: t < 3 ? 2 + ((s + t) % 4) : (s + t) % 3,
                  f: t === 1 ? 1 + (s % 2) : 0,
                },
              ])
            ),
          }
        : {}),
    };
  });
