import { describe, expect, it } from 'vitest';
import type { QuizResponseAnswer } from '@/types';
import {
  checkTeacherAudioFile,
  MAX_TEACHER_AUDIO_BYTES,
  questionTakesTeacherAudio,
  responseTakesTeacherAudio,
  teacherAudioArchiveEntry,
  teacherAudioClearsGrade,
  teacherAudioFolder,
  teacherAudioMimeType,
  withTeacherAudioTake,
  type TeacherAudioTake,
} from './teacherAudioUpload';
import { collectMediaSlots, selectGradedTake } from './mediaGrading';
import { selectPlaybackTake } from './responseArtifacts';

const take: TeacherAudioTake = {
  artifactId: 'art-teacher',
  driveFileId: 'drive-1',
  mimeType: 'audio/mpeg',
  bytes: 1000,
  durationMs: 12_345.6,
  at: 5000,
};

const recording = {
  prepSeconds: 0,
  limitSeconds: 60,
  prepExpiry: 'armed' as const,
  takeLimit: null,
};

describe('teacherAudioMimeType', () => {
  it('reads the file type, then the extension', () => {
    expect(teacherAudioMimeType({ name: 'a.mp3', type: 'audio/mpeg' })).toBe(
      'audio/mpeg'
    );
    expect(teacherAudioMimeType({ name: 'Voice Memo.M4A', type: '' })).toBe(
      'audio/mp4'
    );
    expect(
      teacherAudioMimeType({ name: 'a.webm', type: 'audio/webm;codecs=opus' })
    ).toBe('audio/webm');
    expect(
      teacherAudioMimeType({ name: 'a.mov', type: 'video/quicktime' })
    ).toBe(null);
  });
});

describe('checkTeacherAudioFile', () => {
  it('rejects other types, empty files and files over the cap', () => {
    expect(
      checkTeacherAudioFile({ name: 'a.pdf', type: 'application/pdf', size: 5 })
    ).toBe('type');
    expect(
      checkTeacherAudioFile({ name: 'a.mp3', type: 'audio/mpeg', size: 0 })
    ).toBe('empty');
    expect(
      checkTeacherAudioFile({
        name: 'a.mp3',
        type: 'audio/mpeg',
        size: MAX_TEACHER_AUDIO_BYTES + 1,
      })
    ).toBe('size');
    expect(
      checkTeacherAudioFile({
        name: 'a.mp3',
        type: 'audio/mpeg',
        size: MAX_TEACHER_AUDIO_BYTES,
      })
    ).toBeNull();
  });
});

describe('who can take an upload', () => {
  it('takes audio recording questions only', () => {
    expect(questionTakesTeacherAudio({ recording })).toBe(true);
    expect(
      questionTakesTeacherAudio({ recording: { ...recording, mode: 'audio' } })
    ).toBe(true);
    expect(
      questionTakesTeacherAudio({
        recording: { ...recording, mode: 'whiteboard' },
      })
    ).toBe(false);
    expect(questionTakesTeacherAudio({})).toBe(false);
  });

  it('waits until the student submits or the quiz ends', () => {
    expect(responseTakesTeacherAudio({ status: 'completed' }, 'active')).toBe(
      true
    );
    expect(responseTakesTeacherAudio({ status: 'in-progress' }, 'ended')).toBe(
      true
    );
    expect(responseTakesTeacherAudio({ status: 'in-progress' }, 'active')).toBe(
      false
    );
    expect(responseTakesTeacherAudio({ status: 'joined' }, 'paused')).toBe(
      false
    );
  });
});

