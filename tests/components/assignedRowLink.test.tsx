import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, renderHook, screen } from '@testing-library/react';
import { FlashcardLibrary } from '@/components/widgets/Flashcards/FlashcardLibrary';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { useAssignedRowLink } from '@/components/common/library/assigned/useAssignedRowLink';
import {
  MINI_APP_ROW_LINK,
  VIDEO_ACTIVITY_ROW_LINK,
  WRITING_ROW_LINK,
} from '@/components/common/library/assigned/rowLinkSources';
import {
  assignedPlace,
  rememberAssignedPlace,
} from '@/components/common/library/assigned/assignedPlace';
import { LibraryPageChromeContext } from '@/components/common/library/LibraryPageChromeContext';
import type {
  FlashcardAssignment,
  FlashcardSet,
  MiniAppAssignment,
  VideoActivityAssignment,
  WritingAssignmentRecord,
} from '@/types';

const run = (
  id: string,
  createdAt: number,
  over: Partial<MiniAppAssignment> = {}
): MiniAppAssignment =>
  ({
    id,
    createdAt,
    appId: 'app1',
    appTitle: 'Fractions',
    status: 'active',
    ...over,
  }) as MiniAppAssignment;

const setup = (
  assignments: MiniAppAssignment[],
  over: { flagOn?: boolean; inWidget?: boolean } = {},
  openAssignment?: (id: string) => void
) => {
  const onShowAssigned = vi.fn();
  const wrapper = openAssignment
    ? ({ children }: { children: React.ReactNode }) => (
        <LibraryPageChromeContext.Provider
          value={{
            title: 'Mini Apps',
            folderSlot: null,
            setRootHandler: () => undefined,
            openAssignment,
          }}
        >
          {children}
        </LibraryPageChromeContext.Provider>
      )
    : undefined;
  const { result } = renderHook(
    () =>
      useAssignedRowLink(MINI_APP_ROW_LINK, {
        assignments,
        flagOn: true,
        inWidget: true,
        onShowAssigned,
        ...over,
      }),
    { wrapper }
  );
  return { linkFor: result.current, onShowAssigned };
};

describe('useAssignedRowLink', () => {
  it('links the newest running assignment and opens its page', () => {
    rememberAssignedPlace('miniApp', null);
    const { linkFor, onShowAssigned } = setup([
      run('old', 1),
      run('new', 2, {
        periodAccess: {
          p1: {
            state: 'open',
            openAt: null,
            closeAt: null,
            bellPeriodId: null,
            verified: true,
            label: 'Period 1',
          },
        },
      }),
      run('ended', 3, { status: 'inactive' }),
    ]);
    const link = linkFor('app1');
    expect(link?.label).toBe('Open in Period 1');
    link?.onClick();
    expect(assignedPlace('miniApp')?.id).toBe('new');
    expect(onShowAssigned).toHaveBeenCalled();
  });

  it('opens the Library page assignment instead of switching tabs', () => {
    const openAssignment = vi.fn();
    const { linkFor, onShowAssigned } = setup(
      [run('a1', 1)],
      { inWidget: false },
      openAssignment
    );
    linkFor('app1')?.onClick();
    expect(openAssignment).toHaveBeenCalledWith('a1');
    expect(onShowAssigned).not.toHaveBeenCalled();
  });

  it('gives no link with the flag off, without a page, or for view-only', () => {
    expect(
      setup([run('a1', 1)], { flagOn: false }).linkFor('app1')
    ).toBeUndefined();
    expect(
      setup([run('a1', 1)], { inWidget: false }).linkFor('app1')
    ).toBeUndefined();
    expect(
      setup([run('a1', 1, { mode: 'view-only' })]).linkFor('app1')
    ).toBeUndefined();
    expect(setup([run('a1', 1)]).linkFor('other')).toBeUndefined();
  });

  it('matches a video activity by its activity id', () => {
    const { result } = renderHook(() =>
      useAssignedRowLink(VIDEO_ACTIVITY_ROW_LINK, {
        assignments: [
          {
            id: 'v1',
            activityId: 'act1',
            activityTitle: 'Cells',
            createdAt: 1,
            status: 'inactive',
          } as VideoActivityAssignment,
        ],
        flagOn: true,
        inWidget: true,
        onShowAssigned: () => undefined,
      })
    );
    expect(result.current('act1')?.label).toBe('Closed');
  });

  it('words an ended writing assignment as the Assigned row does', () => {
    const { result } = renderHook(() =>
      useAssignedRowLink(WRITING_ROW_LINK, {
        assignments: [
          {
            id: 's1',
            itemId: 'item1',
            title: 'Essay',
            createdAt: 1,
            updatedAt: 1,
            endedAt: 2,
            status: 'ended',
          } as WritingAssignmentRecord,
        ],
        flagOn: true,
        inWidget: true,
        onShowAssigned: () => undefined,
      })
    );
    expect(result.current('item1')?.label).toBe('Closed');
  });
});

describe('Flashcards rows with an assigned link', () => {
  const set: FlashcardSet = {
    id: 'set1',
    title: 'Spanish verbs',
    termLanguage: 'es',
    definitionLanguage: 'en',
    cards: [],
    createdAt: 1,
    updatedAt: 1,
  };
  const assignment = {
    id: 'f1',
    setId: 'set1',
    setTitle: 'Spanish verbs',
    createdAt: 1,
    status: 'active',
    kind: 'practice',
  } as unknown as FlashcardAssignment;

  const renderRows = (flagOn: boolean) =>
    render(
      <AuthContext.Provider
        value={{ canAccessFeature: () => flagOn } as unknown as AuthContextType}
      >
        <FlashcardLibrary
          tab="library"
          sets={[set]}
          loading={false}
          error={null}
          folders={{
            folders: [],
            loading: false,
            error: null,
            createFolder: vi.fn(),
            renameFolder: vi.fn(),
            moveFolder: vi.fn(),
            deleteFolder: vi.fn(),
            moveItem: vi.fn(),
            reorderSiblings: vi.fn(),
            setFolderColor: vi.fn(),
            setFolderPlcSync: vi.fn(),
          }}
          assignments={[assignment]}
          assignmentsLoading={false}
          classLifecycle={
            {
              endAssignment: vi.fn(),
              reopenAssignment: vi.fn(),
            } as unknown as React.ComponentProps<
              typeof FlashcardLibrary
            >['classLifecycle']
          }
          onTabChange={vi.fn()}
          onNew={vi.fn()}
          onImport={vi.fn()}
          onEdit={vi.fn()}
          onPresent={vi.fn()}
          onShare={vi.fn()}
          onAssign={vi.fn()}
          onDelete={vi.fn()}
          onAssignmentResults={vi.fn()}
          onAssignmentPublishScores={vi.fn()}
          onAssignmentUnpublishScores={vi.fn()}
          onAssignmentEnd={vi.fn()}
          onAssignmentReopen={vi.fn()}
          onAssignmentDelete={vi.fn()}
        />
      </AuthContext.Provider>
    );

  it('shows the Live now badge only while there is no link', () => {
    const off = renderRows(false);
    expect(screen.getByText('Live now')).toBeTruthy();
    off.unmount();
    renderRows(true);
    expect(screen.queryByText('Live now')).toBeNull();
    expect(screen.getByRole('button', { name: 'Open' })).toBeTruthy();
  });
});
