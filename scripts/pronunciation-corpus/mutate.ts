import type { SpeakLanguage } from '@/types';
import {
  PRONUNCIATION_GROUPS,
  RECOGNIZER_TOLERANCE,
  type PronunciationPair,
} from '@/config/pronunciationGroups';

export const HIGH_LOAD_SWAPS: ReadonlyArray<readonly [string, string]> = [
  ['l', 'n'],
  ['s', 'ʃ'],
  ['p', 'b'],
  ['i', 'e'],
  ['m', 'n'],
  ['k', 't'],
  ['a', 'i'],
  ['f', 's'],
];

export interface Mutation {
  position: number;
  spoken: string;
  target: string;
  kind: 'high-load' | 'group';
  groupId?: string;
}

const applies = (pair: PronunciationPair, position: number, last: number) =>
  !pair.final || position === last;

const matches = (
  pair: PronunciationPair,
  target: string,
  spoken: string,
  position: number,
  last: number
) =>
  pair.target === target &&
  pair.spoken === spoken &&
  applies(pair, position, last);

export function generateMutations(
  tokens: readonly string[],
  language: SpeakLanguage
): Mutation[] {
  const last = tokens.length - 1;
  const groups = PRONUNCIATION_GROUPS[language];
  const tolerance = RECOGNIZER_TOLERANCE[language];
  const out: Mutation[] = [];
  tokens.forEach((spoken, position) => {
    for (const group of groups) {
      for (const pair of group.pairs) {
        if (pair.spoken === spoken && applies(pair, position, last)) {
          out.push({
            position,
            spoken,
            target: pair.target,
            kind: 'group',
            groupId: group.id,
          });
        }
      }
    }
    for (const [a, b] of HIGH_LOAD_SWAPS) {
      const target = spoken === a ? b : spoken === b ? a : null;
      if (target === null) continue;
      const named = [...tolerance, ...groups.flatMap((g) => g.pairs)].some(
        (p) => matches(p, target, spoken, position, last)
      );
      if (!named) out.push({ position, spoken, target, kind: 'high-load' });
    }
  });
  return out;
}

export function applyMutation(
  tokens: readonly string[],
  m: Mutation
): string[] {
  if (tokens[m.position] !== m.spoken) {
    throw new Error(
      `Token ${m.position} is ${tokens[m.position]}, not ${m.spoken}`
    );
  }
  const out = [...tokens];
  out[m.position] = m.target;
  return out;
}
