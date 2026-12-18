import { useCallback, useMemo } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { PlcQuizEntry, QuizSessionMode, QuizSessionOptions } from '@/types';
import { logError } from '@/utils/logError';
import {
  setPlcContentDoc,
  updatePlcContentDoc,
} from '@/utils/plcContentWrites';
import {
  isLivePlcLibraryEntry,
  usePlcLibraryEntries,
  type PlcLibrarySpec,
} from '@/hooks/usePlcLibraryEntries';

const PLCS_COLLECTION = 'plcs';
const QUIZZES_SUBCOLLECTION = 'quizzes';

const SESSION_OPTION_KEYS: readonly (keyof QuizSessionOptions)[] = [
  'tabWarningsEnabled',
  'blockCopyPaste',
  'allowStimulusQuotes',
  'showResultToStudent',
  'showCorrectAnswerToStudent',
  'showCorrectOnBoard',
  'shuffleQuestions',
  'shuffleAnswerOptions',
  'speedBonusEnabled',
  'streakBonusEnabled',
  'showPodiumBetweenQuestions',
  'soundEffectsEnabled',
];

interface ShareQuizWithPlcInput {
  plcQuizId: string;
  syncGroupId: string;
  title: string;
  questionCount: number;
  sharedByName: string;
  sharedByEmail: string;
  sessionMode?: QuizSessionMode;
  sessionOptions?: QuizSessionOptions;
  attemptLimit?: number | null;
  quizId?: string;
}

function runSettingsFields(
  input: ShareQuizWithPlcInput
): Partial<PlcQuizEntry> {
  const fields: Partial<PlcQuizEntry> = {};
  if (input.sessionMode !== undefined) fields.sessionMode = input.sessionMode;
  if (input.sessionOptions !== undefined) {
    fields.sessionOptions = input.sessionOptions;
  }
  if (input.attemptLimit !== undefined)
    fields.attemptLimit = input.attemptLimit;
  if (input.quizId !== undefined) fields.quizId = input.quizId;
  return fields;
}

export interface PlcQuizHeaderPatch {
  title?: string;
  questionCount?: number;
  sessionMode?: QuizSessionMode;
  sessionOptions?: QuizSessionOptions;
  attemptLimit?: number | null;
}

function headerPatchFields(patch: PlcQuizHeaderPatch): Record<string, unknown> {
  const fields: Record<string, unknown> = { updatedAt: Date.now() };
  if (patch.title !== undefined) fields.title = patch.title;
  if (patch.questionCount !== undefined) {
    fields.questionCount = patch.questionCount;
  }
  if (patch.sessionMode !== undefined) fields.sessionMode = patch.sessionMode;
  if (patch.sessionOptions !== undefined) {
    fields.sessionOptions = patch.sessionOptions;
  }
  if (patch.attemptLimit !== undefined)
    fields.attemptLimit = patch.attemptLimit;
  return fields;
}

export async function mirrorPlcQuizHeadersBySyncGroup(
  plcIds: readonly string[],
  syncGroupId: string,
  patch: PlcQuizHeaderPatch
): Promise<void> {
  const fields = headerPatchFields(patch);
  await Promise.all(
    plcIds.map(async (plcId) => {
      try {
        const snap = await getDocs(
          query(
            collection(db, PLCS_COLLECTION, plcId, QUIZZES_SUBCOLLECTION),
            where('syncGroupId', '==', syncGroupId)
          )
        );
        await Promise.all(
          snap.docs.map((d) =>
            updatePlcContentDoc(plcId, QUIZZES_SUBCOLLECTION, d.id, fields)
          )
        );
      } catch (err) {
        logError('usePlcQuizzes.mirrorHeadersBySyncGroup', err, {
          plcId,
          syncGroupId,
        });
      }
    })
  );
}

interface UsePlcQuizzesResult {
  quizzes: PlcQuizEntry[];
  loading: boolean;
  error: Error | null;
  shareQuizWithPlc: (input: ShareQuizWithPlcInput) => Promise<void>;
  mirrorPlcQuizHeader: (
    plcQuizId: string,
    patch: PlcQuizHeaderPatch
  ) => Promise<void>;
  unshareQuizFromPlc: (plcQuizId: string) => Promise<void>;
  restoreQuizInPlc: (plcQuizId: string) => Promise<void>;
}

