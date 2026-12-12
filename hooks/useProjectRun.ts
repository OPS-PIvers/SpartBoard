/** Live view of one project run and its groups, plus the writes against them (D13). */

import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import type {
  ProjectDefinition,
  ProjectGroup,
  ProjectGroupImportEntry,
  ProjectRun,
  ProjectStepState,
} from '@/types';
import { logError } from '@/utils/logError';
import { useAuth } from '@/context/useAuth';
import {
  loadColumnTargets,
  saveColumnTargets,
} from '@/hooks/gradebook/useGradebookColumnWrites';
import { approvalStepIdsFrom } from '@/components/widgets/Projects/projectSteps';
import {
  RUNS_COLLECTION,
  runIdFor,
  writeStepState,
} from '@/utils/projectRunWrites';

export { RUNS_COLLECTION, runIdFor };

interface CommitProjectGroupsResult {
  groupsDeleted: number;
  groupsWritten: number;
  groupsCreated: number;
  membersResolved: number;
  classIds: string[];
}

interface UseProjectRunResult {
  run: ProjectRun | null;
  groups: ProjectGroup[];
  loading: boolean;
  error: string | null;
  ensureRun: (project: ProjectDefinition) => Promise<ProjectRun>;
  setStepState: (
    groupId: string,
    stepId: string,
    state: ProjectStepState,
    actorRole: 'student' | 'teacher'
  ) => Promise<void>;
  updateRun: (
    updates: Partial<ProjectRun>,
    clearFields?: (keyof ProjectRun)[]
  ) => Promise<void>;
  /** `classNames` (D43) is merged onto the run for the classes that keep groups. */
  importGroups: (
    groups: ProjectGroupImportEntry[],
    deleteGroupIds?: string[],
    classNames?: Record<string, string>
  ) => Promise<CommitProjectGroupsResult>;
}

