// An in-memory Comment bank for dev pages; `?bank=empty` starts it empty, `?bank=large` full.
import { useCallback, useMemo, useRef, useState } from 'react';
import type { CommentBank, CommentBankItem } from '@/types';
import type { CommentBankApi } from '@/hooks/useCommentBank';

export const SAMPLE_COMMENT_BANK: CommentBank = {
  groups: [
    { id: 'g-style', name: 'Writing style' },
    { id: 'g-clarity', name: 'Clarity' },
  ],
  items: [
    {
      id: 'i-evidence',
      name: 'Strong evidence',
      text: 'Nice use of evidence here.',
      color: 'green',
    },
    {
      id: 'i-passive',
      name: 'Passive voice',
      text: 'Try active voice: who is doing the action?',
      color: 'pink',
      groupId: 'g-style',
    },
    {
      id: 'i-word',
      name: 'Word choice',
      text: 'Pick a more precise word.',
      color: 'blue',
      groupId: 'g-style',
    },
    { id: 'i-wordy', name: 'Wordiness', groupId: 'g-style' },
    {
      id: 'i-unclear',
      name: 'Unclear',
      text: 'I am not sure what you mean here. Can you say it another way?',
      groupId: 'g-clarity',
    },
    {
      id: 'i-runon',
      name: 'Run-on',
      text: 'This sentence runs on. Split it in two.',
      groupId: 'g-clarity',
    },
  ],
};

const LARGE_ROWS: [string, string, string, CommentBankItem['color']?][] = [
  ['g-ideas', 'Strong claim', 'Your claim is clear and arguable.', 'green'],
  [
    'g-ideas',
    'Needs a claim',
    'What is your main point? State it in one sentence.',
    'pink',
  ],
  [
    'g-ideas',
    'Explain the evidence',
    'Tell the reader how this evidence proves your claim.',
    'yellow',
  ],
  ['g-ideas', 'Off topic', 'This part drifts from the prompt.', 'pink'],
  ['g-ideas', 'Counterclaim', 'Nice job answering the other side.', 'green'],
  [
    'g-ideas',
    'Add an example',
    'An example would make this point stronger.',
    'blue',
  ],
  ['g-org', 'Transition', 'Add a transition to connect these ideas.', 'blue'],
  [
    'g-org',
    'New paragraph',
    'Start a new paragraph for this new idea.',
    'blue',
  ],
  [
    'g-org',
    'Strong conclusion',
    'Your conclusion ties it all together.',
    'green',
  ],
  [
    'g-org',
    'Weak hook',
    'Grab the reader with a question or a surprising fact.',
    'yellow',
  ],
  [
    'g-org',
    'Topic sentence',
    'Open this paragraph with its main idea.',
    'yellow',
  ],
  [
    'g-style',
    'Passive voice',
    'Try active voice: who is doing the action?',
    'pink',
  ],
  ['g-style', 'Word choice', 'Pick a more precise word.', 'blue'],
  ['g-style', 'Wordiness', 'Say this in fewer words.'],
  [
    'g-style',
    'Repetition',
    'You use this word a lot. Try a synonym.',
    'yellow',
  ],
  ['g-style', 'Vivid detail', 'Great sensory detail here.', 'green'],
  ['g-style', 'Formal tone', 'Keep the tone formal: no slang.'],
  ['g-conv', 'Run-on', 'This sentence runs on. Split it in two.', 'pink'],
  ['g-conv', 'Fragment', 'This is not a full sentence.', 'pink'],
  [
    'g-conv',
    'Comma splice',
    'Use a period or a semicolon, not a comma.',
    'pink',
  ],
  ['g-conv', 'Spelling', 'Check the spelling here.', 'yellow'],
  ['g-conv', 'Capitalization', 'Proper nouns need capital letters.', 'yellow'],
  ['g-conv', 'Cite the source', 'Add the page number or author.', 'blue'],
  ['', 'Great work', 'Great work on this part!', 'green'],
  ['', 'See me', 'Come see me so we can talk about this part.'],
];

// Tag counts so the Most used list has something to show.
const LARGE_USES: Record<number, number> = {
  3: 14,
  7: 9,
  12: 6,
  18: 4,
  21: 2,
  9: 1,
};

export const LARGE_COMMENT_BANK: CommentBank = {
  groups: [
    { id: 'g-ideas', name: 'Ideas' },
    { id: 'g-org', name: 'Organization' },
    { id: 'g-style', name: 'Writing style' },
    { id: 'g-conv', name: 'Conventions' },
  ],
  items: LARGE_ROWS.map(([groupId, name, text, color], i) => ({
    id: `l-${i}`,
    name,
    text,
    ...(color ? { color } : {}),
    ...(groupId ? { groupId } : {}),
    ...(LARGE_USES[i] ? { uses: LARGE_USES[i] } : {}),
  })),
};

export function useFixtureCommentBank(
  empty = false,
  large = false
): CommentBankApi {
  const [bank, setBank] = useState<CommentBank>(
    empty
      ? { groups: [], items: [] }
      : large
        ? LARGE_COMMENT_BANK
        : SAMPLE_COMMENT_BANK
  );
  const latest = useRef(bank);
  const update = useCallback((edit: (b: CommentBank) => CommentBank) => {
    const next = edit(latest.current);
    latest.current = next;
    setBank(next);
  }, []);
  return useMemo(() => ({ bank, loading: false, update }), [bank, update]);
}
