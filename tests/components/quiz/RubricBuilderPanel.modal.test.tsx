// The builder opens as the full rubric modal.
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { Rubric } from '@/types';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { mockAuth } from '@/components/student/studentMocks';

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

const saveRubric = vi.fn().mockResolvedValue(undefined);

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

import { RubricBuilderPanel } from '@/components/widgets/QuizWidget/components/RubricBuilderPanel';

const auth: AuthContextType = {
  ...mockAuth,
  rubricLevelOrder: 'high-first',
  updateAccountPreferences: vi.fn().mockResolvedValue(undefined),
};

describe('RubricBuilderPanel as the rubric modal', () => {
  it('picks from the library, edits in the table and attaches', async () => {
    const onAttach = vi.fn();
    render(
      <AuthContext.Provider value={auth}>
        <RubricBuilderPanel
          questionId="q1"
          onAttach={onAttach}
          onDetach={vi.fn()}
          onClose={vi.fn()}
          teacherUid="uid-test"
        />
      </AuthContext.Provider>
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select a rubric' }));
    fireEvent.click(
      screen.getByRole('menuitem', { name: LIBRARY_RUBRIC.title })
    );
    const name =
      await screen.findByLabelText<HTMLTextAreaElement>('Category 1 name');
    expect(name.value).toBe('Thesis');
    fireEvent.change(name, { target: { value: 'Claim' } });
    fireEvent.click(screen.getByRole('button', { name: 'Attach to question' }));
    await waitFor(() => expect(onAttach).toHaveBeenCalled());
    const attached = onAttach.mock.calls[0][0] as Rubric;
    expect(attached.id).toBe('rub-1');
    expect(attached.criteria[0].name).toBe('Claim');
  });

  it('stays in full screen when another rubric is picked from the title menu', async () => {
    render(
      <AuthContext.Provider value={auth}>
        <RubricBuilderPanel
          questionId="q1"
          onAttach={vi.fn()}
          onDetach={vi.fn()}
          onClose={vi.fn()}
          teacherUid="uid-test"
        />
      </AuthContext.Provider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'View full screen' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('[data-fullscreen]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Select a rubric' }));
    fireEvent.click(
      screen.getByRole('menuitem', { name: LIBRARY_RUBRIC.title })
    );
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(screen.getByText(LIBRARY_RUBRIC.title)).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Rename rubric' })
      ).toBeVisible()
    );
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(
      screen.getByRole('button', { name: 'Exit full screen' })
    ).toBeInTheDocument();
    expect(dialog.querySelector('[data-fullscreen]')).not.toBeNull();
  });

  it('opens the Import dialog at the top level, above the host editor', () => {
    render(
      <div data-testid="host" style={{ position: 'fixed', zIndex: 10000 }}>
        <AuthContext.Provider value={auth}>
          <RubricBuilderPanel
            questionId="q1"
            onAttach={vi.fn()}
            onDetach={vi.fn()}
            onClose={vi.fn()}
            teacherUid="uid-test"
          />
        </AuthContext.Provider>
      </div>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    const dialog = screen.getByRole('dialog', { name: 'Import Rubric' });
    expect(screen.getByTestId('host').contains(dialog)).toBe(false);
    expect(dialog.closest('.z-dialog')?.parentElement).toBe(document.body);
  });
});
