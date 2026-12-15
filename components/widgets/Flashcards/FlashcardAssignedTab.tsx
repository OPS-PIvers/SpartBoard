import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import React from 'react';
import type { DocumentData } from 'firebase/firestore';
import type { ClassRoster, FlashcardAssignment } from '@/types';
import type { LibraryMenuAction } from '@/components/common/library/types';
import { useAuth } from '@/context/useAuth';
import { RunAssignedTab } from '@/components/common/library/assigned/RunAssignedTab';
import { flashcardSettings } from '@/components/common/library/assigned/assignmentSettings';
import { useQuizRuleGates } from '@/components/common/library/assignStepper/QuizRuleStepGates';
import {
  flashcardAssignedInput,
  flashcardAssignedResponse,
} from '@/utils/assignedAdapters';
import {
  FLASHCARD_CLASS_COLLECTIONS,
  type FlashcardLifecycle,
} from './utils/flashcardClassLifecycle';
import { flashcardAssignmentSubtitle } from './utils/flashcardAssignmentRow';

export interface FlashcardAssignedHandlers {
  onMonitor: (a: FlashcardAssignment) => void;
  onResults: (a: FlashcardAssignment) => void;
  onPublish: (a: FlashcardAssignment) => void;
  /** The row's other menu items (Settings, scores, Delete). */
  menu: (a: FlashcardAssignment) => LibraryMenuAction[];
}

interface FlashcardAssignedTabProps extends FlashcardAssignedHandlers {
  assignments: FlashcardAssignment[];
  loading: boolean;
  rosters: ClassRoster[];
  lifecycle: FlashcardLifecycle;
  /** Deletes without asking; resolves to how many failed. */
  onBulkDelete?: (assignments: FlashcardAssignment[]) => Promise<number>;
  /** Opens the publish dialog once for the picked closed rows. */
  onBulkPublish?: (
    assignments: FlashcardAssignment[]
  ) => void | Promise<boolean>;
}

const isCheck = (a: FlashcardAssignment) => a.kind === 'check';

const toResponses = (_a: FlashcardAssignment, docs: DocumentData[]) =>
  docs.map((d) =>
    flashcardAssignedResponse({
      classId: d.classId as string,
      submittedAt: d.submittedAt as number | undefined,
      score: d.score as number | undefined,
      total: d.total as number | undefined,
    })
  );

/** The Flashcards Assigned tab on the shared run tab (ASSIGNED_TAB.md slice 5). */
export const FlashcardAssignedTab: React.FC<FlashcardAssignedTabProps> = ({
  assignments,
  loading,
  rosters,
  lifecycle,
  onMonitor,
  onResults,
  onPublish,
  menu,
  onBulkDelete,
  onBulkPublish,
}) => {
  const { canAccessFeature } = useAuth();
  const gates = useQuizRuleGates();
  return (
    <RunAssignedTab<FlashcardAssignment>
      split={
        canAccessFeature('assignment-page')
          ? { kindLabel: 'Set', searchPlaceholder: 'Search sets' }
          : undefined
      }
      makeUp={
        canAccessFeature('assignment-page')
          ? { kind: 'flashcards', accent: LIBRARY_HEADER_ACCENTS.flashcards }
          : undefined
      }
      assignments={assignments}
      loading={loading}
      rosters={rosters}
      collections={FLASHCARD_CLASS_COLLECTIONS}
      lifecycle={lifecycle}
      tourWidgetType="flashcards"
      emptyTitle="Nothing assigned yet"
      emptySub="Assign a set from the Library."
      title={(a) => a.setTitle || 'Untitled set'}
      viewOnly={() => false}
      toInput={flashcardAssignedInput}
      responsesPath={(a) =>
        `flashcard_sessions/${a.sessionId || a.id}/progress`
      }
      toResponses={toResponses}
      onMonitor={onMonitor}
      onResults={onResults}
      onPublish={onPublish}
      fallbackPrimary={() => null}
      menu={menu}
      replacedMenuIds={[]}
      publishes={isCheck}
      submits={isCheck}
      footerLead={flashcardAssignmentSubtitle}
      settingsOf={(a) => flashcardSettings(a, gates)}
      onBulkDelete={onBulkDelete}
      onBulkPublish={onBulkPublish}
    />
  );
};
