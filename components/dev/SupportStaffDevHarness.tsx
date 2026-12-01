// Support staff teacher views on a fixture ClassLink class at /support-staff-dev (dev and auth-bypass only); callables are stubbed by the test runner.

import React, { useState } from 'react';
import type { ClassRoster, Student } from '@/types';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { SupportStaffModal } from '@/components/classes/SupportStaffModal';
import { SidebarClassRow } from '@/components/layout/sidebar/SidebarClassRow';

const student = (id: string, firstName: string, lastName: string): Student => ({
  id,
  firstName,
  lastName,
  pin: '',
  classLinkSourcedId: id,
});

const ROSTER = {
  id: 'r-math7',
  name: 'Math 7 - Period 3',
  driveFileId: null,
  studentCount: 6,
  createdAt: Date.now(),
  classlinkClassId: 'cl-math7-p3',
  students: [
    student('s1', 'Ana', 'Lee'),
    student('s2', 'Marcus', 'Okonkwo-Bramwell'),
    student('s3', 'J', 'Ng'),
    student('s4', 'Sofía', 'Hernández'),
    student('s5', 'Theo', 'Anderson'),
    student('s6', 'Priya', 'Raman'),
  ],
} as unknown as ClassRoster;

const AUTH = { orgId: 'orono' } as unknown as AuthContextType;

export const SupportStaffDevHarness: React.FC = () => {
  const [open, setOpen] = useState(
    () => new URLSearchParams(window.location.search).get('open') === '1'
  );
  return (
    <AuthContext.Provider value={AUTH}>
      <div className="min-h-dvh bg-slate-100 p-6">
        <ul className="w-80 bg-white rounded-xl divide-y divide-slate-100 px-2">
          {(['waiting', 'new', undefined] as const).map((note, i) => (
            <SidebarClassRow
              key={i}
              roster={{
                ...ROSTER,
                id: `r${i}`,
                name: `${ROSTER.name}${i ? ` (${i})` : ''}`,
              }}
              isActive={false}
              classLinkEnabled
              rowKey={`row-${i + 1}`}
              onToggleActive={() => undefined}
              onEdit={() => undefined}
              onSyncClassLink={() => undefined}
              onLinkClassroom={() => undefined}
              onDelete={() => undefined}
              onSupportStaff={() => setOpen(true)}
              supportStaffNote={note}
            />
          ))}
        </ul>
        {open && (
          <SupportStaffModal roster={ROSTER} onClose={() => setOpen(false)} />
        )}
      </div>
    </AuthContext.Provider>
  );
};
