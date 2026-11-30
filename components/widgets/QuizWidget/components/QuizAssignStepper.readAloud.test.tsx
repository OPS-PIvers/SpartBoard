import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { getQuizAssignPrefill } from '@/utils/quizBehavior';
import { defaultWhenValue } from '@/components/common/library/assignStepper/assignWhenValue';
import { SAMPLE_ROSTERS } from '@/components/common/library/assignStepper/assignStepperTestRosters';
import { AuthContext } from '@/context/AuthContextValue';
import type { QuizBehaviorSettings } from '@/types';
import { QuizAssignStepper } from './QuizAssignStepper';

vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: null }),
}));

const authWith = (features: string[]) =>
  ({
    canAccessFeature: (id: string) => features.includes(id),
  }) as unknown as React.ContextType<typeof AuthContext>;

const BOTH = ['quiz-read-aloud', 'class-read-aloud'];

const Harness: React.FC<{
  features?: string[];
  staff?: boolean;
  edit?: boolean;
  editStaff?: boolean;
  onBehavior?: (next: QuizBehaviorSettings) => void;
}> = ({ features = BOTH, staff, edit, editStaff, onBehavior = vi.fn() }) => {
  const [behavior, setBehavior] = useState(() => getQuizAssignPrefill(null));
  return (
    <AuthContext.Provider value={authWith(features)}>
      <QuizAssignStepper
        title="Unit 1 checkpoint"
        rosters={SAMPLE_ROSTERS}
        classes={{ classIds: ['c1'], studentsByClass: {} }}
        onClassesChange={vi.fn()}
        audience={
          staff
            ? {
                audience: 'staff',
                setAudience: vi.fn(),
                canAssignToStaff: true,
              }
            : undefined
        }
        when={defaultWhenValue({
          activity: 'quiz',
          bellAvailable: false,
          manualAvailable: false,
        })}
        onWhenChange={vi.fn()}
        behavior={behavior}
        onBehaviorChange={(next) => {
          setBehavior(next);
          onBehavior(next);
        }}
        hasManualGrading={false}
        handRaiseMode={edit ? 'force-off' : 'teacher-choice'}
        submitLabel={edit ? 'Save' : 'Assign'}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        {...(edit
          ? {
              edit: {
                savedOverrides: {},
                savedClassIds: ['c1'],
                servedLocales: [],
                when: { value: 'Manual', body: null },
                staff: editStaff,
              },
            }
          : {})}
      />
    </AuthContext.Provider>
  );
};

const openLast = () =>
  fireEvent.click(
    screen.getByRole('button', { name: /^\dAdditional settings/ })
  );

describe('QuizAssignStepper whole-class read aloud', () => {
  it('sits in Additional settings and turns read aloud on for every student', () => {
    const onBehavior = vi.fn();
    render(<Harness onBehavior={onBehavior} />);
    openLast();
    fireEvent.click(
      screen.getByRole('switch', { name: 'Read aloud for entire class' })
    );
    const next = onBehavior.mock.calls.at(-1)?.[0] as QuizBehaviorSettings;
    expect(next.sessionOptions.readAloudAll).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /^\dResults/ }));
    expect(
      screen.getByRole('button', {
        name: /^\dAdditional settings.*Read aloud on/,
      })
    ).toBeInTheDocument();
  });

  it('is not in Results', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /^\dResults/ }));
    expect(
      screen.queryByRole('switch', { name: 'Read aloud for entire class' })
    ).toBeNull();
  });

  it.each([[['quiz-read-aloud']], [['class-read-aloud']], [[]]])(
    'is left out without both read aloud flags (%j)',
    (features) => {
      render(<Harness features={features} />);
      openLast();
      expect(
        screen.queryByRole('switch', { name: 'Read aloud for entire class' })
      ).toBeNull();
    }
  );

  it('is left out for staff', () => {
    render(<Harness staff />);
    expect(
      screen.queryByRole('switch', { name: 'Read aloud for entire class' })
    ).toBeNull();
    expect(screen.queryByText(/Read aloud/)).toBeNull();
  });

  it('can be changed on a launched assignment', () => {
    const onBehavior = vi.fn();
    render(<Harness edit onBehavior={onBehavior} />);
    openLast();
    fireEvent.click(
      screen.getByRole('switch', { name: 'Read aloud for entire class' })
    );
    const next = onBehavior.mock.calls.at(-1)?.[0] as QuizBehaviorSettings;
    expect(next.sessionOptions.readAloudAll).toBe(true);
  });

  it('is left out when editing a staff assignment', () => {
    render(<Harness edit editStaff />);
    expect(screen.queryByText(/Read aloud/)).toBeNull();
  });
});

describe('getQuizAssignPrefill', () => {
  it('starts whole-class read aloud off on every assign', () => {
    const last = getQuizAssignPrefill(null);
    last.sessionOptions.readAloudAll = true;
    expect(getQuizAssignPrefill(last).sessionOptions.readAloudAll).toBe(false);
  });
});
