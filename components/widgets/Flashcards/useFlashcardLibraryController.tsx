import React, { useCallback, useMemo, useState } from 'react';
import { useBulkPublishRequest } from '@/hooks/useBulkPublishRequest';
import { canShowJoinCode } from '@/utils/anonymousJoin';
import { copyLinkWithToast } from '@/hooks/useCopyShortLink';
import { useClaudeReview } from '@/hooks/useClaudeReview';
import { deleteField, doc, setDoc, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  RESULTS_PROTECTION_DEFAULTS,
  type FlashcardAssignment,
  type FlashcardCard,
  type FlashcardSet,
  type Plc,
  type StudentOverride,
  type StudentTargetRef,
} from '@/types';
import { PublishScoresModal } from '@/components/common/library/PublishScoresModal';
import {
  assignmentCount,
  runBulkPublish,
  sharedVisibility,
} from '@/components/common/library/assigned/bulkPublish';
import { flashcardClassVisibility } from '@/utils/flashcardResultsVisibility';
import { logError } from '@/utils/logError';
import { db, functions } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useAssignPeriodAccess } from '@/hooks/useTeacherBellPeriods';
import { useDialog } from '@/context/useDialog';
import { plcSyncGroupId } from '@/hooks/usePlcFlashcards';
import {
  FlashcardStudySyncError,
  useFlashcardSets,
} from '@/hooks/useFlashcardSets';
import {
  FLASHCARD_SESSIONS_COLLECTION,
  useFlashcardAssignments,
  type FlashcardAssignmentSettingsPatch,
} from '@/hooks/useFlashcardAssignments';
import {
  buildSetAssignmentTargetsPayload,
  hasStudentPointers,
  payloadRequiresCall,
} from '@/utils/studentTargetRef';
import { buildMixedTargetsPayload } from '@/utils/assignTargets';
import { skippedTargetsToastMessage } from '@/utils/assignTargetingSkippedToast';
import {
  FlashcardAssignStepper,
  type FlashcardAssignExtras,
} from './FlashcardAssignStepper';
import { useFlashcardPlcSharing } from './useFlashcardPlcSharing';
import { FlashcardAssignmentSettingsModal } from './FlashcardAssignmentSettingsModal';
import {
  addToOpenAssignment,
  openInputsFor,
  withoutLiveClasses,
} from '@/utils/openAssignmentClasses';
import {
  rosterHasSsoClass,
  type FlashcardAssignSubmission,
} from './utils/flashcardAssign';
import { useFolders } from '@/hooks/useFolders';
import { useGooglePicker } from '@/hooks/useGooglePicker';
import { ImportWizard } from '@/components/common/library/importer';
import type { ImportHandoff } from '@/components/import/importHandoff';
import { attributionFor } from '@/components/import/attribution';
import {
  suggestDuplicateTitle,
  useLibraryDuplicate,
} from '@/components/common/library';
import { LIBRARY_ITEM_NOUNS } from '@/components/common/library/useLibraryDeleteConfirm';
import { useLibraryDelete } from '@/components/common/library/useLibraryDelete';
import { flashcardSetIncompleteReason } from './useFlashcardEditorState';
import { flashcardLifecycle } from './utils/flashcardClassLifecycle';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import {
  createFlashcardImportAdapter,
  type FlashcardImportData,
} from './adapters/flashcardImportAdapter';
import { flashcardAssignmentUrl } from '@/utils/staffAudience';
import { DriveSession } from '@/utils/driveRequest';
import { FlashcardShareModal } from '@/components/flashcards';
import type { FlashcardLibrary } from './FlashcardLibrary';
import { saveAssignedStandards } from '@/hooks/gradebook/useGradebookColumnWrites';

const SHEETS_API_URL = 'https://sheets.googleapis.com/v4/spreadsheets';

export const makeFlashcardSet = (cards: FlashcardCard[] = []): FlashcardSet => {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    title: '',
    description: '',
    termLanguage: 'en-US',
    definitionLanguage: 'en-US',
    cards,
    folderId: null,
    createdAt: now,
    updatedAt: now,
  };
};

