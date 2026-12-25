import React, { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { HubAssignedList } from '@/components/assignmentsHub/HubAssignedList';
import { KIND_META } from '@/components/assignmentsHub/kindMeta';
import {
  useUnifiedAssignments,
  type UnifiedAssignmentRow,
} from '@/components/assignmentsHub/useUnifiedAssignments';
import { useLibraryPageChrome } from '@/components/common/library/LibraryPageChromeContext';
import { useLibraryPageItem } from './useLibraryPageItem';
import { AssignmentPageHost } from './AssignmentPageHost';

export const AssignedSection: React.FC<{
  pageFixture?: (row: UnifiedAssignmentRow) => React.ReactNode;
  initialOpenId?: string | null;
  onInitialOpened?: () => void;
}> = ({ pageFixture, initialOpenId, onInitialOpened }) => {
  const { t } = useTranslation();
  const framed = useLibraryPageChrome()?.framed;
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
  useEffect(() => {
    if (!initialOpenId || loading) return;
    if (rows.some((r) => r.id === initialOpenId)) setOpenId(initialOpenId);
    onInitialOpened?.();
  }, [initialOpenId, loading, rows, setOpenId, onInitialOpened]);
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
    <div className="flex min-h-0 flex-1 flex-col bg-white">
      <div className="relative z-10 flex min-h-13 items-center px-4 py-2">
        <h2
          className={`font-bold ${framed ? 'text-xl text-slate-900' : 'text-lg text-slate-800'}`}
        >
          Assignments
        </h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-10">
        {/* The shared rows lay out by their container's width. */}
        <div className="w-full" style={{ containerType: 'inline-size' }}>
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
              opensPages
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
