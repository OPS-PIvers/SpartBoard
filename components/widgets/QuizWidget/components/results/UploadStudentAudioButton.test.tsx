import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const uploadFile = vi.fn();
const deleteFile = vi.fn();
const makePublic = vi.fn();
const saveTeacherAudioTake = vi.fn<(...args: unknown[]) => Promise<void>>();
const measureAudioDurationMs =
  vi.fn<(...args: unknown[]) => Promise<number | null>>();

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/hooks/useQuizSession', () => ({
  QUIZ_SESSIONS_COLLECTION: 'quiz_sessions',
  RESPONSES_COLLECTION: 'responses',
}));
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({
    driveService: { uploadFile, deleteFile, makePublic },
  }),
}));
vi.mock('@/utils/teacherAudioUpload', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/utils/teacherAudioUpload')>();
  return {
    ...actual,
    saveTeacherAudioTake: (...args: unknown[]) => saveTeacherAudioTake(...args),
    measureAudioDurationMs: (...args: unknown[]) =>
      measureAudioDurationMs(...args),
  };
});

import { UploadStudentAudioButton } from './UploadStudentAudioButton';

function setup() {
  const addToast = vi.fn();
  render(
    <UploadStudentAudioButton
      sessionId="s1"
      quizTitle="Unit 3"
      responseKey="r1"
      questionId="q1"
      questionNumber={2}
      studentName="Lee, Ana"
      addToast={addToast}
      expect={{ completedAttempts: 1, sessionEnded: false }}
    />
  );
  const input = document.querySelector(
    'input[type="file"]'
  ) as HTMLInputElement;
  const pick = (file: File) =>
    fireEvent.change(input, { target: { files: [file] } });
  return { addToast, pick };
}

describe('UploadStudentAudioButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    uploadFile.mockResolvedValue({ id: 'drive-9' });
    deleteFile.mockResolvedValue(undefined);
    saveTeacherAudioTake.mockResolvedValue(undefined);
    measureAudioDurationMs.mockResolvedValue(8000);
  });

  it('saves the file privately in Drive and records it for the student', async () => {
    const { addToast, pick } = setup();
    expect(
      screen.getByRole('button', { name: 'Upload audio for Q2' })
    ).toBeTruthy();
    pick(new File(['abc'], 'memo.m4a', { type: '' }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith('Audio uploaded.', 'success')
    );
    expect(uploadFile).toHaveBeenCalledWith(
      expect.any(Blob),
      'Lee, Ana - Q2 - uploaded.m4a',
      'Quiz Responses/Unit 3'
    );
    expect(makePublic).not.toHaveBeenCalled();
    const [, , sessionId, responseKey, questionId, take, expected] =
      saveTeacherAudioTake.mock.calls[0];
    expect([sessionId, responseKey, questionId]).toEqual(['s1', 'r1', 'q1']);
    expect(expected).toEqual({ completedAttempts: 1, sessionEnded: false });
    expect(take).toMatchObject({
      driveFileId: 'drive-9',
      mimeType: 'audio/mp4',
      bytes: 3,
      durationMs: 8000,
    });
  });

  it('refuses a file that is not audio', async () => {
    const { addToast, pick } = setup();
    pick(new File(['x'], 'notes.pdf', { type: 'application/pdf' }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        'Select an MP3, M4A, WAV, WebM or OGG file.',
        'error'
      )
    );
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it('refuses a file the browser cannot play', async () => {
    measureAudioDurationMs.mockResolvedValue(null);
    const { addToast, pick } = setup();
    pick(new File(['x'], 'broken.mp3', { type: 'audio/mpeg' }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        "This audio file can't be played. Select another file.",
        'error'
      )
    );
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it('removes the Drive file when the answer cannot be saved', async () => {
    saveTeacherAudioTake.mockRejectedValue(new Error('denied'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { addToast, pick } = setup();
    pick(new File(['abc'], 'a.mp3', { type: 'audio/mpeg' }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        "Couldn't upload this audio. Try again.",
        'error'
      )
    );
    expect(deleteFile).toHaveBeenCalledWith('drive-9');
  });
});
