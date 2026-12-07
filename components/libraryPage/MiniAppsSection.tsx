// Library page > Mini Apps: the widget's own library list; apps open and edit as pages.
import React, { useState } from 'react';
import { ArrowLeft, Pencil } from 'lucide-react';
import type { GlobalMiniAppItem, MiniAppItem } from '@/types';
import type { LibraryTab } from '@/components/common/library/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { MiniAppManager } from '@/components/widgets/MiniApp/components/MiniAppManager';
import { MiniAppEditorModal } from '@/components/widgets/MiniApp/components/MiniAppEditorModal';
import { useMiniAppSync } from '@/components/widgets/MiniApp/hooks/useMiniAppSync';
import { useMiniAppLibrary } from '@/components/widgets/MiniApp/hooks/useMiniAppLibrary';
import { useMiniAppAssignFlow } from '@/components/widgets/MiniApp/useMiniAppAssignFlow';
import { useMiniAppAssignments } from '@/hooks/useMiniAppAssignments';
import { useMiniAppSessionTeacher } from '@/hooks/useMiniAppSession';
import type { MiniAppImportData } from '@/components/widgets/MiniApp/adapters/miniAppImportAdapter';
import { ImportWizard } from '@/components/common/library/importer';
import { ModalHeader } from '@/components/common/ModalHeader';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { useClaudeReview } from '@/hooks/useClaudeReview';
import { withoutClaudeReview } from '@/utils/claudeReview';
import { miniAppResultsOn } from '@/utils/miniAppResults';
import { markPreviewUsed } from '@/utils/previewUsage';
import { tourAttr } from '@/config/tourAnchors';
import { useLibraryPageItem } from './useLibraryPageItem';

export interface MiniAppsFixture {
  library: MiniAppItem[];
  globalLibrary: GlobalMiniAppItem[];
}

type OpenApp =
  | { kind: 'edit'; app: MiniAppItem }
  | { kind: 'run'; app: MiniAppItem | GlobalMiniAppItem; personal: boolean };

const BACK_LABEL = 'Back to Mini Apps';
const NO_TABS: LibraryTab[] = [];

