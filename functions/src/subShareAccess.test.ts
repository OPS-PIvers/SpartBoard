import { describe, expect, it, vi } from 'vitest';

vi.mock('./featureGrant', () => ({
  isGlobalFeatureGranted: vi.fn(() => Promise.resolve(true)),
}));

import { subSwitchAllows, verifySubShare } from './subShareAccess';
import { isGlobalFeatureGranted } from './featureGrant';
import type * as admin from './firebaseAdmin';

const NOW = 1_800_000_000_000;
const SUB = { email: 'sub@orono.k12.mn.us', uid: 'sub-uid' };

function fakeDb(
  share: Record<string, unknown>,
  others: Record<string, Record<string, unknown>> = {}
): admin.firestore.Firestore {
  return {
    doc: (path: string) => ({
      get: () => {
        const data = path.startsWith('shared_collections/')
          ? share
          : others[path];
        return Promise.resolve({ exists: !!data, data: () => data });
      },
    }),
  } as unknown as admin.firestore.Firestore;
}

const liveShare = (extra: Record<string, unknown> = {}) => ({
  intendedMode: 'substitute',
  expiresAt: NOW + 60_000,
  subEmails: [SUB.email],
  hostUid: 'host-uid',
  ...extra,
});

describe('verifySubShare', () => {
  it('passes a live share that names the sub', async () => {
    await expect(
      verifySubShare(fakeDb(liveShare()), 's1', SUB, NOW)
    ).resolves.toMatchObject({ hostUid: 'host-uid' });
  });

  it('turns a sub away before the first day', async () => {
    await expect(
      verifySubShare(
        fakeDb(liveShare({ availableFrom: NOW + 1 })),
        's1',
        SUB,
        NOW
      )
    ).rejects.toThrow('That share is not open yet.');
  });

  it('lets the sub in once the first day has started', async () => {
    await expect(
      verifySubShare(fakeDb(liveShare({ availableFrom: NOW })), 's1', SUB, NOW)
    ).resolves.toMatchObject({ expiresAt: NOW + 60_000 });
  });
});

describe('verifySubShare and the rules targeting', () => {
  const SWITCH = 'global_permissions/substitute-sharing';

  it('turns away a sub the server admits but firestore.rules would not', async () => {
    const db = fakeDb(liveShare(), {
      [SWITCH]: { enabled: true, accessLevel: 'public', rolloutPercent: 50 },
    });
    await expect(verifySubShare(db, 's1', SUB, NOW)).rejects.toThrow(
      'Sharing with a substitute is turned off.'
    );
  });

  it('turns away a sub the rules admit but the server does not', async () => {
    vi.mocked(isGlobalFeatureGranted).mockResolvedValueOnce(false);
    await expect(
      verifySubShare(fakeDb(liveShare()), 's1', SUB, NOW)
    ).rejects.toThrow('Sharing with a substitute is turned off.');
  });

  it('passes a sub in a limited building whose profile names it', async () => {
    const db = fakeDb(liveShare(), {
      [SWITCH]: { enabled: true, accessLevel: 'public', buildings: ['high'] },
      [`users/${SUB.uid}/userProfile/profile`]: {
        selectedBuildings: ['high'],
      },
    });
    await expect(verifySubShare(db, 's1', SUB, NOW)).resolves.toMatchObject({
      hostUid: 'host-uid',
    });
  });
});

describe('subSwitchAllows (twin of the rules subSwitchOk)', () => {
  const E = SUB.email;
  const on = { enabled: true, accessLevel: 'public' };

  it('is on with no saved doc', () => {
    expect(subSwitchAllows(undefined, E, false, undefined)).toBe(true);
  });

  it('admits Beta only from the doc betaUsers list, exactly as stored', () => {
    const beta = { enabled: true, accessLevel: 'beta' };
    expect(subSwitchAllows({ ...beta, betaUsers: [E] }, E, false, [])).toBe(
      true
    );
    expect(
      subSwitchAllows(
        { ...beta, betaUsers: ['Sub@Orono.k12.mn.us'] },
        E,
        false,
        []
      )
    ).toBe(false);
    expect(subSwitchAllows(beta, E, false, [])).toBe(false);
  });

  it('admits only the Beta list below a 100% rollout', () => {
    expect(subSwitchAllows({ ...on, rolloutPercent: 50 }, E, false, [])).toBe(
      false
    );
    expect(
      subSwitchAllows(
        { ...on, rolloutPercent: 50, betaUsers: [E] },
        E,
        false,
        []
      )
    ).toBe(true);
  });

  it('treats a stored null rollout as everyone', () => {
    expect(subSwitchAllows({ ...on, rolloutPercent: null }, E, false, [])).toBe(
      true
    );
  });

  it('applies a buildings limit against the sub profile', () => {
    const g = { ...on, buildings: ['high'] };
    expect(subSwitchAllows(g, E, false, ['high'])).toBe(true);
    expect(subSwitchAllows(g, E, false, ['middle'])).toBe(false);
    expect(subSwitchAllows(g, E, false, ['orono-high-school'])).toBe(false);
    expect(subSwitchAllows(g, E, false, undefined)).toBe(false);
    expect(subSwitchAllows(g, E, true, undefined)).toBe(true);
  });

  it('matches the exclude list in any letter case', () => {
    expect(
      subSwitchAllows({ ...on, excludedUsers: [E.toUpperCase()] }, E, false, [])
    ).toBe(false);
  });

  it('puts the exclude list ahead of admins', () => {
    expect(subSwitchAllows({ ...on, excludedUsers: [E] }, E, true, [])).toBe(
      false
    );
  });
});