// Mirrors functions/src/studentAssignmentTargets.ts input/result shapes.
interface SetAssignmentTargetsCallableInput {
  assignmentId: string;
  kind: 'flashcards';
  sessionId: string;
  add: StudentTargetRef[];
  remove: StudentTargetRef[];
  overridesBySourcedId: Record<string, StudentOverride | null>;
  excludedTargets?: StudentTargetRef[];
  window: {
    openAt?: number | null;
    closeAt?: number | null;
    dueAt?: number | null;
  };
  targetMode?: 'class' | 'students';
  studentTargetClassIds?: string[];
}
interface SetAssignmentTargetsCallableResult {
  written: number;
  removed: number;
  skipped: { ref: StudentTargetRef; reason: string }[];
  skippedExclusions?: { ref: StudentTargetRef; reason: string }[];
}

const extractSheetId = (url: string): string | null => {
  const match = url.match(/\/spreadsheets(?:\/u\/\d+)?\/d\/([a-zA-Z0-9_-]+)/);
  return match?.[1] ?? null;
};

type LibraryProps = React.ComponentProps<typeof FlashcardLibrary>;

interface Options {
  /** A substitute share: no teacher listeners open. */
  inShare?: boolean;
  /** Fixture lists on a dev page: no listeners, the caller supplies the lists. */
  offline?: boolean;
  /** Opens a set in the editor. */
  onEdit: (set: FlashcardSet) => void;
  /** Opens an assignment's monitor or Results screen. */
  onOpenResults: (
    assignment: FlashcardAssignment,
    screen: 'monitor' | 'results'
  ) => void;
  /** Classes picked last time for this set. */
  lastRosterIds?: (setId: string) => string[];
  /** After a successful assign; `assignedOn` says the Assigned tab is on. */
  onAssigned?: (
    set: FlashcardSet,
    rosterIds: string[],
    assignedOn: boolean
  ) => void;
  /** A page handed over by the import screen, for the widget. */
  importHandoff?: ImportHandoff | null;
  onImportClosed?: () => void;
  onImportSaved?: () => void;
}

