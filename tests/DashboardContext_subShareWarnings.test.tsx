import React, { useEffect } from 'react';
import { render, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { DashboardProvider } from '@/context/DashboardContext';
import { useDashboard } from '@/context/useDashboard';
import type { DashboardContextValue } from '@/context/DashboardContextValue';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: {
      uid: 'test-user',
      displayName: 'Test User',
      email: 'test@example.com',
    },
    isAdmin: false,
    featurePermissions: [],
    selectedBuildings: [],
    savedWidgetConfigs: {},
    saveWidgetConfig: vi.fn(),
    refreshGoogleToken: vi.fn(),
    remoteControlEnabled: true,
    profileLoaded: true,
  }),
}));

vi.mock('@/hooks/useFirestore', () => ({
  useFirestore: () => ({
    saveDashboard: vi.fn().mockResolvedValue(Date.now()),
    saveDashboards: vi.fn().mockResolvedValue(undefined),
    deleteDashboard: vi.fn().mockResolvedValue(undefined),
    subscribeToDashboards: vi.fn(() => () => undefined),
    shareDashboard: vi.fn(),
    loadSharedDashboard: vi.fn().mockResolvedValue(null),
  }),
}));

vi.mock('@/hooks/useRosters', () => ({
  useRosters: () => ({
    rosters: [],
    viewerRosterId: null,
    addRoster: vi.fn(),
    updateRoster: vi.fn(),
    deleteRoster: vi.fn(),
    setViewerRoster: vi.fn(),
    setAbsentStudents: vi.fn(),
  }),
}));

vi.mock('@/hooks/useCollections', () => ({
  useCollections: () => ({ collections: [], loading: false, error: null }),
}));

vi.mock('@/hooks/useSharedCollection', () => ({
  useSharedCollection: () => ({
    shareSubstituteCollection: async (input: {
      rosterCopies?: (shareId: string) => Promise<unknown>;
    }) => {
      await input.rosterCopies?.('share-1');
      return 'share-1';
    },
  }),
}));

vi.mock('firebase/firestore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/firestore')>();
  return {
    ...actual,
    doc: vi.fn(),
    getDoc: vi.fn().mockResolvedValue({ exists: () => false }),
    setDoc: vi.fn().mockResolvedValue(undefined),
    updateDoc: vi.fn().mockResolvedValue(undefined),
    onSnapshot: vi.fn(() => () => undefined),
  };
});

type Share = DashboardContextValue['shareSubstituteCollection'];

async function warningsFor(
  sharedRosters: Parameters<Share>[0]['sharedRosters']
): Promise<string[]> {
  const ref: { current: Share | null } = { current: null };
  const Consumer: React.FC = () => {
    const { shareSubstituteCollection } = useDashboard();
    useEffect(() => {
      ref.current = shareSubstituteCollection;
    });
    return null;
  };
  render(
    <DashboardProvider>
      <Consumer />
    </DashboardProvider>
  );
  const onWarnings = vi.fn<(messages: string[]) => void>();
  await act(async () => {
    await ref.current?.({
      collection: {
        id: 'c1',
        name: 'Monday',
        parentCollectionId: null,
        order: 0,
        createdAt: 0,
      },
      boards: [],
      collectionId: 'c1',
      sourceId: 'c1',
      kind: 'collection',
      sections: [],
      boardEntries: [],
      expiresAt: Date.now() + 1000,
      buildingId: 'b1',
      subEmails: ['sub@example.com'],
      sharedRosters,
      onWarnings,
    });
  });
  return onWarnings.mock.calls.flatMap(([messages]) => messages);
}

describe('sub share class list warnings', () => {
  it('points a failed class list at updating the share', async () => {
    expect(
      await warningsFor([
        { id: 'r1', name: 'Period 1', driveFileId: 'drive-1' },
      ])
    ).toEqual([
      'Share created. Some class lists did not reach: sub@example.com. Reconnect Google Drive. Then update the share.',
    ]);
  });

  it('points a missing class list at updating the share', async () => {
    expect(await warningsFor([])).toEqual([
      'Share created. Your sub did not get a class list. If a class is missing, reconnect Google Drive. Then update the share.',
    ]);
  });
});
