import React from 'react';
import { StudentNameList } from '@/components/common/StudentNameList';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import type { ClassStudentRow } from '@/utils/studentTargetRef';
import type { ModificationClassGroup } from './ModificationsView.helpers';
import { ModificationRow } from './ModificationGroupsStep';
import {
  StudentGroupPickMenu,
  type StudentGroupPickAnchors,
} from './StudentGroupPickMenu';

const SKIP_ANCHORS: StudentGroupPickAnchors = {
  button: tourAttr('assign-mods.skip'),
  search: tourAttr('assign-mods.skip-search'),
  student: (row) => tourFieldAttr('assign-mods.skip-pick', 'assign', row),
  group: (row) => tourFieldAttr('assign-mods.skip-group', 'assign', row),
  clear: tourAttr('assign-mods.skip-clear'),
  done: tourAttr('assign-mods.skip-done'),
};

export const SkipStudentsRow: React.FC<{
  rows: ClassStudentRow[];
  classGroups: ModificationClassGroup[];
  skipped: string[];
  onChange: (keys: string[]) => void;
}> = ({ rows, classGroups, skipped, onChange }) => {
  const names = rows
    .filter((row) => skipped.includes(row.key))
    .map((row) => row.listName ?? row.name);
  return (
    <div className="mt-3 border-t border-slate-200 pt-1">
      <ModificationRow label="Skip students">
        <StudentGroupPickMenu
          anchors={SKIP_ANCHORS}
          rows={rows}
          classGroups={classGroups}
          picked={skipped}
          onChange={onChange}
          showStanding={false}
        />
      </ModificationRow>
      <StudentNameList names={names} className="text-xs" />
    </div>
  );
};
