import { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import {
  PlcAssignmentTemplate,
  QuizSessionMode,
  QuizSessionOptions,
} from '@/types';
import { logError } from '@/utils/logError';
import { notifyPlcWriteFailure } from '@/utils/plcWriteNotifications';
import {
  deletePlcContentDoc,
  setPlcContentDoc,
} from '@/utils/plcContentWrites';

const PLCS_COLLECTION = 'plcs';
const ASSIGNMENTS_SUBCOLLECTION = 'assignments';

const VALID_SESSION_MODES: ReadonlySet<QuizSessionMode> = new Set([
  'teacher',
  'auto',
  'student',
]);

interface ShareAssignmentTemplateInput {
  plcAssignmentId: string;
  quizId: string;
  quizTitle: string;
  syncGroupId: string;
  sessionMode: QuizSessionMode;
  sessionOptions: QuizSessionOptions;
  attemptLimit: number | null;
  sharedByName: string;
  sharedByEmail: string;
}

interface UsePlcAssignmentsResult {
  templates: PlcAssignmentTemplate[];
  loading: boolean;
  error: Error | null;
  shareAssignmentTemplate: (
    input: ShareAssignmentTemplateInput
  ) => Promise<void>;
  deleteAssignmentTemplate: (plcAssignmentId: string) => Promise<void>;
}

function parseTemplate(
  id: string,
  data: Record<string, unknown>
): PlcAssignmentTemplate | null {
  if (
    typeof data.quizTitle !== 'string' ||
    typeof data.quizId !== 'string' ||
    typeof data.syncGroupId !== 'string' ||
    typeof data.sharedBy !== 'string' ||
    typeof data.sharedAt !== 'number' ||
    typeof data.updatedAt !== 'number'
  ) {
    return null;
  }
  const rawMode = data.sessionMode;
  const sessionMode: QuizSessionMode =
    typeof rawMode === 'string' &&
    VALID_SESSION_MODES.has(rawMode as QuizSessionMode)
      ? (rawMode as QuizSessionMode)
      : 'auto';
  const sessionOptions =
    data.sessionOptions && typeof data.sessionOptions === 'object'
      ? (data.sessionOptions as QuizSessionOptions)
      : ({} as QuizSessionOptions);
  const rawLimit = data.attemptLimit;
  const attemptLimit: number | null =
    typeof rawLimit === 'number' ? rawLimit : null;
  return {
    id,
    quizTitle: data.quizTitle,
    quizId: data.quizId,
    syncGroupId: data.syncGroupId,
    sessionMode,
    sessionOptions,
    attemptLimit,
    sharedBy: data.sharedBy,
    sharedByEmail:
      typeof data.sharedByEmail === 'string' ? data.sharedByEmail : '',
    sharedByName:
      typeof data.sharedByName === 'string' ? data.sharedByName : '',
    sharedAt: data.sharedAt,
    updatedAt: data.updatedAt,
  };
}

export const usePlcAssignments = (
  plcId: string | null
): UsePlcAssignmentsResult => {
  const { user } = useAuth();
  const [templates, setTemplates] = useState<PlcAssignmentTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const [prevPlcId, setPrevPlcId] = useState(plcId);
  if (plcId !== prevPlcId) {
    setPrevPlcId(plcId);
    setTemplates([]);
    setLoading(true);
    setError(null);
  }

  useEffect(() => {
    if (!plcId || !user || isAuthBypass) {
      const t = setTimeout(() => {
        setTemplates([]);
        setLoading(false);
      }, 0);
      return () => clearTimeout(t);
    }
    const ref = collection(
      db,
      PLCS_COLLECTION,
      plcId,
      ASSIGNMENTS_SUBCOLLECTION
    );
    const unsub = onSnapshot(
      query(ref, orderBy('updatedAt', 'desc')),
      (snap) => {
        const list: PlcAssignmentTemplate[] = [];
        snap.forEach((d) => {
          const parsed = parseTemplate(d.id, d.data());
          if (parsed) list.push(parsed);
        });
        setTemplates(list);
        setLoading(false);
        setError(null);
      },
      (err) => {
        logError('usePlcAssignments.snapshot', err, { plcId });
        setLoading(false);
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    );
    return () => unsub();
  }, [plcId, user]);

  const shareAssignmentTemplate = useCallback(
    async (input: ShareAssignmentTemplateInput): Promise<void> => {
      if (!plcId || !user) throw new Error('Not signed in');
      const now = Date.now();
      const entry: PlcAssignmentTemplate = {
        id: input.plcAssignmentId,
        quizTitle: input.quizTitle,
        quizId: input.quizId,
        syncGroupId: input.syncGroupId,
        sessionMode: input.sessionMode,
        sessionOptions: input.sessionOptions,
        attemptLimit: input.attemptLimit,
        sharedBy: user.uid,
        sharedByEmail: input.sharedByEmail,
        sharedByName: input.sharedByName,
        sharedAt: now,
        updatedAt: now,
      };
      await setPlcContentDoc(
        plcId,
        ASSIGNMENTS_SUBCOLLECTION,
        input.plcAssignmentId,
        entry
      );
    },
    [plcId, user]
  );

  const deleteAssignmentTemplate = useCallback(
    async (plcAssignmentId: string): Promise<void> => {
      if (!plcId || !user) throw new Error('Not signed in');
      await deletePlcContentDoc(
        plcId,
        ASSIGNMENTS_SUBCOLLECTION,
        plcAssignmentId
      );
    },
    [plcId, user]
  );

  return useMemo(
    () => ({
      templates,
      loading,
      error,
      shareAssignmentTemplate,
      deleteAssignmentTemplate,
    }),
    [
      templates,
      loading,
      error,
      shareAssignmentTemplate,
      deleteAssignmentTemplate,
    ]
  );
};

export async function writePlcAssignmentTemplate(
  plcId: string,
  uid: string,
  input: ShareAssignmentTemplateInput
): Promise<void> {
  try {
    const now = Date.now();
    const entry: PlcAssignmentTemplate = {
      id: input.plcAssignmentId,
      quizTitle: input.quizTitle,
      quizId: input.quizId,
      syncGroupId: input.syncGroupId,
      sessionMode: input.sessionMode,
      sessionOptions: input.sessionOptions,
      attemptLimit: input.attemptLimit,
      sharedBy: uid,
      sharedByEmail: input.sharedByEmail,
      sharedByName: input.sharedByName,
      sharedAt: now,
      updatedAt: now,
    };
    await setPlcContentDoc(
      plcId,
      ASSIGNMENTS_SUBCOLLECTION,
      input.plcAssignmentId,
      entry
    );
  } catch (err) {
    logError('writePlcAssignmentTemplate.write', err, {
      plcId,
      plcAssignmentId: input.plcAssignmentId,
    });
    notifyPlcWriteFailure({ scope: 'assignmentTemplate', plcId });
  }
}
