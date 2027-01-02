import React, { useEffect, useLayoutEffect } from 'react';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { useQuiz } from '@/hooks/useQuiz';
import {
  useQuizAssignments,
  type SharedAssignmentImportMode,
} from '@/hooks/useQuizAssignments';
import { useVideoActivity } from '@/hooks/useVideoActivity';
import { useRubrics } from '@/hooks/useRubrics';
import { useQuestionBanks } from '@/hooks/useQuestionBanks';
import {
  useVideoActivityAssignments,
  type SharedVideoActivityImportMode,
} from '@/hooks/useVideoActivityAssignments';
import { usePlcs } from '@/hooks/usePlcs';
import { QuizAssignmentImportModeModal } from '@/components/widgets/QuizWidget/components/QuizAssignmentImportModeModal';
import { logError } from '@/utils/logError';
import { getPlcRole, plcLinkageFor } from '@/utils/plc';
import { OPERATOR_ORG_ID } from '@/functions/src/shared/organization';
import {
  describeSharer,
  lookupOrgSharer,
  peekShareHeader,
  type OrgSharer,
} from '@/utils/shareImportPeek';
import { ShareImportConfirmModal } from './ShareImportConfirmModal';
import {
  importSharedMiniApp,
  SHARED_MINI_APPS_COLLECTION,
} from '@/utils/miniAppShare';
import {
  importSharedFlashcardSet,
  importSharedVideoActivity,
  SHARED_LIBRARY_ITEMS_COLLECTION,
} from '@/utils/libraryItemShare';
import {
  importSharedQuestionBank,
  SHARED_QUESTION_BANKS_COLLECTION,
} from '@/utils/questionBankLink';
import type { LibraryShareLink } from '@/utils/shareRoutes';
import {
  importFolderLink,
  readFolderLink,
  SHARED_FOLDERS_COLLECTION,
  type FolderLinkLibrary,
} from '@/components/common/library/folderLink';
import type { BankContent } from '@/utils/questionBanks';
import type { AssignmentSharePreview } from '@/hooks/quizAssignments/types';

type AssignmentShareKind = 'assignment' | 'videoActivity';

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : typeof err === 'string' ? err : '';

