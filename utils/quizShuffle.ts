import type { QuizPublicQuestion } from '@/types';
import { reindexChoiceArray } from './quizLocalizedArrays';

function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededPermutation(length: number, seed: string): number[] {
  const result = Array.from({ length }, (_, i) => i);
  if (length <= 1) return result;
  const rng = mulberry32(cyrb53(seed));
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  if (items.length <= 1) return items.slice();
  return seededPermutation(items.length, seed).map((i) => items[i]);
}

export function shuffleQuestionForStudent(
  q: QuizPublicQuestion,
  studentSeed: string
): QuizPublicQuestion {
  const seed = `${studentSeed}:${q.id}`;
  if (
    (q.type === 'MC' || q.type === 'MA') &&
    q.choices &&
    q.choices.length > 1 &&
    q.keepOptionOrder !== true
  ) {
    return reindexChoiceArray(
      q,
      'choices',
      seededPermutation(q.choices.length, seed)
    );
  }
  if (q.type === 'Matching' && q.matchingRight && q.matchingRight.length > 1) {
    return reindexChoiceArray(
      q,
      'matchingRight',
      seededPermutation(q.matchingRight.length, seed)
    );
  }
  if (
    q.type === 'Categorize' &&
    q.categoryCards &&
    q.categoryCards.length > 1
  ) {
    return reindexChoiceArray(
      q,
      'categoryCards',
      seededPermutation(q.categoryCards.length, seed)
    );
  }
  if (q.type === 'Ordering' && q.orderingItems && q.orderingItems.length > 1) {
    return reindexChoiceArray(
      q,
      'orderingItems',
      seededPermutation(q.orderingItems.length, seed)
    );
  }
  return q;
}

export function groupIntoStimulusUnits<
  T extends Pick<
    QuizPublicQuestion,
    'stimulusIds' | 'modifiedStimulusIds' | 'modifiedLevel2' | 'partGroup'
  >,
>(questions: readonly T[]): T[][] {
  const parent = questions.map((_, i) => i);
  const find = (x: number): number =>
    parent[x] === x ? x : (parent[x] = find(parent[x]));
  const union = (a: number, b: number) => {
    parent[find(a)] = find(b);
  };
  const firstIndexByStimulus = new Map<string, number>();
  const firstIndexByPart = new Map<string, number>();
  questions.forEach((q, i) => {
    for (const sid of [
      ...(q.stimulusIds ?? []),
      ...(q.modifiedStimulusIds ?? []),
      ...(q.modifiedLevel2?.stimulusIds ?? []),
    ]) {
      const first = firstIndexByStimulus.get(sid);
      if (first === undefined) firstIndexByStimulus.set(sid, i);
      else union(first, i);
    }
    if (q.partGroup) {
      const first = firstIndexByPart.get(q.partGroup);
      if (first === undefined) firstIndexByPart.set(q.partGroup, i);
      else union(first, i);
    }
  });
  const unitByRoot = new Map<number, T[]>();
  const units: T[][] = [];
  questions.forEach((q, i) => {
    const root = find(i);
    let unit = unitByRoot.get(root);
    if (!unit) {
      unit = [];
      unitByRoot.set(root, unit);
      units.push(unit);
    }
    unit.push(q);
  });
  return units;
}

export function shufflePublicQuestions<
  T extends Pick<
    QuizPublicQuestion,
    | 'id'
    | 'stimulusIds'
    | 'modifiedStimulusIds'
    | 'modifiedLevel2'
    | 'partGroup'
  >,
>(questions: readonly T[], attemptSeed: string): T[] {
  const units = groupIntoStimulusUnits(questions);
  return seededShuffle(units, `${attemptSeed}:question-order`).flat();
}

export function seededBankOrder(
  length: number,
  seed: string,
  avoidIdentity = false
): number[] {
  for (let salt = 0; ; salt++) {
    const order = seededPermutation(length, `${seed}:bank:${salt}`);
    if (!avoidIdentity || length < 2 || order.some((v, i) => v !== i)) {
      return order;
    }
  }
}
