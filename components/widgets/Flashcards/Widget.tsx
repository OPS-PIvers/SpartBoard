import { useAssignmentPageIntent } from '@/components/libraryPage/assignmentPageIntent';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Layers, LogIn } from 'lucide-react';
import type {
  FlashcardAssignment,
  FlashcardSet,
  FlashcardsConfig,
  SubShareFlashcardSetView,
  WidgetData,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useSubShareFlashcards } from './useSubShareFlashcards';
import {
  useSharedBoardItem,
  useSharedBoardItemPublisher,
} from '@/hooks/useSharedBoardItem';
import {
  contentVersion,
  type SharedBoardFlashcardPayload,
} from '@/utils/sharedBoardItems';
import { flashcardSetShareView } from '@/utils/bundleSubShareContent';
import { SubLaunchPanel } from '@/components/subs/SubLaunchPanel';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import {
  completeImportHandoff,
  takeImportHandoff,
  useImportHandoff,
} from '@/components/import/importHandoff';
import { FlashcardSetEditorModal } from './FlashcardSetEditorModal';
import {
  clearPastedFlashcards,
  peekPastedFlashcards,
} from './utils/pastedDrafts';
import { FlashcardLibrary } from './FlashcardLibrary';
import { FlashcardResultsView } from './results';
import {
  makeFlashcardSet,
  useFlashcardLibraryController,
} from './useFlashcardLibraryController';
import {
  FlashcardPlayer,
  MemoryFlashcardAdapter,
} from '@/components/flashcards';