describe('withTeacherAudioTake', () => {
  it('replaces an unanswered entry with the next attempt', () => {
    const answers: QuizResponseAnswer[] = [
      { questionId: 'q1', answer: '', answeredAt: 1, unresponded: 'passed' },
      { questionId: 'q2', answer: 'B', answeredAt: 2 },
    ];
    const next = withTeacherAudioTake(answers, 'q1', take);
    expect(next).toHaveLength(2);
    expect(next[0]).toEqual({ questionId: 'q2', answer: 'B', answeredAt: 2 });
    expect(next[1]).toEqual({
      questionId: 'q1',
      answer: '',
      answeredAt: 5000,
      status: 'submitted',
      takeIndex: 1,
      artifacts: [
        {
          id: 'art-teacher',
          slot: 'primary',
          kind: 'audio',
          mimeType: 'audio/mpeg',
          bytes: 1000,
          durationMs: 12346,
          uploadState: 'uploaded',
          teacherUpload: true,
        },
      ],
    });
  });

  it('keeps the student attempts and becomes the newest one', () => {
    const answers: QuizResponseAnswer[] = [
      {
        questionId: 'q1',
        answer: '',
        answeredAt: 1,
        takeIndex: 0,
        artifacts: [
          {
            id: 'art-0',
            slot: 'primary',
            kind: 'audio',
            uploadState: 'uploaded',
          },
        ],
      },
      {
        questionId: 'q1',
        answer: '',
        answeredAt: 2,
        takeIndex: 2,
        artifacts: [
          {
            id: 'art-2',
            slot: 'primary',
            kind: 'audio',
            uploadState: 'failed',
          },
        ],
      },
    ];
    const next = withTeacherAudioTake(answers, 'q1', take);
    expect(next).toHaveLength(3);
    expect(next[2].takeIndex).toBe(3);
  });

  it('keeps a set-aside recording and its place in the list', () => {
    const answers: QuizResponseAnswer[] = [
      {
        questionId: 'q1',
        answer: '',
        answeredAt: 1,
        takeIndex: 1,
        unresponded: 'passed',
        artifacts: [
          {
            id: 'art-1',
            slot: 'primary',
            kind: 'audio',
            uploadState: 'uploaded',
          },
        ],
      },
    ];
    const next = withTeacherAudioTake(answers, 'q1', take);
    expect(next).toHaveLength(2);
    expect(next[0]).toBe(answers[0]);
    expect(next[1].takeIndex).toBe(2);
  });

  it('omits an unknown length instead of writing undefined', () => {
    const next = withTeacherAudioTake([], 'q1', {
      ...take,
      durationMs: undefined,
    });
    expect('durationMs' in (next[0].artifacts?.[0] ?? {})).toBe(false);
  });

  it('grades and plays like a student recording', () => {
    const answers = withTeacherAudioTake(
      [{ questionId: 'q1', answer: '', answeredAt: 1, unresponded: 'passed' }],
      'q1',
      take
    );
    const artifactArchive = {
      [take.artifactId]: teacherAudioArchiveEntry(take),
    };
    const slots = collectMediaSlots(
      { id: 'q1', type: 'free-response' as const, recording },
      { answers, artifactArchive }
    );
    expect(slots).toHaveLength(1);
    const graded = selectGradedTake(slots[0]);
    expect(graded?.playable).toBe(true);
    expect(graded?.archive?.driveFileId).toBe('drive-1');
    expect(
      selectPlaybackTake(answers, 'q1', 'primary', undefined, artifactArchive)
        ?.artifact.id
    ).toBe('art-teacher');
  });
});

describe('teacherAudioClearsGrade', () => {
  it('clears a grade saved while the question had no recording', () => {
    expect(teacherAudioClearsGrade([], 'q1')).toBe(true);
    expect(
      teacherAudioClearsGrade(
        [
          {
            questionId: 'q1',
            answer: '',
            answeredAt: 1,
            unresponded: 'capture-unavailable',
          },
        ],
        'q1'
      )
    ).toBe(true);
  });

  it('keeps a grade on a question that already had a recording', () => {
    expect(
      teacherAudioClearsGrade(
        [
          {
            questionId: 'q1',
            answer: '',
            answeredAt: 1,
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
        'q1'
      )
    ).toBe(false);
  });
});

describe('teacherAudioFolder', () => {
  it('files under the quiz archive folder with a safe title', () => {
    expect(teacherAudioFolder('Unit 3: Speaking / Listening')).toBe(
      'Quiz Responses/Unit 3 Speaking Listening'
    );
    expect(teacherAudioFolder('...')).toBe('Quiz Responses/Untitled Quiz');
    expect(teacherAudioFolder(undefined)).toBe('Quiz Responses/Untitled Quiz');
  });
});
