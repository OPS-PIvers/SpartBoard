import { describe, expect, it } from 'vitest';
import type { QuizAssignment } from '@/types';
import { syncTabWarningsEdit, withLiveTabWarnings } from './liveTabWarnings';

const assignment = (on: boolean): QuizAssignment =>
  ({
    id: 'a1',
    sessionOptions: { tabWarningsEnabled: on },
  }) as unknown as QuizAssignment;

describe('live Tab warnings sync', () => {
  it('writes both docs off when the live session is off and the assignment on', () => {
    const stored = assignment(true);
    const shown = withLiveTabWarnings(stored, {
      id: 'a1',
      tabWarningsEnabled: false,
    }).sessionOptions?.tabWarningsEnabled;
    const patch = { sessionOptionEdits: { showResultToStudents: true } };
    expect(
      syncTabWarningsEdit(
        patch,
        shown,
        stored.sessionOptions?.tabWarningsEnabled
      )
    ).toEqual({
      sessionOptionEdits: {
        showResultToStudents: true,
        tabWarningsEnabled: false,
      },
    });
  });

  it('leaves the patch unchanged with no live session', () => {
    const stored = assignment(true);
    const shown = withLiveTabWarnings(stored, null).sessionOptions
      ?.tabWarningsEnabled;
    const patch = { sessionOptionEdits: { showResultToStudents: true } };
    expect(syncTabWarningsEdit(patch, shown, true)).toBe(patch);
  });

  it('ignores a live session for another assignment', () => {
    const stored = assignment(true);
    expect(
      withLiveTabWarnings(stored, { id: 'other', tabWarningsEnabled: false })
    ).toBe(stored);
  });

  it('keeps an explicit edit of the setting', () => {
    const patch = { sessionOptionEdits: { tabWarningsEnabled: true } };
    expect(syncTabWarningsEdit(patch, false, true)).toBe(patch);
  });
});
