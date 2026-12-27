import type {
  ProjectGroup,
  ProjectGroupEvent,
  ProjectRun,
  ProjectStep,
} from '@/types';
import {
  STEP_STATE_LABELS,
  resolveGroupColor,
  projectClassIdFor,
  stepStateOf,
} from './projectSteps';

export const DOT_GROUP_LIMIT = 15;

export const DENSE_GROUPS = 10;
export const DENSE_STEPS = 8;

export interface RosterLike {
  id: string;
  name: string;
  classlinkClassId?: string;
  testClassId?: string;
}

export interface BoardClassOption {
  id: string;
  label: string;
}

export function boardClassIds(
  run: { classIds?: string[] } | null | undefined,
  groups: Pick<ProjectGroup, 'classId'>[]
): string[] {
  if (Array.isArray(run?.classIds) && run.classIds.length > 0) {
    return run.classIds;
  }
  return [...new Set(groups.map((g) => g.classId).filter(Boolean))];
}

export function boardClassOptions(
  classIds: string[],
  classNames: Record<string, string> | undefined,
  rosters: RosterLike[]
): BoardClassOption[] {
  return classIds.map((id, index) => {
    const roster = rosters.find((r) => projectClassIdFor(r) === id);
    const label =
      [classNames?.[id], roster?.name]
        .map((name) => name?.trim() ?? '')
        .find((name) => name.length > 0) ?? `Class ${index + 1}`;
    return { id, label };
  });
}

export function resolveBoardClassId(
  saved: string | null | undefined,
  classIds: string[]
): string | null {
  if (saved && classIds.includes(saved)) return saved;
  return classIds[0] ?? null;
}

export function boardDefaultClassId(
  rosters: Pick<RosterLike, 'id' | 'classlinkClassId' | 'testClassId'>[],
  defaultRosterId: string | null | undefined
): string | null {
  return projectClassIdFor(rosters.find((r) => r.id === defaultRosterId));
}

export function rosterForClass<T extends RosterLike>(
  rosters: T[],
  classId: string | null | undefined
): T | undefined {
  if (!classId) return undefined;
  return rosters.find((r) => projectClassIdFor(r) === classId);
}

export const groupColorOf = (group: Pick<ProjectGroup, 'color' | 'order'>) =>
  resolveGroupColor(group.color, group.order);

export const cellKey = (groupId: string, stepId: string): string =>
  `${groupId}:${stepId}`;

export interface ReviewCell {
  groupId: string;
  stepId: string;
}

export function reviewCells(
  groups: Pick<ProjectGroup, 'id' | 'stepStates'>[],
  steps: ProjectStep[]
): ReviewCell[] {
  const cells: ReviewCell[] = [];
  for (const group of groups) {
    for (const step of steps) {
      if (stepStateOf(group, step.id) === 'readyForReview') {
        cells.push({ groupId: group.id, stepId: step.id });
      }
    }
  }
  return cells;
}

export function stepsWithWork(
  links: { stepId?: string }[],
  uploads: { stepId?: string }[]
): Set<string> {
  const ids = new Set<string>();
  for (const item of [...links, ...uploads]) {
    if (item.stepId) ids.add(item.stepId);
  }
  return ids;
}

export function relativeTime(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export const stepTitle = (
  steps: ProjectStep[],
  stepId?: string
): string | null =>
  stepId ? (steps.find((s) => s.id === stepId)?.title ?? null) : null;

export function describeEvent(
  event: Pick<
    ProjectGroupEvent,
    'actorRole' | 'actorUid' | 'kind' | 'stepId' | 'to' | 'detail'
  >,
  steps: ProjectStep[],
  nameOf: (uid: string) => string | undefined
): string {
  const actor =
    event.actorRole === 'teacher'
      ? 'Teacher'
      : (nameOf(event.actorUid) ?? 'A student');
  const step = stepTitle(steps, event.stepId);
  switch (event.kind) {
    case 'stepState': {
      const to = event.to ? STEP_STATE_LABELS[event.to] : '';
      return step
        ? `${actor} set '${step}' to ${to}`
        : `${actor} changed a step to ${to}`;
    }
    case 'workLink':
      return step
        ? `${actor} added a link for '${step}'`
        : `${actor} added a link`;
    case 'upload':
      return event.detail
        ? `${actor} uploaded ${event.detail}`
        : `${actor} uploaded a file`;
    case 'submission':
      if (event.detail === 'reopened') return `${actor} reopened the project`;
      return event.detail === 'late'
        ? `${actor} submitted late`
        : `${actor} submitted the project`;
    default:
      return `${actor} changed the group`;
  }
}

export type ProjectSubmitStatus = 'submitted' | 'late' | 'missing';

export function submitStatusOf(
  group: Pick<ProjectGroup, 'classId' | 'submittedAt' | 'submittedLate'>,
  run: Pick<ProjectRun, 'studentSubmit' | 'dueAt'> | null,
  now: number
): ProjectSubmitStatus | null {
  if (run?.studentSubmit !== true || group.classId.startsWith('local:'))
    return null;
  if ((group.submittedAt ?? 0) > 0)
    return group.submittedLate ? 'late' : 'submitted';
  return typeof run.dueAt === 'number' && now > run.dueAt ? 'missing' : null;
}
