import type { ProjectGroup, ProjectRun } from '@/types';
import { rawClassId } from '@/functions/src/shared/districtClassId';
import { byRawClassId } from '@/utils/districtClassMatch';
import { districtOf } from '@/utils/sessionDistrict';

const rawIds = (ids: readonly string[], orgId: string | undefined) => [
  ...new Set(ids.map((id) => rawClassId(id, orgId))),
];

export function rawProjectRun<T extends Partial<ProjectRun>>(run: T): T {
  const { orgId } = districtOf(run);
  if (!orgId) return run;
  return {
    ...run,
    ...(run.classIds ? { classIds: rawIds(run.classIds, orgId) } : {}),
    ...(run.classNames
      ? { classNames: byRawClassId(run.classNames, orgId) }
      : {}),
  };
}

export function rawProjectGroups(
  run: Partial<ProjectRun> | null,
  groups: ProjectGroup[]
): ProjectGroup[] {
  const { orgId } = districtOf(run);
  if (!orgId) return groups;
  return groups.map((group) =>
    group.classId
      ? { ...group, classId: rawClassId(group.classId, orgId) }
      : group
  );
}
