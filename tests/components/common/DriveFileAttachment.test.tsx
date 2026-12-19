import { render, screen, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockOpenPicker =
  vi.fn<() => Promise<{ id: string; name: string; mimeType: string } | null>>();
const mockGetDriveFileTextContent =
  vi.fn<(fileId: string) => Promise<string | null>>();

vi.mock('@/hooks/useGooglePicker', () => ({
  useGooglePicker: () => ({
    openPicker: mockOpenPicker,
    isConnected: true, // Must be true or component renders null
  }),
}));

vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({
    getDriveFileTextContent: mockGetDriveFileTextContent,
  }),
}));

import { DriveFileAttachment } from '@/components/common/DriveFileAttachment';

const FAKE_FILE = {
  id: 'file-123',
  name: 'report.gdoc',
  mimeType: 'application/vnd.google-apps.document',
};

function renderComponent(
  onExtractingChange = vi.fn(),
  onFileContent = vi.fn()
) {
  return render(
    <DriveFileAttachment
      onFileContent={onFileContent}
      onExtractingChange={onExtractingChange}
    />
  );
}

describe('DriveFileAttachment — onExtractingChange inline-call behaviour', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does NOT fire onExtractingChange on mount', () => {
    const onExtractingChange = vi.fn();
    renderComponent(onExtractingChange);
    expect(onExtractingChange).not.toHaveBeenCalled();
  });

  it('fires onExtractingChange(true) when extraction starts, then onExtractingChange(false) on success', async () => {
    let resolveExtract!: (text: string) => void;
    const extractPromise = new Promise<string>((res) => {
      resolveExtract = res;
    });
    mockOpenPicker.mockResolvedValue(FAKE_FILE);
    mockGetDriveFileTextContent.mockReturnValue(extractPromise);

    const onExtractingChange = vi.fn();
    const onFileContent = vi.fn();
    renderComponent(onExtractingChange, onFileContent);

    const button = screen.getByRole('button', {
      name: /attach file from drive/i,
    });

    await userEvent.click(button);

    expect(onExtractingChange).toHaveBeenCalledWith(true);
    expect(onExtractingChange).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveExtract('extracted text content');
      await Promise.resolve();
    });

    expect(onExtractingChange).toHaveBeenCalledWith(false);
    expect(onExtractingChange).toHaveBeenCalledTimes(2);

    expect(onFileContent).toHaveBeenCalledWith(
      'extracted text content',
      FAKE_FILE.name
    );
  });

  it('fires onExtractingChange(false) when getDriveFileTextContent returns null (unsupported file)', async () => {
    mockOpenPicker.mockResolvedValue(FAKE_FILE);
    mockGetDriveFileTextContent.mockResolvedValue(null);

    const onExtractingChange = vi.fn();
    renderComponent(onExtractingChange);

    const button = screen.getByRole('button', {
      name: /attach file from drive/i,
    });
    await userEvent.click(button);

    await waitFor(() => {
      expect(onExtractingChange).toHaveBeenCalledWith(true);
      expect(onExtractingChange).toHaveBeenCalledWith(false);
      expect(onExtractingChange).toHaveBeenCalledTimes(2);
    });
  });

  it('fires onExtractingChange(false) when getDriveFileTextContent throws', async () => {
    mockOpenPicker.mockResolvedValue(FAKE_FILE);
    mockGetDriveFileTextContent.mockRejectedValue(new Error('network error'));

    const onExtractingChange = vi.fn();
    renderComponent(onExtractingChange);

    const button = screen.getByRole('button', {
      name: /attach file from drive/i,
    });
    await userEvent.click(button);

    await waitFor(() => {
      expect(onExtractingChange).toHaveBeenCalledWith(true);
      expect(onExtractingChange).toHaveBeenCalledWith(false);
      expect(onExtractingChange).toHaveBeenCalledTimes(2);
    });
  });

  it('fires only onExtractingChange(false) when user cancels the picker (finally runs, but true was never sent)', async () => {
    mockOpenPicker.mockResolvedValue(null);

    const onExtractingChange = vi.fn();
    renderComponent(onExtractingChange);

    const button = screen.getByRole('button', {
      name: /attach file from drive/i,
    });
    await userEvent.click(button);

    await waitFor(() => {
      expect(onExtractingChange).toHaveBeenCalledTimes(1);
      expect(onExtractingChange).toHaveBeenCalledWith(false);
      expect(onExtractingChange).not.toHaveBeenCalledWith(true);
    });
  });
});
