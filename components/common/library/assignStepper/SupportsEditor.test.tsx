import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import type { QuizSupport } from '@/types';

const mocks = vi.hoisted(() => ({
  openPicker: vi.fn(),
  ensureGoogleScope: vi.fn(),
  uploadFile: vi.fn(),
  makePublic: vi.fn(),
  copyFile: vi.fn(),
  deleteFile: vi.fn(),
  getFileMetadata: vi.fn(),
}));

vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({
    driveService: {
      uploadFile: mocks.uploadFile,
      makePublic: mocks.makePublic,
      copyFile: mocks.copyFile,
      deleteFile: mocks.deleteFile,
      getFileMetadata: mocks.getFileMetadata,
    },
  }),
}));
vi.mock('@/hooks/useGooglePicker', () => ({
  useGooglePicker: () => ({ openPicker: mocks.openPicker }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ ensureGoogleScope: mocks.ensureGoogleScope }),
}));

import { SupportsEditor } from './SupportsEditor';

let latest: QuizSupport[] = [];

const Harness: React.FC<{ onSave?: (s: QuizSupport[]) => void }> = ({
  onSave,
}) => {
  const [supports, setSupports] = useState<QuizSupport[]>([]);
  return (
    <div role="dialog">
      <SupportsEditor
        supports={supports}
        onChange={(update) =>
          setSupports((prev) => {
            latest = update(prev);
            return latest;
          })
        }
      />
      <button type="button" onClick={() => onSave?.(supports)}>
        Save
      </button>
    </div>
  );
};

const png = () => new File(['x'], 'image.png', { type: 'image/png' });

function pasteEvent(files: File[]) {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: { files, types: ['Files'] },
  });
  return event;
}

const openFileForm = async () => {
  await userEvent.click(screen.getByRole('button', { name: /Add/ }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'File' }));
};

beforeEach(() => {
  vi.clearAllMocks();
  latest = [];
  mocks.uploadFile.mockResolvedValue({ id: 'up1' });
  mocks.copyFile.mockResolvedValue({ id: 'copy1' });
  mocks.makePublic.mockResolvedValue(undefined);
  mocks.getFileMetadata.mockResolvedValue({ name: 'Notes.pdf' });
  mocks.ensureGoogleScope.mockResolvedValue('token');
});

describe('SupportsEditor typed supports', () => {
  const type = async (kind: 'Text' | 'Link', title: string, body: string) => {
    await userEvent.click(screen.getByRole('button', { name: /Add/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: kind }));
    if (title) await userEvent.type(screen.getByLabelText('Title'), title);
    await userEvent.type(screen.getByLabelText(kind), body);
  };

  it.each([
    [
      'Text',
      'Word bank',
      'cell, nucleus',
      { kind: 'text', title: 'Word bank', text: 'cell, nucleus' },
    ],
    [
      'Text',
      '',
      'cell, nucleus',
      { kind: 'text', title: 'cell, nucleus', text: 'cell, nucleus' },
    ],
    [
      'Link',
      '',
      'https://example.org/a',
      { kind: 'link', title: 'example.org', url: 'https://example.org/a' },
    ],
  ] as const)(
    'saves a typed %s titled "%s" without Add',
    async (kind, title, body, saved) => {
      const onSave = vi.fn();
      render(<Harness onSave={onSave} />);
      await type(kind, title, body);
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(onSave).toHaveBeenCalledExactlyOnceWith([saved]);
    }
  );

  it('drops a typed support on Cancel and never saves half a link', async () => {
    const onSave = vi.fn();
    render(<Harness onSave={onSave} />);
    await type('Text', 'Word bank', 'cell');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await type('Link', 'Notes', 'example');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledExactlyOnceWith([]);
  });
});

