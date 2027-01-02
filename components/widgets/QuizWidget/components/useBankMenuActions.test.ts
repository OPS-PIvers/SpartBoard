import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Plc, QuestionBankMetadata } from '@/types';
import {
  useBankMenuActions,
  type BankMenuActionsOptions,
} from './useBankMenuActions';

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));

const bank = { id: 'b1', title: 'Cells bank' } as QuestionBankMetadata;
const copy = vi.fn().mockResolvedValue(undefined);
const plcs = [{ id: 'plc-1', name: 'Science' }] as Plc[];

const actionsFor = (over: Partial<BankMenuActionsOptions>) => {
  const { result } = renderHook(() =>
    useBankMenuActions({
      userId: 'me',
      plcs,
      onEditBank: vi.fn(),
      onDuplicateBank: vi.fn(),
      onDeleteBank: vi.fn(),
      onShareBankWithPlc: vi.fn(),
      ...over,
    })
  );
  return result.current.buildActions(bank, vi.fn());
};
const labels = (actions: { label: string }[]) => actions.map((a) => a.label);

describe('question bank share actions', () => {
  it('keeps only Share with PLC while links are off', () => {
    const actions = actionsFor({});
    expect(labels(actions)).toContain('Share with PLC');
    expect(labels(actions)).not.toContain('Share');
  });

  it('puts Get link beside Share with PLC', () => {
    const share = actionsFor({ bankCopyLink: { copy, create: vi.fn() } }).find(
      (a) => a.label === 'Share'
    );
    expect(labels(share?.submenu ?? [])).toEqual([
      'Get link',
      'Share with PLC',
    ]);
    void share?.submenu?.[0].onClick?.();
    expect(copy).toHaveBeenCalledWith(bank);
  });

  it('copies straight from Share without a PLC', () => {
    copy.mockClear();
    const share = actionsFor({
      plcs: [],
      bankCopyLink: { copy, create: vi.fn() },
    }).find((a) => a.label === 'Share');
    expect(share?.submenu).toBeUndefined();
    void share?.onClick?.();
    expect(copy).toHaveBeenCalledWith(bank);
  });
});
