import { MonitorClose } from '@/components/common/library/assigned/MonitorClose';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { FLASHCARD_CLASS_COLLECTIONS } from './utils/flashcardClassLifecycle';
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
import { useResultsClass } from '@/components/common/library/assigned/resultsClass';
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
  cancelImportHandoff,
  completeImportHandoff,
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
import type { AssignmentRowView } from '@/components/common/library/assignmentRowOpen';

export const FlashcardsWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const config = widget.config as FlashcardsConfig;
  const configRef = useRef(config);
  useLayoutEffect(() => {
    configRef.current = config;
  }, [config]);
  const { user } = useAuth();
  const { updateWidget } = useDashboard();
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

  const { classOf, setClass } = useResultsClass();
  const showResults = (
    assignment: FlashcardAssignment,
    resultsScreen: AssignmentRowView = 'monitor',
    classKey: string | null = null
  ): void => {
    setClass(assignment.id, classKey);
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
      updateWidget(widget.id, {
        config: {
          lastRosterIdsBySetId: nextRosterMap,
          ...(assignedOn ? { libraryTab: 'active' as const } : {}),
        },
      });
    },
    importHandoff,
    onImportClosed: () => {
      if (importHandoff) cancelImportHandoff(widget.id);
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
  const readOnly = inShare || onBoard;
  const presentSet: SubShareFlashcardSetView | null = inShare
    ? shared.set
    : onBoard
      ? (boardItem.item?.payload.set ?? null)
      : ownPresentSet;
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

  const showPresent = (set: FlashcardSet): void =>
    controller.whenComplete(set, () =>
      updateWidget(
        widget.id,
        {
          config: { ...config, view: 'present', presentSetId: set.id },
        },
        { pickItem: true }
      )
    );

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
              <MonitorClose
                kind="flashcards"
                run={openResults}
                title={openResults.setTitle || 'Untitled set'}
                accent={LIBRARY_HEADER_ACCENTS.flashcards}
                collections={FLASHCARD_CLASS_COLLECTIONS}
                lifecycle={controller.libraryProps.classLifecycle}
                onClosed={showLibrary}
              >
                <FlashcardResultsView
                  key={openResults.id}
                  assignment={openResults}
                  onBack={showLibrary}
                  syncPlcShare={controller.plcSharing.enabled}
                  onEnd={() =>
                    controller.assignmentsApi.endAssignment(openResults.id)
                  }
                  makeUpLifecycle={controller.libraryProps.classLifecycle}
                  screen={config.resultsScreen}
                  initialClass={classOf(openResults.id)}
                  monitorPrefs={config}
                  onUpdateMonitorPrefs={(updates) =>
                    updateWidget(widget.id, { config: updates })
                  }
                  onEditSettings={() =>
                    controller.setSettingsTarget(openResults)
                  }
                />
              </MonitorClose>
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
