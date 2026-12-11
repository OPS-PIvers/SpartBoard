import React from 'react';
import { StudentNameList } from '@/components/common/StudentNameList';
import {
  pickedGroups,
  unnamedLabel,
  type PickedStudents,
} from '@/utils/assignedStudents';

/** Every picked student, under a heading per class. */
export const PickedStudentGroups: React.FC<{ picked: PickedStudents }> = ({
  picked,
}) => (
  <div className="flex flex-col gap-2.5">
    {pickedGroups(picked).map((g, gi) => (
      <div key={`${gi}-${g.label}`}>
        <div className="font-bold text-brand-blue-dark [overflow-wrap:anywhere]">
          {g.label}
        </div>
        <StudentNameList names={g.names} aria-label={g.label} />
      </div>
    ))}
    {picked.unnamed > 0 && (
      <p className="text-slate-500">{unnamedLabel(picked.unnamed)}</p>
    )}
  </div>
);
