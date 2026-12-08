import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import type { Rubric } from '@/types';

const LIBRARY_RUBRIC: Rubric = {
  id: 'rub-1',
  title: 'Paragraph Rubric',
  criteria: [
    {
      id: 'c1',
      name: 'Thesis',
      levels: [
        { id: 'l1', label: 'Below', points: 1 },
        { id: 'l2', label: 'Meets', points: 3 },
      ],
    },
  ],
  createdAt: 1,
  updatedAt: 2,
};

const saveRubric = vi.fn();

const plc = vi.hoisted(() => ({ canShare: true, share: vi.fn() }));
const mobile = vi.hoisted(() => ({ value: false }));
vi.mock('@/hooks/useRubricPlcShare', () => ({
  useRubricPlcShare: () => ({ ...plc, modal: null }),
}));
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => mobile.value }));
vi.mock('@/hooks/useRubricAiImport', () => ({
  FIXTURE_RUBRIC_AI: { available: false, confirm: () => Promise.resolve(true) },
  useRubricAiImport: () => ({
    available: false,
    confirm: () => Promise.resolve(true),
  }),
}));
vi.mock('@/hooks/useRubrics', () => ({
  useRubrics: () => ({
    rubrics: [LIBRARY_RUBRIC],
    loading: false,
    error: null,
    saveRubric,
    deleteRubric: vi.fn(),
    shareRubric: vi.fn(),
    importSharedRubric: vi.fn(),
  }),
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: vi.fn(() => ({
    showAlert: vi.fn(),
    showConfirm: vi.fn().mockResolvedValue(true),
    showPrompt: vi.fn(),
  })),
}));

import { RubricBuilderPanel } from '@/components/widgets/QuizWidget/components/RubricBuilderPanel';

const open = () =>
  render(
    <RubricBuilderPanel
      questionId="q1"
      existingSnapshot={LIBRARY_RUBRIC}
      onAttach={vi.fn()}
      onDetach={vi.fn()}
      onClose={vi.fn()}
      teacherUid="uid-test"
    />
  );

const menuItems = (menu: string) => {
  fireEvent.click(screen.getByRole('button', { name: menu }));
  return within(screen.getByRole('menu'))
    .getAllByRole('menuitem')
    .map((item) => item.textContent?.trim());
};

describe('RubricBuilderPanel — action row', () => {
  beforeEach(() => {
    mobile.value = false;
    plc.canShare = true;
    plc.share.mockReset();
  });

  it('shows Import, Share and Settings, with Print and the order under Settings', () => {
    open();
    expect(screen.getByRole('button', { name: 'Import' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Print' })).toBeNull();
    expect(menuItems('Share')).toEqual([
      'Export CSV',
      'Get link',
      'Share with PLC',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    expect(menuItems('Settings')).toEqual([
      'Print',
      'Make a copy',
      'Highest first',
    ]);
  });

  it('shares the saved library rubric with a PLC', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share with PLC' }));
    expect(plc.share).toHaveBeenCalledWith(LIBRARY_RUBRIC);
  });

  it('leaves out Share with PLC for a teacher with no PLC', () => {
    plc.canShare = false;
    open();
    expect(menuItems('Share')).toEqual(['Export CSV', 'Get link']);
  });

  it('collapses into one menu on a phone', () => {
    mobile.value = true;
    open();
    expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();
    expect(menuItems('Rubric actions')).toEqual([
      'Import',
      'Share',
      'Print',
      'Make a copy',
      'Highest first',
    ]);
  });
});
