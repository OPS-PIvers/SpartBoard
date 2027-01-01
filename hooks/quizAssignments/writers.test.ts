import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDocs, runTransaction } from 'firebase/firestore';
import { commitQuizLifecycle } from './writers';

vi.mock('@/config/firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('firebase/firestore', async (importOriginal) => {
  const path = (parent: unknown, ...segs: string[]) =>
    [...(typeof parent === 'string' ? [parent] : []), ...segs].join('/');
  return {
    ...(await importOriginal<typeof import('firebase/firestore')>()),
    doc: path,
    collection: path,
    deleteField: () => 'DELETE',
    getDocs: vi.fn(),
    runTransaction: vi.fn(),
  };
});

const S = 'quiz_sessions/a1';
const FROM = 1000;
const UNTIL = 2000;
type Doc = Record<string, unknown>;
const update = vi.fn();
const set = vi.fn();

const commit = async (
  session: Record<string, unknown>,
  type: 'end' | 'reopen'
) => {
  vi.mocked(runTransaction).mockImplementation(((
    _db: unknown,
    fn: (tx: unknown) => Promise<unknown>
  ) =>
    fn({
      get: () => Promise.resolve({ data: () => session }),
      update,
      set,
    })) as never);
  await commitQuizLifecycle('t1', 'a1', { type });
  const patch = (update.mock.calls as unknown[][]).find(
    ([r]) => r === S
  )?.[1] as Doc;
  const docs = Object.fromEntries(
    (set.mock.calls as unknown[][]).map(([r, data]) => [String(r), data])
  ) as Record<string, unknown>;
  return { patch, docs };
};

describe('commitQuizLifecycle and reopened students', () => {
  beforeEach(() => vi.clearAllMocks());

  const reopened = {
    status: 'active',
    reopenedFor: ['u1', 'u2'],
    studentAccess: { u1: UNTIL, u2: UNTIL },
    studentAccessFrom: { u1: FROM },
    studentLetIn: { u2: { at: FROM, until: UNTIL } },
  };
  const worked = [{ from: FROM, to: UNTIL }];

  it('ending records the time they had and clears the pass in both places', async () => {
    const { patch, docs } = await commit(reopened, 'end');
    expect(patch).toMatchObject({
      reopenedFor: 'DELETE',
      'studentAccess.u1': 'DELETE',
      'studentAccessFrom.u1': 'DELETE',
      'studentWorked.u1': worked,
      'studentAccess.u2': 'DELETE',
      'studentWorked.u2': worked,
    });
    expect(docs).toEqual({
      [`${S}/student_times/u1`]: {
        studentAccess: { u1: 'DELETE' },
        studentAccessFrom: { u1: 'DELETE' },
        studentWorked: { u1: worked },
        reopenedFor: 'DELETE',
      },
      [`${S}/student_times/u2`]: {
        studentAccess: { u2: 'DELETE' },
        studentAccessFrom: { u2: 'DELETE' },
        studentWorked: { u2: worked },
        reopenedFor: 'DELETE',
      },
    });
  });

  it('reopening for everyone drops only the reopen', async () => {
    const { patch, docs } = await commit(
      { ...reopened, status: 'ended' },
      'reopen'
    );
    expect(patch).not.toHaveProperty(['studentAccess.u1']);
    expect(docs[`${S}/student_times/u1`]).toEqual({ reopenedFor: 'DELETE' });
  });

  it('finds reopened students on their own docs once the session hides times', async () => {
    vi.mocked(getDocs).mockResolvedValue({
      docs: [
        {
          id: 'u9',
          data: () => ({
            reopenedFor: ['u9'],
            studentAccess: { u9: UNTIL },
            studentAccessFrom: { u9: FROM },
          }),
        },
      ],
    } as never);
    const { patch, docs } = await commit(
      { status: 'active', studentTimesHidden: true },
      'end'
    );
    expect(docs[`${S}/student_times/u9`]).toMatchObject({
      studentWorked: { u9: worked },
    });
    expect(
      Object.keys(patch).filter((k) => /^(student|reopenedFor)/.test(k))
    ).toEqual([]);
  });
});
