// Edit Class page (flag class-editor-page) on fixtures at /class-editor-dev?nav=rail|menu|modal (dev builds only).
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { classActionItems } from '@/components/layout/sidebar/classActionItems';
import { AgendaSetup } from '@/components/classes/course/AgendaSetup';

const noop = () => undefined;
import { AuthProvider } from '@/context/AuthContext';
import { DialogProvider } from '@/context/DialogContext';
import type { ClassRoster, Student } from '@/types';
import { RosterEditorModal } from '@/components/classes/RosterEditorModal';
import { useOpenEntrance } from '@/components/classes/useOpenEntrance';
import type { SupportStaffListEntry } from '@/utils/supportStaff/contract';

const NAMES: [string, string][] = [
  ['Hamza', 'Abdi'],
  ['Margaret', 'Anderson-Whitfield'],
  ['Linh', 'Bui'],
  ['Owen', 'Carlson'],
  ['Sofia', 'Diaz'],
  ['J', 'Erickson'],
  ['Ava', 'Fischer'],
  ['Mateo', 'Garcia'],
  ['Noah', 'Halvorson'],
  ['Isabella', 'Johnson'],
  ['Liam', 'Kowalczyk'],
  ['Emma', 'Larson'],
  ['Ethan', 'Mohamud'],
  ['Olivia', 'Nguyen'],
  ['Lucas', 'Olson'],
  ['Mia', 'Peterson'],
  ['Henry', 'Quist'],
  ['Harper', 'Rasmussen'],
  ['Elijah', 'Schmidt'],
  ['Amelia', 'Thao'],
  ['James', 'Vang'],
  ['Evelyn', 'Warsame'],
  ['Benjamin', 'Xiong'],
  ['Charlotte', 'Yang'],
];

const students = (offset: number, n: number): Student[] =>
  Array.from({ length: n }, (_, i) => {
    const [firstName, lastName] = NAMES[(i + offset) % NAMES.length];
    return {
      id: `s${offset}-${i}`,
      firstName,
      lastName,
      pin: `${10 + i}`,
      classLinkSourcedId: `src-${(i + offset) % NAMES.length}`,
    };
  });

const roster = (
  id: string,
  name: string,
  offset: number,
  n: number
): ClassRoster => ({
  id,
  name,
  driveFileId: null,
  studentCount: n,
  createdAt: 0,
  origin: 'classlink',
  classlinkClassId: `cl-${id}`,
  students: students(offset, n),
});

const INITIAL: ClassRoster[] = [
  roster('r1', 'Period 1 - Algebra I', 0, 24),
  roster('r2', 'Period 2 - Algebra I', 6, 22),
  roster('r3', 'Period 3 - Geometry Honors', 11, 19),
  roster('r4', 'Period 5 - Math Lab and Intervention Support', 3, 8),
  roster('r5', 'Period 6 - Algebra I', 15, 23),
];

const at = Date.UTC(2026, 10, 2);
const grant = (studentSourcedId: string) => ({
  studentSourcedId,
  route: 'teacher' as const,
  approval: 'approved' as const,
  addedByEmail: 'teacher@orono.k12.mn.us',
  addedAt: at,
});
const FIXTURE: {
  staff: SupportStaffListEntry[];
  names: Record<string, string>;
} = {
  staff: [
    {
      staffEmail: 'casey.manager@orono.k12.mn.us',
      students: ['src-1', 'src-5', 'src-12'].map(grant),
    },
    {
      staffEmail: 'robin.alvarez-lindqvist@orono.k12.mn.us',
      students: ['src-5'].map(grant),
    },
  ],
  names: {
    'casey.manager@orono.k12.mn.us': 'Casey Manager',
    'robin.alvarez-lindqvist@orono.k12.mn.us': 'Robin Alvarez-Lindqvist',
  },
};

const navFromUrl = (): 'rail' | 'menu' | 'modal' => {
  const v = new URLSearchParams(window.location.search).get('nav');
  return v === 'menu' || v === 'modal' ? v : 'rail';
};

const Harness: React.FC = () => {
  const [rosters, setRosters] = useState(INITIAL);
  const [editingId, setEditingId] = useState<string | null>('r1');
  const nav = navFromUrl();
  const { t } = useTranslation();
  const editing = rosters.find((r) => r.id === editingId) ?? null;
  const animateIn = useOpenEntrance(editing ? editing.id : null);
  return (
    <div className="h-screen w-screen bg-slate-800 p-6 text-white">
      <button
        type="button"
        className="rounded-lg bg-white/15 px-3 py-2 text-sm font-bold"
        onClick={() => setEditingId('r1')}
      >
        Open Edit Class
      </button>
      {editing && (
        <RosterEditorModal
          key={editing.id}
          isOpen
          animateIn={animateIn}
          roster={editing}
          onClose={() => setEditingId(null)}
          onSave={(name, list) =>
            setRosters((all) =>
              all.map((r) =>
                r.id === editing.id
                  ? { ...r, name, students: list, studentCount: list.length }
                  : r
              )
            )
          }
          readAloudAvailable
          speechToTextAvailable
          bellPeriodOptions={[
            { buildingId: 'hs', periodId: 'p1', label: '1st Hour' },
            { buildingId: 'hs', periodId: 'p2', label: '2nd Hour' },
          ]}
          variant={nav === 'modal' ? 'modal' : 'page'}
          classNav={
            nav === 'modal'
              ? undefined
              : {
                  rosters,
                  onSwitch: setEditingId,
                  style: nav,
                }
          }
          supportStaffEnabled
          supportStaffFixture={FIXTURE}
          classActions={classActionItems(t, {
            roster: editing,
            classLinkEnabled: true,
            onSyncClassLink: noop,
            onLinkClassroom: noop,
            onViewStudentPage: noop,
            onDelete: noop,
            onSupportStaff: noop,
          })}
          classExtras={
            <AgendaSetup
              group={{ course: null, rosters: [editing] }}
              saveCourse={() => Promise.reject(new Error('Harness'))}
              onPage
            />
          }
        />
      )}
    </div>
  );
};

export const ClassEditorPageDevHarness: React.FC = () => (
  <DialogProvider>
    <AuthProvider>
      <Harness />
    </AuthProvider>
  </DialogProvider>
);
