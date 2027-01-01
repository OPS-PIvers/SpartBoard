import { describe, expect, it } from 'vitest';
import {
  hasStudentTimesDoc,
  studentTimeDocWrite,
  withStudentTimeDocs,
} from './studentTimeDocs';

const session = {
  studentTimesHidden: true,
  studentAccess: { a: 1, b: 2 },
  studentAccessFrom: { a: 0 },
  reopenedFor: ['a', 'b'],
};

describe('withStudentTimeDocs', () => {
  it('reads nothing from the docs until the session says it hides times', () => {
    const open = { studentAccess: { a: 1 } };
    expect(withStudentTimeDocs(open, { a: { studentAccess: { a: 9 } } })).toBe(
      open
    );
  });

  it('keeps the session entries of a student whose doc is missing', () => {
    expect(withStudentTimeDocs(session, {})).toBe(session);
    expect(withStudentTimeDocs(session, { a: undefined, b: null })).toBe(
      session
    );
  });

  it("puts a student's doc over all of their session entries and nobody else's", () => {
    expect(
      withStudentTimeDocs(session, {
        a: {
          studentAccess: { a: 9, b: 9 },
          studentWorked: { a: [{ from: 1, to: 2 }] },
        },
      })
    ).toEqual({
      studentTimesHidden: true,
      studentAccess: { a: 9, b: 2 },
      studentWorked: { a: [{ from: 1, to: 2 }] },
      reopenedFor: ['b'],
    });
  });

  it('fills in who a hold waits for when the session no longer lists them', () => {
    const merged = withStudentTimeDocs(
      { studentTimesHidden: true, passHold: { until: 9 } },
      { a: { studentAccess: { a: 9 }, reopenedFor: ['a'] } }
    );
    expect(merged).toMatchObject({
      passHold: { until: 9, students: { a: { from: null, until: 9 } } },
      reopenedFor: ['a'],
    });
  });
});

describe('studentTimeDocWrite', () => {
  it('names only the fields in the patch', () => {
    expect(
      studentTimeDocWrite('u.1', { studentAccess: 5, letInDone: 7 })
    ).toEqual({
      data: {
        studentAccess: { 'u.1': 5 },
        studentLetIn: { 'u.1': { done: 7 } },
      },
      fields: [
        ['studentAccess', 'u.1'],
        ['studentLetIn', 'u.1', 'done'],
      ],
    });
  });
});

describe('hasStudentTimesDoc', () => {
  it('refuses ids Firestore refuses', () => {
    for (const bad of ['', '.', '..', 'a/b', '__x__', 'u'.repeat(1501)])
      expect(hasStudentTimesDoc(bad)).toBe(false);
    expect(hasStudentTimesDoc('u1')).toBe(true);
  });
});
