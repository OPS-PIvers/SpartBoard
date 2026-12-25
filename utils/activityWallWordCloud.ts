import type { ActivityWallSubmission } from '@/types';

export interface WordWeight {
  word: string;
  count: number;
  weight: number;
}

export const WORD_CLOUD_MAX_WORDS = 80;

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'is',
  'it',
  'in',
  'on',
  'at',
  'to',
  'for',
  'of',
  'and',
  'or',
  'but',
  'not',
  'with',
  'be',
  'was',
  'are',
  'were',
  'by',
  'from',
  'as',
  'i',
  'my',
  'we',
  'our',
  'you',
  'your',
  'he',
  'she',
  'they',
  'their',
  'its',
  'this',
  'that',
  'do',
  'did',
  'so',
  'if',
  'up',
  'out',
  'no',
  'can',
  'has',
  'have',
  'had',
  'will',
  'just',
  'me',
  'am',
  'been',
]);

export const wordColor = (word: string): string => {
  let hash = 0;
  for (let i = 0; i < word.length; i++) {
    hash = word.charCodeAt(i) + ((hash << 5) - hash);
  }
  return `hsl(${Math.abs(hash) % 360}, 65%, 38%)`;
};

const WORD_PATTERN =
  /(?<![\p{L}\p{M}\p{N}_])\p{L}(?:[\p{L}\p{M}']*[\p{L}\p{M}])?(?![\p{L}\p{M}\p{N}_])/gu;
const STANDS_ALONE = /^\p{Script=Han}$/u;

const wordsIn = (content: string): string[] =>
  (
    content
      .normalize('NFC')
      .toLowerCase()
      .replace(/’/g, "'")
      .match(WORD_PATTERN) ?? []
  ).filter((word) => word.length > 1 || STANDS_ALONE.test(word));

export const buildWordCloud = (
  submissions: Pick<ActivityWallSubmission, 'content'>[],
  maxWords: number = WORD_CLOUD_MAX_WORDS
): WordWeight[] => {
  const counts = new Map<string, number>();
  for (const sub of submissions) {
    for (const word of wordsIn(sub.content)) {
      if (!STOP_WORDS.has(word)) {
        counts.set(word, (counts.get(word) ?? 0) + 1);
      }
    }
  }
  const entries = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, maxWords);
  const maxCount = entries[0]?.[1] ?? 1;
  return entries.map(([word, count]) => ({
    word,
    count,
    weight: count / maxCount,
  }));
};
