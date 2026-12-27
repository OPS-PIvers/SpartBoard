import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { FlashcardSet } from '@/types';
import { useFlashcardEditorState } from './useFlashcardEditorState';

const set: FlashcardSet = {
  id: 'set-1',
  title: 'Cells',
  termLanguage: 'en-US',
  definitionLanguage: 'en-US',
  cards: [
    {
      id: 'c1',
      term: 'cell',
      definition: 'unit of life',
      termImageUrl: 'https://drive.google.com/a',
      definitionImageUrl: 'https://drive.google.com/b',
    },
  ],
  createdAt: 1,
  updatedAt: 1,
};

describe('useFlashcardEditorState removeCard', () => {
  it('clears the pictures when the only card is deleted', () => {
    const { result } = renderHook(() => useFlashcardEditorState(set));
    act(() => result.current.removeCard('c1'));
    expect(result.current.cards).toEqual([
      { id: 'c1', term: '', definition: '' },
    ]);
  });
});
