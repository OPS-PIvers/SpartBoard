import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const setTime = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@/utils/heldStudentTime', () => ({
  setHeldStudentTime: setTime,
  quizPassDocs: (teacherUid: string, assignmentId: string) => ({
    teacherUid,
    assignmentId,
  }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: () => ({
    byStudentUid: new Map(),
    loading: false,
  }),
}));
vi.mock('@/context/useAuth', () => ({ useAuth: () => ({ orgId: 'o' }) }));

import {
  AssignedHeldDialog,
  HeldPopover,
  HeldStudentsList,
} from './HeldStudents';
import { HeldNamesFixture, HeldRefKeysFixture } from './heldStudentsData';
import type { ClassRoster } from '@/types';

const HOUR = 3_600_000;
const later = Date.now() + 24 * HOUR;
const hold = {
  until: later + HOUR,
  students: { s1: { from: later, until: later + HOUR } },
};
const names = new Map([['s1', { givenName: 'Cora', familyName: 'Diaz' }]]);
const edit = { teacherUid: 't1', assignmentId: 'a1', hold };

describe('HeldStudentsList', () => {
  it('lists Last, First with no buttons when it cannot edit', () => {
    render(
      <HeldStudentsList
        students={[{ uid: 's1', from: later, until: later + HOUR }]}
        names={names}
      />
    );
    expect(screen.getByText('Diaz, Cora')).toBeTruthy();
    expect(screen.queryByLabelText('Actions for Diaz, Cora')).toBeNull();
  });

  it('Remove time clears that student after the confirm', async () => {
    render(
      <HeldStudentsList
        students={[{ uid: 's1', from: later, until: later + HOUR }]}
        names={names}
        edit={edit}
      />
    );
    fireEvent.click(screen.getByLabelText('Actions for Diaz, Cora'));
    fireEvent.click(await screen.findByText('Remove time'));
    await waitFor(() =>
      expect(setTime).toHaveBeenCalledWith(
        { teacherUid: 't1', assignmentId: 'a1' },
        hold,
        's1',
        null
      )
    );
  });

  it('Edit time opens the schedule dialog for that student', async () => {
    render(
      <HeldStudentsList
        students={[{ uid: 's1', from: later, until: later + HOUR }]}
        names={names}
        edit={edit}
      />
    );
    fireEvent.click(screen.getByLabelText('Actions for Diaz, Cora'));
    fireEvent.click(await screen.findByText('Edit time'));
    expect(screen.getByText('Schedule Diaz, Cora')).toBeTruthy();
  });
});

describe('HeldPopover', () => {
  const show = (froms: (number | null)[]) =>
    render(
      <HeldPopover
        students={froms.map((from, i) => ({
          uid: `s${i}`,
          from,
          until: later + HOUR,
        }))}
        names={both}
      />
    );

  const both = new Map([
    ['s0', { givenName: 'Ben', familyName: 'Ek' }],
    ...names,
  ]);

  it('counts students whose time has come apart from the ones still waiting', () => {
    show([null, Date.now() - HOUR, later]);
    expect(screen.getByText('2 let in · 1 scheduled for later')).toBeTruthy();
  });

  it('puts a let-in student under Let in, not under Scheduled for later', () => {
    show([null, later]);
    fireEvent.click(screen.getByText('1 let in · 1 scheduled for later'));
    const groups = ['Let in', 'Scheduled for later'].map(
      (h) => screen.getByText(h).parentElement?.textContent ?? ''
    );
    expect(groups[0]).toContain('Let in until');
    expect(groups[1]).toContain('Diaz, Cora');
    expect(groups[1]).not.toContain('Let in until');
  });

  it('says only let in once nobody is waiting', () => {
    show([null]);
    fireEvent.click(screen.getByText('1 let in'));
    expect(screen.queryByText(/[Ss]cheduled for later/)).toBeNull();
  });
});

describe('AssignedHeldDialog', () => {
  const roster = (id: string, sourcedId: string) =>
    ({
      id,
      name: id,
      students: [
        {
          id: sourcedId,
          firstName: 'X',
          lastName: sourcedId,
          classLinkSourcedId: sourcedId,
        },
      ],
    }) as unknown as ClassRoster;
  const dialog = (classKey: string | null) =>
    render(
      <HeldNamesFixture.Provider
        value={
          new Map([
            ['s1', { givenName: 'Cora', familyName: 'Diaz' }],
            ['s2', { givenName: 'Ben', familyName: 'Ek' }],
          ])
        }
      >
        <HeldRefKeysFixture.Provider
          value={
            new Map([
              ['s1', 'classlink:cl-1'],
              ['s2', 'classlink:cl-2'],
            ])
          }
        >
          <AssignedHeldDialog
            run={{ id: 'a1' }}
            classKey={classKey}
            classLabel={classKey ? 'Period 2 Biology' : null}
            periodAccess={{ p1: { rosterId: 'r1' }, p2: { rosterId: 'r2' } }}
            rosters={[
              roster('club', 'cl-1'),
              roster('r1', 'cl-1'),
              roster('r2', 'cl-2'),
            ]}
            students={['s1', 's2'].map((uid) => ({
              uid,
              from: later,
              until: later + HOUR,
            }))}
            onClose={() => undefined}
          />
        </HeldRefKeysFixture.Provider>
      </HeldNamesFixture.Provider>
    );

  it('lists only the students of the class that closed', () => {
    dialog('p2');
    expect(screen.getByText('Period 2 Biology is closed')).toBeTruthy();
    expect(screen.getByText('Ek, Ben')).toBeTruthy();
    expect(screen.queryByText('Diaz, Cora')).toBeNull();
  });

  it('lists everyone when every class closed', () => {
    dialog(null);
    expect(screen.getByText('Every class is closed')).toBeTruthy();
    expect(screen.getByText('Ek, Ben')).toBeTruthy();
    expect(screen.getByText('Diaz, Cora')).toBeTruthy();
  });
});
