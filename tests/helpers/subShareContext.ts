import type { SubShareContentValue } from '@/context/SubShareContentContextValue';

const rejectUnexpected = (name: string) => () => {
  throw new Error(`${name} was called by a test that did not stub it`);
};

export function subShareContextValue(
  overrides: Partial<SubShareContentValue> = {}
): SubShareContentValue {
  return {
    shareId: 'share-1',
    version: 0,
    boardId: 'board-1',
    rosters: [],
    load: rejectUnexpected('load'),
    loadKey: rejectUnexpected('loadKey'),
    ...overrides,
  };
}
