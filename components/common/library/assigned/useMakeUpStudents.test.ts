import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ClassRoster } from '@/types';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? _k,
  }),
}));
vi.mock('@/context/useAuth', () => ({ useAuth: () => ({ orgId: 'org' }) }));

const name = (givenName: string, familyName: string) => ({
  givenName,
  familyName,
});
vi.mock('@/hooks/useAssignmentPseudonyms', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useAssignmentPseudonymsMulti: () => ({
    loading: false,
    byStudentUid: new Map([
      ['uid-a', name('Ann', 'Adams')],
      ['uid-b', name('Bo', 'Baker')],
    ]),
    byAssignmentPseudonym: new Map([
      ['ps-a', name('Ann', 'Adams')],
      ['ps-b', name('Bo', 'Baker')],
    ]),
    targetRefKeyByStudentUid: new Map([
      ['uid-a', 'classlink:sa'],
      ['uid-b', 'classlink:sb'],
    ]),
    targetRefKeyByAssignmentPseudonym: new Map([
      ['ps-a', 'classlink:sa'],
      ['ps-b', 'classlink:sb'],
    ]),
  }),
}));
// Mini App status is keyed by pseudonym, every other kind by uid; Bo has submitted.
vi.mock('@/hooks/useAssignmentRosterStatus', () => ({
  useAssignmentRosterStatus: (kind: string) => ({
    loading: false,
    totalQuestions: 0,
    statusByUid: new Map([
      [kind === 'mini-app' ? 'ps-b' : 'uid-b', 'completed'],
    ]),
  }),
}));

import { useMakeUpStudents } from './useMakeUpStudents';

const roster = {
  id: 'r1',
  name: 'Period 2',
  students: [
    { id: '1', firstName: 'Ann', lastName: 'Adams', classLinkSourcedId: 'sa' },
    { id: '2', firstName: 'Bo', lastName: 'Baker', classLinkSourcedId: 'sb' },
  ],
} as unknown as ClassRoster;

describe('useMakeUpStudents', () => {
  it.each(['writing', 'mini-app'] as const)(
    'offers %s students who have not submitted, by auth uid',
    (kind) => {
      const { result } = renderHook(() =>
        useMakeUpStudents({ kind, sessionId: 's1', rosterId: 'r1' }, [roster])
      );
      expect(result.current).toEqual([
        { uid: 'uid-a', name: 'Adams, Ann', started: false },
      ]);
    }
  );
});
