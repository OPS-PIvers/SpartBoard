import { describe, expect, it, vi } from 'vitest';

vi.mock('./firebaseAdmin', async () => {
  const { FieldPath, FieldValue } = await import('firebase-admin/firestore');
  return {
    firestore: Object.assign(() => ({}), { FieldPath, FieldValue }),
  };
});

import { writePassChanges } from './quizPassWrites';

const ref = (path: string): unknown => ({
  path,
  collection: (name: string) => ({
    doc: (id: string) => ref(`${path}/${name}/${id}`),
  }),
});

async function written(studentTimesHidden: boolean) {
  const set = vi.fn();
  const hold = { until: 9, students: { u: { from: 1, until: 9 } } };
  await writePassChanges(
    { set } as never,
    ref('quiz_sessions/s1') as never,
    ref('users/t/quiz_assignments/s1') as never,
    { studentTimesHidden },
    {
      passes: new Map([['u', { from: 1, until: 9 }]]),
      hold,
      opens: new Map(),
      taken: new Map(),
      records: new Map(),
      letInsDone: new Map(),
      worked: new Map(),
    }
  );
  return Object.fromEntries(
    (set.mock.calls as [{ path: string }, unknown][]).map(([r, data]) => [
      r.path,
      data,
    ])
  );
}

describe('writePassChanges', () => {
  const pass = { studentAccess: { u: 9 }, studentAccessFrom: { u: 1 } };
  const hold = { until: 9, students: { u: { from: 1, until: 9 } } };

  it('writes the session and the student doc', async () => {
    expect(await written(false)).toEqual({
      'quiz_sessions/s1': { ...pass, passHold: hold },
      'quiz_sessions/s1/student_times/u': pass,
      'users/t/quiz_assignments/s1': { passHold: hold },
    });
  });

  it('keeps student times off a session that hides them', async () => {
    expect(await written(true)).toEqual({
      'quiz_sessions/s1': { passHold: { until: 9 } },
      'quiz_sessions/s1/student_times/u': pass,
      'users/t/quiz_assignments/s1': { passHold: hold },
    });
  });
});
