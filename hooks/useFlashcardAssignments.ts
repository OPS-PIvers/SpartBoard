import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { useCallback, useContext, useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { withVerifiedClassesRetry } from '@/utils/verifiedClassesRefresh';
import { AuthContext } from '@/context/AuthContextValue';
import { speakAdminConfigFor } from '@/hooks/useFlashcardSets';
import {
  buildSpeakStamp,
  withSpeakChoice,
  speakCardsFor,
} from '@/components/widgets/Flashcards/utils/flashcardAssign';
import { attachSpeakReferences } from '@/components/widgets/Flashcards/speak/lookupSpeakReferences';
import { speakLanguageOf } from '@/config/pronunciationGroups';
import { isSpeakableCard } from '@/utils/flashcardSchedule';
import { readAllDocsPaged } from '@/utils/firestorePaging';
import {
  externalClassIds,
  stageAssignmentClassEdit,
  type AssignmentClassEdit,
} from '@/utils/assignmentClassEdit';
import {
  batchUpdateWithPaths,
  periodAccessWrites,
} from '@/utils/periodAccessWrites';
import type { PeriodAccessWindowEdits } from '@/utils/assignAvailability';
import type { WorkKind } from '@/utils/gradebook/gradebookCore';
import { audienceSessionFields } from '@/utils/staffAudience';
import { endSessionPatch } from '@/utils/sessionLifecycle';
import {
  FC_CONTENT_COLLECTION,
  FC_CONTENT_DOC,
  type FlashcardSessionContent,
} from '@/utils/flashcardSessionContent';
import type {
  AudienceSessionFields,
  FlashcardSpeakChoice,
  FlashcardStudySettings,
  FlashcardAssignment,
  FlashcardAssignmentKind,
  FlashcardCardSelection,
  FlashcardCheckRules,
  FlashcardMasteryThreshold,
  FlashcardMode,
  FlashcardModeSettings,
  FlashcardPublishedVisibility,
  FlashcardSession,
  FlashcardSet,
  ResultsProtection,
  StudentOverride,
} from '@/types';

export const FLASHCARD_ASSIGNMENTS_COLLECTION = 'flashcard_assignments';
export const FLASHCARD_SESSIONS_COLLECTION = 'flashcard_sessions';
export const FLASHCARD_PROGRESS_SUBCOLLECTION = 'progress';

export interface CreateFlashcardAssignmentInput extends AudienceSessionFields {
  set: FlashcardSet;
  kind: FlashcardAssignmentKind;
  checkMode?: FlashcardMode;
  lockedSettings?: FlashcardModeSettings;
  masteryThreshold?: FlashcardMasteryThreshold;
  scoreVisibility?: FlashcardPublishedVisibility;
  classIds: string[];
  periodNames: string[];
  rosterIds: string[];
  targetGroupIds?: string[];
  overridesBySourcedId?: Record<string, StudentOverride>;
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
  /** Per-class due dates by roster id, kept for Edit schedule. */
  dueAtByRosterId?: Record<string, number>;
  /** The same dates by class id, for students and the gradebook. */
  dueAtByClassId?: Record<string, number>;
  /** Submissions Enabled or Study Resource; absent keeps the kind default. */
  workKind?: WorkKind;
  /** Per-period gate; the cards then move to `content/cards` and no shared window is kept. */
  periodGate?: Pick<FlashcardSession, 'accessMode' | 'periodAccess'>;
  /** Study only: students can't change the stamped Speak settings (§4.3). */
  speakLocked?: boolean;
  /** Study only: Speak is hidden for this assignment and stays hidden on set saves. */
  speakOff?: boolean;
  /** Speak rules picked when assigning, used instead of the set's. */
  speakChoice?: FlashcardSpeakChoice;
  /** Study only: the starting settings, locked or not. */
  studySettings?: FlashcardStudySettings;
  /** Check only: how `set.cards` was narrowed (already applied to the cards). */
  cardSelection?: FlashcardCardSelection;
  /** Check only: attempts, time limit, shuffle, integrity, What students see. */
  rules?: FlashcardCheckRules;
  /** Check only: the PLC its results pool into. */
  plcLink?: { plcId: string; syncGroupId: string };
}

/** What the Settings modal changes on a launched assignment; absent keys stay as they are. */
export interface FlashcardAssignmentSettingsPatch {
  classEdit?: AssignmentClassEdit;
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
  /** Per-class due dates by roster id; undefined clears them. */
  dueAtByRosterId?: Record<string, number>;
  /** The same dates by class id for the session; undefined clears them. */
  dueAtByClassId?: Record<string, number>;
  /** Window changes per `periodAccess` row key, written to both docs. */
  periodAccessEdits?: PeriodAccessWindowEdits;
  rules?: FlashcardCheckRules;
  scoreVisibility?: FlashcardPublishedVisibility;
}

export interface UseFlashcardAssignmentsResult {
  assignments: FlashcardAssignment[];
  loading: boolean;
  error: string | null;
  /** Writes the session and teacher assignment docs atomically; returns the session id. */
  createAssignment: (input: CreateFlashcardAssignmentInput) => Promise<string>;
  endAssignment: (assignmentId: string) => Promise<void>;
  /** Reopens an ended assignment; its close date still applies. */
  reopenAssignment: (assignmentId: string) => Promise<void>;
  /** Deletes progress docs, then the session and assignment docs. */
  deleteAssignment: (assignmentId: string) => Promise<void>;
  /** Releases Check scores to students at the chosen level of detail. */
  publishScores: (
    assignmentId: string,
    visibility: Exclude<FlashcardPublishedVisibility, 'none'>,
    protection?: ResultsProtection
  ) => Promise<void>;
  /** Hides released Check scores again. */
  unpublishScores: (assignmentId: string) => Promise<void>;
  /** Saves the Settings modal's edits to the session and assignment docs in one batch. */
  updateAssignmentSettings: (
    assignmentId: string,
    patch: FlashcardAssignmentSettingsPatch
  ) => Promise<void>;
  /** Records (or clears) which PLC this assignment's results are shared with. */
  setPlcShare: (
    assignmentId: string,
    plcShare: FlashcardAssignment['plcShare']
  ) => Promise<void>;
}

const nonEmptyStrings = (values: string[] | undefined): string[] =>
  (values ?? []).filter((v): v is string => typeof v === 'string' && !!v);

export const useFlashcardAssignments = (
  userId: string | undefined
): UseFlashcardAssignmentsResult => {
  const [assignments, setAssignments] = useState<FlashcardAssignment[]>([]);
  const [loading, setLoading] = useState<boolean>(!!userId);
  const [error, setError] = useState<string | null>(null);
  const auth = useContext(AuthContext);
  const canSpeak = auth?.canAccessFeature('flashcards-speak') ?? false;

  // Reset during render when the signed-in user changes.
  const [prevUserId, setPrevUserId] = useState(userId);
  if (userId !== prevUserId) {
    setPrevUserId(userId);
    if (!userId) {
      setAssignments([]);
      setLoading(false);
      setError(null);
    } else {
      setLoading(true);
    }
  }

  useEffect(() => {
    if (!userId) return;
    const q = query(
      collection(db, 'users', userId, FLASHCARD_ASSIGNMENTS_COLLECTION),
      orderBy('createdAt', 'desc')
    );
    return onSnapshot(
      q,
      (snap) => {
        setAssignments(
          snap.docs.map(
            (d) => ({ ...d.data(), id: d.id }) as FlashcardAssignment
          )
        );
        setError(null);
        setLoading(false);
      },
      (err) => {
        console.error('[useFlashcardAssignments] Firestore error:', err);
        setError('Failed to load flashcard assignments');
        setLoading(false);
      }
    );
  }, [userId]);

  const createAssignment = useCallback<
    UseFlashcardAssignmentsResult['createAssignment']
  >(
    async (input) => {
      if (!userId) throw new Error('Not authenticated');
      if (!input.set.cards || input.set.cards.length === 0) {
        throw new Error('Cannot assign a flashcard set with no cards');
      }
      const id = crypto.randomUUID();
      const now = Date.now();
      const isCheck = input.kind === 'check';
      const classIds = nonEmptyStrings(input.classIds);
      const periodNames = nonEmptyStrings(input.periodNames);
      const rosterIds = nonEmptyStrings(input.rosterIds);
      const periodGate = input.periodGate?.periodAccess
        ? {
            accessMode: input.periodGate.accessMode,
            periodAccess: input.periodGate.periodAccess,
          }
        : null;
      // Per-period sessions carry each period's window instead of a shared one.
      const windows = {
        ...(input.openAt != null && !periodGate
          ? { openAt: input.openAt }
          : {}),
        ...(input.closeAt != null && !periodGate
          ? { closeAt: input.closeAt }
          : {}),
        ...(input.dueAt != null ? { dueAt: input.dueAt } : {}),
      };
      const perClassDue =
        input.dueAtByClassId && Object.keys(input.dueAtByClassId).length > 0
          ? { dueAtByClassId: input.dueAtByClassId }
          : {};
      const perRosterDue =
        input.dueAtByRosterId && Object.keys(input.dueAtByRosterId).length > 0
          ? { dueAtByRosterId: input.dueAtByRosterId }
          : {};
      const checkMode =
        isCheck && input.checkMode ? input.checkMode : undefined;
      const scoreVisibility =
        isCheck && input.scoreVisibility ? input.scoreVisibility : undefined;
      // A Check carries a stamp only in Speak mode, locked so students use the teacher's settings.
      const speakCheck = isCheck && checkMode === 'speak';
      const speakOff = !isCheck && input.speakOff === true;
      const adminConfig =
        (isCheck && !speakCheck) || speakOff
          ? null
          : await speakAdminConfigFor(input.set, canSpeak);
      const speakChoice = adminConfig ? input.speakChoice : undefined;
      const speak = adminConfig
        ? buildSpeakStamp(
            withSpeakChoice(input.set, speakChoice),
            true,
            adminConfig,
            speakCheck || input.speakLocked === true
          )
        : undefined;
      if (speakCheck && !speak) {
        throw new Error(
          'Speak mode is unavailable. Speak is not set up for this language.'
        );
      }
      const cardSelection =
        isCheck && input.cardSelection && input.cardSelection.mode !== 'all'
          ? input.cardSelection
          : undefined;
      const rules = isCheck && input.rules ? input.rules : undefined;
      const plcLink = isCheck ? input.plcLink : undefined;
      const language = speakLanguageOf(input.set.termLanguage);
      // A Speak check prepares any card that has no pronunciation yet.
      const prepared =
        speakCheck && speak && language
          ? await attachSpeakReferences(
              input.set.cards,
              language,
              speak.dialects,
              {}
            )
          : input.set.cards;
      if (speakCheck && !prepared.some(isSpeakableCard)) {
        throw new Error(
          'Speak mode is unavailable. These cards could not be set up for Speak. Try again in a minute.'
        );
      }
      const cards = speakCardsFor(prepared, speak);

      const session: FlashcardSession = {
        id,
        teacherUid: userId,
        setId: input.set.id,
        title: input.set.title,
        kind: input.kind,
        ...(checkMode ? { checkMode } : {}),
        ...(isCheck && input.lockedSettings
          ? { lockedSettings: input.lockedSettings }
          : {}),
        ...(isCheck && input.masteryThreshold !== undefined
          ? { masteryThreshold: input.masteryThreshold }
          : {}),
        ...(scoreVisibility ? { scoreVisibility } : {}),
        termLanguage: input.set.termLanguage,
        definitionLanguage: input.set.definitionLanguage,
        cards: periodGate ? [] : cards,
        ...(periodGate ? { cardsInContent: true, ...periodGate } : {}),
        ...(speak ? { speak } : {}),
        ...(speakOff ? { speakOff: true as const } : {}),
        ...(!isCheck ? { missedCards: true as const } : {}),
        ...(speak && speakChoice ? { speakChoice } : {}),
        ...(!isCheck && input.studySettings
          ? { studySettings: input.studySettings }
          : {}),
        ...(cardSelection ? { cardSelection } : {}),
        ...(rules ? { rules } : {}),
        ...(plcLink
          ? { plcId: plcLink.plcId, syncGroupId: plcLink.syncGroupId }
          : {}),
        classIds,
        classId: classIds[0] ?? '',
        ...(periodNames.length > 0 ? { periodNames } : {}),
        status: 'active',
        ...windows,
        ...perClassDue,
        ...(input.workKind ? { workKind: input.workKind } : {}),
        ...audienceSessionFields(input.audience),
        createdAt: now,
      };

      const assignment: FlashcardAssignment = {
        id,
        sessionId: id,
        setId: input.set.id,
        setTitle: input.set.title,
        teacherUid: userId,
        kind: input.kind,
        ...(checkMode ? { checkMode } : {}),
        status: 'active',
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        rosterIds,
        classIds,
        periodNames,
        ...(scoreVisibility ? { scoreVisibility } : {}),
        ...(cardSelection ? { cardSelection } : {}),
        ...(rules ? { rules } : {}),
        ...(input.targetGroupIds && input.targetGroupIds.length > 0
          ? { targetGroupIds: input.targetGroupIds }
          : {}),
        ...(input.overridesBySourcedId &&
        Object.keys(input.overridesBySourcedId).length > 0
          ? { overridesBySourcedId: input.overridesBySourcedId }
          : {}),
        ...windows,
        ...perRosterDue,
        ...(periodGate ?? {}),
        ...audienceSessionFields(input.audience),
      };

      const district = await sessionDistrictStamp();
      await withVerifiedClassesRetry(userId, classIds.length > 0, () => {
        const batch = writeBatch(db);
        batch.set(doc(db, FLASHCARD_SESSIONS_COLLECTION, id), {
          ...session,
          ...district,
        });
        if (periodGate) {
          // Same batch: the content rule checks the session's teacher via getAfter.
          const content: FlashcardSessionContent = { cards };
          batch.set(
            doc(
              db,
              FLASHCARD_SESSIONS_COLLECTION,
              id,
              FC_CONTENT_COLLECTION,
              FC_CONTENT_DOC
            ),
            content
          );
        }
        batch.set(
          doc(db, 'users', userId, FLASHCARD_ASSIGNMENTS_COLLECTION, id),
          assignment
        );
        return batch.commit();
      });
      return id;
    },
    [canSpeak, userId]
  );

  const endAssignment = useCallback<
    UseFlashcardAssignmentsResult['endAssignment']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');
      const now = Date.now();
      const patch = { status: 'ended', endedAt: now, updatedAt: now };
      const batch = writeBatch(db);
      batch.update(
        doc(
          db,
          'users',
          userId,
          FLASHCARD_ASSIGNMENTS_COLLECTION,
          assignmentId
        ),
        patch
      );
      batch.update(
        doc(db, FLASHCARD_SESSIONS_COLLECTION, assignmentId),
        endSessionPatch('flashcards', now)
      );
      await batch.commit();
    },
    [userId]
  );

  const reopenAssignment = useCallback<
    UseFlashcardAssignmentsResult['reopenAssignment']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');
      const patch = {
        status: 'active',
        endedAt: deleteField(),
        updatedAt: Date.now(),
      };
      const batch = writeBatch(db);
      batch.update(
        doc(
          db,
          'users',
          userId,
          FLASHCARD_ASSIGNMENTS_COLLECTION,
          assignmentId
        ),
        patch
      );
      batch.update(doc(db, FLASHCARD_SESSIONS_COLLECTION, assignmentId), patch);
      await batch.commit();
    },
    [userId]
  );

  const deleteAssignment = useCallback<
    UseFlashcardAssignmentsResult['deleteAssignment']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');
      // Progress rules read the session doc, so progress goes first.
      const progressDocs = await readAllDocsPaged(
        collection(
          db,
          FLASHCARD_SESSIONS_COLLECTION,
          assignmentId,
          FLASHCARD_PROGRESS_SUBCOLLECTION
        )
      );
      const BATCH_LIMIT = 500;
      for (let i = 0; i < progressDocs.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db);
        progressDocs
          .slice(i, i + BATCH_LIMIT)
          .forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      // Its own write, and it must land first: once the session goes, no rule can reach it.
      const sessionSnap = await getDoc(
        doc(db, FLASHCARD_SESSIONS_COLLECTION, assignmentId)
      );
      if (sessionSnap.data()?.cardsInContent === true) {
        await deleteDoc(
          doc(
            db,
            FLASHCARD_SESSIONS_COLLECTION,
            assignmentId,
            FC_CONTENT_COLLECTION,
            FC_CONTENT_DOC
          )
        );
      }
      const finalBatch = writeBatch(db);
      finalBatch.delete(doc(db, FLASHCARD_SESSIONS_COLLECTION, assignmentId));
      finalBatch.delete(
        doc(db, 'users', userId, FLASHCARD_ASSIGNMENTS_COLLECTION, assignmentId)
      );
      await finalBatch.commit();
    },
    [userId]
  );

  // Both docs carry the pair so the library card and the student route agree.
  const writeScorePatch = useCallback(
    async (assignmentId: string, patch: Record<string, unknown>) => {
      if (!userId) throw new Error('Not authenticated');
      const batch = writeBatch(db);
      batch.update(
        doc(
          db,
          'users',
          userId,
          FLASHCARD_ASSIGNMENTS_COLLECTION,
          assignmentId
        ),
        { ...patch, updatedAt: Date.now() }
      );
      batch.update(doc(db, FLASHCARD_SESSIONS_COLLECTION, assignmentId), patch);
      await batch.commit();
    },
    [userId]
  );

  const publishScores = useCallback<
    UseFlashcardAssignmentsResult['publishScores']
  >(
    (assignmentId, visibility, protection) =>
      writeScorePatch(assignmentId, {
        scoreVisibility: visibility,
        scorePublishedAt: Date.now(),
        ...(protection ? { protection } : {}),
      }),
    [writeScorePatch]
  );

  const unpublishScores = useCallback<
    UseFlashcardAssignmentsResult['unpublishScores']
  >(
    (assignmentId) =>
      writeScorePatch(assignmentId, {
        scoreVisibility: 'none',
        scorePublishedAt: deleteField(),
      }),
    [writeScorePatch]
  );

  const updateAssignmentSettings = useCallback<
    UseFlashcardAssignmentsResult['updateAssignmentSettings']
  >(
    async (assignmentId, patch) => {
      if (!userId) throw new Error('Not authenticated');
      const now = Date.now();
      const assignmentRef = doc(
        db,
        'users',
        userId,
        FLASHCARD_ASSIGNMENTS_COLLECTION,
        assignmentId
      );
      const sessionRef = doc(db, FLASHCARD_SESSIONS_COLLECTION, assignmentId);
      const session = (await getDoc(sessionRef)).data() as
        FlashcardSession | undefined;
      if (!session) throw new Error('Assignment session not found');
      const { classEdit } = patch;
      const commitEdit = () => {
        const batch = writeBatch(db);
        if (classEdit) {
          stageAssignmentClassEdit(batch, {
            assignmentRef,
            sessionRef,
            keepClassIds: externalClassIds(session.classIds),
            currentSession: session,
            edit: classEdit,
            now,
            assignmentPeriodNames: true,
            sessionFields: ['classId', 'periodNames'],
          });
        }
        // A row the class edit removes must not come back as a partial row.
        const removedRows = new Set(
          Object.entries(classEdit?.periodAccessRows ?? {})
            .filter(([, row]) => row === null)
            .map(([key]) => key)
        );
        const edits = Object.fromEntries(
          Object.entries(patch.periodAccessEdits ?? {}).filter(
            ([key]) => !removedRows.has(key)
          )
        );
        const rowWrites = periodAccessWrites(undefined, edits);
        const shared: Record<string, unknown> = {};
        for (const key of ['openAt', 'closeAt', 'dueAt'] as const) {
          if (key in patch) shared[key] = patch[key] ?? null;
        }
        if (patch.rules) shared.rules = patch.rules;
        const assignmentOnly: Record<string, unknown> = classEdit
          ? { classIds: classEdit.classIds }
          : {};
        if ('dueAtByRosterId' in patch)
          assignmentOnly.dueAtByRosterId =
            patch.dueAtByRosterId ?? deleteField();
        if (patch.scoreVisibility)
          shared.scoreVisibility = patch.scoreVisibility;
        const sessionPatch: Record<string, unknown> = { ...shared };
        if ('dueAtByClassId' in patch)
          sessionPatch.dueAtByClassId = patch.dueAtByClassId ?? deleteField();
        // Shuffle rides lockedSettings too, which is what the student page reads today.
        if (patch.rules && session.lockedSettings) {
          sessionPatch['lockedSettings.shuffle'] =
            patch.rules.sessionOptions.shuffleQuestions === true;
        }
        if (
          Object.keys(shared).length > 0 ||
          Object.keys(assignmentOnly).length > 0 ||
          rowWrites.length > 0
        ) {
          batchUpdateWithPaths(
            batch,
            assignmentRef,
            { ...shared, ...assignmentOnly, updatedAt: now },
            rowWrites
          );
        }
        if (Object.keys(sessionPatch).length > 0 || rowWrites.length > 0) {
          batchUpdateWithPaths(batch, sessionRef, sessionPatch, rowWrites);
        }
        return batch.commit();
      };
      await withVerifiedClassesRetry(
        userId,
        (classEdit?.classIds.length ?? 0) > 0,
        commitEdit
      );
    },
    [userId]
  );

  const setPlcShare = useCallback<UseFlashcardAssignmentsResult['setPlcShare']>(
    async (assignmentId, plcShare) => {
      if (!userId) throw new Error('Not authenticated');
      await updateDoc(
        doc(
          db,
          'users',
          userId,
          FLASHCARD_ASSIGNMENTS_COLLECTION,
          assignmentId
        ),
        { plcShare: plcShare ?? deleteField(), updatedAt: Date.now() }
      );
    },
    [userId]
  );

  return {
    assignments,
    loading,
    error,
    createAssignment,
    endAssignment,
    reopenAssignment,
    deleteAssignment,
    publishScores,
    unpublishScores,
    updateAssignmentSettings,
    setPlcShare,
  };
};
