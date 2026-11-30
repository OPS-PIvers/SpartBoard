// Shared accommodations (support staff slice 3) on fixtures at /support-accommodations-dev (dev builds only).
import React, { useState } from 'react';
import { AuthProvider } from '@/context/AuthContext';
import { DialogProvider } from '@/context/DialogContext';
import type { Student, StudentOverride } from '@/types';
import { SharedAccommodationsEditor } from '@/components/supportStaff/SharedAccommodationsEditor';
import { RosterAccommodationsByStudent } from '@/components/classes/RosterAccommodationsByStudent';
import { mergeSupportAccommodationChanges } from '@/utils/supportStaff/contract';
import type {
  SaveSharedInput,
  StaffSharedSets,
} from '@/utils/supportStaff/sharedAccommodations';

const HOUR = 60 * 60 * 1000;
const now = Date.now();

const initial: StaffSharedSets = {
  wide: {
    override: { timeMultiplier: 1.5, readAloud: true },
    cleared: [],
    changes: {
      timeMultiplier: {
        byEmail: 'casey.manager@orono.k12.mn.us',
        at: now - 26 * HOUR,
      },
      readAloud: {
        byEmail: 'casey.manager@orono.k12.mn.us',
        at: now - 26 * HOUR,
      },
    },
    carriedIn: false,
  },
  classes: [
    {
      teacherUid: 't1',
      classlinkClassId: 'c-math',
      cls: {
        override: { answerChoices: 3 },
        cleared: [],
        changes: {
          answerChoices: {
            byEmail: 'jordan.teacher@orono.k12.mn.us',
            at: now - 3 * HOUR,
          },
        },
        carriedIn: true,
      },
    },
    { teacherUid: 't2', classlinkClassId: 'c-sci', cls: null },
  ],
};

const STUDENTS: Student[] = [
  { id: 'a', firstName: 'Maya', lastName: 'Anderson-Whitfield', pin: '01' },
  { id: 'b', firstName: 'Li', lastName: 'Nguyen', pin: '02' },
  { id: 'c', firstName: 'Oscar', lastName: 'Bergstrom', pin: '03' },
] as Student[];

export const SupportAccommodationsDevHarness: React.FC = () => (
  <DialogProvider>
    <AuthProvider>
      <Harness />
    </AuthProvider>
  </DialogProvider>
);

const Harness: React.FC = () => {
  const [sets, setSets] = useState(initial);
  const [overrides, setOverrides] = useState<Record<string, StudentOverride>>({
    a: { timeMultiplier: 1.5, readAloud: true, answerChoices: 3 },
  });
  const load = () => Promise.resolve(sets);
  const save = (input: SaveSharedInput) => {
    const stamp = { byEmail: 'casey.manager@orono.k12.mn.us', at: Date.now() };
    const apply = (cur: StaffSharedSets['wide']) => {
      const next = {
        override: { ...(cur?.override ?? {}) } as Record<string, unknown>,
        cleared: [...(cur?.cleared ?? [])],
        changes: { ...(cur?.changes ?? {}) },
        carriedIn: cur?.carriedIn ?? false,
      };
      for (const [k, v] of Object.entries(input.set)) {
        next.override[k] = v;
        (next.changes as Record<string, unknown>)[k] = stamp;
      }
      for (const k of input.clear) {
        delete next.override[k];
        (next.changes as Record<string, unknown>)[k] = stamp;
      }
      return next;
    };
    setSets((prev) =>
      input.classlinkClassId === null
        ? { ...prev, wide: apply(prev.wide) }
        : {
            ...prev,
            classes: prev.classes.map((c) =>
              c.classlinkClassId === input.classlinkClassId
                ? { ...c, cls: apply(c.cls) }
                : c
            ),
          }
    );
    return Promise.resolve();
  };

  return (
    <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-100 p-4 pb-16">
      <div className="mx-auto flex max-w-5xl flex-col gap-8 lg:flex-row">
        <section className="flex min-h-[36rem] flex-1 flex-col gap-2">
          <h2 className="text-xs font-bold uppercase tracking-widest text-slate-500">
            Support staff (Caseload panel)
          </h2>
          <SharedAccommodationsEditor
            studentSourcedId="s-maya"
            studentName="Anderson-Whitfield, Maya"
            classNames={{
              'c-math': 'Math 7 - Period 3',
              'c-sci': 'Science 7 - Period 5',
            }}
            readAloudAvailable
            speechToTextAvailable
            load={load}
            save={save}
          />
        </section>
        <section className="flex min-h-[36rem] flex-1 flex-col gap-2">
          <h2 className="text-xs font-bold uppercase tracking-widest text-slate-500">
            Teacher (Edit Class, Accommodations)
          </h2>
          <RosterAccommodationsByStudent
            students={STUDENTS}
            groups={[]}
            overrides={overrides}
            readAloudAvailable
            speechToTextAvailable
            onChange={setOverrides}
            onAddStudents={() => undefined}
            changesByStudent={{
              a: mergeSupportAccommodationChanges(
                sets.wide,
                sets.classes[0].cls
              ),
            }}
          />
        </section>
      </div>
    </div>
  );
};