export const DeepLinkShareImporter: React.FC = () => {
  const { user, orgId } = useAuth();
  const {
    activeDashboard,
    addWidget,
    updateWidget,
    bringToFront,
    addToast,
    setPendingAssignmentSetup,
    pendingLibraryShare,
    clearPendingLibraryShare,
  } = useDashboard();

  const {
    importSharedQuiz,
    saveQuiz,
    deleteQuiz,
    attachSyncLinkage,
    saveDriveSnapshot,
  } = useQuiz(user?.uid);
  const { importSharedRubric } = useRubrics(user?.uid);
  const { saveBank } = useQuestionBanks(user?.uid);
  const { importSharedAssignment, peekSharedAssignment } = useQuizAssignments(
    user?.uid
  );
  const {
    saveActivity: saveVideoActivity,
    attachSyncLinkage: attachVideoActivitySyncLinkage,
  } = useVideoActivity(user?.uid);
  const {
    importSharedAssignment: importSharedVideoActivityAssignment,
    peekSharedAssignment: peekSharedVideoActivityAssignment,
  } = useVideoActivityAssignments(user?.uid);
  const { plcs, loading: plcsLoading } = usePlcs();

  const [importModePrompt, setImportModePrompt] = React.useState<{
    kind: AssignmentShareKind;
    shareId: string;
    title: string;
    originalAuthor: string;
    orgSharer?: OrgSharer | null;
  } | null>(null);

  const [confirmPrompt, setConfirmPrompt] = React.useState<{
    kindLabel: string;
    title: string;
    originalAuthor: string;
    orgSharer: OrgSharer | null;
    run: () => void;
  } | null>(null);

  const resolveOrgSharer = React.useCallback(
    async (authorUid: string): Promise<OrgSharer | null> => {
      if (!authorUid || authorUid === user?.uid) return null;
      try {
        return await lookupOrgSharer(orgId ?? OPERATOR_ORG_ID, authorUid);
      } catch (err) {
        logError('DeepLinkShareImporter.lookupOrgSharer', err);
        return null;
      }
    },
    [orgId, user?.uid]
  );

  const requestConfirm = React.useCallback(
    (
      kindLabel: string,
      collectionName: string,
      shareId: string,
      run: () => void
    ) => {
      const peek = (): void => {
        void peekShareHeader(collectionName, shareId)
          .then(async (h) => {
            const orgSharer = await resolveOrgSharer(h.originalAuthor);
            setConfirmPrompt({
              kindLabel,
              title: h.title,
              originalAuthor: h.originalAuthor,
              orgSharer,
              run,
            });
          })
          .catch((err: unknown) => {
            logError('DeepLinkShareImporter.peekShareHeader', err, {
              shareId,
            });
            const msg = err instanceof Error ? err.message : '';
            addToast(
              msg
                ? `Failed to open shared ${kindLabel}: ${msg}`
                : `Failed to open shared ${kindLabel}.`,
              'error',
              { label: 'Retry', onClick: peek }
            );
          });
      };
      peek();
    },
    [addToast, resolveOrgSharer]
  );

  const openWidgetToTab = React.useCallback(
    (
      type: 'quiz' | 'video-activity',
      tab: 'library' | 'active' | 'archive'
    ) => {
      const widget = activeDashboard?.widgets.find((w) => w.type === type);
      if (widget) {
        if (widget.minimized) {
          updateWidget(widget.id, { minimized: false });
        }
        updateWidget(widget.id, {
          config: {
            ...widget.config,
            view: 'manager',
            managerTab: tab,
          },
        });
        bringToFront(widget.id);
      } else {
        addWidget(type, {
          config: { view: 'manager', managerTab: tab },
        });
      }
    },
    [activeDashboard, updateWidget, addWidget, bringToFront]
  );

  const openLibraryWidget = React.useCallback(
    (type: 'miniApp' | 'flashcards') => {
      const widget = activeDashboard?.widgets.find((w) => w.type === type);
      if (!widget) {
        addWidget(type);
        return;
      }
      if (widget.minimized) updateWidget(widget.id, { minimized: false });
      bringToFront(widget.id);
    },
    [activeDashboard, updateWidget, addWidget, bringToFront]
  );

  const openWidgetToTabRef = React.useRef(openWidgetToTab);
  const openLibraryRef = React.useRef(openLibraryWidget);
  useLayoutEffect(() => {
    openWidgetToTabRef.current = openWidgetToTab;
    openLibraryRef.current = openLibraryWidget;
  });

  const runQuizImport = React.useCallback(
    (shareId: string) => {
      void importSharedQuiz(shareId, saveBank)
        .then(() => {
          addToast('Shared quiz imported to your library!', 'success');
          openWidgetToTabRef.current('quiz', 'library');
        })
        .catch((err: unknown) => {
          const msg = errorText(err);
          addToast(
            msg
              ? `Failed to import shared quiz: ${msg}`
              : 'Failed to import shared quiz.',
            'error'
          );
        });
    },
    [importSharedQuiz, saveBank, addToast]
  );

  const runRubricImport = React.useCallback(
    (shareId: string) => {
      void importSharedRubric(shareId)
        .then((rubric) => {
          const title = rubric?.title?.trim();
          addToast(
            title
              ? `Rubric "${title}" imported to your library!`
              : 'Shared rubric imported to your library!',
            'success'
          );
        })
        .catch((err: unknown) => {
          logError('DeepLinkShareImporter.importSharedRubric', err, {
            shareId,
          });
          const msg = errorText(err);
          addToast(
            msg
              ? `Failed to import shared rubric: ${msg}`
              : 'Failed to import shared rubric.',
            'error'
          );
        });
    },
    [importSharedRubric, addToast]
  );

  const runMiniAppImport = React.useCallback(
    (shareId: string) => {
      if (!user) return;
      void importSharedMiniApp(user.uid, shareId)
        .then((app) => {
          addToast(`"${app.title}" added to your library`, 'success');
          openLibraryRef.current('miniApp');
        })
        .catch((err: unknown) => {
          logError('DeepLinkShareImporter.importSharedMiniApp', err, {
            shareId,
          });
          const msg = errorText(err);
          addToast(
            msg
              ? `Failed to import shared mini app: ${msg}`
              : 'Failed to import shared mini app.',
            'error'
          );
        });
    },
    [user, addToast]
  );

  const openLibraryItems = React.useCallback((library: FolderLinkLibrary) => {
    if (library === 'quiz') openWidgetToTabRef.current('quiz', 'library');
    else if (library === 'videoActivity')
      openWidgetToTabRef.current('video-activity', 'library');
    else openLibraryRef.current(library);
  }, []);

  const runItemImport = React.useCallback(
    (
      library: 'videoActivity' | 'flashcards' | 'questionBank',
      kindLabel: string,
      shareId: string
    ) => {
      if (!user) return;
      const importers = {
        videoActivity: () =>
          importSharedVideoActivity(shareId, saveVideoActivity),
        flashcards: () => importSharedFlashcardSet(user.uid, shareId),
        questionBank: () => importSharedQuestionBank(shareId, saveBank),
      };
      void importers[library]()
        .then(({ title }) => {
          addToast(`"${title}" added to your library`, 'success');
          openLibraryItems(library === 'questionBank' ? 'quiz' : library);
        })
        .catch((err: unknown) => {
          logError('DeepLinkShareImporter.importSharedItem', err, {
            library,
            shareId,
          });
          const msg = errorText(err);
          addToast(
            msg
              ? `Failed to import shared ${kindLabel}: ${msg}`
              : `Failed to import shared ${kindLabel}.`,
            'error'
          );
        });
    },
    [user, saveBank, saveVideoActivity, addToast, openLibraryItems]
  );

  const runFolderImport = React.useCallback(
    (shareId: string) => {
      if (!user) return;
      const uid = user.uid;
      void readFolderLink(shareId)
        .then(async (shared) => {
          const savedBanks = new Map<string, BankContent>();
          const importers: Record<
            FolderLinkLibrary,
            (id: string) => Promise<string>
          > = {
            quiz: (id) => importSharedQuiz(id, saveBank, savedBanks),
            miniApp: async (id) => (await importSharedMiniApp(uid, id)).id,
            videoActivity: async (id) =>
              (await importSharedVideoActivity(id, saveVideoActivity)).id,
            flashcards: async (id) =>
              (await importSharedFlashcardSet(uid, id)).id,
          };
          const { added, failed } = await importFolderLink(
            uid,
            shared,
            importers[shared.library],
            async (id) =>
              (await importSharedQuestionBank(id, saveBank, savedBanks)).id
          );
          const total = added + failed.length;
          if (failed.length > 0) {
            addToast(
              `"${shared.title}" was added with ${added} of ${total} items. Could not add ${failed.join(', ')}.`,
              'warning'
            );
          } else {
            addToast(
              `"${shared.title}" was added to your library with ${added} ${added === 1 ? 'item' : 'items'}.`,
              'success'
            );
          }
          openLibraryItems(shared.library);
        })
        .catch((err: unknown) => {
          logError('DeepLinkShareImporter.importFolderLink', err, { shareId });
          const msg = errorText(err);
          addToast(
            msg
              ? `Failed to import shared folder: ${msg}`
              : 'Failed to import shared folder.',
            'error'
          );
        });
    },
    [
      user,
      importSharedQuiz,
      saveBank,
      saveVideoActivity,
      addToast,
      openLibraryItems,
    ]
  );

  const livePlcLinkage = React.useCallback(
    (plcId: string) => {
      const plc = plcs.find((p) => p.id === plcId);
      return plc ? plcLinkageFor(plc) : undefined;
    },
    [plcs]
  );

  const runAssignmentImport = React.useCallback(
    (shareId: string, mode: SharedAssignmentImportMode) => {
      if (!user) return;
      void importSharedAssignment(
        shareId,
        async (quiz) => {
          const meta = await saveQuiz(quiz);
          return { id: meta.id, driveFileId: meta.driveFileId };
        },
        async (saved) => {
          await deleteQuiz(saved.id, saved.driveFileId);
        },
        {
          isMember: (plcId) =>
            !!user &&
            plcs.some(
              (p) => p.id === plcId && getPlcRole(p, user.uid) !== null
            ),
          onNonMember: ({ plcName }) => {
            addToast(
              `This is a PLC quiz assignment for "${plcName}". You're not a member, so your results will export to your own sheet.`,
              'info',
              {
                label: 'PLC Settings',
                onClick: () => {
                  window.dispatchEvent(
                    new CustomEvent('open-sidebar', {
                      detail: { section: 'plcs' },
                    })
                  );
                },
              }
            );
          },
          liveLinkage: livePlcLinkage,
        },
        {
          mode,
          attachSyncLinkage,
          saveBank,
          saveDriveSnapshot,
        }
      )
        .then((newAssignmentId) => {
          addToast(
            mode === 'sync'
              ? 'Synced assignment imported!'
              : 'Shared assignment imported!',
            'success'
          );
          openWidgetToTabRef.current('quiz', 'active');
          setPendingAssignmentSetup(newAssignmentId);
        })
        .catch((err: unknown) => {
          logError('DeepLinkShareImporter.runAssignmentImport', err, {
            mode,
            shareId,
          });
          const msg =
            err instanceof Error
              ? err.message
              : typeof err === 'string'
                ? err
                : '';
          addToast(
            msg
              ? `Failed to import shared assignment: ${msg}`
              : 'Failed to import shared assignment.',
            'error'
          );
        });
    },
    [
      user,
      importSharedAssignment,
      saveQuiz,
      deleteQuiz,
      attachSyncLinkage,
      saveBank,
      saveDriveSnapshot,
      addToast,
      setPendingAssignmentSetup,
      plcs,
      livePlcLinkage,
    ]
  );

  const isPlcMember = React.useCallback(
    (plcId: string) =>
      !!user &&
      plcs.some((p) => p.id === plcId && getPlcRole(p, user.uid) !== null),
    [plcs, user]
  );

  const runVideoActivityImportRef = React.useRef<
    (shareId: string, mode: SharedVideoActivityImportMode) => void
  >(() => undefined);
  const runVideoActivityImport = React.useCallback(
    (shareId: string, mode: SharedVideoActivityImportMode) => {
      void importSharedVideoActivityAssignment(shareId, {
        mode,
        saveActivity: saveVideoActivity,
        attachSyncLinkage: attachVideoActivitySyncLinkage,
        isPlcMember,
        livePlcLinkage,
      })
        .then(() => {
          addToast(
            mode === 'sync'
              ? 'Synced video activity imported!'
              : 'Shared video activity imported!',
            'success'
          );
          openWidgetToTabRef.current('video-activity', 'active');
        })
        .catch((err: unknown) => {
          logError('DeepLinkShareImporter.importSharedVideoActivity', err, {
            shareId,
            mode,
          });
          const msg = errorText(err);
          addToast(
            msg
              ? `Failed to import shared video activity: ${msg}`
              : 'Failed to import shared video activity.',
            'error',
            {
              label: 'Retry',
              onClick: () => runVideoActivityImportRef.current(shareId, mode),
            }
          );
        });
    },
    [
      importSharedVideoActivityAssignment,
      saveVideoActivity,
      attachVideoActivitySyncLinkage,
      addToast,
      isPlcMember,
      livePlcLinkage,
    ]
  );

  const assignmentAdapters: Record<
    AssignmentShareKind,
    {
      kindLabel: string;
      peek: (shareId: string) => Promise<AssignmentSharePreview>;
      run: (shareId: string, mode: SharedAssignmentImportMode) => void;
      offersSync: boolean;
    }
  > = {
    assignment: {
      kindLabel: 'assignment',
      peek: peekSharedAssignment,
      run: runAssignmentImport,
      offersSync: true,
    },
    videoActivity: {
      kindLabel: 'video activity',
      peek: async (shareId) => {
        const shared = await peekSharedVideoActivityAssignment(shareId);
        if (!shared) throw new Error('Shared video activity not found.');
        return {
          title: shared.title?.trim() || 'Untitled',
          originalAuthor: shared.originalAuthor,
          syncGroupId: shared.syncGroupId,
          plc: shared.assignmentSettings?.plc,
        };
      },
      run: runVideoActivityImport,
      offersSync: true,
    },
  };

  const peekAndDispatchImportRef = React.useRef<
    (kind: AssignmentShareKind, shareId: string) => void
  >(() => undefined);
  const peekAndDispatchImport = (
    kind: AssignmentShareKind,
    shareId: string
  ): void => {
    const adapter = assignmentAdapters[kind];
    void adapter
      .peek(shareId)
      .then(async (preview) => {
        const canOfferSync =
          adapter.offersSync &&
          !!preview.syncGroupId &&
          (!preview.plc || isPlcMember(preview.plc.id));
        const orgSharer = await resolveOrgSharer(preview.originalAuthor);
        if (canOfferSync) {
          setImportModePrompt({
            kind,
            shareId,
            title: preview.title,
            originalAuthor: preview.originalAuthor,
            orgSharer,
          });
          return;
        }
        setConfirmPrompt({
          kindLabel: adapter.kindLabel,
          title: preview.title,
          originalAuthor: preview.originalAuthor,
          orgSharer,
          run: () => adapter.run(shareId, 'copy'),
        });
      })
      .catch((err: unknown) => {
        logError('DeepLinkShareImporter.peekAndDispatchImport', err, {
          kind,
          shareId,
        });
        const msg = errorText(err);
        addToast(
          msg
            ? `Failed to import shared ${adapter.kindLabel}: ${msg}`
            : `Failed to import shared ${adapter.kindLabel}.`,
          'error',
          {
            label: 'Retry',
            onClick: () => peekAndDispatchImportRef.current(kind, shareId),
          }
        );
      });
  };
  const dispatchShare = (link: LibraryShareLink): void => {
    const { kind, shareId } = link;
    switch (kind) {
      case 'quiz':
        requestConfirm('quiz', 'shared_quizzes', shareId, () =>
          runQuizImport(shareId)
        );
        return;
      case 'rubric':
        requestConfirm('rubric', 'shared_rubrics', shareId, () =>
          runRubricImport(shareId)
        );
        return;
      case 'miniApp':
        requestConfirm('mini app', SHARED_MINI_APPS_COLLECTION, shareId, () =>
          runMiniAppImport(shareId)
        );
        return;
      case 'videoActivityCopy':
        requestConfirm(
          'video activity',
          SHARED_LIBRARY_ITEMS_COLLECTION,
          shareId,
          () => runItemImport('videoActivity', 'video activity', shareId)
        );
        return;
      case 'flashcards':
        requestConfirm(
          'flashcard set',
          SHARED_LIBRARY_ITEMS_COLLECTION,
          shareId,
          () => runItemImport('flashcards', 'flashcard set', shareId)
        );
        return;
      case 'questionBank':
        requestConfirm(
          'question bank',
          SHARED_QUESTION_BANKS_COLLECTION,
          shareId,
          () => runItemImport('questionBank', 'question bank', shareId)
        );
        return;
      case 'folder':
        requestConfirm('folder', SHARED_FOLDERS_COLLECTION, shareId, () =>
          runFolderImport(shareId)
        );
        return;
      case 'assignment':
      case 'videoActivity':
        peekAndDispatchImport(kind, shareId);
        return;
    }
  };
  const dispatchShareRef = React.useRef(dispatchShare);
  useLayoutEffect(() => {
    peekAndDispatchImportRef.current = peekAndDispatchImport;
    runVideoActivityImportRef.current = runVideoActivityImport;
    dispatchShareRef.current = dispatchShare;
  });

  useEffect(() => {
    if (!pendingLibraryShare || !user) return;
    if (plcsLoading) return;
    clearPendingLibraryShare();
    dispatchShareRef.current(pendingLibraryShare);
  }, [pendingLibraryShare, user, plcsLoading, clearPendingLibraryShare]);

  if (confirmPrompt && user) {
    const { run } = confirmPrompt;
    return (
      <ShareImportConfirmModal
        kindLabel={confirmPrompt.kindLabel}
        title={confirmPrompt.title}
        sharer={describeSharer(
          confirmPrompt.originalAuthor,
          user.uid,
          plcs,
          confirmPrompt.orgSharer
        )}
        onConfirm={() => {
          setConfirmPrompt(null);
          run();
        }}
        onCancel={() => {
          setConfirmPrompt(null);
          addToast('Import canceled.', 'info');
        }}
      />
    );
  }

  if (!importModePrompt) return null;

  return (
    <QuizAssignmentImportModeModal
      quizTitle={importModePrompt.title}
      originatorName={describeSharer(
        importModePrompt.originalAuthor,
        user?.uid ?? '',
        plcs,
        importModePrompt.orgSharer ?? null,
        true
      )}
      onPick={(mode) => {
        const { kind, shareId } = importModePrompt;
        setImportModePrompt(null);
        assignmentAdapters[kind].run(shareId, mode);
      }}
      onClose={() => {
        const { kind, shareId } = importModePrompt;
        setImportModePrompt(null);
        addToast('Import canceled.', 'info', {
          label: 'Retry',
          onClick: () => peekAndDispatchImportRef.current(kind, shareId),
        });
      }}
    />
  );
};
