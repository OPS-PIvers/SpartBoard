/**
 * RubricBuilderPanel — guards against destructive loads silently discarding
 * a teacher's in-progress draft (library pick, Import, criterion delete).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from '@testing-library/react';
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

const showConfirm = vi.fn();
const shareRubric = vi.fn();
const importSharedRubric = vi.fn();
const readSharedRubric = vi.fn<(id: string) => Promise<Rubric>>();
const saveRubric = vi.fn();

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
    rubrics: [LIBRARY_RUBRIC],
    loading: false,
    error: null,
    saveRubric,
    deleteRubric: vi.fn(),
    shareRubric,
    importSharedRubric,
  }),
}));

vi.mock('@/hooks/readSharedRubric', () => ({
  readSharedRubric: (id: string) => readSharedRubric(id),
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: vi.fn(() => ({
    showAlert: vi.fn(),
    showConfirm,
    showPrompt: vi.fn(),
  })),
}));

import { RubricBuilderPanel } from '@/components/widgets/QuizWidget/components/RubricBuilderPanel';

const open = (existingSnapshot?: Rubric) =>
  render(
    <RubricBuilderPanel
      questionId="q1"
      existingSnapshot={existingSnapshot}
      onAttach={vi.fn()}
      onDetach={vi.fn()}
      onClose={vi.fn()}
      teacherUid="uid-test"
    />
  );

// A titled rubric shows its title as text; the pencil swaps in the field.
const titleInput = () => {
  const rename = screen.queryByRole('button', { name: 'Rename rubric' });
  if (rename) fireEvent.click(rename);
  return screen.getByLabelText<HTMLInputElement>('Rubric title');
};

const pickRubric = (label: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Select a rubric' }));
  fireEvent.click(
    screen.getByRole('menuitem', { name: (n) => n.startsWith(label) })
  );
};

const pickFromLibrary = () => pickRubric(LIBRARY_RUBRIC.title);

const CSV =
  'Criterion,Level 1 Label,Level 1 Points,Level 2 Label,Level 2 Points\nVoice,Below,1,Meets,4\n';

const importDialog = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Import' }));
  return screen.getByRole('dialog', { name: 'Import Rubric' });
};

// jsdom's File has no .text(); stub it so the wizard's reader path works.
const importCsv = () => {
  const dialog = importDialog();
  const file = new File([CSV], 'rubric.csv', { type: 'text/csv' });
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(CSV) });
  fireEvent.change(within(dialog).getByLabelText('Upload import file'), {
    target: { files: [file] },
  });
};

const importLink = (text: string) => {
  const dialog = importDialog();
  fireEvent.change(within(dialog).getByLabelText('Share link'), {
    target: { value: text },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
};

const menuAction = (menu: string, label: string) => {
  fireEvent.click(screen.getByRole('button', { name: menu }));
  fireEvent.click(screen.getByRole('menuitem', { name: label }));
};

describe('RubricBuilderPanel — destructive-load guards', () => {
  beforeEach(() => {
    showConfirm.mockReset();
    showConfirm.mockResolvedValue(true);
    shareRubric.mockReset();
    importSharedRubric.mockReset();
    readSharedRubric.mockReset();
    saveRubric.mockReset();
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it('loads a library rubric without prompting when the draft is untouched', async () => {
    open();
    pickFromLibrary();

    await waitFor(() => expect(titleInput().value).toBe(LIBRARY_RUBRIC.title));
    expect(showConfirm).not.toHaveBeenCalled();
  });

  it('keeps the edited draft when the discard confirm is declined', async () => {
    showConfirm.mockResolvedValue(false);
    open();
    fireEvent.change(titleInput(), { target: { value: 'My draft' } });

    pickFromLibrary();

    await waitFor(() => expect(showConfirm).toHaveBeenCalled());
    expect(titleInput().value).toBe('My draft');
  });

  it('replaces the edited draft once the discard confirm is accepted', async () => {
    open();
    fireEvent.change(titleInput(), { target: { value: 'My draft' } });

    pickFromLibrary();

    await waitFor(() => expect(titleInput().value).toBe(LIBRARY_RUBRIC.title));
    expect(showConfirm).toHaveBeenCalledTimes(1);
  });

  it('does not prompt for an unedited attached snapshot', async () => {
    open(LIBRARY_RUBRIC);
    pickFromLibrary();

    await waitFor(() => expect(showConfirm).not.toHaveBeenCalled());
  });

  it('offers no remove button for the last remaining criterion', () => {
    open();
    expect(screen.queryByLabelText('Remove category 1')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Add category' }));
    expect(screen.getByLabelText('Remove category 1')).toBeEnabled();
    expect(screen.getByLabelText('Remove category 2')).toBeEnabled();
  });

  it('loads a CSV from Import into the editor', async () => {
    open();

    importCsv();

    await waitFor(() =>
      expect(
        screen.getByLabelText<HTMLInputElement>('Category 1 name').value
      ).toBe('Voice')
    );
    expect(titleInput().value).toBe('Imported Rubric');
    expect(saveRubric).not.toHaveBeenCalled();
  });

  it('asks before Import opens when the draft has edits', async () => {
    showConfirm.mockResolvedValue(false);
    open();
    fireEvent.change(titleInput(), { target: { value: 'My draft' } });

    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    await waitFor(() => expect(showConfirm).toHaveBeenCalled());
    expect(screen.queryByRole('dialog', { name: 'Import Rubric' })).toBeNull();
    expect(titleInput().value).toBe('My draft');
  });

  it('closes the Import dialog on Escape', async () => {
    open();
    importDialog();
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Import Rubric' })).toBeNull()
    );
  });
});

describe('RubricBuilderPanel — link sharing', () => {
  beforeEach(() => {
    showConfirm.mockReset();
    showConfirm.mockResolvedValue(true);
    shareRubric.mockReset();
    importSharedRubric.mockReset();
    readSharedRubric.mockReset();
    saveRubric.mockReset();
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it('shares a library rubric and displays the returned code as a link', async () => {
    shareRubric.mockResolvedValue('share-abc');
    open(LIBRARY_RUBRIC);

    menuAction('Share', 'Get link');

    expect(shareRubric).toHaveBeenCalledWith(LIBRARY_RUBRIC.id);
    await waitFor(() =>
      expect(
        screen.getByLabelText<HTMLInputElement>('Rubric share link').value
      ).toContain('/share/rubric/share-abc')
    );
  });

  it('asks to save a draft that has not been saved to the library before sharing', () => {
    open();
    menuAction('Share', 'Get link');
    expect(shareRubric).not.toHaveBeenCalled();
    expect(
      screen.getByText('Save to library before sharing or copying.')
    ).toBeInTheDocument();
  });

  it('shows an error when sharing fails', async () => {
    shareRubric.mockRejectedValue(new Error('Not authenticated'));
    open(LIBRARY_RUBRIC);

    menuAction('Share', 'Get link');

    await waitFor(() =>
      expect(screen.getByText('Not authenticated')).toBeInTheDocument()
    );
  });

  it('loads a rubric from a pasted share code without saving it', async () => {
    readSharedRubric.mockResolvedValue({ ...LIBRARY_RUBRIC, id: 'copy-1' });
    open();

    importLink('share-xyz');

    await waitFor(() =>
      expect(readSharedRubric).toHaveBeenCalledWith('share-xyz')
    );
    await waitFor(() => expect(titleInput().value).toBe('Paragraph Rubric'));
    expect(importSharedRubric).not.toHaveBeenCalled();
    expect(saveRubric).not.toHaveBeenCalled();
  });

  it.each([
    'https://spartboard.web.app/share/rubric/share-xyz',
    'spartboard.web.app/share/rubric/share-xyz',
  ])('extracts the share id from %s', async (link) => {
    readSharedRubric.mockResolvedValue({ ...LIBRARY_RUBRIC, id: 'copy-1' });
    open();

    importLink(link);

    await waitFor(() =>
      expect(readSharedRubric).toHaveBeenCalledWith('share-xyz')
    );
  });

  it('keeps sharing blocked while the draft diverges from the saved library copy', () => {
    open(LIBRARY_RUBRIC);
    fireEvent.change(titleInput(), { target: { value: 'Edited title' } });

    menuAction('Share', 'Get link');

    expect(shareRubric).not.toHaveBeenCalled();
    expect(
      screen.getByText('Save to library before sharing or copying.')
    ).toBeInTheDocument();
  });

  it('clears share state when another library rubric is loaded', async () => {
    shareRubric.mockResolvedValue('share-abc');
    open(LIBRARY_RUBRIC);

    menuAction('Share', 'Get link');
    await waitFor(() =>
      expect(screen.getByLabelText('Rubric share link')).toBeInTheDocument()
    );

    pickRubric('New rubric');

    await waitFor(() =>
      expect(screen.queryByLabelText('Rubric share link')).toBeNull()
    );
  });

  it('shows an error when the share link finds no rubric', async () => {
    readSharedRubric.mockRejectedValue(new Error('Shared rubric not found'));
    open();

    importLink('bad-code');

    await waitFor(() =>
      expect(
        screen.getByText('Couldn’t import that rubric. Check the link.')
      ).toBeInTheDocument()
    );
  });
});
describe('RubricBuilderPanel — attaching', () => {
  beforeEach(() => {
    saveRubric.mockReset();
    saveRubric.mockResolvedValue(undefined);
  });

  const attach = (existingSnapshot: Rubric, onAttach = vi.fn()) => {
    render(
      <RubricBuilderPanel
        questionId="q1"
        existingSnapshot={existingSnapshot}
        onAttach={onAttach}
        onDetach={vi.fn()}
        onClose={vi.fn()}
        teacherUid="uid-test"
        attachLabel="Use for project"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use for project' }));
    return onAttach;
  };

  it('adds a rubric that is not in the library yet', () => {
    const fresh = { ...LIBRARY_RUBRIC, id: 'rub-new', title: 'New one' };
    const onAttach = attach(fresh);
    expect(saveRubric).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'rub-new', title: 'New one' })
    );
    const [attached] = onAttach.mock.calls[0] as [Rubric];
    expect(attached.id).toBe('rub-new');
    expect(attached.updatedAt).toBeGreaterThanOrEqual(
      (saveRubric.mock.calls[0][0] as Rubric).updatedAt
    );
  });

  it('leaves an existing library rubric untouched', () => {
    const onAttach = attach(LIBRARY_RUBRIC);
    expect(saveRubric).not.toHaveBeenCalled();
    expect(onAttach).toHaveBeenCalledOnce();
  });
});
