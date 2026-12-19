import { describe, it, expect, vi, beforeEach } from 'vitest';
import { submitWritingAssignment } from './writingAssignSubmit';

const callable = vi.hoisted(() => vi.fn());
const saveStandards = vi.hoisted(() => vi.fn());
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), setDoc: vi.fn() }));
vi.mock('firebase/functions', () => ({ httpsCallable: () => callable }));
vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('@/utils/studentTargetRef', () => ({
  buildSetAssignmentTargetsPayload: () => ({}),
  payloadRequiresCall: () => true,
}));
vi.mock('@/utils/assignTargets', () => ({
  buildMixedTargetsPayload: () => ({}),
}));
vi.mock('@/hooks/gradebook/useGradebookColumnWrites', () => ({
  saveAssignedStandards: saveStandards,
}));

const run = (sessionId: string) =>
  submitWritingAssignment(
    {
      uid: 'u1',
      assign: () => Promise.resolve(sessionId),
      targets: [],
      saveStandards: true,
      addToast: vi.fn(),
    },
    {
      input: {},
      expandedTargeting: {},
      studentTargetClassIds: [],
    } as never
  );

describe('submitWritingAssignment sandbox ids', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    callable.mockResolvedValue({ data: { skipped: [] } });
  });

  it('writes targets and standards for a real session', async () => {
    await run('real-1');
    expect(callable).toHaveBeenCalledOnce();
    expect(saveStandards).toHaveBeenCalledOnce();
  });

  it('skips both for a tour sandbox session', async () => {
    await run('tour-sandbox-1');
    expect(callable).not.toHaveBeenCalled();
    expect(saveStandards).not.toHaveBeenCalled();
  });
});
