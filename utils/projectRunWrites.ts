import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteField,
  doc,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type {
  ProjectDefinition,
  ProjectGroupEvent,
  ProjectRun,
  ProjectStepState,
  ProjectWorkLink,
} from '@/types';
import { approvalStepIdsFrom } from '@/components/widgets/Projects/projectSteps';
import { rubricTotalPoints } from '@/utils/rubricPoints';
import { logError } from '@/utils/logError';

export const RUNS_COLLECTION = 'project_runs';

export const runIdFor = (teacherUid: string, projectId: string): string =>
  `${teacherUid}_${projectId}`;

const groupRef = (db: Firestore, runId: string, groupId: string) =>
  doc(db, RUNS_COLLECTION, runId, 'groups', groupId);

export const groupWorkRef = (db: Firestore, runId: string, groupId: string) =>
  doc(db, RUNS_COLLECTION, runId, 'groups', groupId, 'private', 'work');

export async function logProjectEvent(
  db: Firestore,
  runId: string,
  groupId: string,
  actorUid: string | undefined,
  event: Omit<ProjectGroupEvent, 'id' | 'at' | 'actorUid'>
): Promise<void> {
  if (!actorUid) return;
  try {
    await addDoc(
      collection(db, RUNS_COLLECTION, runId, 'groups', groupId, 'events'),
      { ...event, at: Date.now(), actorUid }
    );
  } catch (eventError) {
    logError('projectRunWrites.logEvent', eventError, { runId, groupId });
  }
}

export async function writeStepState(
  db: Firestore,
  runId: string,
  groupId: string,
  stepId: string,
  state: ProjectStepState,
  actor: { uid: string | undefined; role: 'student' | 'teacher' },
  from?: ProjectStepState
): Promise<void> {
  await updateDoc(groupRef(db, runId, groupId), {
    [`stepStates.${stepId}`]: state,
    lastStepChange: { stepId, at: Date.now() },
    updatedAt: Date.now(),
  });
  await logProjectEvent(db, runId, groupId, actor.uid, {
    actorRole: actor.role,
    kind: 'stepState',
    stepId,
    ...(from ? { from } : {}),
    to: state,
  });
}

export async function writeWorkLink(
  db: Firestore,
  runId: string,
  groupId: string,
  link: ProjectWorkLink,
  actor: { uid: string | undefined; role: 'student' | 'teacher' },
  legacySeed?: ProjectWorkLink[]
): Promise<void> {
  await setDoc(
    groupWorkRef(db, runId, groupId),
    {
      workLinks: arrayUnion(...(legacySeed ?? []), link),
      updatedAt: Date.now(),
    },
    { merge: true }
  );
  await logProjectEvent(db, runId, groupId, actor.uid, {
    actorRole: actor.role,
    kind: 'workLink',
    ...(link.stepId ? { stepId: link.stepId } : {}),
    detail: link.url,
  });
}

export async function removeWorkLinkWrite(
  db: Firestore,
  runId: string,
  groupId: string,
  link: ProjectWorkLink,
  legacySeed?: ProjectWorkLink[]
): Promise<void> {
  await setDoc(
    groupWorkRef(db, runId, groupId),
    {
      workLinks: legacySeed
        ? legacySeed.filter((l) => l.id !== link.id)
        : arrayRemove(link),
      updatedAt: Date.now(),
    },
    { merge: true }
  );
}

export async function setRunAcceptingUpdates(
  db: Firestore,
  runId: string,
  acceptingUpdates: boolean
): Promise<void> {
  await updateDoc(doc(db, RUNS_COLLECTION, runId), {
    acceptingUpdates,
    updatedAt: Date.now(),
  });
}

export async function syncRunFromProject(
  db: Firestore,
  run: ProjectRun,
  project: ProjectDefinition
): Promise<void> {
  const payload: Record<string, unknown> = {
    title: project.title,
    steps: project.steps,
    approvalStepIds: approvalStepIdsFrom(project.steps),
    updatedAt: Date.now(),
  };

  if (project.rubric) {
    payload.rubric = project.rubric;
    payload.rubricMaxPoints =
      project.rubricMaxPoints ?? rubricTotalPoints(project.rubric);
  } else if (run.rubric) {
    payload.rubric = deleteField();
    payload.rubricMaxPoints = deleteField();
  }

  if (project.dueAt !== undefined) payload.dueAt = project.dueAt;
  else if (run.dueAt !== undefined) payload.dueAt = deleteField();
  if (run.acceptingUpdates) payload.studentSubmit = true;

  await updateDoc(doc(db, RUNS_COLLECTION, run.id), payload);
}

export async function submitProjectGroup(
  runId: string,
  groupId: string
): Promise<{ submittedAt: number; late: boolean }> {
  const call = httpsCallable<
    { runId: string; groupId: string },
    { submittedAt: number; late: boolean }
  >(functions, 'submitProjectGroupV1');
  return (await call({ runId, groupId })).data;
}

export async function reopenProjectGroup(
  db: Firestore,
  runId: string,
  groupId: string,
  teacherUid: string | undefined
): Promise<void> {
  await updateDoc(groupRef(db, runId, groupId), {
    submittedAt: deleteField(),
    submittedByUid: deleteField(),
    submittedLate: deleteField(),
    updatedAt: Date.now(),
  });
  await logProjectEvent(db, runId, groupId, teacherUid, {
    actorRole: 'teacher',
    kind: 'submission',
    detail: 'reopened',
  });
}
