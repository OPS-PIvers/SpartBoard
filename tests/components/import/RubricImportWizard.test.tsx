import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { Rubric } from '@/types';
import type { RubricAiImport } from '@/hooks/useRubricAiImport';
import type { RubricFromSend } from '@/utils/import/rubricFromSend';

const readRubricWithAi = vi.fn<(s: unknown) => Promise<RubricFromSend>>();
vi.mock('@/utils/import/rubricRead', async (orig) => ({
  ...(await orig<typeof import('@/utils/import/rubricRead')>()),
  readRubricWithAi: (s: unknown) => readRubricWithAi(s),
}));
vi.mock('@/hooks/readSharedRubric', () => ({
  readSharedRubric: () => Promise.reject(new Error('unused')),
}));

import { RubricImportWizard } from '@/components/import/RubricImportWizard';

const SHARED: Rubric = {
  id: 'shared-copy',
  title: 'Shared rubric',
  criteria: [
    {
      id: 'c1',
      name: 'Voice',
      levels: [
        { id: 'l1', label: 'Below', points: 1 },
        { id: 'l2', label: 'Meets', points: 2 },
      ],
    },
  ],
  createdAt: 1,
  updatedAt: 1,
};

const CSV =
  'Criterion,Level 1 Label,Level 1 Points,Level 2 Label,Level 2 Points\nVoice,Below,1,Meets,4\n';

const off: RubricAiImport = {
  available: false,
  confirm: () => Promise.resolve(true),
};
const on: RubricAiImport = {
  available: true,
  confirm: () => Promise.resolve(true),
};

const setup = (
  ai: RubricAiImport,
  readShared = vi.fn().mockResolvedValue(SHARED)
) => {
  const onRead = vi.fn<(read: RubricFromSend) => void>();
  const onClose = vi.fn();
  render(
    <RubricImportWizard
      isOpen
      onClose={onClose}
      ai={ai}
      onRead={onRead}
      readShared={readShared}
    />
  );
  return { onRead, onClose, readShared };
};

const pickFile = (file: File) =>
  fireEvent.change(screen.getByLabelText('Upload import file'), {
    target: { files: [file] },
  });

describe('RubricImportWizard', () => {
  it('hands a CSV to the host review with no Preview step', async () => {
    const { onRead, onClose } = setup(off);
    const file = new File([CSV], 'rubric.csv', { type: 'text/csv' });
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(CSV) });

    pickFile(file);

    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
    expect(onRead.mock.calls[0][0].rubric.criteria[0].name).toBe('Voice');
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByTestId('import-wizard-steps')).toBeNull();
  });

  it('reads a share link without saving and drops the shared ids', async () => {
    const { onRead, readShared } = setup(off);

    fireEvent.change(screen.getByLabelText('Share link'), {
      target: { value: 'https://spartboard.web.app/share/rubric/abc' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
    expect(readShared).toHaveBeenCalledWith('abc');
    expect(onRead.mock.calls[0][0].rubric).not.toHaveProperty('id');
    expect(onRead.mock.calls[0][0].rubric.title).toBe('Shared rubric');
  });

  it('keeps the link and shows an error when it finds no rubric', async () => {
    setup(off, vi.fn().mockRejectedValue(new Error('Shared rubric not found')));

    fireEvent.change(screen.getByLabelText('Share link'), {
      target: { value: 'bad' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(
      await screen.findByText('Couldn’t import that rubric. Check the link.')
    ).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Share link').value).toBe(
      'bad'
    );
  });

  it('refuses a PDF when AI import is off', async () => {
    const { onRead } = setup(off);
    expect(screen.getByText(/Drop a file here · CSV$/)).toBeTruthy();

    pickFile(new File(['%PDF'], 'rubric.pdf', { type: 'application/pdf' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(onRead).not.toHaveBeenCalled();
    expect(readRubricWithAi).not.toHaveBeenCalled();
  });

  it('reads a PDF with AI when it is on', async () => {
    readRubricWithAi.mockResolvedValue({
      rubric: { title: 'Read', criteria: SHARED.criteria },
      warnings: ['Check the levels.'],
    });
    const { onRead } = setup(on);
    expect(
      screen.getByText('Drop a file here · CSV, PDF, Word or picture')
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Reading a PDF, Word file or picture with AI counts toward your daily AI limit.'
      )
    ).toBeTruthy();

    pickFile(new File(['%PDF'], 'rubric.pdf', { type: 'application/pdf' }));

    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
    expect(onRead.mock.calls[0][0].warnings).toEqual(['Check the levels.']);
  });

  it('tells an admin where the AI switch is when it is off', () => {
    setup({ ...off, switchOff: true });
    expect(
      screen.getByText(/Turn on Rubric with AI in Admin Settings/)
    ).toBeTruthy();
  });
});
