// Library page > Assigned: every kind's assigned work in one list; a row opens its assignment page.
import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { HubAssignedList } from '@/components/assignmentsHub/HubAssignedList';
import { KIND_META } from '@/components/assignmentsHub/kindMeta';
import {
  useUnifiedAssignments,
  type UnifiedAssignmentRow,
} from '@/components/assignmentsHub/useUnifiedAssignments';
import { useLibraryPageItem } from './useLibraryPageItem';
import { AssignmentPageHost } from './AssignmentPageHost';

export const AssignedSection: React.FC<{
  /** Dev page only: fixture content in place of each assignment's widget. */
  pageFixture?: (row: UnifiedAssignmentRow) => React.ReactNode;
}> = ({ pageFixture }) => {
  const { t } = useTranslation();
  const { user, canAccessWidget } = useAuth();
  const { rosters } = useDashboard();
  const writingEnabled = canAccessWidget('writing');
  const { rows, loading, quizPlcActions, sources } = useUnifiedAssignments(
    user?.uid,
    rosters,
    writingEnabled,
    true
  );
  const [openId, setOpenId] = useLibraryPageItem<string>();
  const close = useCallback(() => setOpenId(null), [setOpenId]);
  const openRow = openId ? rows.find((r) => r.id === openId) : undefined;

  if (openRow) {
    return (
      <AssignmentPageHost
        key={openRow.id}
        row={openRow}
        quizPlcActions={quizPlcActions}
        onBack={close}
        fixture={pageFixture?.(openRow)}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative z-10 flex w-full max-w-3xl flex-col gap-2 px-4 pt-4 md:px-6 md:pt-6">
        <h2 className="text-lg font-bold text-slate-800">Assignments</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-10 pt-2 md:px-4">
        {/* The shared rows lay out by their container's width. */}
        <div
          className="w-full max-w-3xl"
          style={{ containerType: 'inline-size' }}
        >
          {!loading && rows.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-semibold text-slate-700">
                Nothing assigned yet
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Assign a quiz or activity to see it here.
              </p>
            </div>
          ) : (
            <HubAssignedList
              rows={rows}
              sources={sources}
              loading={loading}
              rosters={rosters}
              selectedId={null}
              onSelect={(id) => setOpenId(id)}
              kindLabel={(kind) =>
                t(KIND_META[kind].labelKey, {
                  defaultValue: KIND_META[kind].fallback,
                })
              }
            />
          )}
        </div>
      </div>
    </div>
  );
};
