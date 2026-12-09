// Library page > Activity Walls: the widget's own wall library; a wall opens as a page.
import React, { useState } from 'react';
import type { ActivityWallConfig, ActivityWallLibraryEntry } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useDialog } from '@/context/useDialog';
import {
  useActivityWallLibrary,
  type UseActivityWallLibraryResult,
} from '@/hooks/useActivityWallLibrary';
import { useClaudeReview } from '@/hooks/useClaudeReview';
import type { UseFoldersResult } from '@/hooks/useFolders';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import { useLibraryDuplicate } from '@/components/common/library/useLibraryDuplicate';
import { ActivityWallManager } from '@/components/widgets/ActivityWall/ActivityWallManager';
import { WallEditorModal } from '@/components/widgets/ActivityWall/editor/WallEditorModal';
import { useLibraryPageItem } from './useLibraryPageItem';

export interface ActivityWallsSource {
  library: UseActivityWallLibraryResult;
  folders: UseFoldersResult;
}

type OpenWall = {
  entry: ActivityWallLibraryEntry | null;
  folderId: string | null;
};

/** `source` replaces the live library and folders, for the dev page. */
export const ActivityWallsSection: React.FC<{
  /** Leaves the Library page for the board. */
  onLeave: () => void;
  source?: ActivityWallsSource;
}> = ({ onLeave, source }) => {
  const { user, canAccessFeature } = useAuth();
  const { addToast, addWidget, isActiveBoardReadOnly } = useDashboard();
  const { showConfirm } = useDialog();
  const claudeReview = useClaudeReview('activity_wall_activities');
  const live = useActivityWallLibrary(
    source ? undefined : user?.uid,
    canAccessFeature('activity-wall-assign')
  );
  const {
    activities,
    loading,
    saveActivity,
    deleteActivity,
    clearActivityPosts,
    reorderActivities,
  } = source?.library ?? live;
  const [view, setView] = useState<
    Pick<ActivityWallConfig, 'libraryViewMode' | 'folderPanelMode'>
  >({});
  const [open, setOpen] = useLibraryPageItem<OpenWall>();

  const { duplicate } = useLibraryDuplicate({
    duplicate: async (entry: ActivityWallLibraryEntry) => {
      const now = Date.now();
      const copy = {
        ...entry,
        id: crypto.randomUUID(),
        title: suggestDuplicateTitle(entry.title || 'Untitled wall'),
        createdAt: now,
        updatedAt: now,
      };
      await saveActivity(copy);
      return copy;
    },
    addToast,
    errorMessage: 'Could not duplicate the wall.',
  });

  const edit = (entry: ActivityWallLibraryEntry) => {
    claudeReview.markReviewed(entry);
    setOpen({ entry, folderId: entry.folderId ?? null });
  };

  const openOnBoard = (entryId: string) => {
    const entry = activities.find((e) => e.id === entryId);
    if (!entry || !user) return;
    if (isActiveBoardReadOnly) {
      addToast('This board is view-only.', 'error');
      return;
    }
    claudeReview.whenReviewed(
      entry,
      () => {
        addWidget('activity-wall', {
          config: {
            activeActivityId: entry.id,
            activeActivityOwnerUid: user.uid,
          },
        });
        onLeave();
      },
      'Open anyway'
    );
  };

  if (open) {
    return (
      <div
        className="fixed inset-0 z-modal flex flex-col bg-white"
        role="dialog"
        aria-modal="true"
        aria-label={open.entry ? 'Edit wall' : 'New wall'}
      >
        <WallEditorModal
          key={open.entry?.id ?? 'new'}
          open
          entry={open.entry}
          newFolderId={open.folderId}
          widgetId=""
          widgetType="activity-wall"
          save={saveActivity}
          onClose={() => setOpen(null)}
          onSaved={() => undefined}
          asPage={{ backLabel: 'Back to Activity Walls' }}
        />
      </div>
    );
  }

  return (
    <div className="relative min-h-0 flex-1" style={{ containerType: 'size' }}>
      <ActivityWallManager
        widget={{ id: '', type: 'activity-wall', config: view }}
        uid={user?.uid}
        entries={activities}
        loading={loading}
        activeEntryId={null}
        readOnly={false}
        onOpenOnBoard={openOnBoard}
        onCreate={(folderId) => setOpen({ entry: null, folderId })}
        onEdit={edit}
        badgesFor={(entry) => {
          const review = claudeReview.badge(entry, () => edit(entry));
          return review ? [review] : [];
        }}
        onDuplicate={duplicate}
        onDelete={deleteActivity}
        onClearPosts={clearActivityPosts}
        onReorder={reorderActivities}
        onConfigChange={(updates) =>
          setView((prev) => ({ ...prev, ...updates }))
        }
        addToast={addToast}
        confirm={(message) =>
          showConfirm(message, {
            title: 'Delete',
            variant: 'danger',
            confirmLabel: 'Delete',
          })
        }
        folders={source?.folders}
        onSave={saveActivity}
      />
    </div>
  );
};
