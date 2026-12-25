import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useAssignedRowLink } from '@/components/common/library/assigned/useAssignedRowLink';
import {
  MINI_APP_ROW_LINK,
  VIDEO_ACTIVITY_ROW_LINK,
} from '@/components/common/library/assigned/rowLinkSources';
import {
  assignedPlace,
  rememberAssignedPlace,
} from '@/components/common/library/assigned/assignedPlace';
import { LibraryPageChromeContext } from '@/components/common/library/LibraryPageChromeContext';
import type { MiniAppAssignment, VideoActivityAssignment } from '@/types';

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
      run('new', 2),
      run('ended', 3, { status: 'inactive' }),
    ]);
    const link = linkFor('app1');
    expect(link?.label).toBeTruthy();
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
    expect(result.current('act1')?.label).toBeTruthy();
  });
});
