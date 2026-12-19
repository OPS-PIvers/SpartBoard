import { describe, expect, it } from 'vitest';
import { stampModificationLevel } from './quizModificationStamp';
import { makeStubFirestore } from './testing/stubFirestore';

type Db = Parameters<typeof stampModificationLevel>[0];
const SESSION = 'quiz_sessions/qs1';
const RESPONSE = `${SESSION}/responses/u1`;
const ASSIGNMENT = 'users/t1/quiz_assignments/a1';
const session = { teacherUid: 't1', assignmentId: 'a1' };

const run = async (
  override: Record<string, unknown> | undefined,
  response = { studentUid: 'u1', status: 'in-progress' } as Record<
    string,
    unknown
  >
) => {
  const stub = makeStubFirestore({
    [SESSION]: session,
    [RESPONSE]: response,
    [ASSIGNMENT]: {
      overridesByStudentUid: override ? { u1: override } : {},
    },
  });
  const out = await stampModificationLevel(
    stub.db as unknown as Db,
    'qs1',
    'u1',
    response
  );
  return { stub, out };
};

describe('stampModificationLevel', () => {
  it("saves the student's level when they start", async () => {
    const { stub, out } = await run({
      modifiedQuestions: true,
      modificationLevel: 2,
    });
    expect(stub.get(RESPONSE)?.modificationLevel).toBe(2);
    expect(out?.modificationLevel).toBe(2);
  });

  it('saves Level 1 and the original as 1 and 0', async () => {
    expect(
      (await run({ modifiedQuestions: true })).stub.get(RESPONSE)
        ?.modificationLevel
    ).toBe(1);
    expect((await run(undefined)).stub.get(RESPONSE)?.modificationLevel).toBe(
      0
    );
  });

  it('never rewrites a saved level', async () => {
    const saved = { studentUid: 'u1', modificationLevel: 1 };
    const { stub, out } = await run(
      { modifiedQuestions: true, modificationLevel: 2 },
      saved
    );
    expect(stub.get(RESPONSE)?.modificationLevel).toBe(1);
    expect(out).toBe(saved);
  });

  it('waits while the student is only in the lobby', async () => {
    const { stub } = await run(
      { modifiedQuestions: true, modificationLevel: 2 },
      { studentUid: 'u1', status: 'joined', answers: [] }
    );
    expect(stub.get(RESPONSE)?.modificationLevel).toBeUndefined();
  });
});
