import { Button } from '@/components/common/Button';
import React, { Suspense, lazy } from 'react';
import { ArrowLeft } from 'lucide-react';
import type {
  GuidedLearningBuildingSetIndex,
  GuidedLearningSet,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import {
  useGuidedLearning,
  type UseGuidedLearningResult,
} from '@/hooks/useGuidedLearning';
import {
  useGuidedLearningAssignments,
  type UseGuidedLearningAssignmentsResult,
} from '@/hooks/useGuidedLearningAssignments';
import {
  useGuidedLearningSessionTeacher,
  type UseGuidedLearningSessionTeacherResult,
} from '@/hooks/useGuidedLearningSession';
import { useGuidedLearningAssignFlow } from '@/components/widgets/GuidedLearning/useGuidedLearningAssignFlow';
import { useFolders } from '@/hooks/useFolders';
import { tourAttr } from '@/config/tourAnchors';
import { requestEditTour } from '@/components/tours/editor/tourEditStore';
import { GuidedLearningManager } from '@/components/widgets/GuidedLearning/components/GuidedLearningManager';
import { useGuidedLearningLibrary } from '@/components/widgets/GuidedLearning/useGuidedLearningLibrary';
import { useLibraryPageItem } from './useLibraryPageItem';
import { Spinner } from '@/components/common/Spinner';
import { FullPageDialog } from '@/components/common/FullPageDialog';

const GuidedLearningStudio = lazy(() =>
  import('@/components/widgets/GuidedLearning/components/studio/GuidedLearningStudio').then(
    (m) => ({ default: m.GuidedLearningStudio })
  )
);
const GuidedLearningPlayer = lazy(() =>
  import('@/components/widgets/GuidedLearning/components/GuidedLearningPlayer').then(
    (m) => ({ default: m.GuidedLearningPlayer })
  )
);

const BACK_LABEL = 'Back to Guided Learning';
const noop = (): void => undefined;
const NO_SESSIONS: Record<string, string> = {};

export interface GuidedLearningSectionSource {
  library: UseGuidedLearningResult;
  archive: UseGuidedLearningAssignmentsResult;
  createSession: UseGuidedLearningSessionTeacherResult['createSession'];
}

type OpenSet = { kind: 'edit' } | { kind: 'play'; set: GuidedLearningSet };

export const GuidedLearningSection: React.FC<{
  source?: GuidedLearningSectionSource;
  onCloseLibrary: () => void;
}> = ({ source, onCloseLibrary }) =>
  source ? (
    <SectionBody {...source} onCloseLibrary={onCloseLibrary} />
  ) : (
    <LiveSection onCloseLibrary={onCloseLibrary} />
  );

const LiveSection: React.FC<{ onCloseLibrary: () => void }> = ({
  onCloseLibrary,
}) => {
  const { user, canAccessFeature } = useAuth();
  const library = useGuidedLearning(user?.uid);
  const archive = useGuidedLearningAssignments(
    user?.uid,
    canAccessFeature('assignment-page') || canAccessFeature('assigned-tab')
  );
  const { createSession } = useGuidedLearningSessionTeacher(user?.uid);
  return (
    <SectionBody
      library={library}
      archive={archive}
      createSession={createSession}
      onCloseLibrary={onCloseLibrary}
    />
  );
};

const SectionBody: React.FC<
  GuidedLearningSectionSource & { onCloseLibrary: () => void }
> = ({ library, archive, createSession, onCloseLibrary }) => {
  const { assignments, loading: assignmentsLoading } = archive;
  const { user, isAdmin } = useAuth();
  const { addToast, rosters } = useDashboard();
  const { folders } = useFolders(user?.uid, 'guided_learning');
  const gl = useGuidedLearningLibrary({
    uid: user?.uid,
    library,
    assignments,
    assignmentsLoading,
    addToast,
  });
  const [open, setOpen] = useLibraryPageItem<OpenSet>();
  const assign = useGuidedLearningAssignFlow({
    archive,
    createSession,
    loadSet: gl.loadSet,
  });
  const { sets, buildingSets } = library;

  const edit = async (
    setId: string,
    driveFileId?: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ) => {
    if (buildingEntry?.mode === 'tour' && isAdmin) {
      onCloseLibrary();
      requestEditTour({ setId });
      return;
    }
    if (await gl.openEditor(setId, driveFileId, buildingEntry)) {
      setOpen({ kind: 'edit' });
    }
  };

  const play = async (
    setId: string,
    driveFileId?: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ) => {
    const set = await gl.loadSet(setId, driveFileId, buildingEntry);
    if (set) setOpen({ kind: 'play', set });
  };

  const createNew = (building: boolean) => {
    gl.createNew(building);
    setOpen({ kind: 'edit' });
  };

  if (open?.kind === 'edit' && gl.editingSet) {
    return (
      <Suspense
        fallback={
          <Spinner
            layout="block"
            size="lg"
            tone="current"
            className="text-amber-600"
            label="Loading"
          />
        }
      >
        <GuidedLearningStudio
          key={gl.editingSet.id}
          set={gl.editingSet}
          meta={gl.editingMeta}
          folders={gl.editingMeta ? folders : undefined}
          folderId={gl.editingMeta?.folderId ?? null}
          onFolderChange={gl.handleEditorFolderChange}
          onClose={() => {
            setOpen(null);
            gl.closeEditor();
          }}
          onSave={gl.handleSave}
          watchRevision={gl.editingRevisionWatch}
          asPage={{ backLabel: BACK_LABEL }}
        />
      </Suspense>
    );
  }

  if (open?.kind === 'play') {
    return (
      <FullPageDialog
        className="fixed inset-0 z-modal flex flex-col bg-slate-900"
        aria-label={open.set.title || 'Untitled set'}
      >
        <header className="flex h-12 shrink-0 items-center border-b border-slate-200 bg-white px-2">
          <Button
            type="button"
            onClick={() => setOpen(null)}
            {...tourAttr('library-page.gl-play-back')}
            aria-label={BACK_LABEL}
            title={BACK_LABEL}
            variant="quiet"
            textCase="sentence"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
            Guided Learning
          </Button>
        </header>
        <div
          className="relative min-h-0 flex-1"
          style={{ containerType: 'size' }}
        >
          <Suspense
            fallback={
              <Spinner
                layout="block"
                size="lg"
                tone="current"
                className="text-amber-600"
                label="Loading"
              />
            }
          >
            <GuidedLearningPlayer set={open.set} revealAnswers />
          </Suspense>
        </div>
      </FullPageDialog>
    );
  }

  const blockedSets = (n: number) =>
    n === 1
      ? '1 set has an open assignment'
      : `${n} sets have open assignments`;

  return (
    <div className="relative min-h-0 flex-1" style={{ containerType: 'size' }}>
      <GuidedLearningManager
        userId={user?.uid}
        rosters={rosters}
        sets={sets}
        buildingSets={buildingSets}
        assignments={assignments}
        loading={library.loading}
        buildingLoading={library.buildingLoading}
        assignmentsLoading={assignmentsLoading}
        isDriveConnected={library.isDriveConnected}
        isAdmin={isAdmin ?? false}
        visibleTabs={[]}
        canRecordTour={false}
        onPlay={(setId, driveFileId, buildingEntry) =>
          void play(setId, driveFileId, buildingEntry)
        }
        onAssign={(setId, driveFileId, buildingEntry) =>
          void assign.handleAssign(setId, driveFileId, buildingEntry)
        }
        assignmentMode={assign.assignmentMode}
        onEdit={(setId, driveFileId, buildingEntry) =>
          void edit(setId, driveFileId, buildingEntry)
        }
        onCreateNewPersonal={() => createNew(false)}
        onCreateNewBuilding={() => createNew(true)}
        onReorderPersonal={gl.handleReorderPersonal}
        folderDeleteActions={gl.personalDelete.folderActions(sets, {
          isBlocked: (meta) => gl.openAssignmentIdsFor(meta.id).length > 0,
          blockedReason: blockedSets,
        })}
        onDeletePersonal={(setId) => {
          const meta = sets.find((x) => x.id === setId);
          if (meta) void gl.personalDelete.deleteOne(meta);
        }}
        onBulkDeletePersonal={(targets) =>
          gl.personalDelete.deleteMany(
            sets.filter((x) => targets.some((tg) => tg.setId === x.id))
          )
        }
        onDuplicatePersonal={(setId) => {
          const meta = sets.find((s) => s.id === setId);
          if (meta) void gl.personalDuplicate.duplicate(meta);
        }}
        isDuplicatingPersonal={gl.personalDuplicate.isDuplicating}
        onDuplicateBuilding={(setId) =>
          void gl.buildingDuplicate.duplicate({ id: setId })
        }
        isDuplicatingBuilding={gl.buildingDuplicate.isDuplicating}
        onDeleteBuilding={(setId) => {
          const entry = buildingSets.find((x) => x.id === setId);
          if (entry) void gl.buildingDelete.deleteOne(entry);
        }}
        recentSessionIds={NO_SESSIONS}
        onViewResults={noop}
        onAssignmentCopyLink={noop}
        onAssignmentOpenResults={noop}
        onAssignmentArchive={noop}
        onAssignmentUnarchive={noop}
        onAssignmentDelete={noop}
        onError={(message) => addToast(message, 'error')}
      />
      {assign.dialogs}
      {gl.loadingSet && (
        <div className="absolute inset-0 bg-white/60">
          <Spinner
            layout="block"
            size="lg"
            tone="current"
            className="text-amber-600"
            label="Loading"
          />
        </div>
      )}
    </div>
  );
};
