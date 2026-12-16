// An in-memory Comment bank for dev pages; `?bank=empty` starts it empty.
import { useCallback, useMemo, useRef, useState } from 'react';
import type { CommentBank } from '@/types';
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

export function useFixtureCommentBank(empty = false): CommentBankApi {
  const [bank, setBank] = useState<CommentBank>(
    empty ? { groups: [], items: [] } : SAMPLE_COMMENT_BANK
  );
  const latest = useRef(bank);
  const update = useCallback((edit: (b: CommentBank) => CommentBank) => {
    const next = edit(latest.current);
    latest.current = next;
    setBank(next);
  }, []);
  return useMemo(() => ({ bank, loading: false, update }), [bank, update]);
}
