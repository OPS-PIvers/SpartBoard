import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ClassRoster, WritingAssignmentDefinition } from '@/types';
import { AuthContext } from '@/context/AuthContextValue';
import type { WritingAssignSubmission } from '@/utils/writingAssign';
import { WritingAssignStepper } from './WritingAssignStepper';
import { pinAssignClock } from '@/tests/helpers/pinAssignClock';

pinAssignClock();

const roster = (id: string, name: string): ClassRoster => ({
  id,
  name,
  driveFileId: `f-${id}`,
  studentCount: 1,
  createdAt: 0,
  classlinkClassId: `CL-${id}`,
  students: [
    {
      id: `${id}-a`,
      firstName: 'Ada',
      lastName: 'Lovelace',
      pin: '01',
      classLinkSourcedId: `SID-${id}-a`,
    },
  ],
});

const ITEM: WritingAssignmentDefinition = {
  id: 'w1',
  title: 'Argument essay',
  prompt: 'Is homework worth it?',
  grading: { mode: 'ungraded' },
  createdAt: 0,
  updatedAt: 0,
};

const renderStepper = (...features: string[]) => {
  const onAssign = vi.fn((_s: WritingAssignSubmission) =>
    Promise.resolve(true)
  );
  const auth = {
    user: { uid: 'teacher-1' },
    canAccessFeature: (id: string) => features.includes(id),
  } as unknown as React.ContextType<typeof AuthContext>;
  render(
    <AuthContext.Provider value={auth}>
      <WritingAssignStepper
        isOpen
        item={ITEM}
        rosters={[roster('r1', 'Period 1'), roster('r2', 'Period 2')]}
        onClose={vi.fn()}
        onAssign={onAssign}
      />
    </AuthContext.Provider>
  );
  return { onAssign };
};

describe('WritingAssignStepper', () => {
  it('shows the Writing steps and waits for a ClassLink class', () => {
    renderStepper();
    for (const title of ['Classes', 'When', 'Writing rules', 'Integrity'])
      expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Assign' })).toBeDisabled();
  });

  it('assigns with the plan defaults: paste off, notice on, record hidden, spell check on', async () => {
    const { onAssign } = renderStepper();
    fireEvent.click(screen.getByRole('checkbox', { name: /Period 1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(onAssign).toHaveBeenCalledOnce());
    const { input } = onAssign.mock.calls[0][0];
    expect(input).toMatchObject({
      itemId: 'w1',
      classIds: ['CL-r1'],
      allowPaste: false,
      recordingNotice: true,
      studentCanViewRecord: false,
      spellCheck: true,
      tabWarningsEnabled: true,
    });
    expect(input).not.toHaveProperty('timeLimitMinutes');
    expect(input).not.toHaveProperty('focusLevel');
  });

  it('offers Allow any browser under Modifications, and no copy setting writing would ignore', () => {
    renderStepper('require-school-profile', 'focus-sessions');
    fireEvent.click(screen.getByRole('checkbox', { name: /Period 1/ }));
    fireEvent.click(screen.getByRole('button', { name: /Modif/ }));
    fireEvent.change(screen.getByLabelText('Add a student'), {
      target: { value: 'classlink:SID-r1-a' },
    });
    expect(screen.getByText('Allow any browser')).toBeInTheDocument();
    expect(screen.queryByText(/Copy, paste/)).toBeNull();
  });

  it('sends read aloud for the class and for one student', async () => {
    const { onAssign } = renderStepper('quiz-read-aloud');
    fireEvent.click(screen.getByRole('checkbox', { name: /Period 1/ }));
    fireEvent.click(screen.getByRole('button', { name: /Modif/ }));
    fireEvent.change(screen.getByLabelText('Add a student'), {
      target: { value: 'classlink:SID-r1-a' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Read aloud' }));
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    fireEvent.click(screen.getAllByText('Writing rules')[0]);
    fireEvent.click(
      await screen.findByRole('switch', { name: /Read aloud for entire class/ })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(onAssign).toHaveBeenCalledOnce());
    const { input } = onAssign.mock.calls[0][0];
    expect(input.readAloudAll).toBe(true);
    expect(Object.values(input.overridesBySourcedId ?? {})).toEqual([
      expect.objectContaining({ readAloud: true }),
    ]);
  });

  it('hides both read aloud settings without the feature', async () => {
    const { onAssign } = renderStepper();
    fireEvent.click(screen.getByRole('checkbox', { name: /Period 1/ }));
    fireEvent.click(screen.getAllByText('Writing rules')[0]);
    await screen.findByText('Spell check');
    expect(screen.queryByText('Read aloud for entire class')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(onAssign).toHaveBeenCalledOnce());
    expect(onAssign.mock.calls[0][0].input).not.toHaveProperty('readAloudAll');
  });

  it('offers Manual as the Quiz stepper does: each class starts paused', async () => {
    const { onAssign } = renderStepper();
    fireEvent.click(screen.getByRole('checkbox', { name: /Period 1/ }));
    fireEvent.click(screen.getAllByText('When')[0]);
    fireEvent.click(await screen.findByRole('radio', { name: 'Manual' }));
    expect(
      screen.getByText('Starts paused. You start and pause each class.')
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(onAssign).toHaveBeenCalledOnce());
    const { input } = onAssign.mock.calls[0][0];
    expect(input).toMatchObject({
      accessMode: 'assessment',
      openAt: null,
      closeAt: null,
    });
    expect(input.periodAccess?.['CL-r1']).toMatchObject({ state: 'closed' });
  });

  it('gives each class its own Opens and Closes, saved on its class row', async () => {
    const { onAssign } = renderStepper();
    fireEvent.click(screen.getByRole('checkbox', { name: /Period 1/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Period 2/ }));
    fireEvent.click(screen.getAllByText('When')[0]);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Different time for each class',
      })
    );
    expect(screen.getAllByText('Opens')).toHaveLength(2);
    expect(screen.getAllByText('Closes')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(onAssign).toHaveBeenCalledOnce());
    const { input } = onAssign.mock.calls[0][0];
    expect(input.accessMode).toBe('assignment');
    expect(input).not.toHaveProperty('dueLocks');
    expect(typeof input.openAt).toBe('number');
    expect(typeof input.closeAt).toBe('number');
    for (const key of ['CL-r1', 'CL-r2']) {
      const row = input.periodAccess?.[key];
      expect(row?.state).toBe('open');
      expect(typeof row?.openAt).toBe('number');
      expect(typeof row?.closeAt).toBe('number');
    }
  });
});
