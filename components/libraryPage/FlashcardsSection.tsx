// Library page > Flashcards: the widget's own set library; a set opens as a page.
import React, { useMemo, useState } from 'react';
import type { FlashcardAssignment, FlashcardSet } from '@/types';
import type { UseFoldersResult } from '@/hooks/useFolders';
import type { MonitorRosterPrefs } from '@/components/widgets/QuizWidget/components/monitor/rosterStyles';
import { useAuth } from '@/context/useAuth';
import { FlashcardLibrary } from '@/components/widgets/Flashcards/FlashcardLibrary';
import { FlashcardSetEditorModal } from '@/components/widgets/Flashcards/FlashcardSetEditorModal';
import { FlashcardResultsView } from '@/components/widgets/Flashcards/results';
import {
  makeFlashcardSet,
  useFlashcardLibraryController,
} from '@/components/widgets/Flashcards/useFlashcardLibraryController';
import {
  FlashcardPlayer,
  MemoryFlashcardAdapter,
} from '@/components/flashcards';
import { useLibraryPageItem } from './useLibraryPageItem';

/** Fixture lists for the dev page. */
export interface FlashcardsSectionSource {
  sets: FlashcardSet[];
  assignments: FlashcardAssignment[];
  folders: UseFoldersResult;
}

type OpenItem =
  | { kind: 'edit'; set: FlashcardSet }
  | { kind: 'present'; set: FlashcardSet }
  | {
      kind: 'results';
      assignmentId: string;
      screen: 'monitor' | 'results';
    };

const BACK_LABEL = 'Back to Flashcards';

const Page: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <div
    className="fixed inset-0 z-modal flex flex-col bg-white"
    role="dialog"
    aria-modal="true"
    aria-label={label}
  >
    {children}
  </div>
);

export const FlashcardsSection: React.FC<{
  source?: FlashcardsSectionSource;
}> = ({ source }) => {
  const { canAccessFeature } = useAuth();
  const [open, setOpen] = useLibraryPageItem<OpenItem>();
  const [monitorPrefs, setMonitorPrefs] = useState<MonitorRosterPrefs>({});
  const presentAdapter = useMemo(() => new MemoryFlashcardAdapter(), []);
  const controller = useFlashcardLibraryController({
    offline: !!source,
    onEdit: (set) => setOpen({ kind: 'edit', set }),
    onOpenResults: (assignment, screen) =>
      setOpen({ kind: 'results', assignmentId: assignment.id, screen }),
  });
  const library = source
    ? {
        ...controller.libraryProps,
        sets: source.sets,
        loading: false,
        error: null,
        folders: source.folders,
        assignments: source.assignments,
        assignmentsLoading: false,
      }
    : controller.libraryProps;

  const results =
    open?.kind === 'results'
      ? library.assignments.find((a) => a.id === open.assignmentId)
      : undefined;

  const page =
    open?.kind === 'edit' ? (
      <Page label={open.set.title || 'New set'}>
        <FlashcardSetEditorModal
          key={open.set.id}
          set={open.set}
          isNew={controller.isNewSet(open.set)}
          aiEnabled={controller.editorAiEnabled}
          onPersist={controller.persistSet}
          onClose={() => setOpen(null)}
          asPage={{ backLabel: BACK_LABEL }}
        />
      </Page>
    ) : open?.kind === 'present' ? (
      <Page label={open.set.title || 'Untitled set'}>
        <div
          className="min-h-0 flex-1 bg-slate-900"
          style={{ containerType: 'size' }}
        >
          <FlashcardPlayer
            key={open.set.id}
            cards={open.set.cards}
            termLanguage={open.set.termLanguage}
            definitionLanguage={open.set.definitionLanguage}
            adapter={presentAdapter}
            allowedModes={['flashcards']}
            theme="present"
            seed={`library:${open.set.id}`}
            onBack={() => setOpen(null)}
          />
        </div>
      </Page>
    ) : open?.kind === 'results' && results ? (
      <Page label={results.setTitle || 'Results'}>
        <div className="min-h-0 flex-1" style={{ containerType: 'size' }}>
          <FlashcardResultsView
            key={results.id}
            assignment={results}
            onBack={() => setOpen(null)}
            syncPlcShare={controller.plcSharing.enabled}
            onEnd={() => controller.assignmentsApi.endAssignment(results.id)}
            screen={open.screen}
            monitorPrefs={monitorPrefs}
            onUpdateMonitorPrefs={(updates) =>
              setMonitorPrefs((prev) => ({ ...prev, ...updates }))
            }
            onEditSettings={() => controller.setSettingsTarget(results)}
            onScreen={
              canAccessFeature('assignment-page')
                ? (screen) => setOpen({ ...open, screen })
                : undefined
            }
          />
        </div>
      </Page>
    ) : null;

  return (
    <>
      <div
        className="relative min-h-0 flex-1 md:m-4 md:overflow-hidden md:rounded-2xl md:border md:border-slate-200 md:shadow-xs"
        style={{ containerType: 'size' }}
      >
        <FlashcardLibrary
          {...library}
          libraryOnly
          tab="library"
          onTabChange={() => undefined}
          onNew={() => setOpen({ kind: 'edit', set: makeFlashcardSet() })}
          onPresent={(set) => setOpen({ kind: 'present', set })}
        />
      </div>
      {page}
      {controller.dialogs}
    </>
  );
};
