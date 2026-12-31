import type { FinalScoreOverlay } from '@/utils/gradebook/finalScoreOverlay';
import type {
  AttemptPolicy,
  GradeAttempt,
} from '@/functions/src/shared/gradebookCore';
import { NOW, makeQuizSession } from './sessionViewsMocks';

const POLICIES: AttemptPolicy[] = ['latest', 'highest', 'average'];

const scored = (at: number, points: number): GradeAttempt => ({
  at,
  points,
  max: 2,
  state: 'scored',
});

export function makeRetakeOverlay(
  policyParam = new URLSearchParams(window.location.search).get('policy')
): FinalScoreOverlay {
  const attemptPolicy = POLICIES.find((p) => p === policyParam) ?? 'latest';
  const sessionId = makeQuizSession('ended').id;
  return {
    kind: 'quiz',
    sessionId,
    ownerUid: 'mock-user-id',
    marks: new Map(),
    column: {
      kind: 'quiz',
      sessionId,
      ownerUid: 'mock-user-id',
      editorUids: [],
      category: null,
      countsTowardOverall: true,
      maxPointsOverride: null,
      attemptPolicy,
      targets: [],
      hiddenInRosterIds: [],
      updatedAt: 0,
    },
    flagDefs: [],
    autoFlags: false,
    dueAt: null,
    closeAt: null,
    attempts: new Map([
      [
        'pin-Period 3-1001',
        [scored(NOW - 900_000, 0), scored(NOW - 400_000, 2)],
      ],
      [
        'pin-Period 3-1002',
        [scored(NOW - 900_000, 2), scored(NOW - 400_000, 1)],
      ],
      [
        'pin-Period 3-1003',
        [scored(NOW - 900_000, 2), scored(NOW - 400_000, 0)],
      ],
    ]),
  };
}
