import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { QuizBankSlot } from '@/types';
import { BankSlotDetail } from '@/components/widgets/QuizWidget/components/BankSlotRow';
import type { QuizEditorBankApi } from '@/components/widgets/QuizWidget/components/QuizEditorModal';
import type { BankSource } from '@/hooks/useBankSources';

const bankSource = (key: string, title: string): BankSource => ({
  key,
  kind: 'personal',
  bankId: key,
  title,
  questionCount: 3,
  targetIds: [],
  targetCounts: {},
});

const slotFor = (bankId: string, bankTitle: string): QuizBankSlot => ({
  id: 'slot-1',
  bankId,
  bankTitle,
  mode: 'random',
  count: 2,
});

describe('BankSlotDetail bank loading', () => {
  it('shows loading for the new bank, not the last bank error, when the slot changes bank', async () => {
    const loadBankContent = vi.fn<QuizEditorBankApi['loadBankContent']>();
    loadBankContent.mockRejectedValueOnce(new Error('Bank is offline.'));
    loadBankContent.mockReturnValueOnce(new Promise(() => undefined));
    const bankApi: QuizEditorBankApi = {
      sources: [
        bankSource('bank-a', 'Fractions bank'),
        bankSource('bank-b', 'Decimals bank'),
      ],
      loadBankContent,
      appendQuestionsToBank: vi.fn(),
    };
    const { rerender } = render(
      <BankSlotDetail
        slot={slotFor('bank-a', 'Fractions bank')}
        bankApi={bankApi}
        onUpdate={vi.fn()}
        onRemove={vi.fn()}
      />
    );
    expect(await screen.findByText('Bank is offline.')).toBeInTheDocument();

    rerender(
      <BankSlotDetail
        slot={slotFor('bank-b', 'Decimals bank')}
        bankApi={bankApi}
        onUpdate={vi.fn()}
        onRemove={vi.fn()}
      />
    );

    expect(screen.queryByText('Bank is offline.')).not.toBeInTheDocument();
    expect(
      screen.getByText('Counting eligible questions…')
    ).toBeInTheDocument();
    expect(loadBankContent).toHaveBeenCalledTimes(2);
    expect(loadBankContent).toHaveBeenLastCalledWith(
      expect.objectContaining({ key: 'bank-b' })
    );
  });

  it('keeps the last load result when the slot bank is no longer offered', async () => {
    const loadBankContent = vi.fn<QuizEditorBankApi['loadBankContent']>();
    loadBankContent.mockRejectedValueOnce(new Error('Bank is offline.'));
    const bankApi: QuizEditorBankApi = {
      sources: [bankSource('bank-a', 'Fractions bank')],
      loadBankContent,
      appendQuestionsToBank: vi.fn(),
    };
    const { rerender } = render(
      <BankSlotDetail
        slot={slotFor('bank-a', 'Fractions bank')}
        bankApi={bankApi}
        onUpdate={vi.fn()}
        onRemove={vi.fn()}
      />
    );
    expect(await screen.findByText('Bank is offline.')).toBeInTheDocument();

    rerender(
      <BankSlotDetail
        slot={slotFor('bank-gone', 'Old bank')}
        bankApi={bankApi}
        onUpdate={vi.fn()}
        onRemove={vi.fn()}
      />
    );

    expect(
      screen.getByText('This bank is no longer available.')
    ).toBeInTheDocument();
    expect(screen.getByText('Bank is offline.')).toBeInTheDocument();
    expect(loadBankContent).toHaveBeenCalledTimes(1);
  });
});
