/**
 * Locale-aware read-aloud playback: switching the language chip mid-playback must
 * stop the audio, and a passage speaker stays English on a translated view.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { QuizPublicQuestion, QuizReadAloudManifest } from '@/types';

vi.mock('@/utils/quizReadAloudApi', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/utils/quizReadAloudApi')>();
  return {
    ...actual,
    synthesizeQuizAudio: vi.fn(),
    resolveReadAloudUrl: vi.fn(() => Promise.resolve('blob:audio')),
  };
});

import { FunctionsError } from 'firebase/functions';
import { synthesizeQuizAudio } from '@/utils/quizReadAloudApi';
import { useQuizReadAloud } from '@/components/quiz/readAloud/useQuizReadAloud';
import { STUDENT_VIEW_SESSION_ID } from '@/utils/quizStudentViewSession';

const QUESTION: QuizPublicQuestion = {
  id: 'q1',
  type: 'MC',
  text: 'What is 2 + 2?',
  timeLimit: 0,
  choices: ['3', '4'],
  stimulusIds: ['img'],
  localized: { es: { text: '¿Cuánto es 2 + 2?', choices: ['3', '4'] } },
};

const MANIFEST: QuizReadAloudManifest = {
  status: 'ready',
  voice: 'en-US-Neural2-F',
  files: { 'q:q1:question': 'en.mp3' },
  localized: {
    es: { voice: 'es-US-Neural2-A', files: { 'q:q1:question': 'es.mp3' } },
  },
};

const noop = () => undefined;

const args = (locale?: string) => ({
  enabled: true,
  sessionId: 's1',
  manifest: MANIFEST,
  canonicalQuestions: [QUESTION],
  question: QUESTION,
  nextQuestion: undefined,
  stimulusTextById: { img: 'A sign reads STOP.' },
  locale,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(noop);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(noop);
});

describe('useQuizReadAloud - locale', () => {
  it('stops playback when the language chip flips mid-read', async () => {
    const { result, rerender } = renderHook((locale?: string) =>
      useQuizReadAloud(args(locale))
    );
    act(() => result.current.play({ kind: 'question' }));
    await waitFor(() => expect(result.current.playingPart).not.toBeNull());
    rerender(undefined);
    expect(result.current.playingPart).not.toBeNull();
    rerender('es');
    await waitFor(() => expect(result.current.playingPart).toBeNull());
  });

  it('keeps the English passage speaker on a translated view', async () => {
    const { result } = renderHook(() => useQuizReadAloud(args('es')));
    expect(result.current.stimulusText('img')).toBe('A sign reads STOP.');
    act(() => result.current.play({ kind: 'stimulus', stimulusId: 'img' }));
    await waitFor(() => expect(synthesizeQuizAudio).toHaveBeenCalled());
    expect(vi.mocked(synthesizeQuizAudio).mock.calls[0][0]).not.toHaveProperty(
      'locale'
    );
  });

  it('asks for the locale on a question part', async () => {
    const manifest = { ...MANIFEST, localized: undefined };
    const { result } = renderHook(() =>
      useQuizReadAloud({ ...args('es'), manifest })
    );
    act(() => result.current.play({ kind: 'question' }));
    await waitFor(() => expect(synthesizeQuizAudio).toHaveBeenCalled());
    expect(vi.mocked(synthesizeQuizAudio).mock.calls[0][0]).toMatchObject({
      locale: 'es',
    });
  });

  it('retries in English once when the server rejects the locale', async () => {
    const manifest = { ...MANIFEST, localized: undefined };
    vi.mocked(synthesizeQuizAudio)
      .mockRejectedValueOnce(
        new FunctionsError('failed-precondition', 'not assigned')
      )
      .mockResolvedValueOnce({ path: 'en.mp3' } as never);
    const { result } = renderHook(() =>
      useQuizReadAloud({ ...args('es'), manifest })
    );
    act(() => result.current.play({ kind: 'question' }));
    await waitFor(() => expect(result.current.playingPart).not.toBeNull());
    const calls = vi.mocked(synthesizeQuizAudio).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0][0]).toMatchObject({ locale: 'es' });
    expect(calls[1][0]).not.toHaveProperty('locale');
    expect(result.current.enabled).toBe(true);
  });

  it('does not retry when the server denies read-aloud outright', async () => {
    const manifest = { ...MANIFEST, localized: undefined };
    vi.mocked(synthesizeQuizAudio).mockRejectedValue(
      new FunctionsError('permission-denied', 'no read-aloud')
    );
    const { result } = renderHook(() =>
      useQuizReadAloud({ ...args('es'), manifest })
    );
    act(() => result.current.play({ kind: 'question' }));
    await waitFor(() => expect(result.current.enabled).toBe(false));
    expect(vi.mocked(synthesizeQuizAudio)).toHaveBeenCalledTimes(1);
  });
});

describe('useQuizReadAloud - Student view', () => {
  it('sends the question itself, since Student view has no session', async () => {
    vi.mocked(synthesizeQuizAudio).mockResolvedValue({
      path: 'p.mp3',
      mimeType: 'audio/mpeg',
      chars: 1,
      cached: true,
    });
    const { result } = renderHook(() =>
      useQuizReadAloud({
        ...args(),
        sessionId: STUDENT_VIEW_SESSION_ID,
        manifest: undefined,
        language: 'en-US',
      })
    );
    act(() => result.current.play({ kind: 'stimulus', stimulusId: 'img' }));
    await waitFor(() => expect(synthesizeQuizAudio).toHaveBeenCalled());
    const req = vi.mocked(synthesizeQuizAudio).mock.calls[0][0];
    expect(req).toMatchObject({
      mode: 'studentView',
      question: QUESTION,
      language: 'en-US',
      stimulusText: 'A sign reads STOP.',
      part: { kind: 'stimulus', stimulusId: 'img' },
    });
    expect(req).not.toHaveProperty('sessionId');
    await waitFor(() => expect(result.current.playingPart).not.toBeNull());
  });

  it('keeps the student request on a real session', async () => {
    const { result } = renderHook(() =>
      useQuizReadAloud({ ...args(), manifest: undefined })
    );
    act(() => result.current.play({ kind: 'question' }));
    await waitFor(() => expect(synthesizeQuizAudio).toHaveBeenCalled());
    expect(vi.mocked(synthesizeQuizAudio).mock.calls[0][0]).toMatchObject({
      mode: 'student',
      sessionId: 's1',
      questionId: 'q1',
    });
  });
});

describe('useQuizReadAloud - volume', () => {
  it('plays at the student volume and follows changes', async () => {
    const { setStudentVolume } = await import('@/utils/studentAudioVolume');
    act(() => setStudentVolume({ level: 0.4, muted: false }));
    const { result } = renderHook(() => useQuizReadAloud(args()));
    const played: HTMLMediaElement[] = [];
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
      this: HTMLMediaElement
    ) {
      played.push(this);
      return Promise.resolve();
    });
    act(() => result.current.play({ kind: 'question' }));
    await waitFor(() => expect(played.length).toBeGreaterThan(0));
    expect(played[0].volume).toBeCloseTo(0.4);
    act(() => setStudentVolume({ muted: true }));
    expect(played[0].volume).toBe(0);
    act(() => setStudentVolume({ level: 1, muted: false }));
  });
});
