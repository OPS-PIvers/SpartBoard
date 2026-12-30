import React, { useCallback, useMemo } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import { todaysBell } from '@/hooks/usePeriodAccess';
import { tourFieldAttr } from '@/config/tourAnchors';
import {
  deriveAssignedStatus,
  type AssignedExtras,
  type AssignedInput,
} from '@/utils/assignedStatus';
import type { ClassRoster } from '@/types';
import { useLibraryPageChrome } from '../LibraryPageChromeContext';
import type { AssignedLink } from './AssignedRowLink';
import { homeLine } from './assignedHomeModel';
import { openAssignedPage } from './assignedPlace';

export interface RowLinkSource<A> {
  kind: string;
  itemId: (a: A) => string;
  toInput: (a: A, extras: AssignedExtras) => AssignedInput;
  ended: (a: A) => boolean;
  viewOnly?: (a: A) => boolean;
}

const NO_ROSTERS: readonly ClassRoster[] = [];

export function useAssignedRowLink<A extends { id: string; createdAt: number }>(
  source: RowLinkSource<A>,
  {
    assignments,
    flagOn,
    inWidget,
    rosters = NO_ROSTERS,
    onShowAssigned,
  }: {
    assignments: readonly A[];
    flagOn: boolean;
    inWidget: boolean;
    rosters?: readonly ClassRoster[];
    onShowAssigned: () => void;
  }
): (itemId: string) => AssignedLink | undefined {
  const openOnLibraryPage = useLibraryPageChrome()?.openAssignment;
  const permissions = React.useContext(AuthContext)?.featurePermissions;
  const enabled = flagOn && (inWidget || !!openOnLibraryPage);
  const now = useMinuteClock(enabled);
  const byItem = useMemo(() => {
    const map = new Map<string, A[]>();
    for (const a of assignments) {
      if (source.viewOnly?.(a)) continue;
      const list = map.get(source.itemId(a));
      if (list) list.push(a);
      else map.set(source.itemId(a), [a]);
    }
    return map;
  }, [assignments, source]);

  return useCallback(
    (itemId: string): AssignedLink | undefined => {
      const mine = enabled ? byItem.get(itemId) : undefined;
      if (!mine) return undefined;
      const live = mine.filter((a) => !source.ended(a));
      const newest = (live.length > 0 ? live : mine).reduce((best, a) =>
        a.createdAt > best.createdAt ? a : best
      );
      const status = deriveAssignedStatus(
        source.toInput(newest, {
          responses: null,
          needsGrading: null,
          bellFor: (access) => todaysBell(access, rosters, permissions, now),
        }),
        now
      );
      return {
        label: homeLine(status, now).text,
        onClick: () => {
          if (openOnLibraryPage) {
            openOnLibraryPage(newest.id);
            return;
          }
          openAssignedPage(source.kind, newest.id);
          onShowAssigned();
        },
        anchor: tourFieldAttr(
          'library-shell.assigned-library-link',
          source.kind,
          itemId
        ),
      };
    },
    [
      enabled,
      byItem,
      source,
      rosters,
      permissions,
      now,
      openOnLibraryPage,
      onShowAssigned,
    ]
  );
}
