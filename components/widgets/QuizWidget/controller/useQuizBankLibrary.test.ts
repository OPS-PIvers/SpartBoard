// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AuthContextType } from '@/context/AuthContextValue';
import { useQuizBankLibrary } from './useQuizBankLibrary';

vi.mock('@/hooks/useBankSources', () => ({
  useBankSources: () => ({ sources: [], loading: false }),
}));
vi.mock('@/hooks/useQuestionBanks', () => ({
  useQuestionBanks: () => ({ banks: [], loading: false }),
}));
vi.mock('@/hooks/useFolders', () => ({
  useFolders: () => ({ folders: [] }),
}));

const user = { uid: 't1' } as AuthContextType['user'];

const copyLinkWith = (bankLinksOn: boolean) =>
  renderHook(() =>
    useQuizBankLibrary({
      user,
      districtLibraryOn: false,
      bankLinksOn,
      addToast: vi.fn(),
    })
  ).result.current.bankCopyLink;

describe('useQuizBankLibrary copy links', () => {
  it('offers bank links only while the preview is on', () => {
    expect(copyLinkWith(false)).toBeUndefined();
    expect(copyLinkWith(true)).toBeDefined();
  });
});
