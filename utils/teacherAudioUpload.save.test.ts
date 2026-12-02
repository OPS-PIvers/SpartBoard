import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuizResponse } from '@/types';

const update = vi.fn();
let stored: Partial<QuizResponse> | null = null;

vi.mock('firebase/firestore', () => {
  class FieldPath {
    segments: string[];
    constructor(...segments: string[]) {
      this.segments = segments;
    }
  }
  return {
    FieldPath,
    deleteField: () => 'DELETE',
    doc: (...parts: unknown[]) => ({ path: parts.slice(1).join('/') }),
    runTransaction: async (_db: unknown, fn: (tx: unknown) => Promise<void>) =>
      fn({
        get: () =>
          Promise.resolve({
            exists: () => stored !== null,
            data: () => stored,
          }),
        update,
      }),
  };
});

import { saveTeacherAudioTake } from './teacherAudioUpload';

const REF = {
  sessionsCollection: 'quiz_sessions',
  responsesCollection: 'responses',
};
const TAKE = {
  artifactId: 'art-t',
  driveFileId: 'drive-t',
  mimeType: 'audio/mpeg',
  bytes: 10,
  at: 9,
};
const save = (expect: { completedAttempts: number; sessionEnded: boolean }) =>
  saveTeacherAudioTake({} as never, REF, 's1', 'r1', 'q1', TAKE, expect);

describe('saveTeacherAudioTake', () => {
  beforeEach(() => {
    update.mockReset();
  });

  it('writes the attempt, the archive entry, and clears a no-recording grade', async () => {
    stored = {
      status: 'completed',
      completedAttempts: 1,
      answers: [
        {
          questionId: 'q1',
          answer: '',
          answeredAt: 1,
          unresponded: 'capture-unavailable',
        },
      ],
      grading: {
        q1: { pointsAwarded: 0, gradedAt: 1, gradedBy: 't' },
      },
    };
    await save({ completedAttempts: 1, sessionEnded: false });
    const args = update.mock.calls[0] as unknown[];
    expect(args[1]).toBe('answers');
    expect(
      (args[2] as { questionId: string }[]).map((a) => a.questionId)
    ).toEqual(['q1']);
    expect((args[3] as { segments: string[] }).segments).toEqual([
      'artifactArchive',
      'art-t',
    ]);
    expect(args[4]).toMatchObject({
      driveFileId: 'drive-t',
      archiveStatus: 'archived',
    });
    expect((args[5] as { segments: string[] }).segments).toEqual([
      'grading',
      'q1',
    ]);
    expect(args[6]).toBe('DELETE');
  });

  it('keeps the grade when the student had already recorded', async () => {
    stored = {
      status: 'completed',
      completedAttempts: 1,
      answers: [
        {
          questionId: 'q1',
          answer: '',
          answeredAt: 1,
          takeIndex: 1,
          artifacts: [
            {
              id: 'a',
              slot: 'primary',
              kind: 'audio',
              uploadState: 'uploaded',
            },
          ],
        },
      ],
      grading: {
        q1: { pointsAwarded: 3, gradedAt: 1, gradedBy: 't' },
      },
    };
    await save({ completedAttempts: 1, sessionEnded: false });
    expect(update.mock.calls[0]).toHaveLength(5);
  });

  it('refuses when a retake started during the upload', async () => {
    stored = { status: 'joined', completedAttempts: 1, answers: [] };
    await expect(
      save({ completedAttempts: 1, sessionEnded: false })
    ).rejects.toThrow('response-changed');
    stored = { status: 'completed', completedAttempts: 2, answers: [] };
    await expect(
      save({ completedAttempts: 1, sessionEnded: false })
    ).rejects.toThrow('response-changed');
    expect(update).not.toHaveBeenCalled();
  });

  it('allows an unsubmitted student once the quiz has ended', async () => {
    stored = { status: 'in-progress', completedAttempts: 0, answers: [] };
    await save({ completedAttempts: 0, sessionEnded: true });
    expect(update).toHaveBeenCalledTimes(1);
  });
});