describe('SupportsEditor file support', () => {
  it('keeps Text and Link next to File', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: /Add/ }));
    const items = screen.getAllByRole('menuitem').map((m) => m.textContent);
    expect(items).toEqual(['Text', 'Link', 'File']);
  });

  it('shows the shared upload, Drive and link sources', async () => {
    render(<Harness />);
    await openFileForm();
    expect(screen.getByText('Drag a file or paste an image')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Choose file' })).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Choose from Drive' })
    ).toBeVisible();
    expect(screen.getByPlaceholderText('Paste a link')).toBeVisible();
  });

  it('uploads a chosen file to Drive and shares it', async () => {
    render(<Harness />);
    await openFileForm();
    const input = screen.getByTestId('support-file-input');
    fireEvent.change(input, {
      target: {
        files: [new File(['x'], 'Map.pdf', { type: 'application/pdf' })],
      },
    });
    await waitFor(() =>
      expect(latest).toEqual([
        { kind: 'drive', title: 'Map.pdf', fileId: 'up1' },
      ])
    );
    expect(mocks.uploadFile.mock.calls[0][2]).toBe('Assets/QuizSupports');
    expect(mocks.makePublic).toHaveBeenCalledWith('up1', undefined);
  });

  it('uploads a pasted image', async () => {
    render(<Harness />);
    await openFileForm();
    const zone = screen.getByTestId('support-file-drop-zone');
    expect(zone).toHaveFocus();
    zone.dispatchEvent(pasteEvent([png()]));
    await waitFor(() =>
      expect(latest).toEqual([
        { kind: 'drive', title: 'Pasted image', fileId: 'up1' },
      ])
    );
  });

  it('ignores a paste while the file form is closed', () => {
    render(<Harness />);
    document.body.dispatchEvent(pasteEvent([png()]));
    expect(mocks.uploadFile).not.toHaveBeenCalled();
  });

  it('copies and shares a pasted Drive link', async () => {
    render(<Harness />);
    await openFileForm();
    await userEvent.type(
      screen.getByPlaceholderText('Paste a link'),
      'https://drive.google.com/file/d/abc123DEF/view{Enter}'
    );
    await waitFor(() =>
      expect(latest).toEqual([
        { kind: 'drive', title: 'Notes.pdf', fileId: 'copy1' },
      ])
    );
    expect(mocks.copyFile).toHaveBeenCalledWith(
      'abc123DEF',
      'Notes.pdf',
      'Assets/QuizSupports'
    );
  });

  it('adds any other pasted web page as a link', async () => {
    render(<Harness />);
    await openFileForm();
    await userEvent.type(
      screen.getByPlaceholderText('Paste a link'),
      'https://example.com/page{Enter}'
    );
    await waitFor(() =>
      expect(latest).toEqual([
        {
          kind: 'link',
          title: 'example.com',
          url: 'https://example.com/page',
        },
      ])
    );
    expect(mocks.copyFile).not.toHaveBeenCalled();
  });

  it('copies and shares a file picked from Drive', async () => {
    mocks.openPicker.mockResolvedValue({
      id: 'pick1',
      name: 'Word bank.docx',
      mimeType: 'application/vnd.google-apps.document',
    });
    render(<Harness />);
    await openFileForm();
    await userEvent.click(
      screen.getByRole('button', { name: 'Choose from Drive' })
    );
    await waitFor(() =>
      expect(latest).toEqual([
        { kind: 'drive', title: 'Word bank.docx', fileId: 'copy1' },
      ])
    );
  });

  it('says when files past the limit were left out and keeps the form open', async () => {
    render(<Harness />);
    await openFileForm();
    const files = Array.from(
      { length: 6 },
      (_, i) => new File(['x'], `p${i}.pdf`, { type: 'application/pdf' })
    );
    fireEvent.change(screen.getByTestId('support-file-input'), {
      target: { files },
    });
    await waitFor(() => expect(latest).toHaveLength(5));
    expect(await screen.findByText('Only 5 more can be added.')).toBeVisible();
    expect(screen.getByTestId('support-file-input')).toBeInTheDocument();
  });

  it('keeps the form and the error when one of several uploads fails', async () => {
    mocks.uploadFile
      .mockResolvedValueOnce({ id: 'up1' })
      .mockRejectedValueOnce(new Error('nope'));
    render(<Harness />);
    await openFileForm();
    fireEvent.change(screen.getByTestId('support-file-input'), {
      target: {
        files: [
          new File(['x'], 'a.pdf', { type: 'application/pdf' }),
          new File(['x'], 'b.pdf', { type: 'application/pdf' }),
        ],
      },
    });
    await waitFor(() => expect(latest).toHaveLength(1));
    expect(
      await screen.findByText('Couldn’t upload that file. Try again.')
    ).toBeVisible();
    expect(screen.getByTestId('support-file-input')).toBeInTheDocument();
  });

  it('keeps a pasted link when adding it failed', async () => {
    mocks.copyFile.mockRejectedValue(new Error('nope'));
    render(<Harness />);
    await openFileForm();
    const input = screen.getByPlaceholderText('Paste a link');
    await userEvent.type(
      input,
      'https://drive.google.com/file/d/abc123DEF/view{Enter}'
    );
    expect(
      await screen.findByText('Couldn’t share that file. Try again.')
    ).toBeVisible();
    expect(input).toHaveValue('https://drive.google.com/file/d/abc123DEF/view');
  });
});
