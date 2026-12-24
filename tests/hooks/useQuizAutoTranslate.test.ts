import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useQuizAutoTranslate } from '@/hooks/useQuizAutoTranslate';
import { autoTranslateForAssign } from '@/utils/quizAutoTranslate';
import type { QuizData, QuizMetadata, StudentOverride } from '@/types';

vi.mock('@/config/firebase', () => ({
  db: {},
  functions: {},
  isAuthBypass: false,
}));
vi.mock('firebase/functions', () => ({ httpsCallable: () => vi.fn() }));
const updateDoc = vi.fn((..._args: unknown[]) => Promise.resolve());
const setDoc = vi.fn((..._args: unknown[]) => Promise.resolve());
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  updateDoc: (...args: unknown[]) => updateDoc(...args),
  setDoc: (...args: unknown[]) => setDoc(...args),
  FieldPath: class {
    segments: string[];
    constructor(...segments: string[]) {
      this.segments = segments;
    }
  },
}));
vi.mock('@/utils/quizDriveService', () => ({ QuizDriveService: class {} }));
vi.mock('@/utils/mockQuizDriveService', () => ({
  MockQuizDriveService: class {},
}));
vi.mock('@/utils/quizAutoTranslate', () => ({
  autoTranslateForAssign: vi.fn(),
}));

type Args = Parameters<typeof useQuizAutoTranslate>[0];

const data = { id: 'q1', title: 'Cells', questions: [] } as unknown as QuizData;
const meta = { id: 'q1', driveFileId: 'd1' } as QuizMetadata;
const spanish: Record<string, StudentOverride> = {
  s1: { language: 'es' },
};

describe('useQuizAutoTranslate (translations a class needs at assign)', () => {
  const addToast = vi.fn();
  const render = (over: Partial<Args> = {}) =>
    renderHook(() =>
      useQuizAutoTranslate({
        user: { uid: 't1' } as Args['user'],
        googleAccessToken: 'token',
        refreshGoogleToken: vi.fn(),
        canAccessFeature: () => true,
        isDistrictCopy: () => false,
        addToast,
        ...over,
      })
    ).result.current;

  beforeEach(() => vi.clearAllMocks());

  it('has no translation file access without a Google token', () => {
    expect(render({ googleAccessToken: null }).translationLoader()).toBeNull();
    expect(render().translationLoader()).not.toBeNull();
  });

  it('skips the work when no student needs a language or it is off', async () => {
    await render().autoTranslateTargetedLocales(meta, data, {});
    await render({
      canAccessFeature: () => false,
    }).autoTranslateTargetedLocales(meta, data, spanish);
    expect(autoTranslateForAssign).not.toHaveBeenCalled();
    expect(addToast).not.toHaveBeenCalled();
  });

  it('returns the fresh index and warns only for a language still missing', async () => {
    const ready = {
      es: { driveFileId: 'es-1' },
    } as unknown as QuizMetadata['translations'];
    vi.mocked(autoTranslateForAssign).mockResolvedValue(ready);
    expect(
      await render().autoTranslateTargetedLocales(meta, data, spanish)
    ).toBe(ready);
    vi.mocked(autoTranslateForAssign).mockResolvedValue({});
    await render().autoTranslateTargetedLocales(meta, data, spanish);
    expect(addToast).toHaveBeenLastCalledWith(
      "Spanish wasn't ready in time. Those students will see English.",
      'warning'
    );
  });

  it('sends the missing-language warning to the caller when it passes one', async () => {
    vi.mocked(autoTranslateForAssign).mockResolvedValue({});
    const notify = vi.fn();
    await render().autoTranslateTargetedLocales(meta, data, spanish, notify);
    expect(notify).toHaveBeenCalledWith(
      "Spanish wasn't ready in time. Those students will see English.",
      'warning'
    );
    expect(addToast).not.toHaveBeenCalled();
  });

  it('writes the index only into a quiz doc that still exists', async () => {
    vi.mocked(autoTranslateForAssign).mockResolvedValue({});
    await render().autoTranslateTargetedLocales(meta, data, spanish);
    const deps = vi.mocked(autoTranslateForAssign).mock.calls[0][3];
    const entry = { driveFileId: 'es-1' } as Parameters<
      typeof deps.writeIndex
    >[1];
    await deps.writeIndex('es', entry);
    expect(setDoc).not.toHaveBeenCalled();
    expect(updateDoc).toHaveBeenCalledWith(
      'users/t1/quizzes/q1',
      { segments: ['translations', 'es'] },
      entry
    );
  });

  it('never translates a district copy, and says who sees English', async () => {
    await render({ isDistrictCopy: () => true }).autoTranslateTargetedLocales(
      meta,
      data,
      spanish
    );
    expect(autoTranslateForAssign).not.toHaveBeenCalled();
    expect(addToast).toHaveBeenCalledTimes(1);
  });

  it('stops waiting after 45 seconds and keeps the old index', async () => {
    vi.useFakeTimers();
    vi.mocked(autoTranslateForAssign).mockReturnValue(
      new Promise(() => undefined)
    );
    const run = render().autoTranslateTargetedLocales(meta, data, spanish);
    await vi.advanceTimersByTimeAsync(45_000);
    expect(await run).toBeUndefined();
    vi.useRealTimers();
    expect(addToast).toHaveBeenCalledTimes(1);
  });

  it('warns for each class language the synced group lacks', () => {
    const covered = {
      es: {
        driveFileId: 'es-1',
        questionCount: 1,
        reviewedCount: 1,
        staleCount: 0,
      },
    } as unknown as QuizMetadata['translations'];
    const classLanguages: Record<string, StudentOverride> = {
      ...spanish,
      s2: { language: 'fr' },
    };
    render().warnLocalesMissingFromGroup(data, classLanguages, covered);
    expect(addToast).toHaveBeenCalledTimes(1);
    expect(addToast).toHaveBeenCalledWith(
      "Your group's French translation isn't ready. Those students will see English.",
      'warning'
    );
  });

  it('gives no group warning when translation is off or the quiz is not English', () => {
    render({ canAccessFeature: () => false }).warnLocalesMissingFromGroup(
      data,
      spanish,
      undefined
    );
    render().warnLocalesMissingFromGroup(
      { ...data, language: 'es' },
      { s1: { language: 'fr' } },
      undefined
    );
    render().warnLocalesMissingFromGroup(data, {}, undefined);
    expect(addToast).not.toHaveBeenCalled();
  });
});
