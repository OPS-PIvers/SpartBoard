import { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type {
  ProjectGroup,
  ProjectGroupGrade,
  ProjectRun,
  ProjectStepState,
  ProjectWorkLink,
} from '@/types';
import { logError } from '@/utils/logError';
import {
  RUNS_COLLECTION,
  removeWorkLinkWrite,
  writeStepState,
  writeWorkLink,
} from '@/utils/projectRunWrites';
import { useProjectGroupWork } from './useProjectGroupWork';

type GroupDocs = ProjectGroup[];

const groupsFrom = (docs: { id: string; data: () => unknown }[]): GroupDocs =>
  docs.map((snapshotDoc) => ({
    ...(snapshotDoc.data() as Omit<ProjectGroup, 'id'>),
    id: snapshotDoc.id,
  }));

const parseOverride = (
  data: unknown
): { points: number; note?: string } | null => {
  const { points, note } = (data ?? {}) as { points?: unknown; note?: unknown };
  if (typeof points !== 'number' || !Number.isFinite(points)) return null;
  return typeof note === 'string' ? { points, note } : { points };
};

interface UseStudentProjectRunResult {
  run: ProjectRun | null;
  myGroup: ProjectGroup | null;
  workLinks: ProjectWorkLink[];
  grade: ProjectGroupGrade | null;
  loading: boolean;
  error: string | null;
  setStepState: (stepId: string, state: ProjectStepState) => Promise<void>;
  addWorkLink: (link: ProjectWorkLink) => Promise<void>;
  removeWorkLink: (link: ProjectWorkLink) => Promise<void>;
}

export function useStudentProjectRun(
  runId: string | null,
  uid: string | null
): UseStudentProjectRunResult {
  const [run, setRun] = useState<ProjectRun | null>(null);
  const [ownGroups, setOwnGroups] = useState<GroupDocs>([]);
  const [grade, setGrade] = useState<ProjectGroupGrade | null>(null);
  const [myOverride, setMyOverride] = useState<{
    points: number;
    note?: string;
  } | null>(null);
  const [loading, setLoading] = useState(Boolean(runId));
  const [error, setError] = useState<string | null>(null);

  const [previousRunId, setPreviousRunId] = useState(runId);
  if (previousRunId !== runId) {
    setPreviousRunId(runId);
    setRun(null);
    setOwnGroups([]);
    setGrade(null);
    setLoading(Boolean(runId));
    setError(null);
  }

  useEffect(() => {
    if (!runId) return undefined;
    return onSnapshot(
      doc(db, RUNS_COLLECTION, runId),
      (snapshot) => {
        setRun(
          snapshot.exists()
            ? ({ ...snapshot.data(), id: snapshot.id } as ProjectRun)
            : null
        );
        setError(null);
        setLoading(false);
      },
      (snapshotError) => {
        logError('useStudentProjectRun.run', snapshotError, { runId });
        setError('This project could not be loaded.');
        setLoading(false);
      }
    );
  }, [runId]);

  useEffect(() => {
    if (!runId || !uid) return undefined;
    return onSnapshot(
      query(
        collection(db, RUNS_COLLECTION, runId, 'groups'),
        where('memberUids', 'array-contains', uid)
      ),
      (snapshot) => setOwnGroups(groupsFrom(snapshot.docs)),
      (snapshotError) => {
        logError('useStudentProjectRun.ownGroup', snapshotError, { runId });
        setError('Group progress could not be loaded.');
      }
    );
  }, [runId, uid]);

  const myGroup = useMemo(
    () =>
      uid ? (ownGroups.find((g) => g.memberUids?.includes(uid)) ?? null) : null,
    [ownGroups, uid]
  );
  const myGroupId = myGroup?.id ?? null;
  const work = useProjectGroupWork(runId, myGroupId, myGroup?.workLinks);

  const [previousGroupId, setPreviousGroupId] = useState(myGroupId);
  if (previousGroupId !== myGroupId) {
    setPreviousGroupId(myGroupId);
    setGrade(null);
    setMyOverride(null);
  }

  useEffect(() => {
    if (!runId || !myGroupId) return undefined;
    return onSnapshot(
      doc(db, RUNS_COLLECTION, runId, 'grades', myGroupId),
      (snapshot) =>
        setGrade(
          snapshot.exists() ? (snapshot.data() as ProjectGroupGrade) : null
        ),
      () => setGrade(null)
    );
  }, [myGroupId, runId]);

  const released = grade?.released === true;
  useEffect(() => {
    if (!runId || !myGroupId || !uid || !released) return undefined;
    return onSnapshot(
      doc(db, RUNS_COLLECTION, runId, 'grades', myGroupId, 'overrides', uid),
      (snapshot) =>
        setMyOverride(
          snapshot.exists() ? parseOverride(snapshot.data()) : null
        ),
      () => setMyOverride(null)
    );
  }, [myGroupId, runId, uid, released]);

  const gradeWithOwn = useMemo(
    () =>
      grade && uid && released && myOverride
        ? { ...grade, overridesByUid: { [uid]: myOverride } }
        : grade,
    [grade, myOverride, uid, released]
  );

  const actor = useMemo(
    () => ({ uid: uid ?? undefined, role: 'student' as const }),
    [uid]
  );

  const guard = useCallback((): { runId: string; groupId: string } => {
    if (!runId || !myGroupId) {
      throw new Error('You are not in a group on this project.');
    }
    return { runId, groupId: myGroupId };
  }, [myGroupId, runId]);

  const setStepState = useCallback(
    async (stepId: string, state: ProjectStepState) => {
      const target = guard();
      await writeStepState(
        db,
        target.runId,
        target.groupId,
        stepId,
        state,
        actor,
        myGroup?.stepStates?.[stepId]
      );
    },
    [actor, guard, myGroup?.stepStates]
  );

  const legacySeed = work.legacySeed;

  const addWorkLink = useCallback(
    async (link: ProjectWorkLink) => {
      const target = guard();
      await writeWorkLink(
        db,
        target.runId,
        target.groupId,
        link,
        actor,
        legacySeed
      );
    },
    [actor, guard, legacySeed]
  );

  const removeWorkLink = useCallback(
    async (link: ProjectWorkLink) => {
      const target = guard();
      await removeWorkLinkWrite(
        db,
        target.runId,
        target.groupId,
        link,
        legacySeed
      );
    },
    [guard, legacySeed]
  );

  return {
    run,
    myGroup,
    workLinks: work.workLinks,
    grade: gradeWithOwn,
    loading,
    error,
    setStepState,
    addWorkLink,
    removeWorkLink,
  };
}