export const FlashcardsWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const config = widget.config as FlashcardsConfig;
  const configRef = useRef(config);
  useLayoutEffect(() => {
    configRef.current = config;
  }, [config]);
  const { user, canAccessFeature } = useAuth();
  const { updateWidget } = useDashboard();
  // A substitute can read neither the teacher's sets nor their assignments, so
  // in a share the presented set comes from the bundle and no listener opens.
  const shared = useSubShareFlashcards(config.presentSetId);
  const inShare = shared.active;
  const [editingSet, setEditingSet] = useState<FlashcardSet | null>(() => {
    const pasted = peekPastedFlashcards(config.pasteDraftId);
    return pasted ? makeFlashcardSet(pasted) : null;
  });
  const closeEditor = () => {
    setEditingSet(null);
    if (!config.pasteDraftId) return;
    clearPastedFlashcards(config.pasteDraftId);
    updateWidget(widget.id, {
      config: { ...config, pasteDraftId: undefined },
    });
  };
  const importHandoff = useImportHandoff(widget.id);

  const showResults = (
    assignment: FlashcardAssignment,
    resultsScreen: 'monitor' | 'results' = 'monitor'
  ): void => {
    updateWidget(widget.id, {
      config: {
        ...config,
        view: 'results',
        activeAssignmentId: assignment.id,
        resultsScreen,
      },
    });
  };

  const controller = useFlashcardLibraryController({
    inShare,
    onEdit: setEditingSet,
    onOpenResults: showResults,
    lastRosterIds: (setId) => config.lastRosterIdsBySetId?.[setId] ?? [],
    onAssigned: (set, rosterIds, assignedOn) => {
      const nextRosterMap = {
        ...(configRef.current.lastRosterIdsBySetId ?? {}),
      };
      if (rosterIds.length > 0) nextRosterMap[set.id] = rosterIds;
      else delete nextRosterMap[set.id];
      // D17: after assigning, the teacher lands on Assigned with the new row on top.
      updateWidget(widget.id, {
        config: {
          lastRosterIdsBySetId: nextRosterMap,
          ...(assignedOn ? { libraryTab: 'active' as const } : {}),
        },
      });
    },
    importHandoff,
    onImportClosed: () => {
      if (importHandoff) takeImportHandoff(widget.id);
    },
    onImportSaved: () => completeImportHandoff(widget.id),
  });
  const { flashcardSets } = controller;
  const { assignments } = controller.assignmentsApi;
  const openResults = useMemo(
    () =>
      config.view === 'results' && config.activeAssignmentId
        ? (assignments.find((a) => a.id === config.activeAssignmentId) ?? null)
        : null,
    [assignments, config.activeAssignmentId, config.view]
  );
  const ownPresentSet = useMemo(
    () =>
      config.presentSetId
        ? (flashcardSets.sets.find((set) => set.id === config.presentSetId) ??
          null)
        : null,
    [config.presentSetId, flashcardSets.sets]
  );
  // On a Synced or View-Only board the presented set may be another member's.
  const presenting = !inShare && config.view === 'present';
  const ownPresentView = useMemo(
    () =>
      presenting && ownPresentSet
        ? flashcardSetShareView(ownPresentSet.id, ownPresentSet)
        : null,
    [presenting, ownPresentSet]
  );
  const ownPresentVersion = useMemo(
    () => (ownPresentView ? contentVersion(ownPresentView) : null),
    [ownPresentView]
  );
  useSharedBoardItemPublisher<SharedBoardFlashcardPayload>({
    kind: 'flashcards',
    itemId: ownPresentView?.id,
    title: ownPresentView?.title ?? '',
    version: ownPresentVersion,
    build: () =>
      Promise.resolve({ set: ownPresentView as SubShareFlashcardSetView }),
    stampedOwnerUid: config.presentSetOwnerUid,
    stampOwner: (uid) =>
      updateWidget(widget.id, { config: { presentSetOwnerUid: uid } }),
  });
  const boardItem = useSharedBoardItem<SharedBoardFlashcardPayload>(
    'flashcards',
    config.presentSetOwnerUid,
    presenting && !flashcardSets.loading && !ownPresentSet
      ? config.presentSetId
      : null
  );
  const onBoard = boardItem.status === 'foreign';
  // A sub share or another member's set: present only, nothing to edit.
  const readOnly = inShare || onBoard;
  const presentSet: SubShareFlashcardSetView | null = inShare
    ? shared.set
    : onBoard
      ? (boardItem.item?.payload.set ?? null)
      : ownPresentSet;
  // A share opens on the set the teacher was presenting, whatever view they
  // happened to leave the widget on: the library and the results are theirs.
  const view = inShare ? 'present' : (config.view ?? 'library');
  const presentAdapter = useMemo(() => new MemoryFlashcardAdapter(), []);

  const showLibrary = (): void => {
    updateWidget(widget.id, {
      config: {
        ...config,
        view: 'library',
        presentSetId: undefined,
        activeAssignmentId: undefined,
      },
    });
  };

  const showPresent = (set: FlashcardSet): void => {
    updateWidget(
      widget.id,
      {
        config: { ...config, view: 'present', presentSetId: set.id },
      },
      { pickItem: true }
    );
  };

  // Library page (LIBRARY_PAGE.md L2): opens one assignment's page in this widget.
  useAssignmentPageIntent({
    assignments,
    loading: controller.assignmentsApi.loading,
    open: (a, results) => showResults(a, results ? 'results' : 'monitor'),
    onPage: config.view === 'results',
  });

  if (!user) {
    return <ScaledEmptyState icon={LogIn} title="Sign in required" />;
  }

  if (boardItem.status === 'pending') {
    return <ScaledEmptyState icon={Layers} title="Opening…" />;
  }

  // In a share the fall-through below would be the substitute's own library.
  if (inShare && !presentSet) {
    return (
      <ScaledEmptyState
        icon={Layers}
        title={shared.loading ? 'Opening…' : 'No flashcards'}
        subtitle={
          shared.loading
            ? undefined
            : 'This widget had no set open when it was shared.'
        }
      />
    );
  }

  // Hoisted so the substitute's column can put the Launch panel under it
  // without the player's props being written out twice.
  const presentPlayer = presentSet ? (
    <FlashcardPlayer
      key={presentSet.id}
      cards={presentSet.cards}
      termLanguage={presentSet.termLanguage}
      definitionLanguage={presentSet.definitionLanguage}
      adapter={presentAdapter}
      allowedModes={['flashcards']}
      theme="present"
      seed={`${widget.id}:${presentSet.id}`}
      initialSettings={{
        showFirst: config.presentShowFirst ?? 'term',
        shuffle: config.presentShuffle ?? false,
      }}
      onSettingsChange={
        readOnly
          ? undefined
          : (settings) =>
              updateWidget(widget.id, {
                config: {
                  ...config,
                  presentShowFirst: settings.showFirst,
                  presentShuffle: settings.shuffle,
                },
              })
      }
      textZoom={config.presentTextZoom}
      onTextZoomChange={
        readOnly
          ? undefined
          : (zoom) =>
              updateWidget(widget.id, {
                config: { ...config, presentTextZoom: zoom },
              })
      }
      onBack={readOnly ? undefined : showLibrary}
    />
  ) : null;

  return (
    <>
      <WidgetLayout
        padding="p-0"
        contentClassName="flex-1 min-h-0"
        content={
          <div
            className="h-full w-full bg-transparent"
            data-flashcards-view={view}
          >
            {view === 'results' && openResults ? (
              <FlashcardResultsView
                key={openResults.id}
                assignment={openResults}
                onBack={showLibrary}
                syncPlcShare={controller.plcSharing.enabled}
                onEnd={() =>
                  controller.assignmentsApi.endAssignment(openResults.id)
                }
                screen={config.resultsScreen}
                monitorPrefs={config}
                onUpdateMonitorPrefs={(updates) =>
                  updateWidget(widget.id, { config: updates })
                }
                onEditSettings={() => controller.setSettingsTarget(openResults)}
                onScreen={
                  canAccessFeature('assignment-page')
                    ? (resultsScreen) =>
                        updateWidget(widget.id, {
                          config: { resultsScreen },
                        })
                    : undefined
                }
              />
            ) : view === 'present' && presentSet ? (
              inShare ? (
                <div className="flex h-full min-h-0 flex-col">
                  <div className="min-h-0 flex-1">{presentPlayer}</div>
                  <SubLaunchPanel
                    kind="flashcards"
                    widgetId={widget.id}
                    itemId={presentSet.id}
                    label="flashcard set"
                  />
                </div>
              ) : (
                presentPlayer
              )
            ) : (
              <FlashcardLibrary
                {...controller.libraryProps}
                onNew={() => setEditingSet(makeFlashcardSet())}
                onPresent={showPresent}
                tab={config.libraryTab ?? 'library'}
                onTabChange={(tab) =>
                  updateWidget(widget.id, {
                    config: {
                      ...config,
                      libraryTab: tab === 'banks' ? 'library' : tab,
                    },
                  })
                }
              />
            )}
          </div>
        }
      />

      {controller.dialogs}

      {editingSet && (
        <FlashcardSetEditorModal
          key={editingSet.id}
          set={editingSet}
          isNew={controller.isNewSet(editingSet)}
          aiEnabled={controller.editorAiEnabled}
          onPersist={controller.persistSet}
          onClose={closeEditor}
        />
      )}
    </>
  );
};
