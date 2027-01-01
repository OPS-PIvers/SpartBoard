import { useCallback } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import {
  DEFAULT_ATTEMPT_POLICY,
  GRADEBOOK_COLLECTIONS,
  isCompletionOnly,
  type AttemptPolicy,
  type GradebookColumnConfig,
  type GradebookKind,
  type GradebookTargetTag,
} from '@/functions/src/shared/gradebookCore';
import type { GradebookColumnRef } from '@/components/gradebook/popovers/types';

export type ColumnPatch = Partial<
  Pick<
    GradebookColumnConfig,
    | 'category'
    | 'countsTowardOverall'
    | 'maxPointsOverride'
    | 'attemptPolicy'
    | 'targets'
    | 'hiddenInRosterIds'
  >
>;

export function defaultColumnConfig(
  column: Pick<GradebookColumnRef, 'sessionId' | 'kind' | 'completionOnly'>,
  ownerUid: string
): GradebookColumnConfig {
  return {
    kind: column.kind,
    sessionId: column.sessionId,
    ownerUid,
    editorUids: [],
    category: null,
    countsTowardOverall: !(
      column.completionOnly ?? isCompletionOnly(column.kind)
    ),
    maxPointsOverride: null,
    attemptPolicy: DEFAULT_ATTEMPT_POLICY,
    targets: [],
    hiddenInRosterIds: [],
    updatedAt: 0,
  };
}

async function readColumn(
  sessionId: string
): Promise<GradebookColumnConfig | null> {
  try {
    const snap = await getDoc(
      doc(db, GRADEBOOK_COLLECTIONS.columns, sessionId)
    );
    return snap.exists() ? (snap.data() as GradebookColumnConfig) : null;
  } catch (err) {
    if ((err as { code?: unknown }).code === 'permission-denied') return null;
    throw err;
  }
}

export async function loadAttemptPolicy(
  sessionId: string
): Promise<AttemptPolicy | null> {
  try {
    return (
      (await readColumn(sessionId))?.attemptPolicy ?? DEFAULT_ATTEMPT_POLICY
    );
  } catch {
    return null;
  }
}

export async function saveAttemptPolicy(
  uid: string,
  sessionId: string,
  kind: GradebookKind,
  attemptPolicy: AttemptPolicy
): Promise<void> {
  const base =
    (await readColumn(sessionId)) ??
    defaultColumnConfig({ sessionId, kind }, uid);
  await setDoc(doc(db, GRADEBOOK_COLLECTIONS.columns, sessionId), {
    ...base,
    attemptPolicy,
    updatedAt: Date.now(),
  });
}

export async function loadColumnTargets(
  sessionId: string
): Promise<GradebookTargetTag[] | null> {
  try {
    return (await readColumn(sessionId))?.targets ?? [];
  } catch {
    return null;
  }
}

export async function saveColumnTargets(
  uid: string,
  sessionId: string,
  kind: GradebookKind,
  targets: GradebookTargetTag[]
): Promise<void> {
  const base =
    (await readColumn(sessionId)) ??
    defaultColumnConfig({ sessionId, kind }, uid);
  await setDoc(doc(db, GRADEBOOK_COLLECTIONS.columns, sessionId), {
    ...base,
    targets,
    updatedAt: Date.now(),
  });
}

export const STANDARDS_NOT_SAVED =
  'The assignment was created. Its standards could not be saved.';

export function saveAssignedStandards(
  uid: string | undefined,
  kind: GradebookKind,
  sessionId: string,
  targets: GradebookTargetTag[] | undefined,
  onError: (message: string) => void
): void {
  if (!uid || !targets || targets.length === 0) return;
  saveColumnTargets(uid, sessionId, kind, targets).catch(() =>
    onError(STANDARDS_NOT_SAVED)
  );
}

export function useGradebookColumnWrites() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;

  const saveColumn = useCallback(
    async (column: GradebookColumnRef, patch: ColumnPatch): Promise<void> => {
      if (!uid) throw new Error('Not authenticated');
      const base = column.config ?? defaultColumnConfig(column, uid);
      await setDoc(doc(db, GRADEBOOK_COLLECTIONS.columns, column.sessionId), {
        ...base,
        ...patch,
        updatedAt: Date.now(),
      });
    },
    [uid]
  );

  const setHidden = useCallback(
    (column: GradebookColumnRef, rosterId: string, hidden: boolean) => {
      const current = column.config?.hiddenInRosterIds ?? [];
      const next = hidden
        ? Array.from(new Set([...current, rosterId]))
        : current.filter((id) => id !== rosterId);
      return saveColumn(column, { hiddenInRosterIds: next });
    },
    [saveColumn]
  );

  return { saveColumn, setHidden };
}
