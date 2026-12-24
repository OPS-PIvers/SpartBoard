import type { QuizResponse } from '@/types';

export const donePartPatch = (
  part: number,
  held: boolean,
  status: QuizResponse['status'] | undefined
) => ({
  partsDone: part,
  partHeld: held ? (true as const) : null,
  ...(status === 'joined' ? { status: 'in-progress' as const } : {}),
});