export function parsePlcQuizEntry(
  id: string,
  data: Record<string, unknown>
): PlcQuizEntry | null {
  if (
    typeof data.title !== 'string' ||
    typeof data.questionCount !== 'number' ||
    typeof data.syncGroupId !== 'string' ||
    typeof data.sharedBy !== 'string' ||
    typeof data.sharedAt !== 'number' ||
    typeof data.updatedAt !== 'number'
  ) {
    return null;
  }
  const entry: PlcQuizEntry = {
    id,
    title: data.title,
    questionCount: data.questionCount,
    syncGroupId: data.syncGroupId,
    sharedBy: data.sharedBy,
    sharedByEmail:
      typeof data.sharedByEmail === 'string' ? data.sharedByEmail : '',
    sharedByName:
      typeof data.sharedByName === 'string' ? data.sharedByName : '',
    sharedAt: data.sharedAt,
    updatedAt: data.updatedAt,
  };
  if (
    data.sessionMode === 'teacher' ||
    data.sessionMode === 'auto' ||
    data.sessionMode === 'student'
  ) {
    entry.sessionMode = data.sessionMode;
  }
  if (
    typeof data.sessionOptions === 'object' &&
    data.sessionOptions !== null &&
    !Array.isArray(data.sessionOptions) &&
    SESSION_OPTION_KEYS.some(
      (key) =>
        typeof (data.sessionOptions as Record<string, unknown>)[key] ===
        'boolean'
    )
  ) {
    entry.sessionOptions = data.sessionOptions;
  }
  if (data.attemptLimit === null || typeof data.attemptLimit === 'number') {
    entry.attemptLimit = data.attemptLimit;
  }
  if (typeof data.quizId === 'string') entry.quizId = data.quizId;
  if (typeof data.deletedAt === 'number') {
    entry.deletedAt = data.deletedAt;
  } else if (data.deletedAt === null) {
    entry.deletedAt = null;
  }
  if (typeof data.archived === 'boolean') {
    entry.archived = data.archived;
  }
  if (typeof data.folderId === 'string' || data.folderId === null) {
    entry.folderId = data.folderId;
  }
  if (typeof data.order === 'number') entry.order = data.order;
  return entry;
}

const QUIZ_LIBRARY: PlcLibrarySpec<PlcQuizEntry, ShareQuizWithPlcInput> = {
  kind: 'quiz',
  subcollection: QUIZZES_SUBCOLLECTION,
  parse: parsePlcQuizEntry,
  keep: isLivePlcLibraryEntry,
  orderByUpdatedAt: true,
  fromProvider: (s) => s.quizzes,
  share: writePlcQuizEntry,
};

export const usePlcQuizzes = (plcId: string | null): UsePlcQuizzesResult => {
  const { user } = useAuth();
  const { entries, loading, error, share, unshare, restore } =
    usePlcLibraryEntries(plcId, QUIZ_LIBRARY);

  const mirrorPlcQuizHeader = useCallback(
    async (plcQuizId: string, patch: PlcQuizHeaderPatch): Promise<void> => {
      if (!plcId || !user) return;
      try {
        await updatePlcContentDoc(
          plcId,
          QUIZZES_SUBCOLLECTION,
          plcQuizId,
          headerPatchFields(patch)
        );
      } catch (err) {
        logError('usePlcQuizzes.mirrorHeader', err, { plcId, plcQuizId });
      }
    },
    [plcId, user]
  );

  return useMemo(
    () => ({
      quizzes: entries,
      loading,
      error,
      shareQuizWithPlc: share,
      mirrorPlcQuizHeader,
      unshareQuizFromPlc: unshare,
      restoreQuizInPlc: restore,
    }),
    [entries, loading, error, share, mirrorPlcQuizHeader, unshare, restore]
  );
};

export async function writePlcQuizEntry(
  plcId: string,
  uid: string,
  input: ShareQuizWithPlcInput
): Promise<void> {
  const now = Date.now();
  const entry: PlcQuizEntry = {
    id: input.plcQuizId,
    title: input.title,
    questionCount: input.questionCount,
    syncGroupId: input.syncGroupId,
    sharedBy: uid,
    sharedByEmail: input.sharedByEmail,
    sharedByName: input.sharedByName,
    sharedAt: now,
    updatedAt: now,
    ...runSettingsFields(input),
  };
  await setPlcContentDoc(plcId, QUIZZES_SUBCOLLECTION, input.plcQuizId, entry);
}
