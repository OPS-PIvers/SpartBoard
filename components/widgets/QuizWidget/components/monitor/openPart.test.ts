import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { QuizResponse } from '@/types';

const { updateDoc } = vi.hoisted(() => ({
  updateDoc: vi.fn((..._args: unknown[]) => Promise.resolve()),
}));

vi.mock('@/config/firebase', () => ({ db: {} }));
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
    doc: (_db: unknown, ...path: string[]) => path.join('/'),
    updateDoc,
  };
});

import { openQuizPart } from './openPart';

const response = (over: Partial<QuizResponse>) =>
  ({ studentUid: 'anon-7', ...over }) as QuizResponse;

const flat = (args: unknown[]) =>
  args.map((a) =>
    a && typeof a === 'object' && 'segments' in a
      ? (a as { segments: string[] }).segments.join('.')
      : a
  );

describe('openQuizPart for one student', () => {
  beforeEach(() => updateDoc.mockClear());

  it('writes the grant under the auth uid and clears an old PIN-bearing key', async () => {
    await openQuizPart(
      's1',
      {
        kind: 'student',
        response: response({ _responseKey: 'pin-P1-1234' }),
      },
      2
    );
    const args = flat(updateDoc.mock.calls[0]);
    expect(args).toEqual([
      'quiz_sessions/s1',
      'partsOpen.students.anon-7',
      2,
      'partsOpen.students.pin-P1-1234',
      'DELETE',
    ]);
    expect(JSON.stringify(args.slice(1, 3))).not.toContain('1234');
  });

  it('writes one key for a signed-in student whose response key is their uid', async () => {
    await openQuizPart(
      's1',
      {
        kind: 'student',
        response: response({ studentUid: 'sso-1', _responseKey: 'sso-1' }),
      },
      3
    );
    expect(flat(updateDoc.mock.calls[0])).toEqual([
      'quiz_sessions/s1',
      'partsOpen.students.sso-1',
      3,
    ]);
  });
});
