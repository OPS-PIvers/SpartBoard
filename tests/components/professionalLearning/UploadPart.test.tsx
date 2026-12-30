import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UploadPart } from '@/components/professionalLearning/learn/UploadPart';

const drive = vi.hoisted(() => ({
  service: null as null | {
    uploadFile: ReturnType<typeof vi.fn>;
    makePublic: ReturnType<typeof vi.fn>;
    deleteFile: ReturnType<typeof vi.fn>;
  },
  connect: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ connectGoogleDrive: drive.connect }),
}));
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: drive.service }),
}));

const pickFile = (file: File) =>
  fireEvent.change(
    screen.getByLabelText('Upload file', { selector: 'input' }),
    {
      target: { files: [file] },
    }
  );

describe('UploadPart', () => {
  beforeEach(() => {
    drive.service = {
      uploadFile: vi.fn(() => Promise.resolve({ id: 'drive-file-1' })),
      makePublic: vi.fn(() => Promise.resolve()),
      deleteFile: vi.fn(() => Promise.resolve()),
    };
  });

  it('saves the file privately to Drive, then records it', async () => {
    const onUploaded = vi.fn(() => Promise.resolve());
    render(<UploadPart anchorKey="1" saving={false} onUploaded={onUploaded} />);
    const file = new File(['abc'], 'cert.pdf', { type: 'application/pdf' });
    pickFile(file);
    await waitFor(() =>
      expect(onUploaded).toHaveBeenCalledWith({
        id: 'drive-file-1',
        name: 'cert.pdf',
        size: 3,
      })
    );
    expect(drive.service?.uploadFile).toHaveBeenCalledWith(
      file,
      'cert.pdf',
      'Assets/ProfessionalLearning'
    );
    expect(drive.service?.makePublic).not.toHaveBeenCalled();
  });

  it('says when the upload fails and records nothing', async () => {
    drive.service?.uploadFile.mockRejectedValue(new Error('offline'));
    const onUploaded = vi.fn(() => Promise.resolve());
    render(<UploadPart anchorKey="1" saving={false} onUploaded={onUploaded} />);
    pickFile(new File(['abc'], 'cert.pdf'));
    expect((await screen.findByRole('alert')).textContent).toBe(
      "That file couldn't be uploaded. Try again."
    );
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it('asks to connect Drive when it is not connected', () => {
    drive.service = null;
    render(<UploadPart anchorKey="1" saving={false} onUploaded={vi.fn()} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Connect Google Drive' })
    );
    expect(drive.connect).toHaveBeenCalled();
  });
});
