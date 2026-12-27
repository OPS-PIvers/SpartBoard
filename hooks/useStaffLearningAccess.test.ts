import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import {
  clearStaffLearningAccessCache,
  useStaffLearningAccess,
} from './useStaffLearningAccess';

const docs = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const getDoc = vi.hoisted(() => vi.fn());
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  getDoc,
}));
vi.mock('@/config/firebase', () => ({
  db: {},
  isAuthBypass: false,
  auth: { currentUser: { uid: 't1', email: 'Pat@orono.k12.mn.us' } },
}));

const FLAG = 'global_permissions_public/professional-learning';
const flag = (over: Record<string, unknown>) =>
  docs.set(FLAG, {
    featureId: 'professional-learning',
    enabled: true,
    accessLevel: 'public',
    ...over,
  });

const access = async () => {
  const { result } = renderHook(() => useStaffLearningAccess(true));
  await waitFor(() => expect(result.current).not.toBeNull());
  return result.current;
};

beforeEach(() => {
  docs.clear();
  clearStaffLearningAccessCache();
  getDoc.mockReset();
  getDoc.mockImplementation((path: string) =>
    Promise.resolve({
      exists: () => docs.has(path),
      data: () => docs.get(path),
    })
  );
});

describe('useStaffLearningAccess', () => {
  it('is open to all staff once the flag is public', async () => {
    flag({});
    expect(await access()).toBe(true);
  });

  it('is closed to a teacher while the flag is for admins', async () => {
    flag({ accessLevel: 'admin' });
    expect(await access()).toBe(false);
  });

  it('is open to an admin while the flag is for admins', async () => {
    flag({ accessLevel: 'admin' });
    docs.set('admins/pat@orono.k12.mn.us', {});
    expect(await access()).toBe(true);
  });

  it('is open to a teacher on the beta list', async () => {
    flag({ accessLevel: 'beta' });
    expect(await access()).toBe(false);
    clearStaffLearningAccessCache();
    docs.set('beta_grants/pat@orono.k12.mn.us', {
      global: ['professional-learning'],
    });
    expect(await access()).toBe(true);
  });

  it('is closed when the flag is off, never saved, or this person is left out', async () => {
    expect(await access()).toBe(false);
    clearStaffLearningAccessCache();
    flag({ enabled: false });
    expect(await access()).toBe(false);
    clearStaffLearningAccessCache();
    flag({});
    docs.set('beta_grants/pat@orono.k12.mn.us', {
      excludedGlobal: ['professional-learning'],
    });
    expect(await access()).toBe(false);
  });

  it('is closed when the check fails', async () => {
    getDoc.mockRejectedValue(new Error('offline'));
    expect(await access()).toBe(false);
  });

  it('reads nothing for students', () => {
    renderHook(() => useStaffLearningAccess(false));
    expect(getDoc).not.toHaveBeenCalled();
  });
});