export function useProjectRun(
  teacherUid: string | undefined,
  projectId: string | undefined,
  actorUid: string | undefined
): UseProjectRunResult {
  const { canAccessFeature } = useAuth();
  const saveStandards = canAccessFeature('analysis');
  const runId = useMemo(
    () => (teacherUid && projectId ? runIdFor(teacherUid, projectId) : null),
    [teacherUid, projectId]
  );

  const [run, setRun] = useState<ProjectRun | null>(null);
  const [groups, setGroups] = useState<ProjectGroup[]>([]);
  const [loading, setLoading] = useState(Boolean(runId));
  const [error, setError] = useState<string | null>(null);

  const [previousRunId, setPreviousRunId] = useState(runId);
  if (previousRunId !== runId) {
    setPreviousRunId(runId);
    setRun(null);
    setGroups([]);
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
        logError('useProjectRun.run', snapshotError, { runId });
        setError('This project could not be loaded.');
        setLoading(false);
      }
    );
  }, [runId]);

  useEffect(() => {
    if (!runId) return undefined;
    return onSnapshot(
      collection(db, RUNS_COLLECTION, runId, 'groups'),
      (snapshot) =>
        setGroups(
          snapshot.docs.map((snapshotDoc) => ({
            ...(snapshotDoc.data() as Omit<ProjectGroup, 'id'>),
            id: snapshotDoc.id,
          }))
        ),
      (snapshotError) => {
        logError('useProjectRun.groups', snapshotError, { runId });
        setError('Group progress could not be loaded.');
      }
    );
  }, [runId]);

  const ensureRun = useCallback(
    async (project: ProjectDefinition): Promise<ProjectRun> => {
      if (!teacherUid) throw new Error('Sign in to start a project.');
      const id = runIdFor(teacherUid, project.id);
      // A run whose snapshot hasn't arrived is read once, so its fields are never reset.
      const stored =
        run ??
        (await getDoc(doc(db, RUNS_COLLECTION, id)).then(
          (snap) => (snap.exists() ? (snap.data() as ProjectRun) : null),
          (err: unknown) => {
            // A missing run is denied by the get rule; the id embeds our uid, so an existing one is readable.
            if ((err as { code?: string } | null)?.code === 'permission-denied')
              return null;
            throw err;
          }
        ));
      const next: ProjectRun = {
        id,
        projectId: project.id,
        teacherUid,
        title: project.title,
        steps: project.steps,
        classIds: stored?.classIds ?? [],
        approvalStepIds: approvalStepIdsFrom(project.steps),
        acceptingUpdates: stored?.acceptingUpdates ?? true,
        createdAt: stored?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      };
      if (project.rubric) next.rubric = project.rubric;
      if (project.rubricMaxPoints !== undefined) {
        next.rubricMaxPoints = project.rubricMaxPoints;
      }
      if (project.dueAt !== undefined) next.dueAt = project.dueAt;
      // A closed run never gains submissions, so its groups stay Turned in rather than Missing.
      if (stored?.studentSubmit || next.acceptingUpdates)
        next.studentSubmit = true;

      // merge:true can't clear a field absent from `next` — deleteField() removed rubric/dueAt so "editable after launch" actually clears them.
      const payload: Record<string, unknown> = {
        ...next,
        ...(await sessionDistrictStamp()),
      };
      // commitProjectGroupsV1 owns classIds once the run exists.
      if (stored) delete payload.classIds;
      if (!project.rubric && stored?.rubric) payload.rubric = deleteField();
      if (
        project.rubricMaxPoints === undefined &&
        stored?.rubricMaxPoints !== undefined
      ) {
        payload.rubricMaxPoints = deleteField();
      }
      if (project.dueAt === undefined && stored?.dueAt !== undefined) {
        payload.dueAt = deleteField();
      }
      await setDoc(doc(db, RUNS_COLLECTION, id), payload, { merge: true });
      // Standards fill an empty column only, so tags set since in the Gradebook stay.
      if (saveStandards && project.targets?.length) {
        const tags = project.targets;
        void loadColumnTargets(id)
          .then((saved) =>
            saved?.length === 0
              ? saveColumnTargets(teacherUid, id, 'projects', tags)
              : undefined
          )
          .catch((err: unknown) =>
            logError('useProjectRun.standards', err, { runId: id })
          );
      }
      return next;
    },
    [run, teacherUid, saveStandards]
  );

  const setStepState = useCallback(
    async (
      groupId: string,
      stepId: string,
      state: ProjectStepState,
      actorRole: 'student' | 'teacher'
    ) => {
      if (!runId) throw new Error('No project is running.');
      const from = groups.find((g) => g.id === groupId)?.stepStates?.[stepId];
      await writeStepState(
        db,
        runId,
        groupId,
        stepId,
        state,
        { uid: actorUid, role: actorRole },
        from
      );
    },
    [actorUid, groups, runId]
  );

  const updateRun = useCallback(
    async (
      updates: Partial<ProjectRun>,
      clearFields?: (keyof ProjectRun)[]
    ) => {
      if (!runId) throw new Error('No project is running.');
      const payload: Record<string, unknown> = {
        ...updates,
        updatedAt: Date.now(),
      };
      // clearFields lets a caller explicitly deleteField() a key that's simply absent from `updates` — same "merge/update can't clear an omitted key" idiom as ensureRun.
      for (const field of clearFields ?? []) payload[field] = deleteField();
      await updateDoc(doc(db, RUNS_COLLECTION, runId), payload);
    },
    [runId]
  );

  const importGroups = useCallback(
    async (
      entries: ProjectGroupImportEntry[],
      deleteGroupIds?: string[],
      classNames?: Record<string, string>
    ) => {
      if (!runId) throw new Error('No project is running.');
      const callable = httpsCallable<
        {
          runId: string;
          groups: ProjectGroupImportEntry[];
          deleteGroupIds?: string[];
          classNames?: Record<string, string>;
        },
        CommitProjectGroupsResult
      >(functions, 'commitProjectGroupsV1');
      const result = await callable({
        runId,
        groups: entries,
        ...(deleteGroupIds?.length ? { deleteGroupIds } : {}),
        ...(classNames && Object.keys(classNames).length > 0
          ? { classNames }
          : {}),
      });
      return result.data;
    },
    [runId]
  );

  return {
    run,
    groups,
    loading,
    error,
    ensureRun,
    setStepState,
    updateRun,
    importGroups,
  };
}
