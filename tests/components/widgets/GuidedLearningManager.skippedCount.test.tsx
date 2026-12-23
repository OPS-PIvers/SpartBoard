import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

import { GuidedLearningManager } from '@/components/widgets/GuidedLearning/components/GuidedLearningManager';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';
import type { GuidedLearningAssignment } from '@/types';
import {
  skippedRefs,
  skippedRosters,
} from '@/components/common/library/__fixtures__/excludedStudentCount';

vi.mock('@/components/common/library/lastLibraryLocation', () => ({
  readLastLibraryLocation: () => Promise.resolve(null),
  saveLastLibraryLocation: vi.fn(),
  resetLastLibraryLocationCache: vi.fn(),
}));

vi.mock('@/hooks/useLibraryPlacements', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/hooks/useLibraryPlacements')>();
  const placements = {
    byKey: new Map(),
    loading: false,
    place: vi.fn(),
    unplace: vi.fn(),
  };
  return { ...actual, useLibraryPlacements: () => placements };
});

vi.mock('@/hooks/useFolders', () => ({
  useFolders: () => ({
    folders: [],
    loading: false,
    error: null,
    createFolder: vi.fn(),
    renameFolder: vi.fn(),
    moveFolder: vi.fn(),
    deleteFolder: vi.fn(),
    moveItem: vi.fn(),
  }),
}));

vi.mock('@/hooks/useSessionViewCount', () => ({
  useSessionViewCount: () => ({ count: 0 }),
}));

const assignment = {
  id: 'as-1',
  sessionId: 's-1',
  setId: 'set-1',
  setTitle: 'Cells',
  source: 'personal',
  teacherUid: 't1',
  status: 'active',
  createdAt: 1000,
  updatedAt: 2000,
  rosterIds: ['p3'],
  excludedTargets: [skippedRefs.ada, skippedRefs.cy],
} as unknown as GuidedLearningAssignment;

describe('GuidedLearningManager — skipped student count', () => {
  it('shows the count on the assignment row', async () => {
    render(
      <AuthContext.Provider
        value={
          {
            user: { uid: 't1' },
            featurePermissions: [],
            canAccessFeature: (id: string) => id === 'excluded-student-count',
          } as unknown as AuthContextType
        }
      >
        <DashboardContext.Provider
          value={
            {
              rosters: skippedRosters,
              addToast: vi.fn(),
            } as unknown as DashboardContextValue
          }
        >
          <GuidedLearningManager
            userId="t1"
            initialTab="active"
            rosters={skippedRosters}
            sets={[]}
            buildingSets={[]}
            assignments={[assignment]}
            loading={false}
            buildingLoading={false}
            assignmentsLoading={false}
            isDriveConnected={true}
            isAdmin={false}
            onPlay={vi.fn()}
            onEdit={vi.fn()}
            onAssign={vi.fn()}
            onDeletePersonal={vi.fn()}
            onBulkDeletePersonal={vi.fn()}
            onDeleteBuilding={vi.fn()}
            onCreateNewPersonal={vi.fn()}
            onCreateNewBuilding={vi.fn()}
            onOpenAIAuthoring={vi.fn()}
            onReorderPersonal={vi.fn()}
            recentSessionIds={{}}
            onViewResults={vi.fn()}
            onAssignmentCopyLink={vi.fn()}
            onAssignmentOpenResults={vi.fn()}
            onAssignmentArchive={vi.fn()}
            onAssignmentUnarchive={vi.fn()}
            onAssignmentDelete={vi.fn()}
          />
        </DashboardContext.Provider>
      </AuthContext.Provider>
    );
    expect(
      await screen.findByTestId('excluded-student-count')
    ).toHaveTextContent('1 student skipped');
  });
});