/** The Flashcards library's data, actions and dialogs, shared by the widget and the Library page. */
export const useFlashcardLibraryController = ({
  inShare = false,
  offline = false,
  onEdit,
  onOpenResults,
  lastRosterIds,
  onAssigned,
  importHandoff,
  onImportClosed,
  onImportSaved,
}: Options) => {
  const {
    user,
    ensureGoogleScope,
    canAccessFeature,
    appSettings,
    updateAppSettings,
  } = useAuth();
  const joinCodeAllowed = canShowJoinCode(useAuth());
  const claudeReview = useClaudeReview('flashcard_sets');
  const { addToast, rosters, updateRoster } = useDashboard();
  const assignPeriodCtx = useAssignPeriodAccess(updateRoster);
  const { showConfirm } = useDialog();
  const { openPicker } = useGooglePicker();
  const listenUid = inShare || offline ? undefined : user?.uid;
  const flashcardSets = useFlashcardSets(listenUid);
  const assignmentsApi = useFlashcardAssignments(listenUid);
  const {
    assignments,
    loading: assignmentsLoading,
    createAssignment,
    endAssignment,
    reopenAssignment,
    deleteAssignment,
    publishScores,
    unpublishScores,
    updateAssignmentSettings,
    setPlcShare,
  } = assignmentsApi;
  const { setAssignmentTargets } = useSetAssignmentTargets();
  const uid = user?.uid;
  // ASSIGNED_TAB.md D21: the Assigned tab's class actions drive these whole-run writes.
  const classLifecycle = useMemo(
    () =>
      uid && !inShare
        ? flashcardLifecycle(uid, {
            endAssignment,
            reopenAssignment,
            setAssignmentTargets,
          })
        : undefined,
    [uid, inShare, endAssignment, reopenAssignment, setAssignmentTargets]
  );
  // ADR 0018: the assignment page design also turns on the Assigned tab (F2).
  const assignedOn =
    !!classLifecycle &&
    (canAccessFeature('assignment-page') || canAccessFeature('assigned-tab'));
  const openInputs = (setId: string) =>
    openInputsFor(
      assignments,
      rosters,
      (a) => a.setId === setId,
      (a) => a.status !== 'ended',
      { kindOf: (a) => a.kind }
    );
  const plcSharing = useFlashcardPlcSharing({
    enabled: !inShare && !offline,
    addToast,
    setPlcShare,
    linkCheck: (assignment, plc) =>
      updateDoc(
        doc(db, FLASHCARD_SESSIONS_COLLECTION, assignment.sessionId),
        plc
          ? {
              plcId: plc.id,
              syncGroupId: plcSyncGroupId(
                flashcardSets.sets.find((s) => s.id === assignment.setId),
                assignment.setId,
                plc.id
              ),
            }
          : { plcId: deleteField(), syncGroupId: deleteField() }
      ),
  });
  const folders = useFolders(listenUid, 'flashcards');
  const editSet = (set: FlashcardSet) => {
    claudeReview.markReviewed(set);
    flashcardSets.fillSpeakVoices(set);
    onEdit(set);
  };
  const [importOpen, setImportOpen] = useState(false);
  const closeImport = () => {
    onImportClosed?.();
    setImportOpen(false);
  };
  const [sharingSet, setSharingSet] = useState<FlashcardSet | null>(null);
  const [assigningSet, setAssigningSet] = useState<FlashcardSet | null>(null);
  const [publishTarget, setPublishTarget] =
    useState<FlashcardAssignment | null>(null);
  const [bulkPublishing, setBulkPublishing] = useState<
    FlashcardAssignment[] | null
  >(null);
  const bulkPublish = useBulkPublishRequest(setBulkPublishing);
  const [settingsTarget, setSettingsTarget] =
    useState<FlashcardAssignment | null>(null);

  const pickSheet = useCallback(async (): Promise<{ url: string } | null> => {
    const token = await ensureGoogleScope('drive.file', { interactive: true });
    if (!token) throw new Error('Google Drive access is required.');
    const picked = await openPicker({ mode: 'sheets', token });
    return picked
      ? { url: `https://docs.google.com/spreadsheets/d/${picked.id}/edit` }
      : null;
  }, [ensureGoogleScope, openPicker]);

  const loadSheet = useCallback(
    async (url: string): Promise<string[][]> => {
      const sheetId = extractSheetId(url);
      if (!sheetId) throw new Error('Choose a valid Google Sheet.');
      const token = await ensureGoogleScope('drive.file', {
        interactive: true,
      });
      if (!token) throw new Error('Google Drive access is required.');
      const response = await new DriveSession(token).request(
        `${SHEETS_API_URL}/${sheetId}/values/${encodeURIComponent('A:B')}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!response.ok) {
        if (response.status === 403) {
          throw new Error(
            'The selected Sheet could not be read. Choose it again to grant access.'
          );
        }
        if (response.status === 404) throw new Error('Google Sheet not found.');
        throw new Error(`Google Sheet import failed (${response.status}).`);
      }
      const payload = (await response.json()) as {
        values?: Array<Array<string | number | boolean | null>>;
      };
      return (payload.values ?? []).map((row) =>
        row.map((value) => (value === null ? '' : String(value)))
      );
    },
    [ensureGoogleScope]
  );

  const importSource = importHandoff?.source;
  const importedFrom = useMemo(
    () => attributionFor(importSource),
    [importSource]
  );
  const saveImportedSet = useCallback(
    async (
      { cards, termLanguage, definitionLanguage }: FlashcardImportData,
      title: string,
      fromInitialSource: boolean
    ): Promise<void> => {
      // Only cards read from the handed-over page carry its attribution.
      const imported = {
        ...makeFlashcardSet(cards),
        title: title.trim(),
        ...(termLanguage ? { termLanguage } : {}),
        ...(definitionLanguage ? { definitionLanguage } : {}),
        ...(importedFrom && fromInitialSource ? { importedFrom } : {}),
      };
      await flashcardSets.saveSet(imported);
    },
    [flashcardSets, importedFrom]
  );

  const importAdapter = useMemo(
    () =>
      createFlashcardImportAdapter({
        loadSheet,
        pickSheet,
        save: saveImportedSet,
        termOnly: true,
      }),
    [loadSheet, pickSheet, saveImportedSet]
  );

  const editorAiEnabled =
    canAccessFeature('gemini-functions') && canAccessFeature('flashcards-ai');
  const isNewSet = (set: FlashcardSet) =>
    !flashcardSets.sets.some((s) => s.id === set.id);

  // Autosave also refreshes share links and open assignments once the set is complete.
  const persistSet = async (
    set: FlashcardSet,
    { final }: { final: boolean }
  ): Promise<void> => {
    try {
      const rewritten = await flashcardSets.saveSet(set, {
        // Autosave never pushes a card whose definition may still be mid-typing.
        syncStudy: final || flashcardSetIncompleteReason(set) === null,
        // Checks are graded, so they take only the finished edit.
        syncChecks: final,
      });
      if (final && rewritten > 0) {
        addToast(
          `“${set.title}” saved. ${rewritten} open assignment${rewritten === 1 ? '' : 's'} updated.`,
          'success'
        );
      }
    } catch (error) {
      if (!(error instanceof FlashcardStudySyncError)) throw error;
      addToast(
        `“${set.title}” saved, but open assignments still show the old cards.`,
        'error'
      );
    }
  };

  const setDelete = useLibraryDelete<FlashcardSet>({
    noun: LIBRARY_ITEM_NOUNS.flashcards,
    titleOf: (set) => set.title,
    remove: (set) => flashcardSets.deleteSet(set.id),
    addToast,
  });

  const setDuplicate = useLibraryDuplicate<FlashcardSet>({
    duplicate: async (set) => {
      const now = Date.now();
      const {
        publicShareId: _share,
        plcOrigin: _plc,
        claudeReviewPendingAt: _review,
        ...rest
      } = set;
      const copy: FlashcardSet = {
        ...rest,
        id: crypto.randomUUID(),
        title: suggestDuplicateTitle(set.title || 'Untitled set'),
        createdAt: now,
        updatedAt: now,
      };
      await flashcardSets.saveSet(copy);
      return copy;
    },
    addToast,
    errorMessage: 'That set could not be duplicated.',
  });

  const handleAssign = (set: FlashcardSet): void => {
    if (set.cards.length === 0) {
      addToast('Add cards to this set before assigning it.', 'error');
      return;
    }
    const incomplete = flashcardSetIncompleteReason(set, { termOnly: true });
    if (incomplete) {
      addToast(`Not ready to use yet: ${incomplete}`, 'error');
      return;
    }
    if (!rosters.some(rosterHasSsoClass)) {
      addToast(
        'Assigned flashcards reach students who sign in with ClassLink. Import a ClassLink class in Classes first, or use Share link instead.',
        'error'
      );
      return;
    }
    claudeReview.whenReviewed(set, () => setAssigningSet(set));
  };

  const performAssign = async (
    {
      input,
      rosterIds,
      expandedTargeting,
      studentTargetClassIds,
    }: FlashcardAssignSubmission,
    extras?: FlashcardAssignExtras
  ): Promise<boolean> => {
    const { set } = input;
    const sharePlc = extras?.sharePlc;
    try {
      const sessionId = await createAssignment(
        sharePlc && input.kind === 'check' && input.audience !== 'staff'
          ? {
              ...input,
              plcLink: {
                plcId: sharePlc.id,
                syncGroupId: plcSyncGroupId(set, set.id, sharePlc.id),
              },
            }
          : input
      );
      const payload = studentTargetClassIds
        ? buildMixedTargetsPayload(undefined, {
            targeting: expandedTargeting,
            studentTargetClassIds,
          })
        : buildSetAssignmentTargetsPayload(undefined, expandedTargeting);
      if (payloadRequiresCall(payload)) {
        try {
          const callable = httpsCallable<
            SetAssignmentTargetsCallableInput,
            SetAssignmentTargetsCallableResult
          >(functions, 'setAssignmentTargetsV1');
          const res = await callable({
            assignmentId: sessionId,
            kind: 'flashcards',
            sessionId,
            ...payload,
          });
          const skippedCount = res.data.skipped?.length ?? 0;
          if (skippedCount > 0) {
            addToast(
              skippedTargetsToastMessage(
                skippedCount,
                res.data.skippedExclusions?.length ?? 0
              ),
              'error'
            );
            if (user?.uid) {
              await setDoc(
                doc(db, 'users', user.uid, 'flashcard_assignments', sessionId),
                { targetSkippedCount: skippedCount },
                { merge: true }
              );
            }
          }
        } catch (err) {
          console.warn(
            '[Flashcards] Failed to apply individual targeting:',
            err
          );
          addToast(
            'Could not apply individual targeting. Try editing the assignment again.',
            'error'
          );
        }
      }

      if (canAccessFeature('analysis'))
        saveAssignedStandards(
          user?.uid,
          'flashcards',
          sessionId,
          set.targets,
          (message) => addToast(message, 'error')
        );

      onAssigned?.(set, rosterIds, assignedOn);
      setAssigningSet(null);

      const url = flashcardAssignmentUrl(sessionId, input.audience);
      if (input.audience !== 'staff' && !joinCodeAllowed) {
        addToast(`“${set.title}” assigned.`, 'success');
      } else {
        await copyLinkWithToast(url, addToast, {
          success: `“${set.title}” assigned. ${input.audience === 'staff' ? 'Link' : 'Student link'} copied.`,
          failure: `“${set.title}” assigned.`,
          failureType: 'success',
        });
      }
      if (
        sharePlc &&
        !(await plcSharing.shareNewAssignmentResults(
          {
            id: sessionId,
            sessionId,
            setId: set.id,
            setTitle: set.title,
            periodNames: input.periodNames,
            kind: input.kind,
            audience: input.audience,
          },
          sharePlc
        ))
      ) {
        addToast(
          `Assigned, but the results could not be shared with ${sharePlc.name}.`,
          'error'
        );
      }
      return true;
    } catch (error) {
      addToast(
        error instanceof Error
          ? error.message
          : 'Flashcard set could not be assigned.',
        'error'
      );
      return false;
    }
  };

  const runAssignmentAction = async (
    action: () => Promise<void>,
    success: string,
    failure: string
  ): Promise<void> => {
    try {
      await action();
      addToast(success, 'success');
    } catch (error) {
      addToast(error instanceof Error ? error.message : failure, 'error');
    }
  };

  const handleAssignmentEnd = async (
    assignment: FlashcardAssignment
  ): Promise<void> => {
    const confirmed = await showConfirm(
      `End “${assignment.setTitle}”? Students lose access and their work is kept.`,
      {
        title: 'End assignment',
        variant: 'warning',
        confirmLabel: 'End assignment',
      }
    );
    if (!confirmed) return;
    await runAssignmentAction(
      () => endAssignment(assignment.id),
      `“${assignment.setTitle}” ended.`,
      'Assignment could not be ended.'
    );
  };

  const handleAssignmentDelete = async (
    assignment: FlashcardAssignment
  ): Promise<void> => {
    const confirmed = await showConfirm(
      `Delete “${assignment.setTitle}”? Student progress for it is deleted too. The set itself is kept.`,
      {
        title: 'Delete assignment',
        variant: 'danger',
        confirmLabel: 'Delete',
      }
    );
    if (!confirmed) return;
    if (
      assignment.plcShare &&
      !(await plcSharing.stopSharingResults(assignment)) &&
      !(await showConfirm(
        'The results shared with your PLC could not be removed. Delete the assignment anyway?',
        {
          title: 'Delete assignment',
          variant: 'danger',
          confirmLabel: 'Delete',
        }
      ))
    ) {
      return;
    }
    await runAssignmentAction(
      () => deleteAssignment(assignment.id),
      `“${assignment.setTitle}” deleted.`,
      'Assignment could not be deleted.'
    );
  };

  // Already confirmed; a PLC share that can't be stopped keeps its assignment.
  const handleAssignmentDeleteMany = async (
    list: FlashcardAssignment[]
  ): Promise<number> => {
    const results = await Promise.allSettled(
      list.map(async (a) => {
        if (a.plcShare && !(await plcSharing.stopSharingResults(a)))
          throw new Error('PLC results could not be removed.');
        await deleteAssignment(a.id);
      })
    );
    return results.filter((r) => r.status === 'rejected').length;
  };

  const handleSaveSettings = async (
    patch: FlashcardAssignmentSettingsPatch
  ): Promise<void> => {
    const target = settingsTarget;
    if (!target) return;
    try {
      await updateAssignmentSettings(target.id, patch);
      // Accommodated and skipped students read the window off their own pointer doc.
      const window: SetAssignmentTargetsCallableInput['window'] = {};
      if ('openAt' in patch) window.openAt = patch.openAt ?? null;
      if ('closeAt' in patch) window.closeAt = patch.closeAt ?? null;
      if ('dueAt' in patch) window.dueAt = patch.dueAt ?? null;
      if (Object.keys(window).length > 0 && hasStudentPointers(target)) {
        await httpsCallable<
          SetAssignmentTargetsCallableInput,
          SetAssignmentTargetsCallableResult
        >(
          functions,
          'setAssignmentTargetsV1'
        )({
          assignmentId: target.id,
          kind: 'flashcards',
          sessionId: target.sessionId,
          targetMode: target.targetMode,
          add: [],
          remove: [],
          overridesBySourcedId: {},
          window,
        });
      }
      addToast('Assignment settings saved.', 'success');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to save settings',
        'error'
      );
      throw err;
    }
  };

  const handleUnpublishScores = async (
    assignment: FlashcardAssignment
  ): Promise<void> => {
    const ok = await showConfirm(
      'Students will no longer be able to see their scores or responses. You can republish anytime.',
      {
        title: 'Unpublish scores',
        variant: 'danger',
        confirmLabel: 'Unpublish',
      }
    );
    if (!ok) return;
    await runAssignmentAction(
      () => unpublishScores(assignment.id),
      'Scores unpublished.',
      'Failed to unpublish scores'
    );
  };

  /** Every FlashcardLibrary prop except the tab and the New, Present and folder-owner ones. */
  const libraryProps = {
    userId: inShare ? undefined : user?.uid,
    sets: flashcardSets.sets,
    loading: flashcardSets.loading,
    error: flashcardSets.error,
    folders,
    onImport: () => setImportOpen(true),
    onEdit: editSet,
    badgesFor: (set: FlashcardSet) => {
      const review = claudeReview.badge(set, () => editSet(set));
      return review ? [review] : [];
    },
    onShare: setSharingSet,
    onAssign: handleAssign,
    onDelete: (set: FlashcardSet) => void setDelete.deleteOne(set),
    onDuplicate: inShare
      ? undefined
      : (set: FlashcardSet) => void setDuplicate.duplicate(set),
    isDuplicating: setDuplicate.isDuplicating,
    folderDeleteActions: setDelete.folderActions(flashcardSets.sets),
    assignments,
    assignmentsLoading,
    onAssignmentResults: (a: FlashcardAssignment) =>
      onOpenResults(a, 'results'),
    onAssignmentMonitor: (a: FlashcardAssignment) =>
      onOpenResults(a, 'monitor'),
    onAssignmentSettings: setSettingsTarget,
    onBulkDelete: setDelete.deleteMany,
    classLifecycle: assignedOn ? classLifecycle : undefined,
    rosters,
    onAssignmentPublishScores: setPublishTarget,
    onAssignmentPublishMany: bulkPublish.request,
    onAssignmentUnpublishScores: (a: FlashcardAssignment) =>
      void handleUnpublishScores(a),
    onAssignmentEnd: (a: FlashcardAssignment) => void handleAssignmentEnd(a),
    onAssignmentReopen: (a: FlashcardAssignment) =>
      void runAssignmentAction(
        () => reopenAssignment(a.id),
        `“${a.setTitle}” reopened.`,
        'Assignment could not be reopened.'
      ),
    onError: (message: string) => addToast(message, 'error'),
    onAssignmentDelete: (a: FlashcardAssignment) =>
      void handleAssignmentDelete(a),
    onAssignmentDeleteMany: handleAssignmentDeleteMany,
    onShareWithPlc: plcSharing.enabled ? plcSharing.shareSet : undefined,
    folderPlcShare: plcSharing.enabled
      ? {
          plcs: plcSharing.editablePlcs,
          shareOne: (set: FlashcardSet, plc: Plc) =>
            plcSharing.writeSet(set, plc, false),
          updateOne: (set: FlashcardSet, plc: Plc) =>
            plcSharing.writeSet(set, plc, true),
        }
      : undefined,
    onAssignmentStopSharingWithPlc: plcSharing.enabled
      ? (a: FlashcardAssignment) => void plcSharing.stopSharingResults(a)
      : undefined,
  } satisfies Partial<LibraryProps>;

  const dialogs = (
    <>
      <ImportWizard
        key={importHandoff?.id ?? 'import'}
        isOpen={importOpen || importHandoff?.target === 'flashcards'}
        onClose={closeImport}
        adapter={importAdapter}
        initialSource={importHandoff?.source}
        onSaved={(title) => {
          addToast(`“${title}” imported.`, 'success');
          onImportSaved?.();
          setImportOpen(false);
        }}
      />

      <FlashcardShareModal
        isOpen={sharingSet !== null}
        set={sharingSet}
        onClose={() => setSharingSet(null)}
        onPublish={flashcardSets.publishSet}
        onRevoke={flashcardSets.revokeShare}
        onNotice={addToast}
      />

      {publishTarget && (
        <PublishScoresModal
          assignmentTitle={publishTarget.setTitle || 'Untitled set'}
          currentVisibility={flashcardClassVisibility(
            publishTarget.scoreVisibility
          )}
          showProtection
          initialProtection={
            appSettings?.lastResultsProtection ?? RESULTS_PROTECTION_DEFAULTS
          }
          onClose={() => setPublishTarget(null)}
          onConfirm={async (visibility, protection) => {
            const target = publishTarget;
            if (visibility === 'none') {
              await runAssignmentAction(
                () => unpublishScores(target.id),
                'Scores unpublished.',
                'Failed to unpublish scores'
              );
              setPublishTarget(null);
              return;
            }
            await runAssignmentAction(
              () => publishScores(target.id, visibility, protection),
              'Scores published.',
              'Scores could not be published.'
            );
            setPublishTarget(null);
            if (protection) {
              try {
                await updateAppSettings({ lastResultsProtection: protection });
              } catch (err) {
                logError('Flashcards.updateAppSettings.lastProtection', err);
              }
            }
          }}
        />
      )}

      {bulkPublishing && (
        <PublishScoresModal
          assignmentTitle={assignmentCount(bulkPublishing.length)}
          currentVisibility={flashcardClassVisibility(
            sharedVisibility(bulkPublishing)
          )}
          showProtection
          initialProtection={
            appSettings?.lastResultsProtection ?? RESULTS_PROTECTION_DEFAULTS
          }
          onClose={() => bulkPublish.settle(false)}
          onConfirm={async (visibility, protection) => {
            const ok = await runBulkPublish({
              targets: bulkPublishing,
              unpublish: visibility === 'none',
              publishOne: async (t) => {
                if (visibility === 'none') await unpublishScores(t.id);
                else await publishScores(t.id, visibility, protection);
                return true;
              },
              addToast,
              logKey: 'Flashcards.bulkPublishScores',
            });
            bulkPublish.settle(true);
            if (ok > 0 && protection && visibility !== 'none') {
              try {
                await updateAppSettings({ lastResultsProtection: protection });
              } catch (err) {
                logError('Flashcards.updateAppSettings.lastProtection', err);
              }
            }
          }}
        />
      )}

      {settingsTarget && (
        <FlashcardAssignmentSettingsModal
          key={settingsTarget.id}
          assignment={settingsTarget}
          rosters={rosters}
          plcs={plcSharing.enabled ? plcSharing.editablePlcs : []}
          onClose={() => setSettingsTarget(null)}
          onSave={handleSaveSettings}
          onShareResults={
            plcSharing.enabled && plcSharing.editablePlcs.length > 0
              ? () => {
                  plcSharing.shareResults(settingsTarget);
                  setSettingsTarget(null);
                }
              : undefined
          }
          onStopSharing={
            plcSharing.enabled
              ? async () => {
                  if (await plcSharing.stopSharingResults(settingsTarget))
                    setSettingsTarget(null);
                }
              : undefined
          }
        />
      )}

      {plcSharing.modal}

      {assigningSet && (
        <FlashcardAssignStepper
          key={assigningSet.id}
          isOpen
          set={assigningSet}
          rosters={rosters}
          initialRosterIds={withoutLiveClasses(
            lastRosterIds?.(assigningSet.id) ?? [],
            openInputs(assigningSet.id),
            'study'
          )}
          onClose={() => setAssigningSet(null)}
          onAssign={performAssign}
          periodAccess={assignPeriodCtx}
          plcs={plcSharing.enabled ? plcSharing.editablePlcs : []}
          openAssignments={openInputs(assigningSet.id)}
          onAddToOpen={async (assignmentId: string, addRosterIds: string[]) => {
            const added = await addToOpenAssignment({
              assignments,
              assignmentId,
              rosters,
              addRosterIds,
              save: (a, classEdit) =>
                updateAssignmentSettings(a.id, { classEdit }),
              toast: addToast,
            });
            if (added) setAssigningSet(null);
          }}
        />
      )}
    </>
  );

  return {
    flashcardSets,
    assignmentsApi,
    plcSharing,
    editorAiEnabled,
    isNewSet,
    persistSet,
    setSettingsTarget,
    libraryProps,
    dialogs,
  };
};