/** `source` replaces the live library, for the dev page. */
export const MiniAppsSection: React.FC<{ source?: MiniAppsFixture }> = ({
  source,
}) => {
  const { user, canAccessFeature, getAssignmentMode } = useAuth();
  const { addToast } = useDashboard();
  const live = useMiniAppSync(addToast, !source);
  const library = source?.library ?? live.library;
  const globalLibrary = source?.globalLibrary ?? live.globalLibrary;
  const miniApps = useMiniAppLibrary({
    library,
    realLibrary: library,
    addToast,
  });
  const claudeReview = useClaudeReview('miniapps');
  const archive = useMiniAppAssignments(source ? undefined : user?.uid);
  const sessionTeacher = useMiniAppSessionTeacher();
  const assign = useMiniAppAssignFlow({
    archive,
    sessionTeacher,
    whenReviewed: claudeReview.whenReviewed,
  });
  const assignmentMode = getAssignmentMode('miniApp');
  const resultsOn = miniAppResultsOn(canAccessFeature, assignmentMode);
  const shareOn = canAccessFeature('mini-app-share-link');
  const [tab, setTab] = useState<LibraryTab>('library');
  const [importing, setImporting] = useState(false);
  const [open, setOpen] = useLibraryPageItem<OpenApp>();

  const edit = (app: MiniAppItem) => {
    claudeReview.markReviewed(app);
    setOpen({ kind: 'edit', app: withoutClaudeReview({ ...app }) });
  };

  if (open?.kind === 'edit') {
    const app = open.app;
    return (
      <div className="fixed inset-0 z-modal flex flex-col bg-white">
        <MiniAppEditorModal
          key={app.id}
          isOpen
          asPage={{ backLabel: BACK_LABEL }}
          app={app}
          folders={miniApps.folders}
          folderId={
            library.find((a) => a.id === app.id)?.folderId ??
            app.folderId ??
            null
          }
          onFolderChange={(folderId) =>
            void miniApps.moveToFolder(app.id, folderId)
          }
          onClose={() => setOpen(null)}
          onSave={miniApps.saveApp}
          resultsOn={resultsOn}
        />
      </div>
    );
  }

  if (open?.kind === 'run') {
    const { app, personal } = open;
    return (
      <div
        className="fixed inset-0 z-modal flex flex-col bg-white"
        role="dialog"
        aria-modal="true"
        aria-labelledby="library-mini-app-title"
      >
        <ModalHeader
          square
          accent={LIBRARY_HEADER_ACCENTS.miniApp}
          titleId="library-mini-app-title"
          title={app.title || 'Untitled app'}
          leading={
            <button
              type="button"
              onClick={() => setOpen(null)}
              {...tourAttr('library-page.mini-app-back')}
              aria-label={BACK_LABEL}
              title={BACK_LABEL}
              className="relative touch-target-expand -ml-2 shrink-0 rounded-lg p-1.5 text-white hover:bg-white/20"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden />
            </button>
          }
          actions={
            personal ? (
              <button
                type="button"
                onClick={() => {
                  const mine = library.find((a) => a.id === app.id);
                  if (mine) edit(mine);
                }}
                {...tourAttr('library-page.mini-app-edit')}
                className="flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-sm font-bold text-white hover:bg-white/25"
              >
                <Pencil className="h-4 w-4" aria-hidden />
                Edit
              </button>
            ) : undefined
          }
        />
        <iframe
          srcDoc={app.html}
          className="min-h-0 w-full flex-1 border-none bg-white"
          // No allow-same-origin: untrusted app HTML would inherit the page's origin.
          sandbox="allow-scripts allow-forms allow-popups allow-modals"
          title={app.title}
        />
      </div>
    );
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col p-4 md:p-6"
      {...tourAttr('library-page.mini-apps')}
    >
      {miniApps.importAdapter && (
        <ImportWizard<MiniAppImportData>
          isOpen={importing}
          onClose={() => setImporting(false)}
          adapter={miniApps.importAdapter}
          onSaved={() => addToast('Mini-apps imported', 'success')}
        />
      )}
      <div
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 shadow-xs"
        style={{ containerType: 'size' }}
      >
        <MiniAppManager
          userId={source ? undefined : user?.uid}
          tab={tab}
          onTabChange={setTab}
          visibleTabs={NO_TABS}
          personalLibrary={library}
          globalLibrary={globalLibrary}
          assignments={archive.assignments}
          assignmentsLoading={archive.loading}
          onCreate={() => setOpen({ kind: 'edit', app: miniApps.newApp() })}
          onEdit={edit}
          badgesFor={(app) => {
            const review = claudeReview.badge(app, () => edit(app));
            return review ? [review] : [];
          }}
          markNoResults={canAccessFeature('mini-app-submit-check')}
          onDelete={miniApps.appDelete.deleteOne}
          onBulkDelete={miniApps.appDelete.deleteMany}
          folderDeleteActions={miniApps.appDelete.folderActions(library)}
          onDuplicate={(app) => void miniApps.appDuplicate.duplicate(app)}
          isDuplicating={miniApps.appDuplicate.isDuplicating}
          onShare={
            shareOn
              ? (app) => {
                  markPreviewUsed('mini-app-share-link');
                  void miniApps.share(app);
                }
              : undefined
          }
          onRun={(app) =>
            setOpen({
              kind: 'run',
              app,
              personal: library.some((a) => a.id === app.id),
            })
          }
          onAssign={assign.openAssign}
          onShowAssignments={assign.openAssignments}
          onReorder={miniApps.reorder}
          onSaveGlobalToLibrary={(app) =>
            void miniApps.saveGlobalToLibrary(app)
          }
          savingGlobalId={miniApps.savingGlobalId}
          onImport={() => setImporting(true)}
          onExport={miniApps.exportLibrary}
          onArchiveCopyUrl={() => undefined}
          onArchiveEnd={() => undefined}
          onArchiveDelete={() => undefined}
          assignmentMode={assignmentMode}
        />
        {assign.dialog}
      </div>
    </div>
  );
};
