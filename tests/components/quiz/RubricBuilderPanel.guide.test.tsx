import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { Rubric } from '@/types';

const showConfirm = vi.fn();

vi.mock('@/hooks/useRubricPlcShare', () => ({
  useRubricPlcShare: () => ({ canShare: false, share: vi.fn(), modal: null }),
}));
vi.mock('@/hooks/useRubricAiImport', () => ({
  FIXTURE_RUBRIC_AI: { available: false, confirm: () => Promise.resolve(true) },
  useRubricAiImport: () => ({
    available: false,
    confirm: () => Promise.resolve(true),
  }),
}));
vi.mock('@/hooks/useRubrics', () => ({
  useRubrics: () => ({
    rubrics: [],
    loading: false,
    error: null,
    saveRubric: () => Promise.resolve(),
    deleteRubric: vi.fn(),
    shareRubric: vi.fn(),
    importSharedRubric: vi.fn(),
  }),
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: vi.fn(() => ({
    showAlert: vi.fn(),
    showConfirm,
    showPrompt: vi.fn(),
  })),
}));

import { RubricBuilderPanel } from '@/components/widgets/QuizWidget/components/RubricBuilderPanel';

const open = (onAttach = vi.fn(), snapshot?: Rubric) =>
  render(
    <RubricBuilderPanel
      questionId="q1"
      existingSnapshot={snapshot}
      onAttach={onAttach}
      onDetach={vi.fn()}
      onClose={vi.fn()}
      teacherUid="uid-test"
    />
  );

describe('RubricBuilderPanel scoring guide', () => {
  beforeEach(() => {
    showConfirm.mockReset();
    showConfirm.mockResolvedValue(true);
  });

  it('builds a part with guidelines, examples and points', async () => {
    const onAttach = vi.fn();
    open(onAttach);
    fireEvent.click(screen.getByRole('radio', { name: 'Scoring guide' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Category 1 name')).toBeTruthy()
    );

    fireEvent.change(screen.getByLabelText('Rubric title'), {
      target: { value: 'Pain study' },
    });
    fireEvent.change(screen.getByLabelText('Category 1 name'), {
      target: { value: '(A) Research method' },
    });
    fireEvent.change(screen.getByLabelText('Part 1 scoring guidelines'), {
      target: { value: 'Identifies a meta-analysis.' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Add example' })[0]);
    fireEvent.change(screen.getByLabelText('Part 1 example 1'), {
      target: { value: 'The study is a meta-analysis.' },
    });
    fireEvent.change(screen.getByLabelText('Part 1 points'), {
      target: { value: '2' },
    });
    expect(screen.queryByText('Import CSV')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Attach to question' }));
    expect(onAttach).toHaveBeenCalledOnce();
    const rubric = onAttach.mock.calls[0][0] as Rubric;
    const [row] = rubric.criteria;
    expect(row.name).toBe('(A) Research method');
    expect(row.guide?.examples).toEqual(['The study is a meta-analysis.']);
    expect(row.levels.map((l) => l.points)).toEqual([0, 1, 2]);
  });
});
