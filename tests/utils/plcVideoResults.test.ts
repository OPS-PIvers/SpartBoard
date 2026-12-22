import { describe, it, expect } from 'vitest';
import {
  videoActivityPlcLink,
  videoActivityPlcSessionFields,
  withShownPlcKinds,
} from '@/utils/plcVideoResults';

describe('videoActivityPlcLink', () => {
  it('uses the synced group when the activity has one', () => {
    expect(
      videoActivityPlcLink({
        plcId: 'p1',
        syncGroupId: 'g1',
        activityId: 'a1',
        now: 5,
      })
    ).toEqual({ plcId: 'p1', syncGroupId: 'g1', linkedAt: 5 });
  });

  it('falls back to the activity id', () => {
    expect(
      videoActivityPlcLink({
        plcId: 'p1',
        syncGroupId: undefined,
        activityId: 'a1',
        now: 5,
      })?.syncGroupId
    ).toBe('a1');
  });

  it('returns nothing without a PLC', () => {
    expect(
      videoActivityPlcLink({
        plcId: undefined,
        syncGroupId: 'g1',
        activityId: 'a1',
        now: 5,
      })
    ).toBeUndefined();
    expect(videoActivityPlcSessionFields(undefined)).toEqual({});
  });
});

describe('withShownPlcKinds', () => {
  const list = [
    { id: 'q', kind: 'quiz' },
    { id: 'v', kind: 'video-activity' },
    { id: 'f', kind: 'flashcard-check' },
    { id: 'old' },
  ];
  const ids = (shown: { flashcards: boolean; videoResults: boolean }) =>
    withShownPlcKinds(list, shown).map((x) => x.id);

  it('hides video results until the preview is on', () => {
    expect(ids({ flashcards: true, videoResults: false })).toEqual([
      'q',
      'f',
      'old',
    ]);
    expect(ids({ flashcards: true, videoResults: true })).toEqual([
      'q',
      'v',
      'f',
      'old',
    ]);
  });

  it('hides Flashcards checks unless asked for', () => {
    expect(ids({ flashcards: false, videoResults: true })).toEqual([
      'q',
      'v',
      'old',
    ]);
  });

  it('returns the same list when nothing is hidden', () => {
    const quizzes = [{ kind: 'quiz' }];
    expect(
      withShownPlcKinds(quizzes, { flashcards: false, videoResults: false })
    ).toBe(quizzes);
  });
});
