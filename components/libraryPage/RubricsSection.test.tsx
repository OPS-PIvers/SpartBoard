import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { DialogContext } from '@/context/DialogContextValue';
import type { UseRubricsResult } from '@/hooks/useRubrics';
import { RubricsSection } from './RubricsSection';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 't1' }, canAccessFeature: () => false }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/hooks/useRubricAiImport', () => ({
  FIXTURE_RUBRIC_AI: { state: 'off' },
  useRubricAiImport: () => ({ state: 'off' }),
}));
vi.mock('@/components/import/RubricImportWizard', () => ({
  RubricImportWizard: () => null,
}));

const showConfirm = vi.fn<(message: string) => Promise<boolean>>();
const source = {
  rubrics: [],
  loading: false,
  error: null,
  saveRubric: vi.fn(),
  deleteRubric: vi.fn(),
  shareRubric: vi.fn(),
} as unknown as UseRubricsResult;

const openNewRubric = () => {
  render(
    <DialogContext.Provider
      value={{
        currentDialog: null,
        showAlert: vi.fn(),
        showConfirm,
        showPrompt: vi.fn(),
      }}
    >
      <RubricsSection source={source} />
    </DialogContext.Provider>
  );
  fireEvent.click(screen.getByRole('button', { name: 'New rubric' }));
};

const typeCategory = (text: string) => {
  const field = screen.getAllByRole('textbox')[1];
  fireEvent.change(field, { target: { value: text } });
};

const dialog = () => screen.queryByRole('dialog', { name: 'New rubric' });

describe('the rubric page in the Library', () => {
  beforeEach(() => {
    window.history.replaceState(null, '');
    showConfirm.mockReset();
  });

  it('asks before the back arrow drops unsaved work', async () => {
    showConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    openNewRubric();
    typeCategory('Thesis');
    const back = screen.getByRole('button', { name: 'Back to Rubrics' });
    fireEvent.click(back);
    await waitFor(() => expect(showConfirm).toHaveBeenCalledTimes(1));
    expect(screen.getByDisplayValue('Thesis')).toBeInTheDocument();
    fireEvent.click(back);
    await waitFor(() => expect(dialog()).toBeNull());
  });

  it('asks before browser Back drops unsaved work', async () => {
    showConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    openNewRubric();
    typeCategory('Thesis');
    act(() => window.history.back());
    await waitFor(() => expect(showConfirm).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(window.history.state).toMatchObject({ libraryItem: true })
    );
    expect(screen.getByDisplayValue('Thesis')).toBeInTheDocument();
    act(() => window.history.back());
    await waitFor(() => expect(dialog()).toBeNull());
  });

  it('leaves an untouched rubric without asking', async () => {
    openNewRubric();
    act(() => window.history.back());
    await waitFor(() => expect(dialog()).toBeNull());
    expect(showConfirm).not.toHaveBeenCalled();
  });
});
